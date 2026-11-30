/**
 * Switzerland's and Belgium's URLs in each language's slugs (#262), through the app: the proxy
 * moves an old URL (the German slug under `/ch-fr` and `/ch-it`, the Dutch one under `/be-fr`, a
 * canton or province under another language's name) to its new one in one 308 and serves a new
 * URL at the stored slugs; against a real, migrated database of its own (DATABASE_URL_TEST), the
 * search's redirects and the sitemaps write the new URLs, and every listing and hub the read
 * models hold is reached at its new URL and moved from its old one. Synthetic rows only; the
 * database part is skipped when the variable is unset.
 */
import { parseSearchQuery } from "@apercura/core";
import { NextRequest } from "next/server";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getPathname } from "~/i18n/navigation";
import { localizedSlugPath, slugMove, storedSlugPath } from "~/lib/localized-slugs";
import { marketPagePath } from "~/lib/sitemap-xml";
import proxy from "~/proxy";
import { isolatedDatabase } from "~/test/isolated-database";

const request = (path: string) =>
	proxy(new NextRequest(new URL(path, "http://localhost:3100"), { method: "GET" }));

const locationOf = (response: Response) => {
	const location = response.headers.get("location");
	return location ? new URL(location, "http://localhost:3100").pathname : null;
};

describe("the proxy, on Switzerland's and Belgium's listing URLs", () => {
	it.each([
		// The old German slug under /ch-fr and /ch-it.
		["/ch-fr/apotheke", "/ch-fr/pharmacies"],
		["/ch-fr/apotheke/geneve", "/ch-fr/pharmacies/geneve"],
		["/ch-fr/apotheke/canton-de-geneve/geneve", "/ch-fr/pharmacies/canton-de-geneve/geneve"],
		["/ch-it/spital/geneve", "/ch-it/ospedali/ginevra"],
		["/ch-it/pflegeheim/bezirk-zuerich/zuerich", "/ch-it/case-per-anziani/bezirk-zuerich/zuerich"],
		["/ch-fr/annuaire/zuerich", "/ch-fr/annuaire/zurich"],
		// The old Dutch slug under /be-fr.
		["/be-fr/woonzorgcentra", "/be-fr/maisons-de-repos"],
		["/be-fr/woonzorgcentra/liege/liege", "/be-fr/maisons-de-repos/liege/liege"],
		[
			"/be-fr/woonzorgcentra/bruxelles-capitale-brussel-hoofdstad/bruxelles-brussel",
			"/be-fr/maisons-de-repos/bruxelles-capitale/bruxelles",
		],
		// A canton or province under another language's name, on the German and Dutch pages.
		["/ch/apotheke/geneve", "/ch/apotheke/genf"],
		["/be/woonzorgcentra/liege/liege", "/be/woonzorgcentra/luik/liege"],
		["/be/overzicht/hainaut", "/be/overzicht/henegouwen"],
	])("moves %s to %s for good, in one hop", async (from, to) => {
		const response = await request(from);
		expect(response.status).toBe(308);
		expect(locationOf(response)).toBe(to);
		const next = await request(to);
		expect(next.status).toBeLessThan(300);
	});

	it.each([
		// Upper case and the market's former prefix: one hop too, never a chain.
		["/CH-FR/Apotheke/Geneve", "/ch-fr/pharmacies/geneve", 308],
		["/ch-de/spital/geneve", "/ch/spital/genf", 301],
		["/be-nl/woonzorgcentra/liege", "/be/woonzorgcentra/luik", 301],
	])("moves %s to %s in one hop", async (from, to, status) => {
		const response = await request(from);
		expect(response.status).toBe(status);
		expect(locationOf(response)).toBe(to);
	});

	it.each([
		["/ch-fr/pharmacies/geneve", "/fr-CH/apotheke/geneve"],
		["/ch-it/farmacie/ginevra", "/it-CH/apotheke/geneve"],
		["/ch/spital/genf", "/de-CH/spital/geneve"],
		["/be-fr/maisons-de-repos/liege/liege", "/fr-BE/woonzorgcentra/liege/liege"],
		["/be/woonzorgcentra/luik/liege", "/nl-BE/woonzorgcentra/liege/liege"],
		["/be-fr/annuaire/anvers", "/fr-BE/annuaire/antwerpen"],
	])("serves %s at the stored slugs (%s), its address unchanged", async (path, served) => {
		const response = await request(path);
		expect(response.status).toBe(200);
		const rewrite = response.headers.get("x-middleware-rewrite");
		expect(rewrite && new URL(rewrite).pathname).toBe(served);
	});

	it("leaves the other markets' listings alone", async () => {
		for (const path of ["/it/farmacie/lazio", "/nl/apotheek/noord-holland", "/fr/pharmacien"]) {
			const response = await request(path);
			expect(response.status, path).toBeLessThan(300);
		}
		// Italy's word is no Swiss German listing: no redirect, the page answers 404.
		expect((await request("/ch/farmacie")).status).toBeLessThan(300);
		expect(locationOf(await request("/ch/farmacie"))).toBeNull();
	});
});

const url = process.env.DATABASE_URL_TEST;

describe.skipIf(!url)("search redirects and sitemaps in each language's slugs (database)", () => {
	const isolated = isolatedDatabase("localized_slugs");
	let sql: ReturnType<typeof postgres>;
	let redirect: typeof import("./search-redirect");
	let sitemap: typeof import("./queries/sitemap-sql");

	type Kind = "region" | "department" | "commune";
	const place = async (
		country: string,
		kind: Kind,
		code: string,
		name: string,
		slug: string,
		area: { department?: string; region?: string } = {},
	) => {
		const [row] = await sql<{ id: number }[]>`
			INSERT INTO directory.places (country, kind, code, name, slug, department_code, region_code)
			VALUES (${country}, ${kind}, ${code}, ${name}, ${slug},
				${kind === "department" ? code : (area.department ?? null)},
				${area.region ?? (kind === "region" ? code : null)})
			RETURNING id
		`;
		return row?.id as number;
	};
	const listing = async (listingSlug: string, placeId: number | null, country: string) => {
		await sql`
			INSERT INTO directory.landing_pages (key, country, listing_slug, place_id, practitioner_count,
				payload, indexable, content_hash)
			VALUES (${`${listingSlug}:${placeId ?? country.toLowerCase()}`}, ${country}, ${listingSlug},
				${placeId}, 3, '{}'::jsonb, true, 'test')
		`;
	};

	beforeAll(async () => {
		const database = await isolated.create();
		sql = postgres(database, { max: 1, onnotice: () => {} });
		process.env.DATABASE_URL = database;
		redirect = await import("./search-redirect");
		sitemap = await import("./queries/sitemap-sql");

		// Geneva: its canton, its stand-in district, the city.
		const canton = await place("CH", "region", "GE", "Genève", "geneve");
		const district = await place(
			"CH",
			"department",
			"2500",
			"Canton de Genève",
			"canton-de-geneve",
			{
				region: "GE",
			},
		);
		const city = await place("CH", "commune", "6621", "Genève", "geneve", {
			department: "2500",
			region: "GE",
		});
		for (const id of [null, canton, district, city]) await listing("apotheke", id, "CH");
		// Liège: its province and the city; Brussels: its Region and the City of Brussels.
		const province = await place("BE", "department", "60000", "Liège", "liege");
		const liege = await place("BE", "commune", "62063", "Liège", "liege", { department: "60000" });
		const region = await place(
			"BE",
			"department",
			"04000",
			"Bruxelles-Capitale / Brussel-Hoofdstad",
			"bruxelles-capitale-brussel-hoofdstad",
		);
		const brussels = await place(
			"BE",
			"commune",
			"21004",
			"Bruxelles / Brussel",
			"bruxelles-brussel",
			{
				department: "04000",
			},
		);
		for (const id of [null, province, liege, region, brussels]) {
			await listing("woonzorgcentra", id, "BE");
		}
	});

	afterAll(async () => {
		await sql?.end();
		await isolated.drop();
	});

	const target = async (
		quoi: string,
		ou: string,
		locale: Parameters<typeof getPathname>[0]["locale"],
		market: string,
	) => {
		const found = await redirect.searchRedirect(parseSearchQuery({ quoi, ou }, market), 1, locale);
		return found ? getPathname(found) : null;
	};

	it("sends a search to the listing in the language's slugs", async () => {
		expect(await target("pharmacie", "Genève", "fr-CH", "CH")).toBe(
			"/ch-fr/pharmacies/canton-de-geneve/geneve",
		);
		expect(await target("farmacia", "Ginevra", "it-CH", "CH")).toBe(
			"/ch-it/farmacie/canton-de-geneve/geneve",
		);
		expect(await target("Apotheke", "Genève", "de-CH", "CH")).toBe(
			"/ch/apotheke/canton-de-geneve/geneve",
		);
		expect(await target("maison de repos", "Liège", "fr-BE", "BE")).toBe(
			"/be-fr/maisons-de-repos/liege/liege",
		);
		expect(await target("woonzorgcentrum", "Liège", "nl-BE", "BE")).toBe(
			"/be/woonzorgcentra/luik/liege",
		);
		// From France, Geneva's pharmacies in French Switzerland's slugs.
		expect(await target("pharmacie", "Genève", "fr", "FR")).toBe(
			"/ch-fr/pharmacies/canton-de-geneve/geneve",
		);
		// A hub alone, in the language's slug.
		const hub = await redirect.searchRedirect(
			parseSearchQuery({ quoi: "pharmacie" }, "CH"),
			1,
			"fr-CH",
		);
		expect(hub && getPathname(hub)).toBe("/ch-fr/pharmacies");
	});

	it("lists the new URLs only in the sitemaps, each served and none moved", async () => {
		const markets = ["ch", "ch-fr", "ch-it", "be", "be-fr"] as const;
		const urls: string[] = [];
		for (const market of markets) {
			for (const kind of ["listes", "lieux"] as const) {
				const entries = await sitemap.selectSitemapEntries(sql, market, kind, 0);
				urls.push(...entries.map((entry) => marketPagePath(market, entry.path)));
			}
		}
		expect(urls).toEqual(
			expect.arrayContaining([
				"/ch/apotheke",
				"/ch/apotheke/genf",
				"/ch-fr/pharmacies/geneve",
				"/ch-it/farmacie/ginevra",
				"/ch-it/farmacie/canton-de-geneve/geneve",
				"/ch-it/elenco/ginevra",
				"/be/woonzorgcentra/luik/liege",
				"/be/woonzorgcentra/brussel-hoofdstad/brussel",
				"/be-fr/maisons-de-repos/bruxelles-capitale/bruxelles",
				"/be-fr/annuaire/liege/liege",
				"/be/overzicht/luik",
			]),
		);
		for (const path of urls) {
			// Written as it should be, and served at the stored slugs it was written from.
			expect(slugMove(path), path).toBeNull();
			expect(localizedSlugPath(storedSlugPath(path) ?? path)).toBe(path);
		}
		// No old slug is listed: no German listing under /ch-fr or /ch-it, no Dutch one under /be-fr.
		expect(urls.filter((path) => /^\/ch-(fr|it)\/apotheke/.test(path))).toEqual([]);
		expect(urls.filter((path) => /^\/be-fr\/woonzorgcentra/.test(path))).toEqual([]);
		for (const path of urls) {
			const response = await request(path);
			expect(response.status, path).toBe(200);
		}
	});
});
