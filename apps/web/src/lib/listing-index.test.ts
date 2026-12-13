import { describe, expect, it } from "vitest";
import {
	labelForms,
	listingLabel,
	listingsNamedWithin,
	normalizeText,
	resolveListing,
	resolveSearchTerm,
	suggestListings,
	translateSearchTerm,
} from "./listing-index";

describe("listing index", () => {
	it("normalizes like directory.text_norm()", () => {
		expect(normalizeText("  Médecin-Généraliste ")).toBe("medecin generaliste");
		expect(normalizeText("Sœur")).toBe("soeur");
	});

	it("reads every form of a gendered label, other first", () => {
		expect(
			labelForms("{gender, select, female {Chirurgienne-dentiste} other {Chirurgien-dentiste}}"),
		).toEqual(["Chirurgien-dentiste", "Chirurgienne-dentiste"]);
		expect(labelForms("Cardiologue")).toEqual(["Cardiologue"]);
	});

	it("suggests listings by word prefix, in v1 professions only", () => {
		expect(suggestListings("cardio", "fr").map((entry) => entry.slug)).toContain("cardiologue");
		expect(suggestListings("dentiste", "fr").map((entry) => entry.slug)).toContain(
			"chirurgien-dentiste",
		);
		expect(suggestListings("general pract", "en").map((entry) => entry.slug)).toContain(
			"medecin-generaliste",
		);
		const nurses = suggestListings("infirmi", "fr").map((entry) => entry.slug);
		expect(nurses[0]).toBe("infirmier");
		expect(nurses).toContain("infirmier-puericulteur");
		// The retired psychiatric nurse code is not imported: never suggested.
		expect(nurses).not.toContain("infirmier-psychiatrique");
		expect(suggestListings("nurse", "en").map((entry) => entry.slug)).toContain("infirmier");
		// Physiotherapists are imported since #290; psychologists are mapped but not imported.
		expect(suggestListings("kine", "fr").map((entry) => entry.slug)).toContain(
			"masseur-kinesitherapeute",
		);
		// The psychologists are mapped but not imported: only the mental health centres (#323).
		expect(suggestListings("psycholog", "fr").map((entry) => entry.slug)).toEqual([
			"centre-medico-psychologique",
		]);
		expect(suggestListings("", "fr")).toEqual([]);
	});

	it("resolves an exact label in either language, singular or plural", () => {
		expect(resolveListing("Cardiologues")).toBe("cardiologue");
		expect(resolveListing("médecin généraliste")).toBe("medecin-generaliste");
		expect(resolveListing("General practitioner")).toBe("medecin-generaliste");
		expect(resolveListing("Chirurgienne-dentiste")).toBe("chirurgien-dentiste");
		expect(resolveListing("sages-femmes")).toBe("sage-femme");
		expect(resolveListing("Infirmières")).toBe("infirmier");
		expect(resolveListing("infirmière puéricultrice")).toBe("infirmier-puericulteur");
		// The start of a word is not that word, unless it is a typo away (#215: 8 letters, two
		// edits from "cardiology").
		expect(resolveListing("cardi")).toBeNull();
		expect(resolveListing("cardiolo")).toBe("cardiologue");
		expect(resolveListing("Dupont")).toBeNull();
	});

	it("reads the kinds of care a name is typed with (#352)", () => {
		expect(listingsNamedWithin("Stryn apotek", "NO")).toEqual(["apotek"]);
		expect(listingsNamedWithin("Oslo legevakt", "NO")).toEqual(["legevakter"]);
		expect(listingsNamedWithin("UZ Gent", "BE")).toEqual(["ziekenhuizen"]);
		expect(listingsNamedWithin("Universitair Ziekenhuis Leuven", "BE")).toContain("ziekenhuizen");
		// Never a typo away, never a word of a person's name.
		expect(listingsNamedWithin("Stryn apotk", "NO")).toEqual([]);
		expect(listingsNamedWithin("Marie Dupont", "FR")).toEqual([]);
	});

	it("suggests and resolves each market's own listings only", () => {
		expect(suggestListings("Kardio", "de-AT").map((entry) => entry.slug)).toEqual(["kardiologie"]);
		expect(suggestListings("Zahn", "de-AT").map((entry) => entry.slug)).toContain("zahnaerzte");
		expect(suggestListings("Kardio", "de").map((entry) => entry.slug)).not.toContain("kardiologie");
		expect(resolveListing("Allgemeinmedizin", "AT")).toBe("allgemeinmedizin");
		expect(resolveListing("Kardiologie", "AT")).toBe("kardiologie");
		expect(resolveListing("Allgemeinmedizin", "FR")).not.toBe("allgemeinmedizin");
		// France's word is one edit from Austria's "Kardiologe", for the same care (#215).
		expect(resolveListing("cardiologue", "AT")).toBe("kardiologie");
		expect(resolveListing("médecin généraliste", "AT")).toBeNull();
	});

	it("suggests and resolves the UK's practice listings in the UK only", () => {
		expect(suggestListings("GP", "en-GB").map((entry) => entry.slug)).toEqual(["gp-practices"]);
		expect(suggestListings("Pharm", "en-GB").map((entry) => entry.slug)).toEqual(["pharmacies"]);
		expect(suggestListings("Cardio", "en-GB")).toEqual([]);
		expect(suggestListings("GP practice", "en").map((entry) => entry.slug)).not.toContain(
			"gp-practices",
		);
		expect(resolveListing("dental practices", "GB")).toBe("dental-practices");
		expect(resolveListing("Pharmacies", "GB")).toBe("pharmacies");
		expect(resolveListing("GP practices", "FR")).toBeNull();
	});

	it("suggests and resolves Czechia's listings in Czechia only, by plural or singular", () => {
		expect(suggestListings("Kardio", "cs-CZ").map((entry) => entry.slug)).toEqual(["kardiolog"]);
		expect(suggestListings("lékárn", "cs-CZ").map((entry) => entry.slug)).toEqual(["lekarna"]);
		expect(resolveListing("Praktický lékař", "CZ")).toBe("prakticky-lekar");
		expect(resolveListing("Praktičtí lékaři", "CZ")).toBe("prakticky-lekar");
		expect(resolveListing("zubni lekar", "CZ")).toBe("zubni-lekar");
		// Czechia's word is a typo away from "cardiologue" only by the kind of care (#215).
		expect(resolveListing("Kardiologové", "FR")).toBe("cardiologue");
		expect(resolveListing("Praktický lékař", "FR")).toBeNull();
		expect(suggestListings("Kardio", "fr").map((entry) => entry.slug)).not.toContain("kardiolog");
	});

	it("suggests and resolves Spain's listings in Spain only, by plural or singular", () => {
		expect(suggestListings("Cardiol", "es-ES").map((entry) => entry.slug)).toEqual(["cardiologos"]);
		expect(suggestListings("farmac", "es-ES").map((entry) => entry.slug)).toEqual(["farmacias"]);
		expect(resolveListing("Dentistas", "ES")).toBe("dentistas");
		expect(resolveListing("Clínica dental", "ES")).toBe("dentistas");
		expect(resolveListing("farmacia", "ES")).toBe("farmacias");
		expect(resolveListing("Cardiólogos", "ES")).toBe("cardiologos");
		// France's pharmacies (#323), as its Spanish interface names them.
		expect(resolveListing("Farmacias", "FR")).toBe("pharmacie");
		expect(suggestListings("Cardiol", "es").map((entry) => entry.slug)).not.toContain(
			"cardiologos",
		);
	});

	it("carries a term over to another market by kind of care", () => {
		const listing = (slug: string) => ({ kind: "listing", slug });
		// The page's own words first: "dentiste" typed on /fr, for Bristol, Wien, Brno.
		expect(translateSearchTerm("dentiste", "FR", "GB")).toEqual(listing("dental-practices"));
		expect(translateSearchTerm("un dentiste", "FR", "AT")).toEqual(listing("zahnaerzte"));
		expect(translateSearchTerm("Dentistes", "FR", "CZ")).toEqual(listing("zubni-lekar"));
		expect(translateSearchTerm("médecin généraliste", "FR", "GB")).toEqual(listing("gp-practices"));
		expect(translateSearchTerm("dentist", "GB", "FR")).toEqual(listing("chirurgien-dentiste"));
		expect(translateSearchTerm("GP", "GB", "AT")).toEqual(listing("allgemeinmedizin"));
		expect(translateSearchTerm("Hausarzt", "AT", "CZ")).toEqual(listing("prakticky-lekar"));
		// A profession France maps but does not list yet still names its kind of care.
		expect(translateSearchTerm("pharmacie", "FR", "GB")).toEqual(listing("pharmacies"));
		// Then the words of the market searched: "zubař" typed on a French page, for Brno.
		expect(translateSearchTerm("zubař", "FR", "CZ")).toEqual(listing("zubni-lekar"));
		// Spain: "dentiste" typed on /fr, "zubař" on /cz, "Zahnarzt" on /at, for Madrid.
		expect(translateSearchTerm("dentiste", "FR", "ES")).toEqual(listing("dentistas"));
		expect(translateSearchTerm("zubař", "CZ", "ES")).toEqual(listing("dentistas"));
		expect(translateSearchTerm("Zahnarzt", "AT", "ES")).toEqual(listing("dentistas"));
		expect(translateSearchTerm("GP", "GB", "ES")).toEqual(listing("centros-de-salud"));
		expect(translateSearchTerm("médecin généraliste", "FR", "ES")).toEqual(
			listing("centros-de-salud"),
		);
		expect(translateSearchTerm("pharmacie", "FR", "ES")).toEqual(listing("farmacias"));
		// A Spanish word typed on a French page, for Madrid; and back.
		expect(translateSearchTerm("médico de cabecera", "FR", "ES")).toEqual(
			listing("centros-de-salud"),
		);
		expect(translateSearchTerm("dentista", "ES", "FR")).toEqual(listing("chirurgien-dentiste"));
		// Germany: "hôpital" typed on /fr, "hospital" on /es or /gb, "pharmacie" on /fr, for Berlin.
		expect(translateSearchTerm("hôpital", "FR", "DE")).toEqual(listing("krankenhaeuser"));
		expect(translateSearchTerm("hospital", "ES", "DE")).toEqual(listing("krankenhaeuser"));
		expect(translateSearchTerm("hospital", "GB", "DE")).toEqual(listing("krankenhaeuser"));
		expect(translateSearchTerm("pharmacie", "FR", "DE")).toEqual(listing("apotheken"));
		expect(translateSearchTerm("Kinderklinik", "AT", "DE")).toEqual(listing("kinderkliniken"));
		// The practices OpenStreetMap maps (#376): "dentiste" typed on /fr, for Berlin.
		expect(translateSearchTerm("dentiste", "FR", "DE")).toEqual(listing("zahnarztpraxen"));
		expect(translateSearchTerm("orthophoniste", "FR", "DE")).toEqual({ kind: "unlisted" });
		expect(translateSearchTerm("Hausarzt", "DE", "AT")).toEqual(listing("allgemeinmedizin"));
		expect(translateSearchTerm("Zahnarzt", "GB", "AT")).toEqual(listing("zahnaerzte"));
		// Italy: "pharmacie" typed on /fr, "lékárna" on /cz, "pharmacy" on /gb, for Roma.
		expect(translateSearchTerm("pharmacie", "FR", "IT")).toEqual(listing("farmacie"));
		expect(translateSearchTerm("lékárna", "CZ", "IT")).toEqual(listing("farmacie"));
		expect(translateSearchTerm("pharmacy", "GB", "IT")).toEqual(listing("farmacie"));
		expect(translateSearchTerm("hôpital", "FR", "IT")).toEqual(listing("ospedali"));
		expect(translateSearchTerm("parapharmacie", "FR", "IT")).toEqual(listing("parafarmacie"));
		expect(translateSearchTerm("farmacia", "IT", "GB")).toEqual(listing("pharmacies"));
		expect(translateSearchTerm("dentiste", "FR", "IT")).toEqual({ kind: "unlisted" });
		// Nursing homes, hospices and rehabilitation clinics: "EHPAD" typed on /fr, for Oslo,
		// Kraków, Barcelona or Banská Bystrica; "hospice" on /gb, for Slovakia's nursing houses and
		// hospices; "Reha" on /at, for Berlin and Zürich.
		expect(translateSearchTerm("EHPAD", "FR", "NO")).toEqual(listing("sykehjem"));
		expect(translateSearchTerm("EHPAD", "FR", "PL")).toEqual(listing("zaklady-opiekuncze"));
		expect(translateSearchTerm("EHPAD", "FR", "ES")).toEqual(listing("residencias"));
		expect(translateSearchTerm("EHPAD", "FR", "SK")).toEqual(
			listing("osetrovatelske-domy-a-hospice"),
		);
		expect(translateSearchTerm("hospice", "GB", "SK")).toEqual(
			listing("osetrovatelske-domy-a-hospice"),
		);
		expect(translateSearchTerm("dom ošetrovateľskej starostlivosti", "SK", "PL")).toEqual(
			listing("zaklady-opiekuncze"),
		);
		expect(translateSearchTerm("médecin rééducateur", "FR", "DE")).toEqual(
			listing("reha-kliniken"),
		);
		expect(translateSearchTerm("rééducation", "FR", "CH")).toEqual(listing("rehaklinik"));
		// Care the market searched does not list, and names.
		expect(translateSearchTerm("cardiologue", "FR", "GB")).toEqual({ kind: "unlisted" });
		expect(translateSearchTerm("pharmacie", "FR", "AT")).toEqual({ kind: "unlisted" });
		expect(translateSearchTerm("Dupont", "FR", "GB")).toBeNull();
		expect(translateSearchTerm("", "FR", "GB")).toBeNull();
	});

	it("reads a term in its own market as the search always did", () => {
		for (const word of ["dentiste", "pharmacie", "Dupont", "GP"]) {
			expect(translateSearchTerm(word, "FR", "FR")).toEqual(resolveSearchTerm(word, "FR"));
		}
	});

	it("names a listing in a locale's words", () => {
		expect(listingLabel("dental-practices", "en-GB")).toBe("Dental practices");
		expect(listingLabel("chirurgien-dentiste", "fr")).toBe("Chirurgien-dentiste");
		expect(listingLabel("chirurgien-dentiste", "en-GB")).toBeNull();
		// A label resolves back to its listing in its market.
		for (const [slug, locale, country] of [
			["dental-practices", "en-GB", "GB"],
			["zahnaerzte", "de-AT", "AT"],
			["zubni-lekar", "cs-CZ", "CZ"],
			["dentistas", "es-ES", "ES"],
			["farmacie", "it-IT", "IT"],
			["case-di-cura", "it-IT", "IT"],
			["krankenhaeuser", "de-DE", "DE"],
			["reha-kliniken", "de-DE", "DE"],
			["chirurgien-dentiste", "en", "FR"],
		] as const) {
			expect(resolveListing(listingLabel(slug, locale) ?? "", country)).toBe(slug);
		}
	});
});

describe("Italy's listings", () => {
	it("are suggested and resolved in Italy only, plural or singular", () => {
		expect(suggestListings("farmac", "it-IT").map((entry) => entry.slug)[0]).toBe("farmacie");
		expect(suggestListings("ospedal", "it-IT").map((entry) => entry.slug)[0]).toBe("ospedali");
		expect(resolveListing("Farmacie", "IT")).toBe("farmacie");
		expect(resolveListing("Farmacia", "IT")).toBe("farmacie");
		expect(resolveListing("Casa di cura accreditata", "IT")).toBe("case-di-cura");
		// France's pharmacies (#323), as its Italian interface names them.
		expect(resolveListing("Farmacie", "FR")).toBe("pharmacie");
		expect(suggestListings("ospedal", "it").map((entry) => entry.slug)).not.toContain("ospedali");
	});
});

describe("Switzerland's listings", () => {
	it("are suggested and resolved in Switzerland only, in each of its languages", () => {
		expect(suggestListings("Spit", "de-CH").map((entry) => entry.slug)[0]).toBe("spital");
		expect(suggestListings("hôpi", "fr-CH").map((entry) => entry.slug)[0]).toBe("spital");
		expect(suggestListings("ospe", "it-CH").map((entry) => entry.slug)[0]).toBe("spital");
		expect(resolveListing("Spitäler", "CH")).toBe("spital");
		expect(resolveListing("Spital", "CH")).toBe("spital");
		expect(resolveListing("Pharmacies", "CH")).toBe("apotheke");
		expect(resolveListing("Casa per anziani", "CH")).toBe("pflegeheim");
		expect(resolveListing("Spitäler", "AT")).toBeNull();
		expect(suggestListings("Spit", "de-AT").map((entry) => entry.slug)).not.toContain("spital");
		expect(listingLabel("spital", "fr-CH")).toBe("Hôpitaux");
	});

	it("carry a search typed in another market over to Switzerland's kind of care", () => {
		const listing = (slug: string) => ({ kind: "listing", slug });
		expect(translateSearchTerm("pharmacie", "FR", "CH")).toEqual(listing("apotheke"));
		expect(translateSearchTerm("farmacia", "IT", "CH")).toEqual(listing("apotheke"));
		expect(translateSearchTerm("pharmacy", "GB", "CH")).toEqual(listing("apotheke"));
		expect(translateSearchTerm("ospedale", "IT", "CH")).toEqual(listing("spital"));
		expect(translateSearchTerm("Apotheke", "CH", "IT")).toEqual(listing("farmacie"));
		expect(translateSearchTerm("dentiste", "FR", "CH")).toEqual({ kind: "unlisted" });
	});
});

describe("Ireland's listings", () => {
	it("are suggested and resolved in Ireland only, plural, singular or in Irish English", () => {
		expect(suggestListings("pharm", "en-IE").map((entry) => entry.slug)[0]).toBe("pharmacy");
		expect(suggestListings("nursing", "en-IE").map((entry) => entry.slug)[0]).toBe("nursing-homes");
		expect(suggestListings("chemist", "en-IE").map((entry) => entry.slug)[0]).toBe("pharmacy");
		expect(resolveListing("Pharmacies", "IE")).toBe("pharmacy");
		expect(resolveListing("Pharmacy", "IE")).toBe("pharmacy");
		expect(resolveListing("Health centre", "IE")).toBe("health-centres");
		expect(resolveListing("Pharmacies", "GB")).toBe("pharmacies");
		expect(suggestListings("pharm", "en-GB").map((entry) => entry.slug)).not.toContain("pharmacy");
		// Care carried over between markets: from the UK, France, Germany, Switzerland.
		expect(translateSearchTerm("pharmacy", "GB", "IE")).toEqual({
			kind: "listing",
			slug: "pharmacy",
		});
		expect(translateSearchTerm("pharmacie", "FR", "IE")).toEqual({
			kind: "listing",
			slug: "pharmacy",
		});
		expect(translateSearchTerm("Krankenhaus", "DE", "IE")).toEqual({
			kind: "listing",
			slug: "hospitals",
		});
		expect(translateSearchTerm("Pflegeheim", "CH", "IE")).toEqual({
			kind: "listing",
			slug: "nursing-homes",
		});
		expect(translateSearchTerm("pharmacy", "IE", "GB")).toEqual({
			kind: "listing",
			slug: "pharmacies",
		});
		expect(translateSearchTerm("dentist", "GB", "IE")).toEqual({ kind: "unlisted" });
		expect(listingLabel("pharmacy", "en-IE")).toBe("Pharmacies");
	});
});

describe("an institution's proper name (#288)", () => {
	it("is a name, not the kind of care the same word names", () => {
		for (const [word, country] of [
			["Regionaalhaigla", "EE"],
			["regionaalhaigla", "EE"],
			["Kliinikum", "EE"],
			["PERH", "EE"],
			["Diagnostyka", "PL"],
		] as const) {
			expect(resolveSearchTerm(word, country), word).toBeNull();
			expect(translateSearchTerm(word, "FR", country), word).toBeNull();
		}
		// The everyday words of those kinds still name them.
		expect(resolveSearchTerm("haigla", "EE")).toEqual({ kind: "listing", slug: "haiglad" });
		expect(resolveSearchTerm("keskhaigla", "EE")).toEqual({ kind: "listing", slug: "haiglad" });
		expect(resolveSearchTerm("laboratorium", "PL")).toEqual({
			kind: "listing",
			slug: "diagnostyka",
		});
		expect(resolveSearchTerm("dentiste", "FR")).toEqual({
			kind: "listing",
			slug: "chirurgien-dentiste",
		});
	});
});

describe("Malta's listings", () => {
	it("are suggested and resolved in Malta only, plural, singular or in Maltese", () => {
		expect(suggestListings("pharm", "en-MT").map((entry) => entry.slug)[0]).toBe(
			"community-pharmacies",
		);
		expect(suggestListings("spiz", "en-MT").map((entry) => entry.slug)[0]).toBe(
			"community-pharmacies",
		);
		expect(resolveListing("Community pharmacies", "MT")).toBe("community-pharmacies");
		expect(resolveListing("Community pharmacy", "MT")).toBe("community-pharmacies");
		expect(suggestListings("community", "en-IE").map((entry) => entry.slug)).not.toContain(
			"community-pharmacies",
		);
		expect(translateSearchTerm("pharmacy", "MT", "GB")).toEqual({
			kind: "listing",
			slug: "pharmacies",
		});
		expect(listingLabel("community-pharmacies", "en-MT")).toBe("Community pharmacies");
	});
});
