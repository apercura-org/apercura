/**
 * The town an address prints in the listings and the search results (#278), against a real,
 * migrated database of its own (DATABASE_URL_TEST): where a market's addresses write their own
 * town (`directory.writes_own_town`, 0049: a Norwegian, Swedish or Finnish post town, a Dutch woonplaats),
 * the cards read it as the page does, not the municipality the place is listed in; France keeps
 * its commune. The SQL list and the page's (`OWN_TOWN_MARKETS`) are the same. Synthetic rows
 * only; skipped when the variable is unset.
 */
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { MARKET_COUNTRIES } from "~/i18n/locales";
import { OWN_TOWN_MARKETS } from "~/lib/practitioner-view";
import { isolatedDatabase } from "~/test/isolated-database";
import type { PlaceRef } from "./types";

vi.mock("next/cache", () => ({ cacheLife: () => {}, cacheTag: () => {} }));

const url = process.env.DATABASE_URL_TEST;

/** One listed place of care per market, its own town not its municipality's name. */
const CASES = [
	{
		country: "NO",
		department: ["32", "Akershus"],
		commune: ["3209", "Ullensaker"],
		listing: "tannklinikker",
		name: "Eksempel Tannklinikk Jessheim",
		postcode: "2050",
		town: "Jessheim",
		printed: "Jessheim",
	},
	{
		country: "SE",
		department: ["09", "Gotlands län"],
		commune: ["0980", "Gotland"],
		listing: "apoteken",
		name: "Exempelapoteket Visby",
		postcode: "621 45",
		town: "Visby",
		printed: "Visby",
	},
	{
		country: "FI",
		department: ["19", "Lappi"],
		commune: ["148", "Inari"],
		listing: "terveysasemat",
		name: "Esimerkin terveysasema Ivalo",
		postcode: "99800",
		town: "Ivalo",
		printed: "Ivalo",
	},
	{
		country: "NL",
		department: ["21", "Fryslân"],
		commune: ["1900", "Súdwest-Fryslân"],
		listing: "ziekenhuis",
		name: "Voorbeeld Ziekenhuis Sneek",
		postcode: "8601 ZK",
		town: "Sneek",
		printed: "Sneek",
	},
	{
		country: "FR",
		department: ["75", "Paris"],
		commune: ["75056", "Paris"],
		listing: "medecin-generaliste",
		name: "Exemple",
		postcode: "75010",
		town: "PARIS 10",
		// France's commune label is its commune, the post town anyway: the place's name is printed.
		printed: "Paris",
	},
] as const;

describe.skipIf(!url)("the town of an address in the listings and the search (database)", () => {
	const isolated = isolatedDatabase("own_town");
	let sql: ReturnType<typeof postgres>;
	let landing: typeof import("./landing");
	let search: typeof import("./search");
	const places = new Map<string, PlaceRef>();

	beforeAll(async () => {
		const database = await isolated.create();
		sql = postgres(database, { max: 1, onnotice: () => {} });
		process.env.DATABASE_URL = database;
		landing = await import("./landing");
		search = await import("./search");

		for (const [index, item] of CASES.entries()) {
			const [departmentCode, departmentName] = item.department;
			const [code, name] = item.commune;
			await sql`
				INSERT INTO directory.places (country, kind, code, name, slug, department_code)
				VALUES (${item.country}, 'department', ${departmentCode}, ${departmentName},
					${`d-${index}`}, ${departmentCode})
			`;
			const [place] = await sql<{ id: number }[]>`
				INSERT INTO directory.places (country, kind, code, name, slug, department_code)
				VALUES (${item.country}, 'commune', ${code}, ${name}, ${`c-${index}`}, ${departmentCode})
				RETURNING id
			`;
			const placeId = place?.id as number;
			places.set(item.country, {
				id: placeId,
				kind: "commune",
				code,
				name,
				slug: `c-${index}`,
				departmentCode,
			});
			const [site] = await sql<{ id: number }[]>`
				INSERT INTO directory.sites (source, source_key, kind, address_line, postcode,
					commune_label, country_code, place_id)
				VALUES ('test-own-town', ${item.country}, 'office', 'Eksempelveien 1', ${item.postcode},
					${item.town}, ${item.country}, ${placeId})
				RETURNING id
			`;
			const siteId = site?.id as number;
			const slug = `own-town-${item.country.toLowerCase()}`;
			const [practitioner] = await sql<{ id: number }[]>`
				INSERT INTO directory.practitioners (country, id_scheme, national_id, first_name,
					last_name, first_name_source, last_name_source, profession_code, listing_slug, slug,
					status, indexable)
				VALUES (${item.country}, 'TEST', ${slug}, '', ${item.name}, '', ${item.name}, '10',
					${item.listing}, ${slug}, 'active', true)
				RETURNING id
			`;
			const id = practitioner?.id as number;
			await sql`
				INSERT INTO directory.activities (practitioner_id, site_id, source, source_key, practice_kind)
				VALUES (${id}, ${siteId}, 'test-own-town', ${slug}, 'office')
			`;
			await sql`
				INSERT INTO directory.search_docs (practitioner_id, country, name_norm, listing_slug,
					place_ids, payload, indexable, content_hash)
				VALUES (${id}, ${item.country}, directory.name_norm(${item.name}, ''), ${item.listing},
					${[placeId]}, ${sql.json({ slug, firstName: "", lastName: item.name, site: { id: siteId } })},
					true, ${slug})
			`;
			await sql`
				INSERT INTO directory.landing_pages (key, country, listing_slug, place_id,
					practitioner_count, payload, indexable, content_hash)
				VALUES (${`${item.listing}:${placeId}`}, ${item.country}, ${item.listing}, ${placeId}, 1,
					'{}'::jsonb, true, 'test')
			`;
		}
	});

	afterAll(async () => {
		await sql?.end();
		const { getDb } = await import("~/server/db");
		await getDb().$client.end();
		await isolated.drop();
	});

	it("lists the same markets as the page does", async () => {
		const rows = await sql<{ country: string; own: boolean }[]>`
			SELECT c AS country, directory.writes_own_town(c) AS own
			FROM unnest(${[...MARKET_COUNTRIES]}::text[]) AS c
		`;
		for (const row of rows) expect(row.own, row.country).toBe(OWN_TOWN_MARKETS.has(row.country));
		const [none] = await sql<{ own: boolean; town: string }[]>`
			SELECT directory.writes_own_town(NULL) AS own,
				directory.address_town('NO', '  ', 'Ullensaker') AS town
		`;
		expect(none).toEqual({ own: false, town: "Ullensaker" });
	});

	for (const item of CASES) {
		it(`prints ${item.printed} on ${item.country}'s listing cards and search results`, async () => {
			const place = places.get(item.country) as PlaceRef;
			const page = await landing.getLandingPage({
				country: item.country,
				listingSlug: item.listing,
				place,
				isCity: false,
				page: 1,
			});
			expect(page?.rows.map((row) => [row.lastName, row.postcode, row.placeName])).toEqual([
				[item.name, item.postcode, item.printed],
			]);
			const found = await search.searchPractitioners({
				country: item.country,
				name: item.name,
				page: 1,
			});
			expect(found.results.map((row) => [row.lastName, row.placeName])).toEqual([
				[item.name, item.printed],
			]);
			// In the place searched too.
			const there = await search.searchPractitioners({
				country: item.country,
				placeId: place.id,
				page: 1,
			});
			expect(there.results.map((row) => row.placeName)).toEqual([item.printed]);
		});
	}
});
