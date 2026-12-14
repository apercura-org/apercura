import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";
import { messagesFor } from "~/i18n/catalogs";
import { LOCALES, type Locale } from "~/i18n/locales";
import de from "../../messages/de.json";
import en from "../../messages/en.json";
import es from "../../messages/es.json";
import fr from "../../messages/fr.json";
import it_ from "../../messages/it.json";
import { inSentence } from "./labels";
import { placeText } from "./places";

const CATALOGS = {
	fr,
	en,
	de,
	es,
	it: it_,
	"de-AT": messagesFor("de-AT"),
	"en-GB": messagesFor("en-GB"),
	"cs-CZ": messagesFor("cs-CZ"),
	"es-ES": messagesFor("es-ES"),
	"it-IT": messagesFor("it-IT"),
	"de-DE": messagesFor("de-DE"),
	"de-CH": messagesFor("de-CH"),
	"fr-CH": messagesFor("fr-CH"),
	"it-CH": messagesFor("it-CH"),
	"et-EE": messagesFor("et-EE"),
	"pl-PL": messagesFor("pl-PL"),
	"nb-NO": messagesFor("nb-NO"),
	"en-IE": messagesFor("en-IE"),
	"fi-FI": messagesFor("fi-FI"),
	"lt-LT": messagesFor("lt-LT"),
	"sl-SI": messagesFor("sl-SI"),
	"el-CY": messagesFor("el-CY"),
	"lv-LV": messagesFor("lv-LV"),
	"sv-SE": messagesFor("sv-SE"),
	"en-MT": messagesFor("en-MT"),
	"hr-HR": messagesFor("hr-HR"),
	"nl-NL": messagesFor("nl-NL"),
	"nl-BE": messagesFor("nl-BE"),
	"fr-BE": messagesFor("fr-BE"),
	"da-DK": messagesFor("da-DK"),
	"sk-SK": messagesFor("sk-SK"),
	"is-IS": messagesFor("is-IS"),
} as const;

/** A label of the catalog's taxonomy, rendered like `getTaxonomyLabels` does. */
function listing(locale: Locale, slug: string, gender: "female" | "male" = "female") {
	const t = createTranslator({ locale, messages: CATALOGS[locale], namespace: "taxonomy" });
	return t(`listing.${slug}` as never, { gender } as never);
}

function translate(locale: Locale, namespace: "PractitionerPage" | "Listing") {
	return createTranslator({ locale, messages: CATALOGS[locale], namespace });
}

describe("inSentence", () => {
	it.each([
		["fr", "Cardiologue", "cardiologue"],
		["fr", "Médecin généraliste", "médecin généraliste"],
		["fr", "ORL", "ORL"],
		["en", "Cardiologist", "cardiologist"],
		["en", "General practitioner", "general practitioner"],
		["en", "ENT specialist", "ENT specialist"],
		["de", "Kardiologin", "Kardiologin"],
		["de", "Allgemeinmedizinerin", "Allgemeinmedizinerin"],
		["de", "HNO-Ärztin", "HNO-Ärztin"],
		["es", "Cardióloga", "cardióloga"],
		["es", "Médica de familia", "médica de familia"],
		["it", "Cardiologa", "cardiologa"],
		["it", "Otorinolaringoiatra", "otorinolaringoiatra"],
		["fr", "Épithésiste", "épithésiste"],
		["fr", "", ""],
	] as const)("%s: %j inside a sentence is %j", (locale, label, expected) => {
		expect(inSentence(label, locale)).toBe(expected);
	});

	it("never leaves a capital inside a kind's label it lowers (κέντρο Υγείας, #354)", () => {
		// A label in title case ("Κέντρο Υγείας") lost only its first capital inside a sentence.
		// Acronyms keep theirs (ENT specialist).
		const mixed: string[] = [];
		for (const locale of LOCALES) {
			const taxonomy = (messagesFor(locale) as { taxonomy: Record<string, unknown> }).taxonomy;
			for (const group of ["profession", "listing", "practiceKind"]) {
				const labels = (taxonomy[group] ?? {}) as Record<string, unknown>;
				for (const [slug, label] of Object.entries(labels)) {
					if (typeof label !== "string") continue;
					const inside = inSentence(label, locale);
					if (inside === label) continue;
					const capitalised = inside
						.split(/[\s-]+/u)
						.slice(1)
						.filter((word) => /^\p{Lu}/u.test(word) && word !== word.toLocaleUpperCase(locale));
					if (capitalised.length > 0) mixed.push(`${locale} ${group}.${slug}: ${inside}`);
				}
			}
		}
		expect([...new Set(mixed)]).toEqual([]);
	});
});

describe("titles and descriptions that embed a profession", () => {
	const name = "Dr Hélène Aelion";
	const place = "Paris 16e";

	it.each([
		["fr", "Dr Hélène Aelion, cardiologue à Paris 16e · Apercura"],
		["en", "Dr Hélène Aelion, cardiologist in Paris 16e · Apercura"],
		["de", "Dr Hélène Aelion, Kardiologin in Paris 16e · Apercura"],
		["es", "Dr Hélène Aelion, cardióloga en Paris 16e · Apercura"],
		["it", "Dr Hélène Aelion, cardiologa a Paris 16e · Apercura"],
	] as const)("practitioner title in %s", (locale, expected) => {
		const occupation = inSentence(listing(locale, "cardiologue"), locale);
		expect(
			translate(locale, "PractitionerPage")("metaTitlePlace", {
				name,
				occupation,
				...placeText(place, locale),
			}),
		).toBe(expected);
	});

	it.each([
		["fr", "Autres praticiens : cardiologue à Paris 16e"],
		["en", "Other practitioners: cardiologist in Paris 16e"],
		["de", "Weitere Gesundheitsfachkräfte: Kardiologin in Paris 16e"],
		["es", "Otros profesionales sanitarios: cardióloga en Paris 16e"],
		["it", "Altri professionisti: cardiologa a Paris 16e"],
	] as const)("heading of the other practitioners in %s", (locale, expected) => {
		const occupation = inSentence(listing(locale, "cardiologue"), locale);
		expect(
			translate(locale, "PractitionerPage")("ring.heading", {
				occupation,
				...placeText(place, locale),
			}),
		).toBe(expected);
	});

	it.each([
		["fr", "Cardiologue à Paris 16e", "comme cardiologue à Paris 16e"],
		["en", "Cardiologist in Paris 16e", "as cardiologist in Paris 16e"],
		["de", "Kardiologe in Paris 16e", "als Kardiologe in Paris 16e"],
		["es", "Cardiólogo en Paris 16e", "como cardiólogo en Paris 16e"],
		["it", "Cardiologo a Paris 16e", "come cardiologo a Paris 16e"],
	] as const)("listing heading and description in %s", (locale, title, fragment) => {
		const label = listing(locale, "cardiologue", "male");
		const t = translate(locale, "Listing");
		// A heading starts with the label: capitalized in every language.
		expect(t("title", { listing: label, ...placeText(place, locale) })).toBe(title);
		const values = {
			listing: label,
			occupation: inSentence(label, locale),
			...placeText(place, locale),
			count: 12,
			fees: "sector",
		};
		expect(t("metaDescription", values)).toContain(fragment);
		expect(t("establishmentsIntro", values)).toContain(
			locale === "de" ? "als Kardiologe" : inSentence(label, locale),
		);
	});
});

describe("fees of professions without sectors", () => {
	const name = "Pauline Soignante";
	const place = "Paris 15e";

	it.each([
		["fr", "secteur de conventionnement", "conventionnement"],
		["en", "agreement sector", "fee agreement"],
		["de", "Tarifsektor", "Kassenvertrag"],
		["es", "sector de tarifas", "convenio de honorarios"],
		["it", "settore tariffario", "convenzione tariffaria"],
	] as const)(
		"a nurse's page description in %s names the agreement, not a sector",
		(locale, sector, agreement) => {
			const t = translate(locale, "PractitionerPage");
			const occupation = inSentence(listing(locale, "infirmier"), locale);
			const values = { name, occupation, ...placeText(place, locale) };
			expect(t("metaDescriptionPlace", { ...values, fees: "sector" })).toContain(sector);
			const nurse = t("metaDescriptionPlace", { ...values, fees: "other" });
			expect(nurse).toContain(agreement);
			expect(nurse).not.toContain(sector);
			const listingT = translate(locale, "Listing");
			const listingValues = {
				occupation,
				...placeText(place, locale),
				count: 3,
				fees: "other",
			};
			expect(listingT("metaDescription", listingValues)).not.toContain(sector);
			expect(listingT("hubMetaDescription", listingValues)).not.toContain(sector);
		},
	);

	it.each(["fr", "en", "de", "es", "it"] as const)(
		"labels a contracted nurse without a sector in %s",
		(locale) => {
			const t = createTranslator({ locale, messages: CATALOGS[locale], namespace: "taxonomy" });
			expect(t("billingAgreement.1")).not.toBe(t("billingSector.1"));
			expect(t("billingAgreement.1")).not.toMatch(/1/);
		},
	);
});

describe("Spain's labels", () => {
	it("name a listing in the plural and a centre's kind or specialty in the singular", () => {
		const t = createTranslator({
			locale: "es-ES",
			messages: CATALOGS["es-ES"],
			namespace: "taxonomy",
		});
		expect(t("listing.centros-de-salud" as never)).toBe("Centros de salud y consultorios");
		expect(t("profession.consultorio-local" as never)).toBe("Consultorio local");
		expect(t("profession.cardiologos" as never)).toBe("Consulta de cardiología");
		expect(inSentence(t("profession.clinica-dental" as never), "es-ES")).toBe("clínica dental");
	});
});

describe("Italy's labels", () => {
	it("name a listing in the plural and a place's kind in the singular", () => {
		const t = createTranslator({
			locale: "it-IT",
			messages: CATALOGS["it-IT"],
			namespace: "taxonomy",
		});
		expect(t("listing.farmacie" as never)).toBe("Farmacie");
		expect(t("profession.case-di-cura" as never)).toBe("Casa di cura accreditata");
		expect(inSentence(t("profession.ospedali" as never), "it-IT")).toBe("ospedale");
	});
});

describe("Germany's labels", () => {
	it("name a listing in the plural and a facility's kind in the singular", () => {
		const t = createTranslator({
			locale: "de-DE",
			messages: CATALOGS["de-DE"],
			namespace: "taxonomy",
		});
		expect(t("listing.krankenhaeuser" as never)).toBe("Krankenhäuser");
		expect(t("listing.reha-kliniken" as never)).toBe("Reha-Kliniken");
		expect(t("profession.kinderklinik" as never)).toBe("Kinderklinik");
		expect(t("profession.apotheke" as never)).toBe("Apotheke");
		// German keeps the capital of a noun inside a sentence.
		expect(inSentence(t("profession.krankenhaus" as never), "de-DE")).toBe("Krankenhaus");
	});
});
describe("Switzerland's labels", () => {
	it("name a listing in the plural and a facility's kind in the singular, in each language", () => {
		const t = (locale: "de-CH" | "fr-CH" | "it-CH") =>
			createTranslator({ locale, messages: CATALOGS[locale], namespace: "taxonomy" });
		expect(t("de-CH")("listing.spital" as never)).toBe("Spitäler");
		expect(t("de-CH")("profession.pflegeheim" as never)).toBe("Alters- und Pflegeheim");
		expect(inSentence(t("de-CH")("profession.spital" as never), "de-CH")).toBe("Spital");
		expect(t("fr-CH")("listing.apotheke" as never)).toBe("Pharmacies");
		expect(inSentence(t("fr-CH")("profession.spital" as never), "fr-CH")).toBe("hôpital");
		expect(t("it-CH")("listing.spital" as never)).toBe("Ospedali");
		expect(inSentence(t("it-CH")("profession.apotheke" as never), "it-CH")).toBe("farmacia");
	});
});

describe("Estonia's labels", () => {
	it("name a listing in the plural and a provider's kind in the singular", () => {
		const t = createTranslator({
			locale: "et-EE",
			messages: CATALOGS["et-EE"],
			namespace: "taxonomy",
		});
		expect(t("listing.perearstikeskused" as never)).toBe("Perearstikeskused");
		expect(t("listing.apteegid" as never)).toBe("Apteegid");
		expect(t("profession.hambakliinik" as never)).toBe("Hambakliinik");
		// Estonian writes a common noun in lower case inside a sentence.
		expect(inSentence(t("profession.haigla" as never), "et-EE")).toBe("haigla");
	});
});

describe("Norway's labels", () => {
	it("name a listing in the plural and an establishment's kind in the singular", () => {
		const t = createTranslator({
			locale: "nb-NO",
			messages: CATALOGS["nb-NO"],
			namespace: "taxonomy",
		});
		expect(t("listing.legekontorer" as never)).toBe("Legekontorer");
		expect(t("listing.tannklinikker" as never)).toBe("Tannklinikker");
		expect(t("profession.legekontor" as never)).toBe("Legekontor");
		// Norwegian writes a common noun in lower case inside a sentence.
		expect(inSentence(t("profession.tannklinikk" as never), "nb-NO")).toBe("tannklinikk");
	});
});

describe("Ireland's labels", () => {
	it("name a listing in the plural and a facility's kind in the singular", () => {
		const t = createTranslator({
			locale: "en-IE",
			messages: CATALOGS["en-IE"],
			namespace: "taxonomy",
		});
		expect(t("listing.pharmacy" as never)).toBe("Pharmacies");
		expect(t("listing.nursing-homes" as never)).toBe("Nursing homes");
		expect(t("profession.health-centres" as never)).toBe("Health centre");
		expect(inSentence(t("profession.hospitals" as never), "en-IE")).toBe("hospital");
	});
});

describe("Cyprus's labels", () => {
	it("name a listing in the plural and a facility's kind in the singular", () => {
		const t = createTranslator({
			locale: "el-CY",
			messages: CATALOGS["el-CY"],
			namespace: "taxonomy",
		});
		expect(t("listing.farmakeia" as never)).toBe("Φαρμακεία");
		expect(t("listing.kentra-ygeias" as never)).toBe("Κέντρα υγείας");
		expect(t("profession.farmakeio" as never)).toBe("Φαρμακείο");
		// Greek writes a common noun in lower case inside a sentence.
		expect(inSentence(t("profession.nosokomeio" as never), "el-CY")).toBe("νοσοκομείο");
	});
});

describe("Sweden's labels", () => {
	it("name a listing in the plural and a facility's kind in the singular", () => {
		const t = createTranslator({
			locale: "sv-SE",
			messages: CATALOGS["sv-SE"],
			namespace: "taxonomy",
		});
		expect(t("listing.vardcentraler" as never)).toBe("Vårdcentraler");
		expect(t("listing.apoteken" as never)).toBe("Apotek");
		expect(t("profession.vardcentral" as never)).toBe("Vårdcentral");
		// Swedish writes a common noun in lower case inside a sentence.
		expect(inSentence(t("profession.oppenvardsapotek" as never), "sv-SE")).toBe("öppenvårdsapotek");
	});
});

describe("Malta's labels", () => {
	it("name the listing in the plural and a pharmacy's kind in the singular", () => {
		const t = createTranslator({
			locale: "en-MT",
			messages: CATALOGS["en-MT"],
			namespace: "taxonomy",
		});
		expect(t("listing.community-pharmacies" as never)).toBe("Community pharmacies");
		expect(t("profession.community-pharmacies" as never)).toBe("Community pharmacy");
		expect(inSentence(t("profession.community-pharmacies" as never), "en-MT")).toBe(
			"community pharmacy",
		);
	});
});
