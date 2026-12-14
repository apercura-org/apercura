/**
 * An owner's hidden phone stays hidden everywhere a page's phone is printed, against a real,
 * migrated database of its own (DATABASE_URL_TEST): the listings, the search's results and
 * establishments, the pages of pharmacies on duty (the page's number, never the rota's), the
 * establishment pages, and the OpenStreetMap exports. The owner's choice applies once the page is
 * published (`OWNER_SHOWS_PHONE`); a page without a profile, or not published yet, keeps its
 * phone. Hiding it expires the pages of pharmacies on duty that print it. Synthetic rows only;
 * skipped when the variable is unset.
 */
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { isolatedDatabase } from "~/test/isolated-database";
import type { PlaceRef } from "./types";

vi.mock("next/cache", () => ({
	cacheLife: () => {},
	cacheTag: () => {},
	revalidateTag: () => {},
}));
vi.mock("next/server", async (importOriginal) => ({
	...(await importOriginal<typeof import("next/server")>()),
	connection: async () => {},
}));

const url = process.env.DATABASE_URL_TEST;

/** What an owner chose: no profile, or a profile published or not, showing the phone or not. */
type Choice = "none" | "hidden" | "hidden-unpublished" | "shown";

describe.skipIf(!url)("an owner's hidden phone (database)", () => {
	const isolated = isolatedDatabase("owner_hidden_phone");
	let sql: ReturnType<typeof postgres>;
	let lyon: PlaceRef;
	let strovolos: number;
	let nicosia: number;
	let runId: number;
	let next = 0;
	const ids = new Map<string, number>();

	const place = async (country: string, kind: string, code: string, name: string, dept: string) => {
		const [row] = await sql<{ id: number }[]>`
			INSERT INTO directory.places (country, kind, code, name, slug, department_code)
			VALUES (${country}, ${kind}, ${code}, ${name}, ${`${country.toLowerCase()}-${code}`}, ${dept})
			RETURNING id
		`;
		return row?.id as number;
	};

	const choose = async (practitionerId: number, choice: Choice) => {
		if (choice === "none") return;
		await sql`
			INSERT INTO directory.practitioner_profiles (practitioner_id, show_phone, published_at)
			VALUES (${practitionerId}, ${choice === "shown"},
				${choice === "hidden-unpublished" ? null : sql`now()`})
		`;
	};

	/** A practitioner (or an establishment's own page) at a new site, with the owner's choice. */
	const practitioner = async (input: {
		name: string;
		choice: Choice;
		phone: string | null;
		country?: string;
		idScheme?: string;
		nationalId?: string;
		listing?: string;
		placeId: number;
		practiceKind?: string;
		ameliPhone?: string;
		source?: string;
		site?: { id: number } | { finessEt?: string; slug?: string; kind?: string };
	}) => {
		const key = String(++next);
		const country = input.country ?? "FR";
		const source = input.source ?? "test";
		let siteId: number;
		if (input.site && "id" in input.site) {
			siteId = input.site.id;
		} else {
			const [site] = await sql<{ id: number }[]>`
				INSERT INTO directory.sites (source, source_key, kind, name, phone, place_id,
					address_line, postcode, country_code, finess_et, slug)
				VALUES (${source}, ${key}, ${input.site?.kind ?? "office"}, ${`Site ${input.name}`},
					${input.phone}, ${input.placeId}, ${`${key} rue de l'Exemple`}, '69001', ${country},
					${input.site?.finessEt ?? null}, ${input.site?.slug ?? null})
				RETURNING id
			`;
			siteId = site?.id as number;
		}
		const slug =
			input.site && "slug" in input.site && input.site.slug ? input.site.slug : `p-${key}`;
		const [row] = await sql<{ id: number }[]>`
			INSERT INTO directory.practitioners (country, id_scheme, national_id, first_name, last_name,
				first_name_source, last_name_source, profession_code, listing_slug, slug, status)
			VALUES (${country}, ${input.idScheme ?? "TEST"}, ${input.nationalId ?? key}, 'Camille',
				${input.name}, 'Camille', ${input.name}, '10', ${input.listing ?? "medecin-generaliste"},
				${slug}, 'active')
			RETURNING id
		`;
		const id = row?.id as number;
		await sql`
			INSERT INTO directory.activities (practitioner_id, site_id, source, source_key,
				practice_kind, is_primary, ameli_phone)
			VALUES (${id}, ${siteId}, ${source}, ${key}, ${input.practiceKind ?? "office"}, true,
				${input.ameliPhone ?? null})
		`;
		await choose(id, input.choice);
		ids.set(input.name, id);
		return { id, siteId };
	};

	/** A Cypriot pharmacy's published page whose place gives `phone`, as the duty test builds it. */
	const pharmacy = async (name: string, choice: Choice) => {
		const key = String(++next);
		const [row] = await sql<{ id: number }[]>`
			INSERT INTO directory.practitioners (country, id_scheme, national_id, first_name, last_name,
				first_name_source, last_name_source, profession_code, listing_slug, slug, status, indexable)
			VALUES ('CY', 'CY-PHARMACY', ${key}, '', ${name}, '', ${name}, 'CY_PHARMACY', 'farmakeia',
				${`ph-${key}`}, 'active', true)
			RETURNING id
		`;
		const id = row?.id as number;
		const payload = {
			activities: [{ isPrimary: true, site: { addressLine: "Οδός 1", phone: "+35722000900" } }],
		};
		await sql`
			INSERT INTO directory.practitioner_pages (practitioner_id, country, slug, listing_slug,
				payload, indexable, content_hash)
			VALUES (${id}, 'CY', ${`ph-${key}`}, 'farmakeia', ${sql.json(payload)}, true, ${key})
		`;
		await choose(id, choice);
		ids.set(name, id);
		return id;
	};

	const duty = async (key: string, practitionerId: number, rotaPhone: string | null) => {
		await sql`
			INSERT INTO directory.pharmacy_duty (country, source, source_key, practitioner_id, place_id,
				name, address, phone_public, starts_at, ends_at, kind, fetched_at, run_id)
			VALUES ('CY', 'cy-diimereyonta', ${key}, ${practitionerId}, ${strovolos}, ${`Φαρμακείο ${key}`},
				${rotaPhone ? "Οδός Ρότας 1, Στρόβολος" : null}, ${rotaPhone},
				'2026-12-14T11:30:00Z', '2026-12-14T20:00:00Z', 'night', '2026-12-14T10:00:00Z', ${runId})
		`;
	};

	beforeAll(async () => {
		const database = await isolated.create();
		sql = postgres(database, { max: 1, onnotice: () => {} });
		process.env.DATABASE_URL = database;

		await place("FR", "department", "69", "Rhône", "69");
		const lyonId = await place("FR", "commune", "69123", "Lyon", "69");
		lyon = {
			id: lyonId,
			kind: "commune",
			code: "69123",
			name: "Lyon",
			slug: "fr-69123",
			departmentCode: "69",
		};

		// The listing's practitioners: each owner's choice, the registry's phone or Ameli's.
		await practitioner({ name: "Aucun", choice: "none", phone: "+33400000001", placeId: lyonId });
		await practitioner({ name: "Cache", choice: "hidden", phone: "+33400000002", placeId: lyonId });
		await practitioner({
			name: "Brouillon",
			choice: "hidden-unpublished",
			phone: "+33400000003",
			placeId: lyonId,
		});
		await practitioner({
			name: "Discret",
			choice: "hidden",
			phone: null,
			ameliPhone: "+33400000004",
			placeId: lyonId,
		});
		await practitioner({ name: "Montre", choice: "shown", phone: "+33400000005", placeId: lyonId });

		// A hospital of the registry: its own number stays when a doctor there hides theirs.
		await practitioner({
			name: "Hospitalier",
			choice: "hidden",
			phone: "+33400000020",
			placeId: lyonId,
			practiceKind: "hospital",
			site: { kind: "hospital", finessEt: "690000020", slug: "hopital-exemple-690000020" },
		});
		// The establishments' own pages of FINESS+, whose place holds the page's slug.
		await practitioner({
			name: "Pharmacie Cachee",
			choice: "hidden",
			phone: "+33400000030",
			idScheme: "FR-FINESS",
			nationalId: "690000030",
			listing: "pharmacie",
			placeId: lyonId,
			ameliPhone: "+33400000031",
			source: "finess",
			site: { finessEt: "690000030", slug: "pharmacie-cachee-690000030" },
		});
		await practitioner({
			name: "Pharmacie Ouverte",
			choice: "none",
			phone: "+33400000040",
			idScheme: "FR-FINESS",
			nationalId: "690000040",
			listing: "pharmacie",
			placeId: lyonId,
			source: "finess",
			site: { finessEt: "690000040", slug: "pharmacie-ouverte-690000040" },
		});
		// Its own page's place has no number: Ameli's, hidden by the owner.
		await practitioner({
			name: "Pharmacie Ameli",
			choice: "hidden",
			phone: null,
			idScheme: "FR-FINESS",
			nationalId: "690000050",
			listing: "pharmacie",
			placeId: lyonId,
			ameliPhone: "+33400000051",
			source: "finess",
			site: { finessEt: "690000050", slug: "pharmacie-ameli-690000050" },
		});

		// Pages, search documents and the listing's row.
		await sql`SELECT directory.refresh_practitioner(${[...ids.values()]}::integer[])`;
		await sql`
			INSERT INTO directory.landing_pages (key, country, listing_slug, place_id, practitioner_count,
				payload, indexable, content_hash)
			VALUES (${`medecin-generaliste:${lyonId}`}, 'FR', 'medecin-generaliste', ${lyonId}, 6,
				'{}'::jsonb, true, 'test')
		`;

		// Germany's, Iceland's and Malta's practices from OpenStreetMap, as their exports read them.
		const berlin = await place("DE", "commune", "11000000", "Berlin", "11");
		for (const [name, choice] of [
			["Praxis Offen", "none"],
			["Praxis Verborgen", "hidden"],
		] as const) {
			await practitioner({
				name,
				choice,
				phone: name === "Praxis Offen" ? "+49301000001" : "+49301000002",
				country: "DE",
				idScheme: "DE-OSM",
				nationalId: `n${next + 1}`,
				listing: "allgemeinmedizin",
				placeId: berlin,
				source: "de-osm",
			});
		}
		const reykjavik = await place("IS", "commune", "0000", "Reykjavík", "1");
		const valletta = await place("MT", "commune", "VLT", "Valletta", "MT");
		for (const [country, scheme, placeId] of [
			["IS", "IS-OSM", reykjavik],
			["MT", "MT-OSM", valletta],
		] as const) {
			for (const [suffix, choice] of [
				["Open", "none"],
				["Hidden", "hidden"],
			] as const) {
				const { id } = await practitioner({
					name: `${country} ${suffix}`,
					choice,
					phone: `+${country === "IS" ? "354" : "356"}5000${suffix === "Open" ? "001" : "002"}`,
					country,
					idScheme: scheme,
					nationalId: `n${next + 1}`,
					listing: "test",
					placeId,
					source: scheme.toLowerCase(),
				});
				await sql`UPDATE directory.practitioners SET indexable = true WHERE id = ${id}`;
			}
		}

		// Cyprus's pharmacies on duty: the rota gives no number for the first three, the page's.
		const [run] = await sql<{ id: number }[]>`
			INSERT INTO directory.etl_runs (source, status, scope)
			VALUES ('cy-diimereyonta', 'success', '{}'::jsonb)
			RETURNING id
		`;
		runId = run?.id as number;
		nicosia = await place("CY", "department", "1", "Επαρχία Λευκωσίας", "1");
		strovolos = await place("CY", "commune", "1012", "Στρόβολος", "1");
		await duty("A", await pharmacy("Φαρμακείο Ανοιχτό", "none"), null);
		await duty("B", await pharmacy("Φαρμακείο Κρυφό", "hidden"), null);
		await duty("C", await pharmacy("Φαρμακείο Πρόχειρο", "hidden-unpublished"), null);
		// The rota's own number is its publisher's: shown whatever the page's owner chose.
		await duty("D", await pharmacy("Φαρμακείο Ρότας", "hidden"), "+35722000777");
	}, 120_000);

	afterAll(async () => {
		await sql?.end();
		const { getDb } = await import("~/server/db");
		await getDb().$client.end();
		await isolated.drop();
	}, 60_000);

	const EXPECTED: Record<string, string | null> = {
		Aucun: "+33400000001",
		Cache: null,
		Brouillon: "+33400000003",
		Discret: null,
		Montre: "+33400000005",
		Hospitalier: null,
	};

	it("lists no phone of a page whose owner hid it", async () => {
		const { getLandingPage } = await import("./landing");
		const page = await getLandingPage({
			country: "FR",
			listingSlug: "medecin-generaliste",
			place: lyon,
			isCity: false,
			page: 1,
		});
		const phones = Object.fromEntries((page?.rows ?? []).map((row) => [row.lastName, row.phone]));
		expect(phones).toEqual(EXPECTED);
	});

	it("gives no phone of a page whose owner hid it among the search's results", async () => {
		const { searchPractitioners } = await import("./search");
		for (const placeId of [undefined, lyon.id]) {
			const { results } = await searchPractitioners({
				country: "FR",
				listingSlug: "medecin-generaliste",
				placeId,
				page: 1,
			});
			const phones = Object.fromEntries(results.map((row) => [row.lastName, row.phone]));
			expect(phones).toEqual(EXPECTED);
			const hidden = results.find((row) => row.lastName === "Cache");
			expect(hidden?.phoneKind ?? null).toBeNull();
		}
	});

	it("keeps an establishment's own number, and drops its own page's when its owner hid it", async () => {
		const { findEstablishments } = await import("./search");
		const phoneOf = async (query: string) => {
			const [row] = await findEstablishments({ query, country: "FR", limit: 5 });
			return row?.phone ?? null;
		};
		expect(await phoneOf("Site Hospitalier")).toBe("+33400000020");
		expect(await phoneOf("Site Pharmacie Ouverte")).toBe("+33400000040");
		expect(await phoneOf("Site Pharmacie Cachee")).toBeNull();
		expect(await phoneOf("Site Pharmacie Ameli")).toBeNull();
	});

	it("prints an establishment page's phone only where its own page's owner shows it", async () => {
		const { getEstablishment } = await import("./establishment");
		const phoneOf = async (slug: string, finess: string) => {
			const found = await getEstablishment(slug, finess);
			if (found.kind !== "found") throw new Error(`${slug}: ${found.kind}`);
			return { phone: found.page.phone, source: found.page.phoneSource, page: found.page };
		};
		// A hospital of the registry keeps its number, and still lists the doctor who hid theirs.
		const hospital = await phoneOf("hopital-exemple-690000020", "690000020");
		expect(hospital.phone).toBe("+33400000020");
		expect(hospital.page.practitioners.map((item) => item.lastName)).toEqual(["Hospitalier"]);
		expect(await phoneOf("pharmacie-ouverte-690000040", "690000040")).toMatchObject({
			phone: "+33400000040",
			source: "registry",
		});
		expect(await phoneOf("pharmacie-cachee-690000030", "690000030")).toMatchObject({
			phone: null,
			source: null,
		});
		expect(await phoneOf("pharmacie-ameli-690000050", "690000050")).toMatchObject({
			phone: null,
			source: null,
		});
	});

	it("falls back on a pharmacy page's phone on duty only where its owner shows it", async () => {
		const { readDutyEntries } = await import("./duty");
		const { entries } = await readDutyEntries(
			sql,
			"CY",
			{ kind: "market" },
			{ from: Date.parse("2026-12-13T00:00:00Z"), to: Date.parse("2026-12-16T00:00:00Z") },
		);
		expect(entries.map((entry) => [entry.sourceKey, entry.phone])).toEqual([
			["A", "+35722000900"],
			["B", null],
			["C", "+35722000900"],
			["D", "+35722000777"],
		]);
	});

	it("exports no phone of a page whose owner hid it", async () => {
		const { streamDeOsmExport } = await import("./osm-export");
		const de = await new Response(streamDeOsmExport()).text();
		expect(de).toContain("+49301000001");
		expect(de).not.toContain("+49301000002");
		expect(de.split("\r\n").filter(Boolean)).toHaveLength(3);

		for (const [country, open, hidden] of [
			["is", "+3545000001", "+3545000002"],
			["mt", "+3565000001", "+3565000002"],
		] as const) {
			const route =
				country === "is"
					? await import("~/app/exports/is-openstreetmap.csv/route")
					: await import("~/app/exports/mt-openstreetmap.csv/route");
			const csv = await (await route.GET()).text();
			expect(csv, country).toContain(open);
			expect(csv, country).not.toContain(hidden);
			expect(csv.split("\r\n").filter(Boolean), country).toHaveLength(3);
		}
	});

	it("expires the pages of pharmacies on duty that print a page's phone when it is refreshed", async () => {
		const { dutyTagsOf, refreshPractitioners } = await import("../refresh");
		const hidden = ids.get("Φαρμακείο Κρυφό") as number;
		expect(await dutyTagsOf(sql, [hidden])).toEqual(
			["duty:cy", `duty:cy:${nicosia}`, `duty:cy:${strovolos}`].sort(),
		);
		expect(await dutyTagsOf(sql, [ids.get("Cache") as number])).toEqual([]);

		const expired: string[] = [];
		await refreshPractitioners(sql, [hidden], (tag) => expired.push(tag));
		expect(expired).toEqual(
			expect.arrayContaining([
				`practitioner:${hidden}`,
				"duty:cy",
				`duty:cy:${nicosia}`,
				`duty:cy:${strovolos}`,
			]),
		);
	});
});
