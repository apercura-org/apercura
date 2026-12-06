/**
 * A city that spans many places, and the places' other names (#221), against a real, migrated
 * database of its own (DATABASE_URL_TEST): "London" is London's region, not the town of OS Open
 * Names in Westminster; a locality, another language's name, an exonym or a Cyrillic name finds
 * the place it belongs to (`directory.place_names`, 0040), in the search page's matching
 * (`matchPlaces`, across markets too) and the suggestions (`suggestPlaces`) alike, a market's own
 * names first; and the lookup is one probe of the names' index. Synthetic rows only; skipped
 * when the variable is unset.
 */
import { parseSearchQuery } from "@apercura/core";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { marketOf } from "~/i18n/locales";
import { isolatedDatabase } from "~/test/isolated-database";

const url = process.env.DATABASE_URL_TEST;

describe.skipIf(!url)(
	"places by their other names, and cities that are a region (database)",
	() => {
		const isolated = isolatedDatabase("place_names");
		let sql: ReturnType<typeof postgres>;
		let search: typeof import("./search");
		let redirect: typeof import("../search-redirect");

		type Kind = "region" | "department" | "commune";
		const place = async (
			country: string,
			kind: Kind,
			code: string,
			name: string,
			area: { department?: string; region?: string } = {},
		) => {
			const slug = name
				.normalize("NFKD")
				.replace(/\p{M}/gu, "")
				.toLowerCase()
				.replace(/[^a-z0-9]+/g, "-");
			const [row] = await sql<{ id: number }[]>`
			INSERT INTO directory.places (country, kind, code, name, slug, department_code, region_code)
			VALUES (${country}, ${kind}, ${code}, ${name}, ${slug},
				${kind === "department" ? code : (area.department ?? null)}, ${area.region ?? (kind === "region" ? code : null)})
			RETURNING id
		`;
			return row?.id as number;
		};
		const otherName = async (
			placeId: number,
			country: string,
			name: string,
			source = "geonames",
		) => {
			await sql`
			INSERT INTO directory.place_names (place_id, country, name, source)
			VALUES (${placeId}, ${country}, ${name}, ${source})
		`;
		};
		const listing = async (
			listingSlug: string,
			placeId: number,
			country: string,
			count: number,
		) => {
			await sql`
			INSERT INTO directory.landing_pages (key, country, listing_slug, place_id, practitioner_count,
				payload, indexable, content_hash)
			VALUES (${`${listingSlug}:${placeId}`}, ${country}, ${listingSlug}, ${placeId}, ${count},
				'{}'::jsonb, true, 'test')
		`;
		};

		let london = 0;
		let westminster = 0;

		beforeAll(async () => {
			const database = await isolated.create();
			sql = postgres(database, { max: 1, onnotice: () => {} });
			process.env.DATABASE_URL = database;
			search = await import("./search");
			redirect = await import("../search-redirect");

			// The UK: London's region, two of its boroughs, and the one town OS Open Names calls
			// London, in Westminster; Birmingham, a town of its own authority.
			london = await place("GB", "region", "E12000007", "London");
			westminster = await place("GB", "department", "E09000033", "Westminster", {
				region: "E12000007",
			});
			const camden = await place("GB", "department", "E09000007", "Camden", {
				region: "E12000007",
			});
			const town = await place("GB", "commune", "osgb4000000074559125", "London", {
				department: "E09000033",
				region: "E12000007",
			});
			await place("GB", "region", "E12000005", "West Midlands");
			await place("GB", "department", "E08000025", "Birmingham", { region: "E12000005" });
			await place("GB", "commune", "osgb4000000074540884", "Birmingham", {
				department: "E08000025",
				region: "E12000005",
			});
			await listing("gp-practices", london, "GB", 4655);
			await listing("gp-practices", town, "GB", 41);
			await listing("gp-practices", camden, "GB", 180);

			// Croatia: Zagreb's county is the whole city; a same-named settlement in one
			// district must not narrow a whole-city search.
			const zagreb = await place("HR", "department", "21", "Grad Zagreb");
			await otherName(zagreb, "HR", "Zagreb", "hr-places");
			await place("HR", "commune", "90001", "Zagreb", { department: "21" });

			// Switzerland: a canton named as its city, Italy: a region alone.
			await place("CH", "region", "ZH", "Zürich");
			await place("CH", "commune", "261", "Zürich", { department: "112", region: "ZH" });
			const lazio = await place("IT", "region", "12", "Lazio");
			await listing("ospedali", lazio, "IT", 120);

			// Ireland: Dublin and its localities; a town of its own name wins over another's locality.
			const dublin = await place("IE", "commune", "02341", "Dublin", { department: "60000" });
			await otherName(dublin, "IE", "Tallaght", "ie-places");
			await otherName(dublin, "IE", "Blanchardstown", "ie-places");
			const cork = await place("IE", "commune", "17364", "Cork", { department: "40000" });
			await otherName(cork, "IE", "Ballincollig", "ie-places");
			await otherName(cork, "IE", "Kinsale", "ie-places");
			await place("IE", "commune", "18000", "Kinsale", { department: "40000" });

			// Sweden, Finland: localities and the other official language.
			const gotland = await place("SE", "commune", "0980", "Gotland", { department: "09" });
			await otherName(gotland, "SE", "Visby");
			const stockholm = await place("SE", "commune", "0180", "Stockholm", { department: "01" });
			await otherName(stockholm, "SE", "Södermalm");
			const helsinki = await place("FI", "commune", "091", "Helsinki", { department: "90" });
			await otherName(helsinki, "FI", "Helsingfors", "fi-places");
			await otherName(helsinki, "FI", "Хельсинки");
			const inari = await place("FI", "commune", "148", "Inari", { department: "21" });
			await otherName(inari, "FI", "Ivalo");
			const vaasa = await place("FI", "commune", "905", "Vaasa", { department: "15" });
			await otherName(vaasa, "FI", "Vasa", "fi-places");

			// Norway (#278): towns that are no municipality, Birkenes, a municipality "Kirkenes"
			// resembles, and a place whose own name starts with a town's.
			const ullensaker = await place("NO", "commune", "3209", "Ullensaker", { department: "32" });
			await otherName(ullensaker, "NO", "Jessheim");
			const sorVaranger = await place("NO", "commune", "5605", "Sør-Varanger", {
				department: "56",
			});
			await otherName(sorVaranger, "NO", "Kirkenes");
			await otherName(sorVaranger, "NO", "Girkonjárga");
			await place("NO", "commune", "4216", "Birkenes", { department: "42" });
			await place("NO", "commune", "3299", "Jessheim Nord", { department: "32" });

			// The Baltic cities in Cyrillic letters, Famagusta in its district.
			const narva = await place("EE", "commune", "0511", "Narva linn", { department: "0511" });
			await otherName(narva, "EE", "Нарва");
			await otherName(narva, "EE", "Narwa");
			const riga = await place("LV", "commune", "0001000", "Rīga", { department: "0001000" });
			await otherName(riga, "LV", "Рига");
			const vilnius = await place("LT", "commune", "31003", "Vilnius", { department: "13" });
			await otherName(vilnius, "LT", "Вильнюс");
			const famagusta = await place("CY", "department", "3", "Επαρχία Αμμοχώστου");
			await otherName(famagusta, "CY", "Famagusta");
			await otherName(famagusta, "CY", "Фамагуста");

			// #347: a Maltese locality's part, an Italian comune's main locality, an Austrian
			// Gemeinde's and a French commune's former communes.
			const zebbugGozo = await place("MT", "commune", "02666", "Żebbuġ (Gozo)", {
				department: "026",
			});
			await otherName(zebbugGozo, "MT", "Marsalforn", "mt-places");
			const lampedusa = await place("IT", "commune", "084020", "Lampedusa e Linosa", {
				department: "084",
			});
			await otherName(lampedusa, "IT", "Lampedusa");
			const polstal = await place("AT", "commune", "62044", "Pölstal", { department: "6" });
			await otherName(polstal, "AT", "Oberzeiring");
			const petitCaux = await place("FR", "commune", "76618", "Petit-Caux", { department: "76" });
			await otherName(petitCaux, "FR", "Berneval-le-Grand", "fr-former-communes");
			await otherName(petitCaux, "FR", "Saint-Martin-en-Campagne", "fr-former-communes");
			await place("FR", "commune", "62118", "Berneville", { department: "62" });

			// Croatia (#347): Zagreb's districts Gornja and Donja Dubrava, a municipality of the name,
			// and villages of the name in seven other towns.
			await place("HR", "commune", "hr-dubrava", "Dubrava", { department: "1" });
			const gornjaDubrava = await place("HR", "commune", "hr-gornja-dubrava", "Gornja Dubrava", {
				department: "21",
			});
			await otherName(gornjaDubrava, "HR", "Zagreb", "hr-places");
			await place("HR", "commune", "hr-donja-dubrava", "Donja Dubrava", { department: "21" });
			for (const [code, name] of [
				["hr-split", "Split"],
				["hr-sibenik", "Šibenik"],
				["hr-vrgorac", "Vrgorac"],
				["hr-omis", "Omiš"],
				["hr-gospic", "Gospić"],
				["hr-cestica", "Cestica"],
				["hr-obrovac", "Obrovac"],
			] as const) {
				const town = await place("HR", "commune", code, name, { department: "17" });
				await otherName(town, "HR", "Dubrava", "hr-places");
			}

			// Enough names in every market for the planner to choose the names' index.
			await sql`
			INSERT INTO directory.place_names (place_id, country, name, source)
			SELECT ${dublin}, c.code,
				'Synthetic ' || translate(md5(c.code || g::text), '0123456789', 'ghijklmnop'), 'test'
			FROM unnest(ARRAY['FR','AT','GB','CZ','ES','IT','DE','CH','EE','PL','NO','IE','FI','LT',
				'SI','CY','LV','SE','MT','HR']) AS c(code)
			CROSS JOIN generate_series(1, 1500) AS g
		`;
			await sql`ANALYZE directory.places`;
			// VACUUM too: it empties the pending list of the trigram index, as autovacuum does
			// in production, and the planner prices that index differently before and after.
			// After ANALYZE alone the plans depended on whether autovacuum had come by yet
			// (issue #271).
			await sql`VACUUM ANALYZE directory.place_names`;
		});

		afterAll(async () => {
			await sql?.end();
			const { getDb } = await import("~/server/db");
			await getDb().$client.end();
			await isolated.drop();
		});

		const matched = async (country: string, typed: string) =>
			(
				await search.matchPlaces({ country, where: parseSearchQuery({ ou: typed }, country).where })
			).map((row) => [row.kind, row.name, row.alias] as const);
		const suggested = async (country: string, typed: string) =>
			(await search.suggestPlaces(typed, 8, country)).map((row) => [row.name, row.alias] as const);

		it("searches all Zagreb districts by the city name, but keeps an explicit district", async () => {
			expect(await matched("HR", "Zagreb")).toEqual([["department", "Grad Zagreb", "Zagreb"]]);
			expect((await suggested("HR", "Zagreb"))[0]?.[0]).toBe("Grad Zagreb");
			const [district] = await search.matchPlaces({ country: "HR", where: "Gornja Dubrava" });
			expect(district?.name).toBe("Gornja Dubrava");
			expect(
				await search.matchPlaces({ country: "HR", where: "Zagreb", placeId: district?.id }),
			).toMatchObject([{ name: "Gornja Dubrava" }]);
		});

		it("reads London as its region, not as Westminster's town of that name", async () => {
			expect(await matched("GB", "London")).toEqual([["region", "London", null]]);
			expect(await suggested("GB", "Londo")).toEqual([["London", null]]);
			expect((await search.suggestPlaces("Londo", 8, "GB"))[0]?.kind).toBe("region");
			// Its page lists all of London and links to its boroughs.
			const target = await redirect.searchRedirect(
				parseSearchQuery({ quoi: "GP practice", ou: "London" }, "GB"),
				1,
				"en-GB",
			);
			expect(target?.href).toEqual({
				pathname: "/[specialite]/[dept]/[[...rest]]",
				params: { specialite: "gp-practices", dept: "london", rest: undefined },
			});
			// A borough's town is still found under its borough.
			expect(await matched("GB", "Westminster")).toEqual([["department", "Westminster", null]]);
			expect(westminster).toBeGreaterThan(0);
		});

		it("keeps a city its own place where it is one, and finds a region named alone", async () => {
			expect(await matched("GB", "Birmingham")).toEqual([["commune", "Birmingham", null]]);
			expect(await matched("CH", "Zürich")).toEqual([["commune", "Zürich", null]]);
			expect(await matched("IT", "Lazio")).toEqual([["region", "Lazio", null]]);
			const target = await redirect.searchRedirect(
				parseSearchQuery({ quoi: "ospedale", ou: "Lazio" }, "IT"),
				1,
				"it-IT",
			);
			expect(target?.href).toMatchObject({ params: { specialite: "ospedali", dept: "lazio" } });
		});

		const OTHER_NAMES: [string, string, string, string][] = [
			["IE", "Tallaght", "Dublin", "Tallaght"],
			["IE", "Blanchardstown", "Dublin", "Blanchardstown"],
			["IE", "Ballincollig", "Cork", "Ballincollig"],
			["SE", "Visby", "Gotland", "Visby"],
			["SE", "Sodermalm", "Stockholm", "Södermalm"],
			["FI", "Ivalo", "Inari", "Ivalo"],
			["FI", "Vasa", "Vaasa", "Vasa"],
			["FI", "Helsingfors", "Helsinki", "Helsingfors"],
			["FI", "Хельсинки", "Helsinki", "Хельсинки"],
			["EE", "Нарва", "Narva linn", "Нарва"],
			["LV", "Рига", "Rīga", "Рига"],
			["LT", "Вильнюс", "Vilnius", "Вильнюс"],
			["CY", "Famagusta", "Επαρχία Αμμοχώστου", "Famagusta"],
			["CY", "Фамагуста", "Επαρχία Αμμοχώστου", "Фамагуста"],
			["MT", "Marsalforn", "Żebbuġ (Gozo)", "Marsalforn"],
			["IT", "Lampedusa", "Lampedusa e Linosa", "Lampedusa"],
			["AT", "Oberzeiring", "Pölstal", "Oberzeiring"],
			["FR", "Berneval-le-Grand", "Petit-Caux", "Berneval-le-Grand"],
		];
		for (const [country, typed, name, alias] of OTHER_NAMES) {
			it(`finds ${name} by “${typed}” (${country}), in the search and its suggestions alike`, async () => {
				expect((await matched(country, typed)).map(([, found, other]) => [found, other])).toEqual([
					[name, alias],
				]);
				expect(await suggested(country, typed)).toEqual([[name, alias]]);
			});
		}

		it("finds a Norwegian town that is no municipality in its municipality (#278)", async () => {
			expect(await matched("NO", "Jessheim")).toEqual([["commune", "Ullensaker", "Jessheim"]]);
			expect(await matched("NO", "Kirkenes")).toEqual([["commune", "Sør-Varanger", "Kirkenes"]]);
			expect(await matched("NO", "Girkonjárga")).toEqual([
				["commune", "Sør-Varanger", "Girkonjárga"],
			]);
		});

		it("suggests a name typed whole before the names it only resembles (#278)", async () => {
			// Kirkenes, a town of Sør-Varanger, before Birkenes, a municipality.
			expect(await suggested("NO", "Kirkenes")).toEqual([
				["Sør-Varanger", "Kirkenes"],
				["Birkenes", null],
			]);
			// Jessheim, Ullensaker's town, before a place whose own name only starts with it.
			const jessheim = await suggested("NO", "Jessheim");
			expect(jessheim[0]).toEqual(["Ullensaker", "Jessheim"]);
			expect(jessheim).toContainEqual(["Jessheim Nord", null]);
			// A place's own name typed whole still comes first.
			expect((await suggested("NO", "Birkenes"))[0]).toEqual(["Birkenes", null]);
		});

		it("suggests a former commune by the start of its name (#347)", async () => {
			const berneval = await suggested("FR", "Berneval");
			expect(berneval[0]).toEqual(["Petit-Caux", "Berneval-le-Grand"]);
			expect(berneval).toContainEqual(["Berneville", null]);
		});

		it("suggests the places whose own name holds the name typed before its other places (#347)", async () => {
			const dubrava = await suggested("HR", "Dubrava");
			expect(dubrava[0]).toEqual(["Dubrava", null]);
			expect(dubrava.slice(1, 3)).toEqual(
				expect.arrayContaining([
					["Gornja Dubrava", null],
					["Donja Dubrava", null],
				]),
			);
			// The villages of that name in other towns follow, as many as the list holds.
			expect(dubrava).toHaveLength(8);
			expect(dubrava.slice(3).every(([, alias]) => alias === "Dubrava")).toBe(true);
		});

		it("suggests another name being typed, in the script typed", async () => {
			expect(await suggested("IE", "Tallag")).toEqual([["Dublin", "Tallaght"]]);
			expect(await suggested("EE", "Нарв")).toEqual([["Narva linn", "Нарва"]]);
			expect(await suggested("EE", "Narw")).toEqual([["Narva linn", "Narwa"]]);
		});

		it("reads a market's own names first", async () => {
			// Kinsale is a town of its own, and also (in this test) another name of Cork.
			expect(await matched("IE", "Kinsale")).toEqual([["commune", "Kinsale", null]]);
			expect((await suggested("IE", "Kinsale"))[0]).toEqual(["Kinsale", null]);
		});

		it("moves a name only another market's place goes by to that market", async () => {
			const found = await search.matchPlacesAcross(["SE", "FI", "EE"], "Helsingfors");
			expect([...found.keys()]).toEqual(["FI"]);
			const target = await redirect.searchRedirect(
				parseSearchQuery({ ou: "Helsingfors" }),
				1,
				"fr",
			);
			expect(target && marketOf(target.locale)).toBe("FI");
			const cyrillic = await redirect.searchRedirect(parseSearchQuery({ ou: "Рига" }), 1, "fr");
			expect(cyrillic && marketOf(cyrillic.locale)).toBe("LV");
		});

		it("looks another name up in one probe of its index", async () => {
			const others = ["AT", "GB", "CZ", "ES", "IT", "DE", "CH", "EE", "PL", "NO", "IE", "FI", "LT"];
			const [plan] = await sql<{ "QUERY PLAN": unknown }[]>`
			EXPLAIN (FORMAT JSON)
			SELECT n.place_id FROM directory.place_names n
			WHERE n.country = ANY (${others}::text[]) AND n.name_key = directory.place_name_key('Нарва')
		`;
			const text = JSON.stringify(plan?.["QUERY PLAN"]);
			// One index of the names, never a read of all of them. Which one depends on the
			// volume: on these 30,000 names the trigram index is cheapest once its pending list is
			// empty. places.integration.test.ts checks that the search's statement probes
			// place_names_key_idx at production's volume.
			expect(text).toMatch(/place_names_key(_trgm)?_idx/);
			expect(text).not.toContain('"Seq Scan"');
			const started = performance.now();
			await search.matchPlacesAcross(others, "Нарва");
			expect(performance.now() - started).toBeLessThan(search.PLACES_ACROSS_TIMEOUT_MS);
		});
	},
);
