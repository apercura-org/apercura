/**
 * The hourly refresh of Italy's rotas of pharmacies on duty (`etl:duty`) over the SYNTHETIC rotas
 * (`fixtures/generate-it.ts`), after the Italian import, against a real PostgreSQL + PostGIS
 * database with the migrations applied, AS the import role (`apercura_etl`), as production runs it.
 *
 * The fixture's places hold Florence but no municipality of Friuli Venezia Giulia: the test adds
 * three (made-up rows of real ISTAT codes and names) before reading the region's rota.
 *
 * Opt-in and DESTRUCTIVE for the directory tables: it only runs when ETL_TEST_DATABASE_URL is
 * set (CI sets it to a throwaway service container).
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { IT_DUTY_PERSON, IT_FVG_DUTY, writeItFixtures } from "../fixtures/generate-it";
import { buildDutyOptions, buildItOptions } from "../src/config";
import { runDuty } from "../src/duty/run-duty";
import { runIt } from "../src/run-it";

const url = process.env.ETL_TEST_DATABASE_URL;

/** As production connects: the `role` startup parameter, which postgres.js takes from the URL. */
function asImportRole(base: string): string {
	const roleUrl = new URL(base);
	roleUrl.searchParams.set("role", "apercura_etl");
	return roleUrl.toString();
}

/** One refresh of an Italian rota, as `apercura_etl`. */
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

/** Friuli Venezia Giulia's provinces and municipalities the fixture's places lack. */
const PLACES = {
	departments: [
		["030", "Udine", "udine"],
		["031", "Gorizia", "gorizia"],
		["032", "Trieste", "trieste"],
	],
	communes: [
		["030129", "Udine", "udine"],
		["031007", "Gorizia", "gorizia"],
		["032006", "Trieste", "trieste"],
	],
} as const;

describe.skipIf(!url)("etl:duty on the synthetic Italian rotas, as the import role", () => {
	const sql = postgres(url ?? "", { max: 1, onnotice: () => {} });
	const dir = mkdtempSync(join(tmpdir(), "apercura-etl-duty-it-test-"));
	writeItFixtures(dir);

	type Slot = {
		source_key: string;
		practitioner_id: number | null;
		place: string;
		name: string;
		phone_public: string | null;
		starts_at: Date;
		ends_at: Date;
		kind: string;
	};
	const slots = (source: string) => sql<Slot[]>`
		SELECT d.source_key, d.practitioner_id, p.code AS place, d.name, d.phone_public, d.starts_at,
			d.ends_at, d.kind
		FROM directory.pharmacy_duty d JOIN directory.places p ON p.id = d.place_id
		WHERE d.source = ${source}
		ORDER BY d.starts_at, d.source_key
	`;
	const pageOf = async (code: string) => {
		const [row] = await sql<{ id: number }[]>`
			SELECT id FROM directory.practitioners
			WHERE country = 'IT' AND id_scheme = 'IT-FARM' AND national_id = ${code}
		`;
		return row?.id ?? null;
	};

	beforeAll(async () => {
		await sql.unsafe(`
			TRUNCATE directory.etl_runs, directory.invalidation_outbox, directory.geocode_cache,
				directory.suppressions, directory.places RESTART IDENTITY CASCADE
		`);
		const outcome = await runIt(
			buildItOptions(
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
				VALUES ('IT', 'department', ${code}, ${name}, ${slug}, ${code})
			`;
		}
		for (const [code, name, slug] of PLACES.communes) {
			await sql`
				INSERT INTO directory.places (country, kind, code, name, slug, department_code, parent_id)
				SELECT 'IT', 'commune', ${code}, ${name}, ${slug}, code, id
				FROM directory.places WHERE country = 'IT' AND kind = 'department' AND code = ${code.slice(0, 3)}
			`;
		}
		await sql`DELETE FROM directory.invalidation_outbox`;
	});

	afterAll(async () => {
		await sql.end();
		rmSync(dir, { recursive: true, force: true });
	});

	it("Florence: by the address in the city, never one of two pages at one address", async () => {
		const outcome = await refresh("it-firenze-turni-farmacie", dir);
		expect(outcome.status).toBe("succeeded");
		expect(outcome.sourceErrors).toEqual({});
		expect(outcome.stats.matching).toEqual({ id: 0, address: 1, ambiguous: 1, none: 1 });
		const stored = await slots("it-firenze-turni-farmacie");
		expect(stored).toHaveLength(3);
		expect(new Set(stored.map((slot) => slot.place))).toEqual(new Set(["048017"]));
		const prova = stored.find((slot) => slot.source_key === "PROVA|17");
		expect(prova?.practitioner_id).toBe(await pageOf("9000017"));
		// H24: the whole day, in Rome's time.
		expect(prova && [prova.starts_at.toISOString(), prova.ends_at.toISOString()]).toEqual([
			"2026-12-13T23:00:00.000Z",
			"2026-12-14T23:00:00.000Z",
		]);
		expect(stored.filter((slot) => slot.practitioner_id === null)).toHaveLength(2);
		expect(JSON.stringify(stored)).not.toContain(IT_DUTY_PERSON);
		const tags = (await sql<{ tag: string }[]>`SELECT tag FROM directory.invalidation_outbox`).map(
			(row) => row.tag,
		);
		expect(tags).toContain("duty:it");
		expect(tags.every((tag) => tag.startsWith("duty:"))).toBe(true);
		await sql`DELETE FROM directory.invalidation_outbox`;
	});

	it("Friuli Venezia Giulia: placed by the municipality's code, a night one slot", async () => {
		const outcome = await refresh("it-fvg-farmacie-turno", dir);
		expect(outcome.status).toBe("succeeded");
		expect(outcome.stats.slots).toBe(2);
		const stored = await slots("it-fvg-farmacie-turno");
		expect(stored.map((slot) => [slot.source_key, slot.place, slot.kind])).toEqual([
			[IT_FVG_DUTY.night, "030129", "night"],
			[IT_FVG_DUTY.lunch, "032006", "day"],
		]);
		expect(stored[0]?.ends_at.toISOString()).toBe("2026-12-15T07:30:00.000Z");
		// A mobile number is never shown; the sign and the company name are never read.
		expect(stored[1]?.phone_public).toBeNull();
		const [run] = await sql<{ stats: unknown }[]>`
			SELECT stats FROM directory.etl_runs WHERE id = ${outcome.runId}
		`;
		expect(JSON.stringify([stored, run])).not.toContain(IT_DUTY_PERSON);
		// The two days the answer gives, replaced: the 13th's slots of an earlier answer stay.
		expect(outcome.stats.replacedRange).toEqual({
			from: "2026-12-13T23:00:00.000Z",
			to: "2026-12-15T23:00:00.000Z",
		});
	});
});
