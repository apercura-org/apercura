/**
 * The hourly refresh of Spain's rotas of pharmacies on duty (`etl:duty`) over the SYNTHETIC
 * rotas (`fixtures/generate-es.ts`), after the Spanish import, against a real PostgreSQL + PostGIS
 * database with the migrations applied, AS the import role (`apercura_etl`), as production runs it.
 *
 * The fixture's places hold Madrid but not Navarra, Castellón nor Zaragoza: the test adds those
 * municipalities (made-up rows of real INE codes and names) before reading their rotas.
 *
 * Opt-in and DESTRUCTIVE for the directory tables: it only runs when ETL_TEST_DATABASE_URL is
 * set (CI sets it to a throwaway service container).
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
	ES_DUTY_PERSON,
	ES_MADRID_DUTY,
	ES_NAVARRA_DUTY,
	writeEsFixtures,
} from "../fixtures/generate-es";
import { buildDutyOptions, buildEsOptions } from "../src/config";
import { runDuty } from "../src/duty/run-duty";
import { runEs } from "../src/run-es";

const url = process.env.ETL_TEST_DATABASE_URL;

/** As production connects: the `role` startup parameter, which postgres.js takes from the URL. */
function asImportRole(base: string): string {
	const roleUrl = new URL(base);
	roleUrl.searchParams.set("role", "apercura_etl");
	return roleUrl.toString();
}

/** One refresh of a Spanish rota, as `apercura_etl`. */
async function refresh(source: string, dir: string, flags: Record<string, string | true> = {}) {
	const options = buildDutyOptions(
		new Map<string, string | true>([
			["source-dir", dir],
			["offline", true],
			["as-of", "2026-12-14"],
			["source", source],
			...Object.entries(flags),
		]),
		{ DATABASE_URL_ETL: asImportRole(url ?? "") },
	);
	const [outcome] = await runDuty(options, () => {});
	if (!outcome) throw new Error("no outcome");
	return outcome;
}

/** The provinces and municipalities the fixture's places lack: INE codes and IGN names. */
const PLACES = {
	departments: [
		["31", "Navarra", "navarra"],
		["12", "Castelló/Castellón", "castello-castellon"],
		["50", "Zaragoza", "zaragoza"],
	],
	communes: [
		["31201", "Pamplona/Iruña", "pamplona-iruna"],
		["31023", "Aranguren", "aranguren"],
		["12040", "Castelló de la Plana/Castellón de la Plana", "castello-de-la-plana"],
		["12005", "l'Alcora", "l-alcora"],
		["12128", "Vilafamés", "vilafames"],
		["50297", "Zaragoza", "zaragoza"],
	],
} as const;

describe.skipIf(!url)("etl:duty on the synthetic Spanish rotas, as the import role", () => {
	const sql = postgres(url ?? "", { max: 1, onnotice: () => {} });
	const dir = mkdtempSync(join(tmpdir(), "apercura-etl-duty-es-test-"));
	writeEsFixtures(dir);

	type Slot = {
		source_key: string;
		practitioner_id: number | null;
		place: string;
		name: string;
		address: string | null;
		phone_public: string | null;
		starts_at: Date;
		ends_at: Date;
		kind: string;
	};
	const slots = (source: string) => sql<Slot[]>`
		SELECT d.source_key, d.practitioner_id, p.code AS place, d.name, d.address, d.phone_public,
			d.starts_at, d.ends_at, d.kind
		FROM directory.pharmacy_duty d JOIN directory.places p ON p.id = d.place_id
		WHERE d.source = ${source}
		ORDER BY d.starts_at, d.source_key
	`;
	const pageOf = async (code: string) => {
		const [row] = await sql<{ id: number }[]>`
			SELECT id FROM directory.practitioners
			WHERE country = 'ES' AND id_scheme = 'ES-REGCESS' AND national_id = ${code}
		`;
		return row?.id ?? null;
	};

	beforeAll(async () => {
		await sql.unsafe(`
			TRUNCATE directory.etl_runs, directory.invalidation_outbox, directory.geocode_cache,
				directory.suppressions, directory.places RESTART IDENTITY CASCADE
		`);
		const outcome = await runEs(
			buildEsOptions(
				new Map<string, string | true>([
					["source-dir", dir],
					["offline", true],
				]),
				{ DATABASE_URL_ETL: url },
			),
			() => {},
		);
		expect(outcome.status).toBe("succeeded");
		for (const [code, name, slug] of PLACES.departments) {
			await sql`
				INSERT INTO directory.places (country, kind, code, name, slug, department_code)
				VALUES ('ES', 'department', ${code}, ${name}, ${slug}, ${code})
			`;
		}
		for (const [code, name, slug] of PLACES.communes) {
			await sql`
				INSERT INTO directory.places (country, kind, code, name, slug, department_code, parent_id)
				SELECT 'ES', 'commune', ${code}, ${name}, ${slug}, code, id
				FROM directory.places WHERE country = 'ES' AND kind = 'department' AND code = ${code.slice(0, 2)}
			`;
		}
		await sql`DELETE FROM directory.invalidation_outbox`;
	});

	afterAll(async () => {
		await sql.end();
		rmSync(dir, { recursive: true, force: true });
	});

	it("Madrid: by the Comunidad's number, else by the address, else by the town", async () => {
		const outcome = await refresh("es-madrid-guardias", dir);
		expect(outcome.status).toBe("succeeded");
		expect(outcome.sourceErrors).toEqual({});
		// 16 days: the anchor every day, the pharmacy matched by its address every other day, and
		// a pharmacy no page is at every day.
		expect(outcome.stats.slots).toBe(40);
		expect(outcome.stats.matching).toEqual({ id: 16, address: 8, ambiguous: 0, none: 16 });
		expect((outcome.stats.quarantine as { count: number }).count).toBe(0);

		const stored = await slots("es-madrid-guardias");
		expect(stored).toHaveLength(40);
		expect(new Set(stored.map((slot) => slot.place))).toEqual(new Set(["28079"]));
		const anchor = stored.filter((slot) => slot.source_key === ES_MADRID_DUTY.anchorNumber);
		expect(new Set(anchor.map((slot) => slot.practitioner_id))).toEqual(
			new Set([await pageOf(ES_MADRID_DUTY.anchor)]),
		);
		// 09:30 to 23:00 in Madrid's time (UTC+1 in December), a weekday: an evening duty.
		const monday = anchor.find((slot) => slot.starts_at.toISOString().startsWith("2026-12-14"));
		expect(monday?.starts_at.toISOString()).toBe("2026-12-14T08:30:00.000Z");
		expect(monday?.ends_at.toISOString()).toBe("2026-12-14T22:00:00.000Z");
		expect(monday?.kind).toBe("night");
		expect(monday?.phone_public).toBe("+34910000003");
		const byAddress = stored.filter((slot) => slot.source_key === ES_MADRID_DUTY.byAddressNumber);
		expect(byAddress).toHaveLength(8);
		expect(new Set(byAddress.map((slot) => slot.practitioner_id))).toEqual(
			new Set([await pageOf(ES_MADRID_DUTY.byAddress)]),
		);
		// 24 hours, from 09:30 to 09:30 the next day.
		const full = byAddress[0];
		expect((Number(full?.ends_at) - Number(full?.starts_at)) / 3_600_000).toBe(24);
		const unknown = stored.filter((slot) => slot.source_key === ES_MADRID_DUTY.unknownNumber);
		expect(unknown).toHaveLength(16);
		for (const slot of unknown) {
			expect(slot.practitioner_id).toBeNull();
			expect(slot.name).toBe("Farmacia Calle Inventada Inexistente 99, Madrid");
			// A mobile number is never shown.
			expect(slot.phone_public).toBeNull();
		}
		const tags = (await sql<{ tag: string }[]>`SELECT tag FROM directory.invalidation_outbox`).map(
			(row) => row.tag,
		);
		expect(tags).toContain("duty:es");
		expect(tags.every((tag) => tag.startsWith("duty:"))).toBe(true);
		await sql`DELETE FROM directory.invalidation_outbox`;
	});

	it("Navarra: placed by SITNA's list, a council by its municipality; no pharmacist", async () => {
		const outcome = await refresh("es-navarra-guardias", dir);
		expect(outcome.status).toBe("succeeded");
		// 13 to 20 December: three slots a day (the town nowhere is on the 7th, out of the window).
		expect(outcome.stats.slots).toBe(24);
		expect(outcome.stats.counters).toMatchObject({ placedByList: 16, placedByTown: 8 });
		const stored = await slots("es-navarra-guardias");
		const places = Object.fromEntries(stored.map((slot) => [slot.source_key, slot.place]));
		expect(places).toEqual({
			[ES_NAVARRA_DUTY.listed]: "31201",
			[ES_NAVARRA_DUTY.council]: "31023",
		});
		// Its replaced range is the rota's days in the window, not the whole window.
		expect(outcome.stats.replacedRange).toMatchObject({
			from: "2026-12-12T23:00:00.000Z",
			to: "2026-12-20T23:00:00.000Z",
		});
		const [run] = await sql<{ stats: unknown }[]>`
			SELECT stats FROM directory.etl_runs WHERE id = ${outcome.runId}
		`;
		expect(JSON.stringify([stored, run])).not.toContain(ES_DUTY_PERSON);
	});

	it("Castellón: the day's export, towns written their own way", async () => {
		const outcome = await refresh("es-castellon-guardias", dir);
		expect(outcome.status).toBe("succeeded");
		expect(outcome.stats.slots).toBe(4);
		const stored = await slots("es-castellon-guardias");
		expect(stored.map((slot) => slot.place).sort()).toEqual(["12005", "12040", "12040", "12128"]);
		expect(JSON.stringify(stored)).not.toContain(ES_DUTY_PERSON);
	});

	it("Zaragoza: a day's answer replaces that day only", async () => {
		const outcome = await refresh("es-zaragoza-guardias", dir);
		expect(outcome.status).toBe("succeeded");
		// The 14th: a 24-hour duty and a split day (two slots); the 19th, a Saturday: the same,
		// and a pharmacy open in the morning.
		expect(outcome.stats.slots).toBe(7);
		const stored = await slots("es-zaragoza-guardias");
		expect(new Set(stored.map((slot) => slot.place))).toEqual(new Set(["50297"]));
		const saturday = stored.filter((slot) => slot.starts_at.toISOString().startsWith("2026-12-19"));
		expect(saturday.every((slot) => slot.kind === "weekend")).toBe(true);
		expect(JSON.stringify(stored)).not.toContain(ES_DUTY_PERSON);

		// Only the 14th answered: the 19th's slots stay.
		const only14 = mkdtempSync(join(tmpdir(), "apercura-etl-duty-es-test-"));
		writeEsFixtures(only14);
		rmSync(join(only14, "zaragoza-guardias-2026-12-19.json"));
		const again = await refresh("es-zaragoza-guardias", only14);
		rmSync(only14, { recursive: true, force: true });
		expect(again.status).toBe("succeeded");
		expect(again.stats.replacedRange).toMatchObject({
			from: "2026-12-13T23:00:00.000Z",
			to: "2026-12-14T23:00:00.000Z",
		});
		expect(await slots("es-zaragoza-guardias")).toHaveLength(7);
	});
});
