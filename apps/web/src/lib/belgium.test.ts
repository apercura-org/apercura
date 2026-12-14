import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";
import { messagesFor } from "~/i18n/catalogs";
import { inEveryLanguage, sitemapCountryOf } from "~/server/queries/sitemap-sql";
import { listingLabel, resolveListing, translateSearchTerm } from "./listing-index";
import {
	belgianSourcesOf,
	isMarketListingSlug,
	marketBooks,
	openDataSourcesOf,
	professionSlugOf,
	showsBillingFacts,
} from "./market";
import { isDepartmentSlug, placeHint, placeInText, placeLabel, placeName } from "./places";
import {
	displayId,
	marketAdapter,
	marketSegmentOf,
	parseAnyPractitionerKey,
	parsePractitionerKey,
} from "./practitioner-key";
import { parsePractitionerRef, practitionerRefOf } from "./practitioner-ref";
import { addressLines, formatPhone } from "./practitioner-view";
import { parseReturnTo } from "./return-to";
import { MARKET_STATIC_PATHS, marketPagePath } from "./sitemap-xml";

/*
 * What the Belgian pages (`/be` in Dutch, `/be-fr` in French, #247) read: a place of care's key
 * and reference, an address and a phone written the Belgian way, each list's credit in the page's
 * language, the search's words in both languages, the sitemaps of both languages.
 */

describe("Belgium's pages", () => {
	it("serve the Belgian listings in both languages, without booking or French insurance facts", () => {
		for (const locale of ["nl-BE", "fr-BE"] as const) {
			expect(isMarketListingSlug(locale, "woonzorgcentra")).toBe(true);
			expect(isMarketListingSlug(locale, "ziekenhuizen")).toBe(true);
			expect(isMarketListingSlug(locale, "thuisverpleging")).toBe(true);
			expect(isMarketListingSlug(locale, "wijkgezondheidscentra")).toBe(true);
			// The Netherlands' singular slugs name the Dutch market only.
			expect(isMarketListingSlug(locale, "ziekenhuis")).toBe(false);
			expect(isMarketListingSlug(locale, "zorglocatie")).toBe(false);
			expect(showsBillingFacts(locale)).toBe(false);
			expect(marketBooks(locale)).toBe(false);
		}
		expect(isMarketListingSlug("nl-NL", "ziekenhuizen")).toBe(false);
		expect(professionSlugOf("BE_CARE_HOME")).toBe("woonzorgcentra");
		expect(professionSlugOf("BE_COMMUNITY_HEALTH_CENTRE")).toBe("wijkgezondheidscentra");
		expect(marketAdapter("fr-BE").code).toBe("BE");
	});

	it("check province slugs and label places by name, Brussels' in both languages", () => {
		expect(isDepartmentSlug("oost-vlaanderen", "BE")).toBe(true);
		expect(isDepartmentSlug("40000", "BE")).toBe(false);
		expect(
			placeLabel(
				{ kind: "commune", code: "21004", name: "Bruxelles / Brussel", departmentCode: "04000" },
				"BE",
			),
		).toBe("Bruxelles / Brussel");
	});

	it("name provinces, the Brussels-Capital Region and Brussels' municipalities in the page's language (#280)", () => {
		const liege = {
			kind: "department" as const,
			code: "60000",
			name: "Liège",
			departmentCode: "60000",
		};
		const eastFlanders = { ...liege, code: "40000", name: "Oost-Vlaanderen" };
		const ixelles = {
			kind: "commune" as const,
			code: "21009",
			name: "Ixelles / Elsene",
			departmentCode: "04000",
		};
		expect(placeLabel(liege, "BE", "nl-BE")).toBe("Luik");
		expect(placeLabel(eastFlanders, "BE", "fr-BE")).toBe("Flandre orientale");
		expect(placeName(ixelles, "nl-BE")).toBe("Elsene");
		expect(placeName(ixelles, "fr-BE")).toBe("Ixelles");
		expect(placeHint({ departmentCode: "60000", departmentName: "Liège" }, "BE", "nl-BE")).toBe(
			"Luik",
		);
	});

	it("say a province's listing is the province's, not its chief town's (#280)", () => {
		const say = (locale: "fr-BE" | "nl-BE") => {
			const t = createTranslator({ locale, messages: messagesFor(locale), namespace: "Listing" });
			return (place: { kind: "department" | "commune"; code: string; name: string }) =>
				t("title", {
					listing: "X",
					...placeInText({ ...place, departmentCode: null }, locale, t),
				});
		};
		const titleFr = say("fr-BE");
		expect(titleFr({ kind: "department", code: "60000", name: "Liège" })).toBe(
			"X dans la province de Liège",
		);
		expect(titleFr({ kind: "commune", code: "62063", name: "Liège" })).toBe("X à Liège");
		// A commune named with its article contracts it ("au Rœulx", "à La Louvière").
		expect(titleFr({ kind: "commune", code: "55035", name: "Le Rœulx" })).toBe("X au Rœulx");
		expect(titleFr({ kind: "commune", code: "55086", name: "La Louvière" })).toBe(
			"X à La Louvière",
		);
		expect(titleFr({ kind: "department", code: "10000", name: "Antwerpen" })).toBe(
			"X dans la province d’Anvers",
		);
		expect(titleFr({ kind: "department", code: "20002", name: "Brabant wallon" })).toBe(
			"X dans la province du Brabant wallon",
		);
		expect(titleFr({ kind: "department", code: "50000", name: "Hainaut" })).toBe(
			"X dans la province de Hainaut",
		);
		expect(titleFr({ kind: "department", code: "04000", name: "Bruxelles-Capitale" })).toBe(
			"X dans la Région de Bruxelles-Capitale",
		);
		const titleNl = say("nl-BE");
		expect(titleNl({ kind: "department", code: "60000", name: "Liège" })).toBe(
			"X in de provincie Luik",
		);
		// The city too, by Statbel's Dutch name of it (#358).
		expect(titleNl({ kind: "commune", code: "62063", name: "Liège" })).toBe("X in Luik");
		expect(titleFr({ kind: "commune", code: "44021", name: "Gent" })).toBe("X à Gand");
		expect(titleNl({ kind: "department", code: "04000", name: "Brussel-Hoofdstad" })).toBe(
			"X in het Brussels Hoofdstedelijk Gewest",
		);
	});

	it("write Belgian addresses street, then postcode and municipality, and Belgian phones", () => {
		expect(
			addressLines(
				{
					addressLine: "Groenebriel 1",
					addressComplement: null,
					postcode: "9000",
					placeName: "Gent",
				},
				"BE",
			),
		).toEqual(["Groenebriel 1", "9000 Gent"]);
		expect(formatPhone("+3271655437")).toBe("071 65 54 37");
		expect(formatPhone("+3221234567")).toBe("02 123 45 67");
	});

	it("credit each list in the page's language, and GeoNames' places", () => {
		const flemish = openDataSourcesOf("BE", [{ source: "be-vazg-zorg", site: null }], null, {
			language: "nl",
		});
		expect(flemish.map((source) => source.attribution)).toEqual([
			"Bron: VAZG",
			"GeoNames, geonames.org (CC BY 4.0)",
		]);
		const walloonInFrench = belgianSourcesOf(["be-aviq-aines"], "fr");
		expect(walloonInFrench[0]?.attribution).toContain("modifié par Apercura");
		const walloonInDutch = belgianSourcesOf(["be-aviq-aines"], "nl");
		expect(walloonInDutch[0]?.attribution).toContain("bewerkt door Apercura");
		// The Flemish credit is the publisher's, word for word, in every language.
		expect(belgianSourcesOf(["be-vazg-zorg"], "fr")[0]?.attribution).toBe("Bron: VAZG");
		// INAMI's list, named in the page's language; on a place a centre is, next to its own list.
		expect(belgianSourcesOf(["be-inami-mm"], "fr")[0]?.attribution).toBe(
			"Source : INAMI, liste des maisons médicales (paiement forfaitaire)",
		);
		expect(belgianSourcesOf(["be-inami-mm"], "nl")[0]?.attribution).toBe(
			"Bron: RIZIV, lijst van de medische huizen (forfaitaire betaling)",
		);
		const credited = openDataSourcesOf(
			"BE",
			[
				{ source: "be-vazg-zorg", site: null },
				{ source: "be-inami-mm", site: null },
			],
			null,
			{ language: "nl" },
		);
		expect(credited.map((source) => source.attribution)).toEqual([
			"Bron: VAZG",
			"Bron: RIZIV, lijst van de medische huizen (forfaitaire betaling)",
			"GeoNames, geonames.org (CC BY 4.0)",
		]);
		expect(openDataSourcesOf("BE", [])).toEqual([]);
	});
});

describe("a Belgian place of care's key", () => {
	const flemish = { country: "BE", idScheme: "BE-VAZG", nationalId: "99910" };
	const campus = { country: "BE", idScheme: "BE-VAZG", nationalId: "99901s0c3a30" };
	const walloon = { country: "BE", idScheme: "BE-AVIQ", nationalId: "162063901" };
	const centre = { country: "BE", idScheme: "BE-RIZIV", nationalId: "89900101" };

	it("reads a Flemish site's or a Walloon care home's segment, in Belgium only", () => {
		for (const locale of ["nl-BE", "fr-BE"] as const) {
			expect(parsePractitionerKey(locale, "wzc-voorbeeldhof-v99910")).toEqual({
				...flemish,
				namePart: "wzc-voorbeeldhof",
			});
			expect(parsePractitionerKey(locale, "az-voorbeeld-campus-proefveld-v99901s0c3a30")).toEqual({
				...campus,
				namePart: "az-voorbeeld-campus-proefveld",
			});
			expect(parsePractitionerKey(locale, "residence-exemple-w162063901")).toEqual({
				...walloon,
				namePart: "residence-exemple",
			});
			expect(parsePractitionerKey(locale, "maison-medicale-exemple-du-midi-r89900101")).toEqual({
				...centre,
				namePart: "maison-medicale-exemple-du-midi",
			});
			// Another market's key never reaches Belgium's pages.
			expect(parsePractitionerKey(locale, "voorbeeldapotheek-a990000000001")).toBeNull();
			expect(parsePractitionerKey(locale, "camille-exemple-19999990013")).toBeNull();
		}
		expect(parsePractitionerKey("nl-NL", "wzc-voorbeeldhof-v99910")).toBeNull();
	});

	it("marks a Belgian segment outside a locale, and prints the page key", () => {
		expect(marketSegmentOf("BE", "wzc-voorbeeldhof-v99910")).toBe("be.wzc-voorbeeldhof-v99910");
		expect(parseAnyPractitionerKey("be.wzc-voorbeeldhof-v99910")).toMatchObject(flemish);
		expect(displayId(campus)).toBe("v99901s0c3a30");
		expect(displayId(walloon)).toBe("w162063901");
	});

	it("reads the `be:` reference, a Belgian page address, and the numbers the lists print", () => {
		expect(parsePractitionerRef("be:v99910")).toEqual(flemish);
		expect(parsePractitionerRef(" BE: W162063901 ")).toEqual(walloon);
		for (const path of [
			"https://apercura.org/be/zorglocatie/wzc-voorbeeldhof-v99910",
			"/be-fr/etablissement/wzc-voorbeeldhof-v99910/",
		]) {
			expect(parsePractitionerRef(path), path).toEqual(flemish);
		}
		// The numbers the pages print, typed on a Belgian page.
		expect(parsePractitionerRef("VAZG99910", "BE")).toEqual(flemish);
		expect(parsePractitionerRef("WVG_VAZG99910", "BE")).toEqual(flemish);
		expect(parsePractitionerRef("162063901", "BE")).toEqual(walloon);
		expect(parsePractitionerRef("MR/162063901", "BE")).toEqual(walloon);
		expect(parsePractitionerRef("be:r89900101")).toEqual(centre);
		expect(parsePractitionerRef("89900101", "BE")).toEqual(centre);
		expect(parsePractitionerRef("INAMI89900101", "BE")).toEqual(centre);
		expect(parsePractitionerRef("be:12")).toBeNull();
		// Other markets' references still read on a Belgian page.
		expect(parsePractitionerRef("19999990013", "BE")?.country).toBe("FR");
		expect(parsePractitionerRef("nl:a990000000001", "BE")?.country).toBe("NL");
	});

	it("writes the reference back with its market, and accepts it as a claim's return", () => {
		expect(practitionerRefOf(flemish)).toBe("be:v99910");
		expect(practitionerRefOf(campus)).toBe("be:v99901s0c3a30");
		expect(parsePractitionerRef(practitionerRefOf(walloon))).toEqual(walloon);
		for (const ref of ["be:v99910", "be:v99901s0c3a30", "be:w162063901"]) {
			expect(parseReturnTo(`/pro/revendiquer?rpps=${ref}`)).toEqual({
				pathname: "/pro/revendiquer",
				query: { rpps: ref },
			});
		}
		expect(parseReturnTo("/pro/revendiquer?rpps=be:v99910/..")).toBeNull();
		expect(parseReturnTo("/pro/revendiquer?rpps=be:w12")).toBeNull();
	});
});

describe("Belgium's search words", () => {
	it("resolve in Belgium in Dutch, French and English, and carry another market's search over", () => {
		expect(resolveListing("woonzorgcentrum", "BE")).toBe("woonzorgcentra");
		expect(resolveListing("maison de repos", "BE")).toBe("woonzorgcentra");
		expect(resolveListing("CGG", "BE")).toBe("geestelijke-gezondheidszorg");
		expect(resolveListing("maison médicale", "BE")).toBe("wijkgezondheidscentra");
		expect(resolveListing("wijkgezondheidscentrum", "BE")).toBe("wijkgezondheidscentra");
		expect(translateSearchTerm("centro de salud", "ES", "BE")).toEqual({
			kind: "listing",
			slug: "wijkgezondheidscentra",
		});
		expect(listingLabel("wijkgezondheidscentra", "nl-BE")).toBe("Wijkgezondheidscentra");
		expect(listingLabel("wijkgezondheidscentra", "fr-BE")).toBe("Maisons médicales");
		expect(translateSearchTerm("ziekenhuis", "NL", "BE")).toEqual({
			kind: "listing",
			slug: "ziekenhuizen",
		});
		expect(translateSearchTerm("Pflegeheim", "CH", "BE")).toEqual({
			kind: "listing",
			slug: "woonzorgcentra",
		});
		expect(listingLabel("woonzorgcentra", "nl-BE")).toBe("Woonzorgcentra");
		expect(listingLabel("woonzorgcentra", "fr-BE")).toBe("Maisons de repos");
	});
});

describe("Belgium's sitemaps", () => {
	it("list the same pages under /sitemaps/be and /sitemaps/be-fr, each in its language", () => {
		const chunks = inEveryLanguage([
			{ market: "be" as never, kind: "praticiens", chunk: 0, lastmod: "2026-11-30", urls: 3 },
		]);
		expect(chunks.map((chunk) => chunk.market)).toEqual(["be", "be-fr"]);
		expect(sitemapCountryOf("be-fr")).toBe("BE");
		expect(marketPagePath("be", "/praticien/wzc-voorbeeldhof-v99910")).toBe(
			"/be/zorglocatie/wzc-voorbeeldhof-v99910",
		);
		expect(marketPagePath("be-fr", "/praticien/wzc-voorbeeldhof-v99910")).toBe(
			"/be-fr/etablissement/wzc-voorbeeldhof-v99910",
		);
		expect(MARKET_STATIC_PATHS.be).not.toContain("/pro");
		expect(MARKET_STATIC_PATHS["be-fr"]).toContain("/accessibilite");
	});
});
