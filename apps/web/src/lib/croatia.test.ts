import { describe, expect, it } from "vitest";
import { getPathname } from "~/i18n/navigation";
import { localePath } from "~/i18n/paths";
import { inEveryLanguage, sitemapCountryOf } from "~/server/queries/sitemap-sql";
import { croatianPageMove, institutionRoute, isInstitutionSlug } from "./institution-path";
import {
	listingLabel,
	resolveListing,
	suggestListings,
	translateSearchTerm,
} from "./listing-index";
import {
	croatianAttribution,
	croatianDate,
	croatianSourcesOf,
	HZZO_CHANGES,
	openDataSourcesOf,
	professionSlugOf,
} from "./market";
import { isDepartmentSlug } from "./places";
import {
	displayId,
	marketSegmentOf,
	parseAnyPractitionerKey,
	parsePractitionerKey,
} from "./practitioner-key";
import { marketRef, parsePractitionerRef, practitionerRefOf } from "./practitioner-ref";
import { addressLines, cardTownLine } from "./practitioner-view";
import { MARKET_STATIC_PATHS, marketPagePath } from "./sitemap-xml";
import { medicalSpecialtiesOf, practitionerNodes } from "./structured-data";

/*
 * What the Croatian pages (`/hr`, #245) read: a doctor's key and reference, an address written
 * with its settlement, HZZO's credit with the date of its list and its address, the search's
 * words, the sitemaps.
 */

const HZZO_PAGE =
	"https://hzzo.hr/zdravstvena-zastita/zdravstvena-zastita-pokrivena-obveznim-zdravstvenim-osiguranjem/ugovoreni";

describe("a Croatian doctor's key", () => {
	it("is HZZO's doctor code after `hr`, leading zeros kept, read in Croatia only", () => {
		const key = {
			country: "HR",
			idScheme: "HR-HZZO",
			nationalId: "0185671",
			namePart: "milan-buric",
		};
		expect(parsePractitionerKey("hr-HR", "milan-buric-hr0185671")).toEqual(key);
		expect(parsePractitionerKey("hr-HR", "milan-buric-0185671")).toBeNull();
		expect(parsePractitionerKey("hr-HR", "milan-buric-hr185671")).toBeNull();
		expect(parsePractitionerKey("hr-HR", "miran-kolar-si7774")).toBeNull();
		expect(parsePractitionerKey("sl-SI", "milan-buric-hr0185671")).toBeNull();
		expect(parsePractitionerKey("de-AT", "milan-buric-hr0185671")).toBeNull();
		expect(parseAnyPractitionerKey("milan-buric-hr0185671")).toEqual(key);
		expect(marketSegmentOf("HR", "milan-buric-hr0185671")).toBe("milan-buric-hr0185671");
		expect(displayId({ idScheme: "HR-HZZO", nationalId: "0185671" })).toBe("0185671");
	});

	it("reads as a reference alone, or at the end of a page address, never as another market's", () => {
		const ref = { country: "HR", idScheme: "HR-HZZO", nationalId: "0185671" };
		expect(parsePractitionerRef("hr0185671")).toEqual(ref);
		expect(parsePractitionerRef(" HR0185671 ")).toEqual(ref);
		expect(parsePractitionerRef("https://apercura.org/hr/lijecnik/milan-buric-hr0185671")).toEqual(
			ref,
		);
		expect(practitionerRefOf(ref)).toBe("hr0185671");
		expect(marketRef("hr0185671", "HR")).toBe("hr0185671");
		expect(parsePractitionerRef("si7774")?.country).toBe("SI");
		expect(parsePractitionerRef("w7983")?.country).toBe("AT");
	});
});

describe("a Croatian institution's key", () => {
	it("is its code in its list after `hr` and the list's letter, never read as a doctor's", () => {
		const key = {
			country: "HR",
			idScheme: "HR-HZZO-SKZZ",
			nationalId: "555100001",
			namePart: "poliklinika-primjer",
		};
		expect(parsePractitionerKey("hr-HR", "poliklinika-primjer-hrs555100001")).toEqual(key);
		expect(parseAnyPractitionerKey("poliklinika-primjer-hrs555100001")).toEqual(key);
		expect(parsePractitionerKey("hr-HR", "z-nj-uzorak-ana-hrn555200001")?.idScheme).toBe(
			"HR-HZZO-NJEGA",
		);
		expect(parsePractitionerKey("hr-HR", "laboratorij-hrl555300001")?.idScheme).toBe("HR-HZZO-LAB");
		expect(parsePractitionerKey("hr-HR", "fizio-hrf555100006")?.idScheme).toBe("HR-HZZO-FIZIO");
		expect(parsePractitionerKey("hr-HR", "poliklinika-hrs5551000")).toBeNull();
		expect(parsePractitionerKey("nl-NL", "poliklinika-primjer-hrs555100001")).toBeNull();
		expect(displayId({ idScheme: "HR-HZZO-LAB", nationalId: "555300001" })).toBe("555300001");
		// A pharmacy's or hospital's key is derived: the page prints its URL key, not a number.
		expect(parsePractitionerKey("hr-HR", "ljekarna-primjer-hrp3fa9c01b2e")?.idScheme).toBe(
			"HR-HZZO-LJEK",
		);
		expect(parsePractitionerRef("hrb3fa9c01b2e")?.idScheme).toBe("HR-HZZO-BOL");
		expect(displayId({ idScheme: "HR-HZZO-LJEK", nationalId: "3fa9c01b2e" })).toBe("hrp3fa9c01b2e");
		const ref = { country: "HR", idScheme: "HR-HZZO-NJEGA", nationalId: "555200001" };
		expect(parsePractitionerRef("hrn555200001")).toEqual(ref);
		expect(
			parsePractitionerRef("https://apercura.org/hr/lijecnik/z-nj-uzorak-ana-hrn555200001"),
		).toEqual(ref);
		expect(practitionerRefOf(ref)).toBe("hrn555200001");
	});

	it("prints an institution as a clinic or an organisation, never as a person", () => {
		const node = (professionCode: string, listingSlug: string) =>
			practitionerNodes({
				url: "https://apercura.org/hr/ustanova/poliklinika-primjer-hrs555100001",
				professionCode,
				rpps: "555100001",
				idScheme: "HR-HZZO-SKZZ",
				country: "HR",
				name: "Poliklinika Primjer",
				givenName: "",
				familyName: "Poliklinika Primjer",
				honorificPrefix: null,
				occupation: "Poliklinika",
				listingSlug,
				languages: [],
				photoUrl: null,
				website: null,
				places: [],
				bookingUrl: null,
			})[0] as { "@type": string };
		expect(node("HR_POLYCLINIC", "specijalisticka-zastita")["@type"]).toBe("MedicalClinic");
		expect(node("HR_LABORATORY", "laboratoriji")["@type"]).toBe("MedicalClinic");
		expect(node("HR_HOME_NURSING", "zdravstvena-njega-u-kuci")["@type"]).toBe(
			"MedicalOrganization",
		);
		expect(medicalSpecialtiesOf("laboratoriji")).toEqual(["https://schema.org/LaboratoryScience"]);
		expect(professionSlugOf("HR_LABORATORY")).toBe("laboratoriji");
	});

	it("is found by its kind's everyday words", () => {
		expect(resolveListing("poliklinika", "HR")).toBe("specijalisticka-zastita");
		expect(resolveListing("ortodont", "HR")).toBe("specijalisticka-zastita");
		expect(resolveListing("laboratorij", "HR")).toBe("laboratoriji");
		expect(resolveListing("kućna njega", "HR")).toBe("zdravstvena-njega-u-kuci");
		expect(resolveListing("fizioterapeut", "HR")).toBe("fizikalna-terapija-u-kuci");
		expect(translateSearchTerm("infirmier", "FR", "HR")).toEqual({
			kind: "listing",
			slug: "zdravstvena-njega-u-kuci",
		});
		expect(
			openDataSourcesOf("HR", [{ source: "hr-hzzo-lab" }], null, { dates: {} })[0]?.name,
		).toContain("laboratorijske dijagnostike");
	});
});

describe("a Croatian institution's address", () => {
	it("is under /hr/ustanova, a doctor's under /hr/lijecnik, each moving to its own", () => {
		const href = (pathname: string, slug: string) =>
			getPathname({ href: { pathname, params: { slug } } as never, locale: "hr-HR" });
		expect(href("/praticien/[slug]", "poliklinika-primjer-hrs555100001")).toBe(
			"/hr/ustanova/poliklinika-primjer-hrs555100001",
		);
		expect(href("/praticien/[slug]/signaler", "laboratorij-hrl555300001")).toBe(
			"/hr/ustanova/laboratorij-hrl555300001/prijava",
		);
		expect(href("/praticien/[slug]/c-est-moi", "z-nj-uzorak-ana-hrn555200001")).toBe(
			"/hr/ustanova/z-nj-uzorak-ana-hrn555200001/to-sam-ja",
		);
		expect(href("/praticien/[slug]", "ana-primjer-hr5550001")).toBe(
			"/hr/lijecnik/ana-primjer-hr5550001",
		);
		expect(localePath("hr-HR", "/praticien/[slug]/retrait", { slug: "fizio-hrf555100006" })).toBe(
			"/hr/ustanova/fizio-hrf555100006/uklanjanje",
		);
		expect(marketPagePath("hr", "/praticien/poliklinika-primjer-hrs555100001")).toBe(
			"/hr/ustanova/poliklinika-primjer-hrs555100001",
		);
		expect(isInstitutionSlug("ana-primjer-hr5550001")).toBe(false);
		// A request under the institutions' segment is served by the practitioner route.
		expect(institutionRoute("/hr/ustanova/poliklinika-primjer-hrs555100001/prijava")).toBe(
			"/hr/lijecnik/poliklinika-primjer-hrs555100001/prijava",
		);
		expect(institutionRoute("/hr/ustanova/ana-primjer-hr5550001")).toBeNull();
		expect(institutionRoute("/fr/etablissement/hopital-exemple-750000001")).toBeNull();
		// The other segment moves there for good, sub-pages included; nothing else moves.
		expect(croatianPageMove("/hr/lijecnik/poliklinika-primjer-hrs555100001")).toBe(
			"/hr/ustanova/poliklinika-primjer-hrs555100001",
		);
		expect(croatianPageMove("/hr/ustanova/ana-primjer-hr5550001/prijava")).toBe(
			"/hr/lijecnik/ana-primjer-hr5550001/prijava",
		);
		expect(croatianPageMove("/hr/lijecnik/ana-primjer-hr5550001")).toBeNull();
		expect(croatianPageMove("/hr/ustanova/poliklinika-primjer-hrs555100001")).toBeNull();
		expect(croatianPageMove("/hr/ustanova/nepoznato")).toBeNull();
	});
});

describe("a Croatian practice's address", () => {
	const site = {
		addressLine: "Ulica Antuna Mihanovića 8",
		addressComplement: null,
		postcode: null,
		placeName: "Grubišno Polje",
		locality: "Veliki Zdenci",
	};

	it("is written with its settlement, not the town or municipality it is in", () => {
		expect(addressLines(site, "HR")).toEqual(["Ulica Antuna Mihanovića 8", "Veliki Zdenci"]);
		expect(addressLines({ ...site, postcode: "43293" }, "HR")).toEqual([
			"Ulica Antuna Mihanovića 8",
			"43293 Veliki Zdenci",
		]);
		expect(addressLines({ ...site, locality: undefined }, "HR")).toEqual([
			"Ulica Antuna Mihanovića 8",
			"Grubišno Polje",
		]);
		expect(cardTownLine("21000", "Split", "HR")).toBe("21000 Split");
	});

	it("is in a county, whose slug is a department's", () => {
		expect(isDepartmentSlug("splitsko-dalmatinska", "HR")).toBe(true);
		expect(isDepartmentSlug("grad-zagreb", "HR")).toBe(true);
		expect(isDepartmentSlug("17", "HR")).toBe(false);
	});
});

describe("HZZO's credit", () => {
	it("is the sentence of its open licence, with the date of the newest list and its address", () => {
		expect(croatianDate("2026-11-03")).toMatch(/^0?3\. 11\. 2026\.$/);
		expect(croatianAttribution("hr-hzzo-opca", "2026-11-03")).toBe(
			`Sadrži informacije tijela javne vlasti u skladu s Otvorenom dozvolom, ${croatianDate("2026-11-03")}, ${HZZO_PAGE} (${HZZO_CHANGES})`,
		);
		expect(croatianAttribution("hr-hzzo-opca", null)).toBe(
			`Sadrži informacije tijela javne vlasti u skladu s Otvorenom dozvolom, ${HZZO_PAGE} (${HZZO_CHANGES})`,
		);
		const sources = croatianSourcesOf(["hr-hzzo-opca", "hr-hzzo-dent", "hr-hzzo-opca"], {
			"hr-hzzo-opca": "2026-11-03",
			"hr-hzzo-dent": "2026-11-12",
		});
		expect(sources).toHaveLength(2);
		expect(sources[0]?.attribution).toContain(croatianDate("2026-11-12"));
		expect(sources[1]?.attribution).toContain("GeoNames");
		expect(croatianSourcesOf(["owner"])).toEqual([]);
		expect(openDataSourcesOf("HR", [{ source: "hr-hzzo-gin" }], null, { dates: {} })).toHaveLength(
			2,
		);
		expect(professionSlugOf("HR_DENTIST")).toBe("dentalna-medicina");
	});
});

describe("Croatia's search words and pages", () => {
	it("resolve in Croatia only, and carry another market's search over", () => {
		expect(suggestListings("zubar", "hr-HR").map((entry) => entry.slug)).toEqual([
			"dentalna-medicina",
		]);
		expect(resolveListing("pedijatar", "HR")).toBe("pedijatrija");
		expect(resolveListing("Pedijatri", "AT")).toBeNull();
		expect(translateSearchTerm("dentiste", "FR", "HR")).toEqual({
			kind: "listing",
			slug: "dentalna-medicina",
		});
		expect(translateSearchTerm("pharmacie", "FR", "HR")).toEqual({
			kind: "listing",
			slug: "ljekarne",
		});
		expect(listingLabel("ginekologija", "hr-HR")).toBeTruthy();
	});

	it("print doctors as physicians and dentists, with their field", () => {
		expect(medicalSpecialtiesOf("pedijatrija")).toEqual(["https://schema.org/Pediatric"]);
		const node = (professionCode: string) =>
			practitionerNodes({
				url: "https://apercura.org/hr/lijecnik/ana-primjer-hr9990001",
				professionCode,
				rpps: "9990001",
				idScheme: "HR-HZZO",
				country: "HR",
				name: "Ana Primjer",
				givenName: "Ana",
				familyName: "Primjer",
				honorificPrefix: null,
				occupation: "Obiteljska medicina",
				listingSlug: "obiteljska-medicina",
				languages: [],
				photoUrl: null,
				website: null,
				places: [],
				bookingUrl: null,
			})[0] as { "@type": string };
		expect(node("HR_FAMILY_DOCTOR")["@type"]).toBe("IndividualPhysician");
		expect(node("HR_PAEDIATRICIAN")["@type"]).toBe("IndividualPhysician");
		expect(node("HR_GYNAECOLOGIST")["@type"]).toBe("IndividualPhysician");
		expect(node("HR_DENTIST")["@type"]).toBe("Dentist");
	});

	it("have sitemaps of their own under /hr, with Croatian route segments", () => {
		expect(marketPagePath("hr", "/")).toBe("/hr");
		expect(marketPagePath("hr", "/praticien/ana-primjer-hr9990001")).toBe(
			"/hr/lijecnik/ana-primjer-hr9990001",
		);
		expect(marketPagePath("hr", "/annuaire/splitsko-dalmatinska")).toBe(
			"/hr/imenik/splitsko-dalmatinska",
		);
		expect(marketPagePath("hr", "/dentalna-medicina/splitsko-dalmatinska/split")).toBe(
			"/hr/dentalna-medicina/splitsko-dalmatinska/split",
		);
		expect(marketPagePath("hr", "/mentions-legales")).toBe("/hr/impresum");
		expect(MARKET_STATIC_PATHS.hr).toContain("/accessibilite");
		expect(MARKET_STATIC_PATHS.hr).not.toContain("/pro");
		expect(sitemapCountryOf("hr")).toBe("HR");
		const chunk = { market: "hr", kind: "praticiens", chunk: 0, lastmod: "2026-11-30", urls: 3 };
		expect(inEveryLanguage([chunk as never]).map((item) => item.market)).toEqual(["hr"]);
	});
});
