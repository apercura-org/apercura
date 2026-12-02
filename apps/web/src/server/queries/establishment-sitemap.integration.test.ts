/**
 * France's establishments of FINESS+ in the sitemaps (#323), against a real, migrated database
 * of its own (DATABASE_URL_TEST): an establishment's own page is listed among the establishments
 * (`/etablissement/{slug}`), never among the practitioners, once, whether its own place or a
 * registry site holds its slug. Synthetic rows only; skipped when the variable is unset.
 */
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { isolatedDatabase } from "~/test/isolated-database";
import { selectSitemapChunks, selectSitemapEntries } from "./sitemap-sql";

const url = process.env.DATABASE_URL_TEST;

describe.skipIf(!url)("establishment pages in the sitemaps (database)", () => {
	const isolated = isolatedDatabase("establishment_sitemap");
	let sql: ReturnType<typeof postgres>;

	const site = async (source: string, key: string, placeId: number, slug: string | null) => {
		const [row] = await sql<{ id: number }[]>`
			INSERT INTO directory.sites (source, source_key, kind, name, slug, place_id, finess_et)
			VALUES (${source}, ${key}, 'health_center', ${key}, ${slug}, ${placeId}, ${key})
			RETURNING id
		`;
		return row?.id as number;
	};

	/** A page (practitioners, practitioner_pages) with an activity at `siteId`. */
	const page = async (
		scheme: string,
		key: string,
		slug: string,
		listingSlug: string,
		siteId: number,
	) => {
		const [row] = await sql<{ id: number }[]>`
			INSERT INTO directory.practitioners (
				country, id_scheme, national_id, first_name, last_name, first_name_source,
				last_name_source, profession_code, listing_slug, slug, status, indexable
			) VALUES (
				'FR', ${scheme}, ${key}, '', ${key}, '', ${key}, 'X', ${listingSlug}, ${slug}, 'active', true
			)
			RETURNING id
		`;
		const id = row?.id as number;
		await sql`
			INSERT INTO directory.activities (practitioner_id, site_id, source, source_key, practice_kind)
			VALUES (${id}, ${siteId}, 'test', ${key}, 'health_center')
		`;
		await sql`
			INSERT INTO directory.practitioner_pages (practitioner_id, country, slug, listing_slug, payload, indexable, content_hash)
			VALUES (${id}, 'FR', ${slug}, ${listingSlug}, '{}'::jsonb, true, ${slug})
		`;
	};

	beforeAll(async () => {
		const database = await isolated.create();
		sql = postgres(database, { max: 1, onnotice: () => {} });
		const [paris] = await sql<{ id: number }[]>`
			INSERT INTO directory.places (country, kind, code, name, slug, department_code)
			VALUES ('FR', 'arrondissement', '75113', 'Paris 13e Arrondissement', 'paris-13e', '75')
			RETURNING id
		`;
		const placeId = paris?.id as number;
		// A pharmacy alone: its own place holds its slug.
		const pharmacy = await site("finess", "759999101", placeId, "pharmacie-759999101");
		await page("FR-FINESS", "759999101", "pharmacie-759999101", "pharmacie", pharmacy);
		// A hospital whose page existed: the registry's site holds the slug, no practitioner of it
		// has an indexed page; the establishment's own place has none.
		await site("ans", "759999001", placeId, "hopital-759999001");
		const own = await site("finess", "759999001", placeId, null);
		await page("FR-FINESS", "759999001", "hopital-759999001", "hopital", own);
		// A centre where a practitioner works, as before #323.
		const centre = await site("ans", "759999201", placeId, "centre-759999201");
		await page("RPPS", "19999990013", "camille-exemple-19999990013", "medecin-generaliste", centre);
	});

	afterAll(async () => {
		await sql?.end();
		await isolated.drop();
	});

	it("lists each establishment page once, among the establishments", async () => {
		const entries = await selectSitemapEntries(sql, "fr", "etablissements", 0);
		expect(entries.map((entry) => entry.path).sort()).toEqual([
			"/etablissement/centre-759999201",
			"/etablissement/hopital-759999001",
			"/etablissement/pharmacie-759999101",
		]);
		const chunks = await selectSitemapChunks(sql);
		expect(
			chunks.find((chunk) => chunk.market === "fr" && chunk.kind === "etablissements")?.urls,
		).toBe(3);
	});

	it("never lists an establishment among the practitioners", async () => {
		const entries = await selectSitemapEntries(sql, "fr", "praticiens", 0);
		expect(entries.map((entry) => entry.path)).toEqual(["/praticien/camille-exemple-19999990013"]);
		const chunks = await selectSitemapChunks(sql);
		expect(chunks.find((chunk) => chunk.market === "fr" && chunk.kind === "praticiens")?.urls).toBe(
			1,
		);
	});
});
