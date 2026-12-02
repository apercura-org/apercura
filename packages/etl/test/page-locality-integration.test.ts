/**
 * The read model of a page after every migration: `directory.practitioner_page_rows` (last
 * replaced by 0049) carries a site's own town as `locality` for Slovenia (the post office, 0033),
 * Croatia (the settlement, 0041), the Netherlands (the woonplaats, 0042), Norway, Sweden and
 * Finland (the post town, 0049), Denmark (the postal district, 0050), Iceland (the post town, 0051),
 * and for no other market, whose payloads stay byte for byte as they were;
 * `directory.address_town` gives the listings and the search results the same town.
 *
 * Opt-in: it only runs when ETL_TEST_DATABASE_URL is set (CI sets it to a throwaway database with
 * the migrations applied). Its rows are its own and are deleted afterwards.
 */
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const url = process.env.ETL_TEST_DATABASE_URL;

/** One page per market, its site named after a town that is not its place's. */
const CASES = [
	{ country: "SI", scheme: "SI-ZZZS", id: "99990001", profession: "SI_GP", town: "Škofja vas" },
	{ country: "HR", scheme: "HR-HZZO", id: "9999002", profession: "HR_GP", town: "Veliki Zdenci" },
	{
		country: "NL",
		scheme: "NL-KVK",
		id: "999999990003",
		profession: "NL_PHARMACY",
		town: "Hellevoetsluis",
	},
	{ country: "NO", scheme: "NO-ORGNR", id: "999999905", profession: "NO_DENTAL", town: "Jessheim" },
	{
		country: "SE",
		scheme: "SE-GLN",
		id: "7359999999906",
		profession: "SE_PHARMACY",
		town: "Visby",
	},
	{
		country: "FI",
		scheme: "FI-PTV",
		id: "fi-locality-test-7",
		profession: "FI_HEALTH_CENTRE",
		town: "Ivalo",
	},
	{
		country: "DK",
		scheme: "DK-LMST",
		id: "9998f1",
		profession: "DK_PHARMACY_BRANCH",
		town: "Hellerup",
	},
	{
		country: "IS",
		scheme: "IS-UTIBU",
		id: "fffffffff1",
		profession: "IS_PHARMACY_BRANCH",
		town: "Húsavík",
	},
	{ country: "FR", scheme: "RPPS", id: "19999999904", profession: "10", town: "Ailleurs" },
] as const;

describe.skipIf(!url)("the page read model after every migration", () => {
	const sql = postgres(url ?? "", { max: 1, onnotice: () => {} });
	const ids: number[] = [];
	const sources = CASES.map((item) => `test-locality-${item.country.toLowerCase()}`);

	beforeAll(async () => {
		for (const item of CASES) {
			const source = `test-locality-${item.country.toLowerCase()}`;
			const [practitioner] = await sql<{ id: number }[]>`
				INSERT INTO directory.practitioners (country, id_scheme, national_id, first_name,
					last_name, first_name_source, last_name_source, profession_code, slug, status)
				VALUES (${item.country}, ${item.scheme}, ${item.id}, '', 'Locality Test', '',
					'Locality Test', ${item.profession}, ${`locality-test-${item.id}`}, 'active')
				RETURNING id
			`;
			const [site] = await sql<{ id: number }[]>`
				INSERT INTO directory.sites (source, source_key, kind, address_line, postcode,
					commune_label, country_code)
				VALUES (${source}, ${item.id}, 'office', 'Teststraat 1', '1000', ${item.town},
					${item.country})
				RETURNING id
			`;
			await sql`
				INSERT INTO directory.activities (practitioner_id, site_id, source, source_key, practice_kind)
				VALUES (${practitioner?.id ?? 0}, ${site?.id ?? 0}, ${source}, ${item.id}, 'office')
			`;
			ids.push(practitioner?.id ?? 0);
		}
	});

	afterAll(async () => {
		await sql`DELETE FROM directory.activities WHERE source = ANY (${sources}::text[])`;
		await sql`DELETE FROM directory.sites WHERE source = ANY (${sources}::text[])`;
		await sql`DELETE FROM directory.practitioners WHERE id = ANY (${ids}::integer[])`;
		await sql.end();
	});

	it("carries the town of Slovenia's, Croatia's, the Netherlands', Norway's, Sweden's, Finland's, Denmark's and Iceland's sites, and no other's", async () => {
		const rows = await sql<{ country: string; site: Record<string, unknown> | null }[]>`
			SELECT country, payload -> 'activities' -> 0 -> 'site' AS site
			FROM directory.practitioner_page_rows(${ids}::integer[])
		`;
		const byCountry = Object.fromEntries(rows.map((row) => [row.country, row.site]));
		expect(byCountry.SI?.locality).toBe("Škofja vas");
		expect(byCountry.HR?.locality).toBe("Veliki Zdenci");
		expect(byCountry.NL?.locality).toBe("Hellevoetsluis");
		expect(byCountry.NO?.locality).toBe("Jessheim");
		expect(byCountry.SE?.locality).toBe("Visby");
		expect(byCountry.FI?.locality).toBe("Ivalo");
		expect(byCountry.DK?.locality).toBe("Hellerup");
		expect(byCountry.IS?.locality).toBe("Húsavík");
		expect(byCountry.FR).toBeTruthy();
		expect(byCountry.FR && "locality" in byCountry.FR).toBe(false);
	});

	it("gives the listings the town the page prints: the site's own, else its place's", async () => {
		const rows = await sql<{ country: string; town: string | null }[]>`
			SELECT c AS country, directory.address_town(c, 'Jessheim', 'Ullensaker') AS town
			FROM unnest(ARRAY['SI', 'HR', 'NL', 'NO', 'SE', 'FR', 'AT', 'FI', 'BE', 'DK', 'IS']) AS c
		`;
		expect(Object.fromEntries(rows.map((row) => [row.country, row.town]))).toEqual({
			SI: "Jessheim",
			HR: "Jessheim",
			NL: "Jessheim",
			NO: "Jessheim",
			SE: "Jessheim",
			FR: "Ullensaker",
			AT: "Ullensaker",
			FI: "Jessheim",
			BE: "Ullensaker",
			DK: "Jessheim",
			IS: "Jessheim",
		});
		const [fallback] = await sql<{ empty: string; none: string }[]>`
			SELECT directory.address_town('NO', '', 'Ullensaker') AS empty,
				directory.address_town('SE', NULL, 'Gotland') AS none
		`;
		expect(fallback).toEqual({ empty: "Ullensaker", none: "Gotland" });
	});
});
