/**
 * The search's suggestions and name matching (#209) against a real, migrated database of its
 * own (DATABASE_URL_TEST): establishments by name, practitioners by name with the token-prefix
 * matches first and no fuzzy look-alikes, places by postcode prefix, the hubs of listings.
 * Synthetic rows only; skipped when the variable is unset.
 */
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { isolatedDatabase } from "~/test/isolated-database";
import {
	listingHubsOf,
	suggestEstablishments,
	suggestPlaces,
	suggestPractitioners,
} from "./search";

const url = process.env.DATABASE_URL_TEST;

describe.skipIf(!url)("search suggestions (database)", () => {
	const isolated = isolatedDatabase("search_suggest");
	let sql: ReturnType<typeof postgres>;

	/** A practitioner with a page and a search document, practising at `siteId` when given. */
	const practitioner = async (
		key: string,
		lastName: string,
		firstName: string,
		options: { country?: string; siteId?: number; page?: boolean } = {},
	) => {
		const country = options.country ?? "FR";
		const slug = `${firstName}-${lastName}-${key}`.toLowerCase();
		const [row] = await sql<{ id: number }[]>`
			INSERT INTO directory.practitioners (
				country, id_scheme, national_id, first_name, last_name, first_name_source,
				last_name_source, profession_code, slug, status
			) VALUES (
				${country}, 'TEST', ${key}, ${firstName}, ${lastName}, ${firstName}, ${lastName}, '10',
				${slug}, 'active'
			)
			RETURNING id
		`;
		const id = row?.id as number;
		if (options.siteId) {
			await sql`
				INSERT INTO directory.activities (practitioner_id, site_id, source, source_key, practice_kind)
				VALUES (${id}, ${options.siteId}, 'test', ${key}, 'hospital')
			`;
		}
		if (options.page ?? true) {
			await sql`
				INSERT INTO directory.practitioner_pages (practitioner_id, country, slug, payload, indexable, content_hash)
				VALUES (${id}, ${country}, ${slug}, '{}'::jsonb, true, ${slug})
			`;
		}
		await sql`
			INSERT INTO directory.search_docs (practitioner_id, country, name_norm, listing_slug, payload, indexable, content_hash)
			VALUES (${id}, ${country}, directory.name_norm(${lastName}, ${firstName}), 'medecin-generaliste',
				${sql.json({ slug, firstName, lastName })}, true, ${slug})
		`;
		return id;
	};

	const place = async (
		country: string,
		kind: string,
		code: string,
		name: string,
		postcodes: string[] = [],
	) => {
		const [row] = await sql<{ id: number }[]>`
			INSERT INTO directory.places (country, kind, code, name, slug, department_code, postcodes, population)
			VALUES (${country}, ${kind}, ${code}, ${name}, ${code.toLowerCase()}, '69', ${postcodes}, 1000)
			RETURNING id
		`;
		return row?.id as number;
	};

	const site = async (key: string, name: string, placeId: number, slug: string | null) => {
		const [row] = await sql<{ id: number }[]>`
			INSERT INTO directory.sites (source, source_key, kind, name, slug, place_id)
			VALUES ('test', ${key}, 'hospital', ${name}, ${slug}, ${placeId})
			RETURNING id
		`;
		return row?.id as number;
	};

	beforeAll(async () => {
		const database = await isolated.create();
		sql = postgres(database, { max: 1, onnotice: () => {} });
		// The queries read the app's pool (`getSql`), created on first use from DATABASE_URL.
		process.env.DATABASE_URL = database;

		await place("FR", "department", "69", "Rhône");
		const lyon = await place("FR", "commune", "69123", "Lyon", ["69001", "69002"]);
		await place("FR", "commune", "69100", "Villeurbanne", ["69100"]);
		await place("FR", "commune", "75056", "Paris", ["75001"]);
		const wien = await place("AT", "commune", "90001", "Wien", ["1010"]);

		const hospital = await site(
			"h1",
			"Hôpital Essai de Lyon",
			lyon,
			"hopital-essai-de-lyon-699999001",
		);
		// No practitioner page there: its page is a 404, so it is never suggested.
		const empty = await site("h2", "Hôpital Essai Vide", lyon, "hopital-essai-vide-699999002");
		// No slug: not an establishment with a page.
		await site("h3", "Hôpital Essai Sans Page", lyon, null);
		const elsewhere = await site("h4", "Hôpital Essai Wien", wien, "hopital-essai-wien-0000");

		await practitioner("p1", "Kintz", "Anne", { siteId: hospital });
		await practitioner("p2", "Dupont", "Marie");
		await practitioner("p3", "Martin", "Kinette");
		await practitioner("p4", "Essai", "Hidden", { siteId: empty, page: false });
		await practitioner("p5", "Essai", "Wien", { siteId: elsewhere, country: "AT" });

		await sql`
			INSERT INTO directory.landing_pages (key, listing_slug, place_id, country, practitioner_count, payload, indexable, content_hash)
			VALUES ('chirurgien-dentiste:fr', 'chirurgien-dentiste', NULL, 'FR', 3, '{}'::jsonb, true, 'x')
		`;
	});

	afterAll(async () => {
		await sql?.end();
		const { getDb } = await import("~/server/db");
		await getDb().$client.end();
		await isolated.drop();
	});

	it("suggests a name by the start of its words, and none that merely shares letters", async () => {
		expect((await suggestPractitioners("kin", 6)).map((row) => row.lastName).sort()).toEqual([
			"Kintz",
			"Martin",
		]);
		// "kine" starts no word of "Kintz Anne", and is not near enough to it.
		expect((await suggestPractitioners("kine", 6)).map((row) => row.lastName)).toEqual(["Martin"]);
		expect((await suggestPractitioners("marie dup", 6)).map((row) => row.lastName)).toEqual([
			"Dupont",
		]);
	});

	it("keeps a near spelling, after the names whose words the text starts", async () => {
		expect((await suggestPractitioners("dupond", 6)).map((row) => row.lastName)).toEqual([
			"Dupont",
		]);
	});

	it("suggests the establishments of the market with a page, by name", async () => {
		const found = await suggestEstablishments("hopital essai", 4, "FR");
		expect(found).toEqual([
			{
				slug: "hopital-essai-de-lyon-699999001",
				name: "Hôpital Essai de Lyon",
				kind: "hospital",
				// No establishment of FINESS+ has a page of its own here (#323): no kind of its own.
				listingSlug: null,
				placeName: "Lyon",
			},
		]);
		expect((await suggestEstablishments("hopital essai", 4, "AT")).map((row) => row.slug)).toEqual([
			"hopital-essai-wien-0000",
		]);
		expect(await suggestEstablishments("kintz", 4, "FR")).toEqual([]);
	});

	it("suggests places by the start of a postcode", async () => {
		expect((await suggestPlaces("6900", 8, "FR")).map((row) => row.name)).toEqual(["Lyon"]);
		expect((await suggestPlaces("69", 8, "FR")).map((row) => row.name).sort()).toEqual([
			"Lyon",
			"Villeurbanne",
		]);
		// A number inside a postcode is not its start.
		expect(await suggestPlaces("001", 8, "FR")).toEqual([]);
		expect((await suggestPlaces("lyon", 8, "FR")).map((row) => row.name)).toEqual(["Lyon"]);
	});

	it("tells which listings have a hub in a market", async () => {
		expect(await listingHubsOf(["chirurgien-dentiste", "medecin-generaliste"], "FR")).toEqual(
			new Set(["chirurgien-dentiste"]),
		);
		expect(await listingHubsOf(["chirurgien-dentiste"], "AT")).toEqual(new Set());
		expect(await listingHubsOf([], "FR")).toEqual(new Set());
	});
});
