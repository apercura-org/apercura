import {
	allBeListingSlugs,
	allChListingSlugs,
	allCyTaxonomySlugs,
	allCzListingSlugs,
	allDeTaxonomySlugs,
	allDkTaxonomySlugs,
	allEeTaxonomySlugs,
	allEsTaxonomySlugs,
	allFiTaxonomySlugs,
	allHrListingSlugs,
	allHrTaxonomySlugs,
	allIeListingSlugs,
	allIsTaxonomySlugs,
	allItListingSlugs,
	allLtListingSlugs,
	allLvListingSlugs,
	allMtListingSlugs,
	allNlTaxonomySlugs,
	allNoTaxonomySlugs,
	allPlListingSlugs,
	allSeTaxonomySlugs,
	allSiListingSlugs,
	allSkTaxonomySlugs,
	BE_DEFAULT_PROFESSIONS,
	CY_DEFAULT_PROFESSIONS,
	DE_DEFAULT_PROFESSIONS,
	DK_DEFAULT_PROFESSIONS,
	EE_DEFAULT_PROFESSIONS,
	FI_DEFAULT_PROFESSIONS,
	IE_DEFAULT_PROFESSIONS,
	IS_DEFAULT_PROFESSIONS,
	MT_DEFAULT_PROFESSIONS,
	NL_DEFAULT_PROFESSIONS,
	NO_DEFAULT_PROFESSIONS,
	PL_DEFAULT_PROFESSIONS,
	SE_DEFAULT_PROFESSIONS,
	SK_DEFAULT_PROFESSIONS,
} from "@apercura/core/taxonomy";
import {
	isPluralElement,
	isSelectElement,
	isTagElement,
	type MessageFormatElement,
	parse,
	TYPE,
} from "@formatjs/icu-messageformat-parser";
import { describe, expect, it } from "vitest";
import { LEGAL_MARKETS } from "~/lib/legal/markets";
import at from "../../messages/at.json";
import cy from "../../messages/cy.json";
import cz from "../../messages/cz.json";
import da from "../../messages/da.json";
import de from "../../messages/de.json";
import deCH from "../../messages/de-CH.json";
import deDE from "../../messages/de-DE.json";
import ee from "../../messages/ee.json";
import en from "../../messages/en.json";
import enIE from "../../messages/en-IE.json";
import enMT from "../../messages/en-MT.json";
import es from "../../messages/es.json";
import esES from "../../messages/es-ES.json";
import fi from "../../messages/fi.json";
import fr from "../../messages/fr.json";
import frBE from "../../messages/fr-BE.json";
import frCH from "../../messages/fr-CH.json";
import gb from "../../messages/gb.json";
import hr from "../../messages/hr.json";
import isIS from "../../messages/is.json";
import it_ from "../../messages/it.json";
import itCH from "../../messages/it-CH.json";
import itIT from "../../messages/it-IT.json";
import lt from "../../messages/lt.json";
import lv from "../../messages/lv.json";
import nl from "../../messages/nl.json";
import nlBE from "../../messages/nl-BE.json";
import no from "../../messages/no.json";
import pl from "../../messages/pl.json";
import se from "../../messages/se.json";
import si from "../../messages/si.json";
import sk from "../../messages/sk.json";
import { mergeMessages, messagesFor, withoutEszett } from "./catalogs";
import {
	CATALOG_LANGUAGES,
	LOCALES,
	type Locale,
	MARKET_COUNTRIES,
	type MarketCountry,
	marketOf,
} from "./locales";

/**
 * Austria's catalog is the German one with the Austrian overrides on top; the UK's the English
 * one with the UK's overrides; Czechia's the English one with the Czech texts on top; Spain's the
 * Spanish one with Spain's overrides; Italy's the Italian one with Italy's overrides; Germany's the
 * German one with Germany's overrides;
 * Switzerland's the German, French and Italian ones with the Swiss texts on top, German without
 * "ß"; Estonia's the English one with the Estonian texts on top; Poland's the English one with the Polish texts on top, Norway's with the Norwegian ones; Lithuania's the English one with the Lithuanian texts on top, Cyprus's with the Greek ones; Latvia's the English one with the Latvian texts on top.
 */
const CATALOGS: Record<Locale, unknown> = {
	fr,
	en,
	de,
	es,
	it: it_,
	"de-AT": mergeMessages(de, at as Record<string, unknown>),
	"en-GB": mergeMessages(en, gb as Record<string, unknown>),
	"cs-CZ": mergeMessages(en, cz as Record<string, unknown>),
	"lt-LT": mergeMessages(en, lt as Record<string, unknown>),
	"es-ES": mergeMessages(
		mergeMessages(en, es as Record<string, unknown>),
		esES as Record<string, unknown>,
	),
	"it-IT": mergeMessages(
		mergeMessages(en, it_ as Record<string, unknown>),
		itIT as Record<string, unknown>,
	),
	"de-DE": mergeMessages(
		mergeMessages(en, de as Record<string, unknown>),
		deDE as Record<string, unknown>,
	),
	"de-CH": withoutEszett(
		mergeMessages(
			mergeMessages(en, de as Record<string, unknown>),
			deCH as Record<string, unknown>,
		),
	),
	"fr-CH": mergeMessages(
		mergeMessages(en, fr as Record<string, unknown>),
		frCH as Record<string, unknown>,
	),
	"it-CH": mergeMessages(
		mergeMessages(en, it_ as Record<string, unknown>),
		itCH as Record<string, unknown>,
	),
	"et-EE": mergeMessages(en, ee as Record<string, unknown>),
	"pl-PL": mergeMessages(en, pl as Record<string, unknown>),
	"nb-NO": mergeMessages(en, no as Record<string, unknown>),
	"en-IE": mergeMessages(en, enIE as Record<string, unknown>),
	"fi-FI": mergeMessages(en, fi as Record<string, unknown>),
	"sl-SI": mergeMessages(en, si as Record<string, unknown>),
	"el-CY": mergeMessages(en, cy as Record<string, unknown>),
	"lv-LV": mergeMessages(en, lv as Record<string, unknown>),
	"sv-SE": mergeMessages(en, se as Record<string, unknown>),
	"en-MT": mergeMessages(en, enMT as Record<string, unknown>),
	"hr-HR": mergeMessages(en, hr as Record<string, unknown>),
	"nl-NL": mergeMessages(en, nl as Record<string, unknown>),
	"nl-BE": mergeMessages(
		mergeMessages(en, nl as Record<string, unknown>),
		nlBE as Record<string, unknown>,
	),
	"fr-BE": mergeMessages(
		mergeMessages(en, fr as Record<string, unknown>),
		frBE as Record<string, unknown>,
	),
	"da-DK": mergeMessages(en, da as Record<string, unknown>),
	"sk-SK": mergeMessages(en, sk as Record<string, unknown>),
	"is-IS": mergeMessages(en, isIS as Record<string, unknown>),
};

/** Every message of a catalog by its dotted key (array items are indexed). */
function flatten(tree: unknown, prefix = "", out = new Map<string, string>()) {
	if (typeof tree === "string") {
		out.set(prefix, tree);
	} else if (Array.isArray(tree)) {
		for (const [index, item] of tree.entries()) flatten(item, `${prefix}.${index}`, out);
	} else if (tree && typeof tree === "object") {
		for (const [key, value] of Object.entries(tree)) {
			flatten(value, prefix ? `${prefix}.${key}` : key, out);
		}
	}
	return out;
}

type Shape = {
	args: Set<string>;
	tags: Set<string>;
	plurals: { arg: string; options: string[] }[];
};

/** Arguments, rich-text tags and plural branches of an ICU message (nested ones included). */
function shapeOf(message: string): Shape {
	const shape: Shape = { args: new Set(), tags: new Set(), plurals: [] };
	const walk = (elements: MessageFormatElement[]) => {
		for (const element of elements) {
			if (element.type === TYPE.literal || element.type === TYPE.pound) continue;
			if (isTagElement(element)) {
				shape.tags.add(element.value);
				walk(element.children);
				continue;
			}
			shape.args.add(element.value);
			if (isPluralElement(element)) {
				shape.plurals.push({ arg: element.value, options: Object.keys(element.options) });
			}
			if (isPluralElement(element) || isSelectElement(element)) {
				for (const option of Object.values(element.options)) walk(option.value);
			}
		}
	};
	walk(parse(message, { ignoreTag: false }));
	return shape;
}

/**
 * Texts of the English source only one market's pages read (catalog-fallbacks.test.ts names
 * them all), with plurals: a catalog over the English one inherits them, with English's forms,
 * and never prints them (Croatia's institutions, #292).
 */
const ONE_MARKET: Readonly<Record<string, MarketCountry>> = {
	"Listing.croatian.": "HR",
	"Listing.establishments.": "FR",
	"ScheduleEditor.agenda.": "FR",
	// Booking is open in France only.
	"Agenda.settings.sync.": "FR",
	"Agenda.settings.syncAccount.": "FR",
	"Notifications.": "FR",
	"Locum.": "FR",
	"LocumHandover.": "FR",
	// Only France has students' licences to check.
	"Admin.licences.": "FR",
	"emails.adminLicences.": "FR",
	// Nor letters to post.
	"ClaimLetter.": "FR",
	"emails.adminLetters.": "FR",
	"Agenda.week.waitlist.": "FR",
	"HomeRounds.": "FR",
	"LocumContract.": "FR",
	"Openings.": "FR",
	"PatientMessages.": "FR",
	"OpeningsPage.": "FR",
	"Messaging.": "FR",
	"ProApi.": "FR",
	"Billing.": "FR",
	"NewPatientAlerts.": "FR",
	"Territories.": "FR",
	"OpenDataPage.": "FR",
	"VoiceAssistant.": "FR",
	"StructureAgendas.": "FR",
};

/** Gendered labels may take a `gender` argument the English source does not need. */
const GENDERED = /^taxonomy\.(profession|listing|practiceKind)\./;

/**
 * Texts that name a phone only when there is one (`~/lib/phone-reach`) receive a `phone`
 * argument, which a catalog uses only where its wording names a phone: a text that names none
 * ("contact the facility") needs no variant.
 */
const PHONE_AWARE =
	/^(PractitionerPage\.metaDescription|Listing\.(metaDescription|hubMetaDescription)$|Establishment\.metaDescription$|SearchPage\.booking(NotOpen|OpenSome)$)/;

/**
 * The forms of a place a catalog writes with their preposition (`~/lib/place-forms`: French,
 * Italian, German and English): `{placeAt}` ("au Mans", "in Toscana") and `{placeOf}` ("du
 * Mans", "della Toscana") stand for `{place}`, as do `{whereAt}`, `{whereOf}` for `{where}` and
 * `{nameAt}` for `Listing.placeIn`'s `{name}`, in the English source as in any other catalog:
 * every call site passes all three, and a catalog reads the ones its grammar needs.
 */
const PLACE_FORM = /^(place|where|name)(?:At|Of)$/;

/** An argument under the source's name: a place's form stands for the place. */
const sourceArg = (arg: string) => arg.replace(PLACE_FORM, "$1");

const source = flatten(en);

describe.each(LOCALES)("the %s catalog", (locale) => {
	const target = flatten(CATALOGS[locale]);

	it("has exactly the keys of the English source catalog", () => {
		expect([...target.keys()].filter((key) => !source.has(key))).toEqual([]);
		expect([...source.keys()].filter((key) => !target.has(key))).toEqual([]);
	});

	it("keeps the arguments and rich-text tags of every message", () => {
		const mismatches: string[] = [];
		for (const [key, message] of target) {
			const reference = shapeOf(source.get(key) ?? "");
			const shape = shapeOf(message);
			const optional = (arg: string) =>
				(GENDERED.test(key) && arg === "gender") || (PHONE_AWARE.test(key) && arg === "phone");
			const args = [...new Set([...shape.args].map(sourceArg))].filter((arg) => !optional(arg));
			const expected = [...new Set([...reference.args].map(sourceArg))].filter(
				(arg) => !(PHONE_AWARE.test(key) && arg === "phone"),
			);
			if (
				args.sort().join() !== expected.sort().join() ||
				[...shape.tags].sort().join() !== [...reference.tags].sort().join()
			) {
				mismatches.push(key);
			}
		}
		expect(mismatches).toEqual([]);
	});

	it("gives every plural the forms its language selects", () => {
		const categories = new Intl.PluralRules(CATALOG_LANGUAGES[locale]).resolvedOptions()
			.pluralCategories;
		const short: string[] = [];
		for (const [key, message] of target) {
			// A text only one market's pages read: another market's catalog inherits it unread.
			const only = Object.entries(ONE_MARKET).find(([prefix]) => key.startsWith(prefix))?.[1];
			if (only && only !== marketOf(locale)) continue;
			for (const plural of shapeOf(message).plurals) {
				const missing = categories.filter((category) => !plural.options.includes(category));
				if (missing.length > 0) short.push(`${key} (${missing.join(", ")})`);
			}
		}
		expect(short).toEqual([]);
	});

	it("falls back to English for nothing: the merged catalog is the catalog", () => {
		expect(flatten(messagesFor(locale))).toEqual(target);
	});
});

/** France's claim procedures, which no other market offers (`claimPolicyOf`). */
const FRENCH_PROCEDURES = /Pro Santé Connect|RPPS|e-CPS|\bCPS\b/;

describe.each(LOCALES)("the professionals' page of %s", (locale) => {
	const messages = [...flatten(CATALOGS[locale])].filter(([key]) => key.startsWith("ProPage."));

	if (marketOf(locale) === "FR") {
		it("names France's claim procedures", () => {
			expect(messages.some(([, message]) => FRENCH_PROCEDURES.test(message))).toBe(true);
		});
	} else {
		it("names none of France's claim procedures, and no phone call on the claim page", () => {
			const leaks = messages.filter(([, message]) => FRENCH_PROCEDURES.test(message));
			expect(leaks).toEqual([]);
			// Outside France a claim is a document reviewed by a person, and nothing else.
			const document = flatten(CATALOGS[locale]).get("Claim.methods.document.title");
			const french = [fr, en, de, es, it_].map((catalog) =>
				flatten(catalog).get("Claim.methods.document.title"),
			);
			expect(french).not.toContain(document);
		});
	}
});

/**
 * France's procedures, registers and authorities: Pro Santé Connect and the cards it reads, the
 * RPPS, the Assurance Maladie's facts, the ANS's and FINESS registers, the HDS certification,
 * the CNIL, French law.
 */
const FRENCH_INSTITUTIONS =
	/Pro Santé Connect|RPPS|e-CPS|\bCPS\b|Assurance Maladie|Carte Vitale|\bOPTAM\b|FINESS|Annuaire [Ss]anté|Agence du numérique en santé|\bHDS\b|\bCNIL\b|French law|French version/;

/**
 * Privacy, terms and legal notice wording outside France that names France on purpose, kept
 * until the owner reviews it (#236): the provider is established in France, so French law and
 * the CNIL are named next to the market's own law and authority. Legal wording is never
 * rewritten without that review. Remove an entry once its text is settled.
 */
const LEGAL_WORDING_UNDER_REVIEW = new Set([
	"en-IE PrivacyIe.cnilLink",
	"en-IE PrivacyIe.sections.rights.body.1",
	"en-IE TermsIe.sections.law.body.0",
	"en-IE LegalNoticeIe.sections.origin.body.0",
	"en-MT PrivacyMt.cnilLink",
	"en-MT PrivacyMt.sections.rights.body.1",
	"en-MT TermsMt.sections.law.body.0",
	"en-MT LegalNoticeMt.sections.origin.body.0",
]);

/** Every catalog namespace a market's institutional pages read (their own, and any they cite). */
function legalNamespaces(country: MarketCountry): Set<string> {
	const found = new Set<string>();
	const walk = (tree: unknown) => {
		if (Array.isArray(tree)) for (const item of tree) walk(item);
		else if (tree && typeof tree === "object") {
			const record = tree as Record<string, unknown>;
			for (const name of [record.namespace, record.ns]) {
				if (typeof name === "string") found.add(name);
			}
			for (const value of Object.values(record)) walk(value);
		}
	};
	walk(LEGAL_MARKETS[country].pages);
	return found;
}

describe("the institutional pages outside France", () => {
	const french = legalNamespaces("FR");

	it.each(MARKET_COUNTRIES.filter((country) => country !== "FR"))(
		"of %s read only their market's namespaces, never France's",
		(country) => {
			const namespaces = [...legalNamespaces(country)];
			expect(namespaces).toHaveLength(5);
			expect(namespaces.filter((name) => french.has(name))).toEqual([]);
		},
	);

	it.each(LOCALES.filter((locale) => marketOf(locale) !== "FR"))(
		"in %s name none of France's procedures, but for the legal wording under review",
		(locale) => {
			const messages = flatten(CATALOGS[locale]);
			const leaks: string[] = [];
			for (const namespace of legalNamespaces(marketOf(locale))) {
				for (const [key, message] of messages) {
					if (!key.startsWith(`${namespace}.`) || !FRENCH_INSTITUTIONS.test(message)) continue;
					if (!LEGAL_WORDING_UNDER_REVIEW.has(`${locale} ${key}`)) leaks.push(key);
				}
			}
			expect(leaks).toEqual([]);
		},
	);

	it.each(LOCALES.filter((locale) => marketOf(locale) !== "FR"))(
		"in %s send emails that name none of France's procedures, under the market's footer",
		(locale) => {
			const messages = flatten(CATALOGS[locale]);
			const leaks = [...messages].filter(
				([key, message]) =>
					(key.startsWith("emails.") || key.startsWith("auth.email.")) &&
					FRENCH_INSTITUTIONS.test(message),
			);
			expect(leaks).toEqual([]);
			const frenchFooters = [fr, en, de, es, it_].map((catalog) =>
				flatten(catalog).get("auth.email.footer"),
			);
			expect(frenchFooters).not.toContain(messages.get("auth.email.footer"));
		},
	);

	it("keep the review list to wording that still names France", () => {
		for (const entry of LEGAL_WORDING_UNDER_REVIEW) {
			const [locale, key] = entry.split(" ") as [Locale, string];
			expect(flatten(CATALOGS[locale]).get(key), entry).toMatch(FRENCH_INSTITUTIONS);
		}
	});
});

describe("the Austrian overrides", () => {
	it("only override keys of the German catalog", () => {
		const german = flatten(de);
		expect([...flatten(at).keys()].filter((key) => !german.has(key))).toEqual([]);
	});
});

describe("the UK overrides", () => {
	it("only override keys of the English catalog", () => {
		const english = flatten(en);
		expect([...flatten(gb).keys()].filter((key) => !english.has(key))).toEqual([]);
	});
});

describe("the Czech texts", () => {
	it("only override keys of the English catalog", () => {
		const english = flatten(en);
		expect([...flatten(cz).keys()].filter((key) => !english.has(key))).toEqual([]);
	});

	it("name every Czech listing and profession in Czech", () => {
		const czech = flatten(cz);
		for (const slug of allCzListingSlugs()) {
			expect(czech.get(`taxonomy.listing.${slug}`), slug).toBeTruthy();
			expect(czech.get(`taxonomy.profession.${slug}`), slug).toBeTruthy();
		}
	});
});

describe("the Polish texts", () => {
	it("only override keys of the English catalog", () => {
		const english = flatten(en);
		expect([...flatten(pl).keys()].filter((key) => !english.has(key))).toEqual([]);
	});

	it("name every Polish listing and kind of establishment, in Polish and in every catalog", () => {
		for (const catalog of [pl, en, fr, de, es, it_]) {
			const labels = flatten(catalog);
			for (const slug of allPlListingSlugs()) {
				expect(labels.get(`taxonomy.listing.${slug}`), slug).toBeTruthy();
				expect(labels.get(`taxonomy.profession.${slug}`), slug).toBeTruthy();
			}
		}
		const polish = flatten(pl);
		expect(polish.get("taxonomy.listing.szpitale")).toBe("Szpitale");
		expect(polish.get("taxonomy.profession.poradnie-kardiologiczne")).toBe(
			"Poradnia kardiologiczna",
		);
	});

	it("write Poland's legal pages in Polish and list every kind of establishment", () => {
		const polish = flatten(messagesFor("pl-PL"));
		expect(polish.get("LegalNoticePl.title")).toBe("Nota prawna");
		expect(polish.get("PrivacyPl.title")).toBe("Polityka prywatności");
		expect(polish.get("TermsPl.title")).toBe("Regulamin");
		expect(polish.get("AccessibilityPl.title")).toBe("Deklaracja dostępności");
		expect(polish.get("DataPl.title")).toBe("Dane i źródła");
		for (const code of PL_DEFAULT_PROFESSIONS) {
			expect(polish.get(`DataPl.coverage.kinds.${code}`), code).toBeTruthy();
		}
		// The supervisory authority's current address, not its former one.
		expect(polish.get("PrivacyPl.sections.rights.body.1")).toContain("Moniuszki 1A");
	});
});

describe("the Finnish texts", () => {
	it("only override keys of the English catalog", () => {
		const english = flatten(en);
		expect([...flatten(fi).keys()].filter((key) => !english.has(key))).toEqual([]);
	});

	it("name every Finnish listing and kind of location, in Finnish and in every catalog", () => {
		for (const catalog of [fi, en, fr, de, es, it_]) {
			const labels = flatten(catalog);
			for (const slug of allFiTaxonomySlugs()) {
				expect(labels.get(`taxonomy.profession.${slug}`), slug).toBeTruthy();
			}
		}
		const finnish = flatten(fi);
		expect(finnish.get("taxonomy.listing.terveysasemat")).toBe("Terveysasemat");
		expect(finnish.get("taxonomy.profession.terveysasema")).toBe("Terveysasema");
	});

	it("write Finland's legal pages in Finnish and list every kind of location", () => {
		const finnish = flatten(messagesFor("fi-FI"));
		const english = flatten(en);
		for (const key of [
			"LegalNoticeFi.title",
			"PrivacyFi.title",
			"TermsFi.title",
			"AccessibilityFi.title",
			"DataFi.title",
		]) {
			expect(finnish.get(key), key).toBeTruthy();
			expect(finnish.get(key), key).not.toBe(english.get(key));
		}
		for (const code of FI_DEFAULT_PROFESSIONS) {
			expect(finnish.get(`DataFi.coverage.kinds.${code}`), code).toBeTruthy();
		}
		expect(finnish.get("HomePage.title")).not.toBe(english.get("HomePage.title"));
	});
});

describe("the Lithuanian texts", () => {
	it("only override keys of the English catalog", () => {
		const english = flatten(en);
		expect([...flatten(lt).keys()].filter((key) => !english.has(key))).toEqual([]);
	});

	it("name every Lithuanian listing and kind of institution, in Lithuanian and in every catalog", () => {
		const lithuanian = flatten(lt);
		for (const slug of allLtListingSlugs()) {
			expect(lithuanian.get(`taxonomy.listing.${slug}`), slug).toBeTruthy();
			expect(lithuanian.get(`taxonomy.profession.${slug}`), slug).toBeTruthy();
			for (const catalog of [en, fr, de, es, it_]) {
				expect(flatten(catalog).get(`taxonomy.listing.${slug}`), slug).toBeTruthy();
			}
		}
		expect(lithuanian.get("taxonomy.listing.ligonines")).toBe("Ligoninės");
		expect(lithuanian.get("taxonomy.profession.odontologijos-klinikos")).toBe(
			"Odontologijos klinika",
		);
	});

	it("write Lithuania's legal pages in Lithuanian", () => {
		const lithuanian = flatten(messagesFor("lt-LT"));
		for (const namespace of [
			"LegalNoticeLt",
			"PrivacyLt",
			"TermsLt",
			"AccessibilityLt",
			"DataLt",
		]) {
			const title = lithuanian.get(`${namespace}.title`);
			expect(title, namespace).toBeTruthy();
			expect(title, namespace).not.toBe(flatten(en).get(`${namespace}.title`));
		}
		expect([...lithuanian.values()].join(" ")).toContain("Valstybinė duomenų apsaugos inspekcija");
	});
});

describe("the Latvian texts", () => {
	it("only override keys of the English catalog", () => {
		const english = flatten(en);
		expect([...flatten(lv).keys()].filter((key) => !english.has(key))).toEqual([]);
	});

	it("name every Latvian listing and kind of place in Latvian, and in every catalog", () => {
		const latvian = flatten(lv);
		for (const slug of allLvListingSlugs()) {
			expect(latvian.get(`taxonomy.listing.${slug}`), slug).toBeTruthy();
			expect(latvian.get(`taxonomy.profession.${slug}`), slug).toBeTruthy();
			for (const catalog of [en, fr, de, es, it_]) {
				expect(flatten(catalog).get(`taxonomy.listing.${slug}`), slug).toBeTruthy();
			}
		}
	});

	it("write Latvia's legal pages, and what a Latvian page prints, in Latvian", () => {
		const latvian = flatten(lv);
		for (const namespace of [
			"LegalNoticeLv",
			"PrivacyLv",
			"TermsLv",
			"AccessibilityLv",
			"DataLv",
		]) {
			const english = [...source.keys()].filter((key) => key.startsWith(`${namespace}.`));
			expect(english.length, namespace).toBeGreaterThan(0);
			expect(english.filter((key) => !latvian.has(key))).toEqual([]);
		}
		for (const key of [
			"PractitionerPage.latvianFacts.gps",
			"PractitionerPage.latvianFacts.pharmacyType",
			"PractitionerPage.professionHeading",
			"PractitionerPage.action.callNotYetOpen",
			"Listing.gpCoverage",
			"Listing.title",
			"HomePage.title",
			"SearchPage.notCoveredTitle",
			"Search.markets.LV",
			"Gdpr.removal.title",
		]) {
			if (source.has(key)) expect(latvian.get(key), key).toBeTruthy();
		}
	});
});

describe("Spain's overrides", () => {
	it("only override keys of the Spanish catalog", () => {
		const spanish = flatten(es);
		expect([...flatten(esES).keys()].filter((key) => !spanish.has(key))).toEqual([]);
	});

	it("name every Spanish listing and kind of centre in Spanish, in every catalog", () => {
		for (const catalog of [es, en, fr, de, it_]) {
			const labels = flatten(catalog);
			for (const slug of allEsTaxonomySlugs()) {
				expect(labels.get(`taxonomy.profession.${slug}`), slug).toBeTruthy();
			}
		}
		const spanish = flatten(es);
		expect(spanish.get("taxonomy.listing.dentistas")).toBe("Dentistas");
		expect(spanish.get("taxonomy.profession.consultorio-local")).toBe("Consultorio local");
	});
});

describe("Italy's overrides", () => {
	it("only override keys of the Italian catalog", () => {
		const italian = flatten(it_);
		expect([...flatten(itIT).keys()].filter((key) => !italian.has(key))).toEqual([]);
	});

	it("name every Italian listing and kind of place in every catalog, in Italian in Italy's", () => {
		for (const catalog of [it_, en, fr, de, es]) {
			const labels = flatten(catalog);
			for (const slug of allItListingSlugs()) {
				expect(labels.get(`taxonomy.listing.${slug}`), slug).toBeTruthy();
				expect(labels.get(`taxonomy.profession.${slug}`), slug).toBeTruthy();
			}
		}
		const italian = flatten(it_);
		expect(italian.get("taxonomy.listing.farmacie")).toBe("Farmacie");
		expect(italian.get("taxonomy.profession.ospedali")).toBe("Ospedale");
	});
});

describe("Germany's overrides", () => {
	it("only override keys of the German catalog", () => {
		const german = flatten(de);
		expect([...flatten(deDE).keys()].filter((key) => !german.has(key))).toEqual([]);
	});

	it("name every German listing and kind of facility, in every catalog", () => {
		for (const catalog of [de, en, fr, es, it_]) {
			const labels = flatten(catalog);
			for (const slug of allDeTaxonomySlugs()) {
				expect(labels.get(`taxonomy.profession.${slug}`), slug).toBeTruthy();
			}
		}
		const german = flatten(de);
		expect(german.get("taxonomy.listing.krankenhaeuser")).toBe("Krankenhäuser");
		expect(german.get("taxonomy.profession.reha-klinik")).toBe("Reha-Klinik");
		// The care homes and hospices (#327): Germany names a care home as it does, not as
		// Switzerland's "Alters- und Pflegeheim", whose kind slug it shares.
		expect(german.get("taxonomy.listing.pflegeheime")).toBe("Pflegeheime");
		expect(german.get("taxonomy.listing.hospize")).toBe("Hospize");
		expect(flatten(messagesFor("de-DE")).get("taxonomy.profession.pflegeheim")).toBe("Pflegeheim");
		expect(flatten(messagesFor("de-CH")).get("taxonomy.profession.pflegeheim")).toBe(
			"Alters- und Pflegeheim",
		);
	});

	it("write Germany's legal pages in German and list every kind of facility", () => {
		const german = flatten(messagesFor("de-DE"));
		expect(german.get("ImpressumDe.title")).toBe("Impressum");
		expect(german.get("PrivacyDe.title")).toBe("Datenschutzerklärung");
		for (const code of DE_DEFAULT_PROFESSIONS) {
			expect(german.get(`DataDe.coverage.kinds.${code}`), code).toBeTruthy();
		}
		// France in German (`/fr-de`) and Austria (`/at`) keep their own texts.
		expect(flatten(messagesFor("de")).get("HomePage.title")).not.toBe(german.get("HomePage.title"));
		expect(flatten(messagesFor("de-AT")).get("HomePage.title")).toMatch(/Österreich/);
		expect(german.get("HomePage.title")).toMatch(/Deutschland/);
	});
});
describe("Switzerland's texts", () => {
	it("only override keys of the German, French and Italian catalogs", () => {
		for (const [overrides, base] of [
			[deCH, de],
			[frCH, fr],
			[itCH, it_],
		] as const) {
			const keys = flatten(base);
			expect([...flatten(overrides).keys()].filter((key) => !keys.has(key))).toEqual([]);
		}
	});

	it("write Swiss Standard German: never an ß, in the German texts or the Swiss ones", () => {
		expect([...flatten(deCH).values()].filter((message) => message.includes("ß"))).toEqual([]);
		const swiss = flatten(messagesFor("de-CH"));
		expect([...swiss.values()].filter((message) => message.includes("ß"))).toEqual([]);
		// The German catalog keeps its ß for Austria and France in German.
		expect([...flatten(messagesFor("de-AT")).values()].some((m) => m.includes("ß"))).toBe(true);
		expect(
			withoutEszett({ street: "Hauptstraße", list: ["groß", 1], nested: { foot: "Fuß" } }),
		).toEqual({ street: "Hauptstrasse", list: ["gross", 1], nested: { foot: "Fuss" } });
	});

	it("name every Swiss listing and kind of facility in every catalog", () => {
		for (const catalog of [de, en, fr, it_, es]) {
			const labels = flatten(catalog);
			for (const slug of allChListingSlugs()) {
				expect(labels.get(`taxonomy.listing.${slug}`), slug).toBeTruthy();
				expect(labels.get(`taxonomy.profession.${slug}`), slug).toBeTruthy();
			}
		}
		expect(messagesFor("de-CH").taxonomy.profession.spital).toBe("Spital");
		expect(messagesFor("fr-CH").taxonomy.profession.spital).toBe("Hôpital");
		expect(messagesFor("it-CH").taxonomy.profession.spital).toBe("Ospedale");
	});

	it("give Italian-speaking Switzerland its own texts, not Italy's", () => {
		expect(messagesFor("it-CH").Metadata.homeTitle).not.toBe(
			messagesFor("it-IT").Metadata.homeTitle,
		);
		expect(JSON.stringify(itCH)).not.toMatch(/Ministero della Salute|Istat|provinc/i);
	});
});

describe("the Estonian texts", () => {
	it("only override keys of the English catalog", () => {
		const english = flatten(en);
		expect([...flatten(ee).keys()].filter((key) => !english.has(key))).toEqual([]);
	});

	it("name every Estonian listing and kind of provider, in every catalog and in Estonian", () => {
		for (const catalog of [en, fr, de, es, it_, ee]) {
			const labels = flatten(catalog);
			for (const slug of allEeTaxonomySlugs()) {
				expect(labels.get(`taxonomy.profession.${slug}`), slug).toBeTruthy();
			}
		}
		const estonian = flatten(ee);
		expect(estonian.get("taxonomy.listing.apteegid")).toBe("Apteegid");
		expect(estonian.get("taxonomy.profession.perearstikeskus")).toBe("Perearstikeskus");
	});

	it("write Estonia's legal pages in Estonian and list every kind of provider", () => {
		const estonian = flatten(messagesFor("et-EE"));
		const english = flatten(en);
		for (const key of ["LegalNoticeEe.title", "PrivacyEe.title", "DataEe.title"]) {
			expect(estonian.get(key), key).toBeTruthy();
			expect(estonian.get(key), key).not.toBe(english.get(key));
		}
		for (const code of EE_DEFAULT_PROFESSIONS) {
			expect(estonian.get(`DataEe.coverage.kinds.${code}`), code).toBeTruthy();
		}
		expect(estonian.get("HomePage.title")).not.toBe(english.get("HomePage.title"));
	});
});

describe("the Norwegian texts", () => {
	it("only override keys of the English catalog", () => {
		const english = flatten(en);
		expect([...flatten(no).keys()].filter((key) => !english.has(key))).toEqual([]);
	});

	it("name every Norwegian listing and kind of establishment, in every catalog and in Norwegian", () => {
		for (const catalog of [en, fr, de, es, it_, no]) {
			const labels = flatten(catalog);
			for (const slug of allNoTaxonomySlugs()) {
				expect(labels.get(`taxonomy.profession.${slug}`), slug).toBeTruthy();
			}
		}
		const norwegian = flatten(no);
		expect(norwegian.get("taxonomy.listing.legekontorer")).toBe("Legekontorer");
		expect(norwegian.get("taxonomy.profession.legekontor")).toBe("Legekontor");
		expect(norwegian.get("taxonomy.listing.apotek")).toBe("Apotek");
	});

	it("write Norway's legal pages in Norwegian and list every kind of establishment", () => {
		const norwegian = flatten(messagesFor("nb-NO"));
		const english = flatten(en);
		for (const key of ["LegalNoticeNo.title", "PrivacyNo.title", "DataNo.title", "TermsNo.title"]) {
			expect(norwegian.get(key), key).toBeTruthy();
			expect(norwegian.get(key), key).not.toBe(english.get(key));
		}
		for (const code of NO_DEFAULT_PROFESSIONS) {
			expect(norwegian.get(`DataNo.coverage.kinds.${code}`), code).toBeTruthy();
		}
		expect(norwegian.get("HomePage.title")).not.toBe(english.get("HomePage.title"));
		// The register's credit names the licence, as NLOD 2.0 asks.
		expect(norwegian.get("DataNo.licence.licenceLink")).toMatch(/NLOD 2\.0/);
	});
});

describe("Ireland's overrides", () => {
	it("only override keys of the English catalog", () => {
		const english = flatten(en);
		expect([...flatten(enIE).keys()].filter((key) => !english.has(key))).toEqual([]);
	});

	it("name every Irish listing and kind of facility in every catalog", () => {
		for (const catalog of [de, en, fr, it_, es]) {
			const labels = flatten(catalog);
			for (const slug of allIeListingSlugs()) {
				expect(labels.get(`taxonomy.listing.${slug}`), slug).toBeTruthy();
				expect(labels.get(`taxonomy.profession.${slug}`), slug).toBeTruthy();
			}
		}
		expect(messagesFor("en-IE").taxonomy.listing.pharmacy).toBe("Pharmacies");
		expect(messagesFor("fr").taxonomy.listing.pharmacy).toBe("Pharmacies");
	});

	it("write Ireland's pages in Irish English, not the UK's, with every kind on the data page", () => {
		const irish = flatten(messagesFor("en-IE"));
		expect(irish.get("HomePage.title")).toMatch(/Ireland/);
		expect(irish.get("HomePage.title")).not.toBe(
			flatten(messagesFor("en-GB")).get("HomePage.title"),
		);
		expect(JSON.stringify(enIE)).not.toMatch(/\bNHS\b|United Kingdom|\bODS\b/);
		expect(irish.get("LegalNoticeIe.title")).toBe("Legal notice");
		for (const code of IE_DEFAULT_PROFESSIONS) {
			expect(irish.get(`DataIe.coverage.kinds.${code}`), code).toBeTruthy();
		}
		// The PSI's condition on advertising, word for word.
		expect(irish.get("DataIe.sources.conditions.0")).toContain(
			"“Not use the information for the principal purpose of advertising or promoting a particular product or service”",
		);
		// The privacy notice never names a host, and keeps the data in the EEA.
		expect(irish.get("PrivacyIe.sections.transfers.body.0")).toContain("European Economic Area");
	});
});

describe("the Slovenian texts", () => {
	it("only override keys of the English catalog", () => {
		const english = flatten(en);
		expect([...flatten(si).keys()].filter((key) => !english.has(key))).toEqual([]);
	});

	it("name every Slovenian listing and kind of doctor in Slovenian, and in every catalog", () => {
		const slovenian = flatten(si);
		for (const slug of allSiListingSlugs()) {
			expect(slovenian.get(`taxonomy.listing.${slug}`), slug).toBeTruthy();
			expect(slovenian.get(`taxonomy.profession.${slug}`), slug).toBeTruthy();
			for (const catalog of [en, fr, de, es, it_]) {
				expect(flatten(catalog).get(`taxonomy.listing.${slug}`), slug).toBeTruthy();
			}
		}
		expect(messagesFor("sl-SI").taxonomy.listing.zobozdravnik).toBe("Zobozdravniki");
	});

	it("say in Slovenian whether a doctor takes new patients, as the insurer's list does", () => {
		const page = messagesFor("sl-SI").PractitionerPage.slovenia;
		expect(page.accepts).not.toBe(messagesFor("en").PractitionerPage.slovenia.accepts);
		expect(page.asOf).toContain("{date}");
		expect(JSON.stringify(si)).not.toMatch(/ÚZIS|ČÚZK|Ministerstvo zdravotnictví|Národní registr/);
	});
});

describe("the Croatian texts", () => {
	it("only override keys of the English catalog", () => {
		const english = flatten(en);
		expect([...flatten(hr).keys()].filter((key) => !english.has(key))).toEqual([]);
	});

	it("name every Croatian listing, kind of doctor and kind of institution in every catalog", () => {
		for (const catalog of [en, fr, de, es, it_, hr]) {
			const messages = flatten(catalog);
			for (const slug of allHrListingSlugs()) {
				expect(messages.get(`taxonomy.listing.${slug}`), slug).toBeTruthy();
			}
			for (const slug of allHrTaxonomySlugs()) {
				expect(messages.get(`taxonomy.profession.${slug}`), slug).toBeTruthy();
			}
			for (const key of ["code", "codeNote", "activities", "areas", "listed", "listedValue"]) {
				expect(messages.get(`PractitionerPage.croatianFacts.${key}`), key).toBeTruthy();
			}
		}
	});

	it("credit HZZO's lists with the sentence of its open licence, and name no Slovenian source", () => {
		const english = flatten(en);
		expect(english.get("DataHr.sources.body")).toContain("Otvorena dozvola");
		expect(JSON.stringify(hr)).not.toMatch(/ZZZS|GURS|Informacijski pooblaščenec/);
		for (const catalog of [en, fr, de, es, it_]) {
			expect(flatten(catalog).get("Search.markets.HR")).toBeTruthy();
		}
	});
});

describe("the Greek texts", () => {
	it("only override keys of the English catalog", () => {
		const english = flatten(en);
		expect([...flatten(cy).keys()].filter((key) => !english.has(key))).toEqual([]);
	});

	it("name every Cypriot listing and kind of facility, in every catalog and in Greek", () => {
		for (const catalog of [en, fr, de, es, it_, cy]) {
			const labels = flatten(catalog);
			for (const slug of allCyTaxonomySlugs()) {
				expect(labels.get(`taxonomy.profession.${slug}`), slug).toBeTruthy();
			}
		}
		const greek = flatten(cy);
		expect(greek.get("taxonomy.listing.farmakeia")).toBe("Φαρμακεία");
		expect(greek.get("taxonomy.listing.kentra-ygeias")).toBe("Κέντρα υγείας");
		expect(greek.get("taxonomy.profession.nosokomeio")).toBe("Νοσοκομείο");
		expect(greek.get("ErrorPages.notFound.title")).toBe("Η σελίδα δεν υπάρχει");
		expect(greek.get("Search.submit")).toBe("Αναζήτηση");
	});

	it("write Cyprus's legal pages in Greek and list every kind of facility", () => {
		const greek = flatten(messagesFor("el-CY"));
		const english = flatten(en);
		for (const key of [
			"LegalNoticeCy.title",
			"PrivacyCy.title",
			"DataCy.title",
			"TermsCy.title",
			"AccessibilityCy.title",
		]) {
			expect(greek.get(key), key).toBeTruthy();
			expect(greek.get(key), key).not.toBe(english.get(key));
		}
		for (const code of CY_DEFAULT_PROFESSIONS) {
			expect(greek.get(`DataCy.coverage.kinds.${code}`), code).toBeTruthy();
			expect(english.get(`DataCy.coverage.kinds.${code}`), code).toBeTruthy();
		}
		expect(greek.get("HomePage.title")).not.toBe(english.get("HomePage.title"));
		// The lists' credit names their licence, as CC BY 4.0 asks.
		expect(greek.get("DataCy.licence.licenceLink")).toMatch(/CC BY 4\.0/);
		// The privacy notice names the Cypriot supervisory authority and law.
		expect(greek.get("PrivacyCy.authorityAddress")).toMatch(/Ιάσονος 1, 1082 Λευκωσία/);
		expect(english.get("PrivacyCy.lead")).toMatch(/125\(I\)\/2018/);
	});

	it("say the north is not covered and claim no hosting certification", () => {
		const greek = flatten(messagesFor("el-CY"));
		expect(greek.get("DataCy.coverage.body.1")).toMatch(/δεν ασκεί πραγματικό έλεγχο/);
		expect(flatten(en).get("DataCy.coverage.body.1")).toMatch(
			/does not exercise effective control/,
		);
		// No hosting certification claimed, no hosting place named.
		for (const [key, value] of flatten(cy)) {
			if (key.startsWith("HomePage.pillars")) expect(value, key).not.toMatch(/HDS/);
		}
	});
});

describe("Sweden's texts", () => {
	it("only override keys of the English catalog", () => {
		const english = flatten(en);
		expect([...flatten(se).keys()].filter((key) => !english.has(key))).toEqual([]);
	});

	it("name every Swedish listing and kind of facility, in every catalog and in Swedish", () => {
		for (const catalog of [en, fr, de, es, it_, se]) {
			const labels = flatten(catalog);
			for (const slug of allSeTaxonomySlugs()) {
				expect(labels.get(`taxonomy.profession.${slug}`), slug).toBeTruthy();
			}
			expect(labels.get("taxonomy.listing.apoteken")).toBeTruthy();
			expect(labels.get("taxonomy.listing.vardcentraler")).toBeTruthy();
		}
		const swedish = flatten(se);
		expect(swedish.get("taxonomy.listing.apoteken")).toBe("Apotek");
		expect(swedish.get("taxonomy.listing.vardcentraler")).toBe("Vårdcentraler");
		expect(swedish.get("taxonomy.profession.oppenvardsapotek")).toBe("Öppenvårdsapotek");
	});

	it("write Sweden's legal pages in Swedish, list every kind and say where health centres are listed", () => {
		const swedish = flatten(messagesFor("sv-SE"));
		const english = flatten(en);
		for (const key of [
			"LegalNoticeSe.title",
			"PrivacySe.title",
			"TermsSe.title",
			"AccessibilitySe.title",
			"DataSe.title",
		]) {
			expect(swedish.get(key), key).toBeTruthy();
			expect(swedish.get(key), key).not.toBe(english.get(key));
		}
		for (const code of SE_DEFAULT_PROFESSIONS) {
			expect(swedish.get(`DataSe.coverage.kinds.${code}`), code).toBeTruthy();
			expect(english.get(`DataSe.coverage.kinds.${code}`), code).toBeTruthy();
		}
		expect(swedish.get("HomePage.title")).not.toBe(english.get("HomePage.title"));
		// Pharmacies everywhere, health centres in Västra Götaland only: said on the home and the data page.
		expect(swedish.get("HomePage.registry.intro")).toMatch(/Västra Götaland/);
		expect(swedish.get("DataSe.coverage.body.0")).toMatch(/Västra Götaland/);
		// The pharmacies' credit names the licence, as CC BY 4.0 asks; IMY is the authority.
		expect(swedish.get("DataSe.licence.licenceLink")).toMatch(/CC BY 4\.0/);
		expect(swedish.get("PrivacySe.authorityLink")).toMatch(/IMY/);
		// The privacy notice never names a host, and keeps the data in the EEA.
		expect(swedish.get("PrivacySe.sections.recipients.body.0")).toContain(
			"Europeiska ekonomiska samarbetsområdet",
		);
	});

	it("give Astryx its words in Swedish and name every market in Swedish", () => {
		const english = flatten(en);
		const swedish = flatten(se);
		const astryx = [...english.keys()].filter((key) => key.startsWith("Astryx."));
		expect(astryx.length).toBeGreaterThan(0);
		expect(astryx.filter((key) => !swedish.has(key))).toEqual([]);
		expect(swedish.get("Astryx.selector.resultCount")).toContain("one {träff} other {träffar}");
		const markets = [...english.keys()].filter((key) => key.startsWith("Search.markets."));
		expect(markets.filter((key) => !swedish.has(key))).toEqual([]);
		expect(swedish.get("Search.markets.LV")).toBe("Lettland");
	});
});

describe("Malta's overrides", () => {
	it("only override keys of the English catalog", () => {
		const english = flatten(en);
		expect([...flatten(enMT).keys()].filter((key) => !english.has(key))).toEqual([]);
	});

	it("name Malta's listing in every catalog", () => {
		for (const catalog of [de, en, fr, it_, es]) {
			const labels = flatten(catalog);
			for (const slug of allMtListingSlugs()) {
				expect(labels.get(`taxonomy.listing.${slug}`), slug).toBeTruthy();
				expect(labels.get(`taxonomy.profession.${slug}`), slug).toBeTruthy();
			}
		}
		expect(messagesFor("en-MT").taxonomy.listing["community-pharmacies"]).toBe(
			"Community pharmacies",
		);
		expect(messagesFor("en").Search.markets.MT).toBe("Malta");
		expect(messagesFor("fr").Search.markets.MT).toBe("Malte");
	});

	it("write Malta's pages for Malta, not the UK's or Ireland's, with every kind on the data page", () => {
		const maltese = flatten(messagesFor("en-MT"));
		expect(maltese.get("HomePage.title")).toMatch(/Malta/);
		expect(JSON.stringify(enMT)).not.toMatch(
			/\bNHS\b|United Kingdom|Ireland|Irish|\bPSI\b|HIQA|\bHSE\b|Eircode|\bcounty\b/i,
		);
		expect(maltese.get("LegalNoticeMt.title")).toBe("Legal notice");
		expect(maltese.get("LegalNoticeMt.lead")).toContain("Cap. 426");
		for (const code of MT_DEFAULT_PROFESSIONS) {
			expect(maltese.get(`DataMt.coverage.kinds.${code}`), code).toBeTruthy();
		}
		// The privacy notice names the IDPC, never a host, and keeps the data in the EEA.
		expect(maltese.get("PrivacyMt.sections.rights.body.1")).toContain(
			"Information and Data Protection Commissioner",
		);
		expect(maltese.get("PrivacyMt.sections.transfers.body.0")).toContain("European Economic Area");
		// The advertising rules the data page records.
		expect(maltese.get("DataMt.sources.conditions.1")).toContain("S.L. 458.32");
		expect(JSON.stringify(messagesFor("en-MT").DataMt)).not.toMatch(/certif/i);
	});
});

describe("the Dutch texts", () => {
	it("only override keys of the English catalog", () => {
		const english = flatten(en);
		expect([...flatten(nl).keys()].filter((key) => !english.has(key))).toEqual([]);
	});

	it("name every Dutch listing and kind of place, in every catalog and in Dutch", () => {
		for (const catalog of [en, fr, de, es, it_, nl]) {
			const labels = flatten(catalog);
			for (const slug of allNlTaxonomySlugs()) {
				expect(labels.get(`taxonomy.profession.${slug}`), slug).toBeTruthy();
			}
			for (const slug of ["apotheek", "ziekenhuis", "buitenpolikliniek", "huisartsenpost"]) {
				expect(labels.get(`taxonomy.listing.${slug}`), slug).toBeTruthy();
			}
		}
		const dutch = flatten(nl);
		expect(dutch.get("taxonomy.listing.apotheek")).toBe("Apotheken");
		expect(dutch.get("taxonomy.listing.ziekenhuis")).toBe("Ziekenhuizen");
		expect(dutch.get("taxonomy.profession.polikliniek")).toBe("Buitenpolikliniek");
		expect(dutch.get("taxonomy.listing.huisartsenpost")).toBe("Huisartsenposten");
		expect(dutch.get("taxonomy.profession.huisartsenspoedpost")).toBe("Huisartsenpost");
		expect(messagesFor("en").Search.markets.NL).toBe("Netherlands");
		expect(messagesFor("fr").Search.markets.NL).toBe("Pays-Bas");
	});

	it("write the Netherlands' legal pages in Dutch, list every kind and credit RIVM as it asks", () => {
		const dutch = flatten(messagesFor("nl-NL"));
		const english = flatten(en);
		for (const key of [
			"LegalNoticeNl.title",
			// "Privacy" is Dutch too.
			"PrivacyNl.lead",
			"TermsNl.title",
			"AccessibilityNl.title",
			"DataNl.title",
		]) {
			expect(dutch.get(key), key).toBeTruthy();
			expect(dutch.get(key), key).not.toBe(english.get(key));
		}
		for (const code of NL_DEFAULT_PROFESSIONS) {
			expect(dutch.get(`DataNl.coverage.kinds.${code}`), code).toBeTruthy();
			expect(english.get(`DataNl.coverage.kinds.${code}`), code).toBeTruthy();
		}
		expect(dutch.get("HomePage.title")).not.toBe(english.get("HomePage.title"));
		expect(dutch.get("LegalNoticeNl.lead")).toMatch(/3:15d/);
		expect(dutch.get("PrivacyNl.authorityLink")).toMatch(/Autoriteit Persoonsgegevens/);
		expect(dutch.get("DataNl.licence.list.0")).toContain("Bron: VZinfo.nl, RIVM");
		// RIVM's map of GP out-of-hours posts, on VZinfo.nl's terms, quoted word for word.
		expect(dutch.get("DataNl.licence.list.1")).toContain(
			"Informatie uit VZinfo.nl is vrij te gebruiken mits duidelijk wordt verwezen naar deze site.",
		);
		expect(english.get("DataNl.licence.list.1")).toContain("InEen");
		// Places, never people: the pharmacists' BIG numbers are never read.
		expect(dutch.get("PrivacyNl.sections.directory.body.1")).toMatch(/BIG/);
		// The privacy notice never names a host, and keeps the data in the EEA.
		expect(dutch.get("PrivacyNl.sections.recipients.body.0")).toContain(
			"Europese Economische Ruimte",
		);
	});

	it("give Astryx its words in Dutch and name every market in Dutch", () => {
		const english = flatten(en);
		const dutch = flatten(nl);
		const astryx = [...english.keys()].filter((key) => key.startsWith("Astryx."));
		expect(astryx.filter((key) => !dutch.has(key))).toEqual([]);
		const markets = [...english.keys()].filter((key) => key.startsWith("Search.markets."));
		expect(markets.filter((key) => !dutch.has(key))).toEqual([]);
		expect(dutch.get("Search.markets.DE")).toBe("Duitsland");
	});
});

describe("the Belgian texts", () => {
	it("only override keys of the English catalog", () => {
		const english = flatten(en);
		for (const overrides of [nlBE, frBE]) {
			expect([...flatten(overrides).keys()].filter((key) => !english.has(key))).toEqual([]);
		}
	});

	it("name every Belgian listing in every catalog, in Dutch on /be and in French on /be-fr", () => {
		for (const catalog of [
			en,
			fr,
			de,
			es,
			it_,
			mergeMessages(nl, nlBE as Record<string, unknown>),
		]) {
			const labels = flatten(catalog);
			for (const slug of allBeListingSlugs()) {
				expect(labels.get(`taxonomy.profession.${slug}`), slug).toBeTruthy();
				expect(labels.get(`taxonomy.listing.${slug}`), slug).toBeTruthy();
			}
		}
		expect(flatten(messagesFor("nl-BE")).get("taxonomy.listing.woonzorgcentra")).toBe(
			"Woonzorgcentra",
		);
		expect(flatten(messagesFor("fr-BE")).get("taxonomy.listing.woonzorgcentra")).toBe(
			"Maisons de repos",
		);
		// Belgium is named in every catalog that names the markets.
		for (const catalog of [en, fr, de, es, it_, nl, cz, ee, pl, no, fi, lt, si, cy, lv, se, hr]) {
			expect(flatten(catalog).get("Search.markets.BE")).toBeTruthy();
		}
		expect(messagesFor("en").Search.markets.BE).toBe("Belgium");
		expect(messagesFor("nl-BE").Search.markets.BE).toBe("België");
		expect(messagesFor("fr-BE").Search.markets.BE).toBe("Belgique");
	});

	it("write Belgium's legal pages in Dutch and in French, under Belgian law", () => {
		const english = flatten(en);
		for (const locale of ["nl-BE", "fr-BE"] as const) {
			const texts = flatten(messagesFor(locale));
			for (const key of [
				"LegalNoticeBe.lead",
				"PrivacyBe.lead",
				"TermsBe.lead",
				"AccessibilityBe.lead",
				"DataBe.lead",
				"AboutPage.lead",
				"HomePage.title",
			]) {
				expect(texts.get(key), `${locale} ${key}`).toBeTruthy();
				expect(texts.get(key), `${locale} ${key}`).not.toBe(english.get(key));
			}
			expect(texts.get("LegalNoticeBe.lead"), locale).toMatch(/XII\.6/);
			for (const code of BE_DEFAULT_PROFESSIONS) {
				expect(texts.get(`DataBe.coverage.kinds.${code}`), `${locale} ${code}`).toBeTruthy();
			}
			// What is not covered yet is said plainly: Brussels' and Wallonia's hospitals.
			expect(texts.get("DataBe.coverage.notCovered.0"), locale).toMatch(/Bru[sx]+el/);
			expect(texts.get("AboutPage.sections.what.body.0"), locale).toMatch(/Bru[sx]+el/);
			// The practitioners' ruling of the Data Protection Authority.
			expect(texts.get("PrivacyBe.sections.people.body.0"), locale).toContain("149/2023");
		}
		expect(flatten(messagesFor("nl-BE")).get("PrivacyBe.authorityLink")).toMatch(
			/Gegevensbeschermingsautoriteit/,
		);
		expect(flatten(messagesFor("fr-BE")).get("PrivacyBe.authorityLink")).toMatch(
			/Autorité de protection des données/,
		);
		// Nothing about the Netherlands or France slips through the overrides.
		for (const [locale, foreign] of [
			["nl-BE", /\b(?:IGJ|RIVM|KvK|BIG-register|Nederland)\b/],
			["fr-BE", /\b(?:RPPS|Ameli|Carte Vitale|Pro Santé Connect|en France)\b/],
		] as const) {
			const texts = flatten(messagesFor(locale));
			const leaks = ["HomePage.title", "HomePage.lead", "Metadata.description", "AboutPage.lead"]
				.map((key) => texts.get(key) ?? "")
				.filter((text) => foreign.test(text));
			expect(leaks, locale).toEqual([]);
		}
	});
});

describe("the Danish texts", () => {
	it("only override keys of the English catalog", () => {
		const english = flatten(en);
		expect([...flatten(da).keys()].filter((key) => !english.has(key))).toEqual([]);
	});

	it("name every Danish listing and kind of pharmacy, in every catalog and in Danish", () => {
		for (const catalog of [en, fr, de, es, it_, da]) {
			const labels = flatten(catalog);
			for (const slug of allDkTaxonomySlugs()) {
				const label =
					labels.get(`taxonomy.profession.${slug}`) ?? labels.get(`taxonomy.listing.${slug}`);
				expect(label, slug).toBeTruthy();
			}
			expect(labels.get("taxonomy.listing.apoteker")).toBeTruthy();
		}
		const danish = flatten(da);
		expect(danish.get("taxonomy.listing.apoteker")).toBe("Apoteker");
		expect(danish.get("taxonomy.profession.apoteksfilial")).toBe("Apoteksfilial");
		// Denmark is named in every catalog that names the markets.
		for (const catalog of [en, fr, de, es, it_, nl, cz, ee, pl, no, fi, lt, si, cy, lv, se, hr]) {
			expect(flatten(catalog).get("Search.markets.DK")).toBeTruthy();
		}
		expect(messagesFor("en").Search.markets.DK).toBe("Denmark");
		expect(messagesFor("fr").Search.markets.DK).toBe("Danemark");
		expect(messagesFor("da-DK").Search.markets.DK).toBe("Danmark");
	});

	it("write Denmark's legal pages in Danish, list every kind and credit the Medicines Agency as it asks", () => {
		const danish = flatten(messagesFor("da-DK"));
		const english = flatten(en);
		for (const key of [
			"LegalNoticeDk.title",
			"PrivacyDk.lead",
			"TermsDk.title",
			"AccessibilityDk.title",
			"DataDk.title",
			"HomePage.title",
			"AboutPage.lead",
		]) {
			expect(danish.get(key), key).toBeTruthy();
			expect(danish.get(key), key).not.toBe(english.get(key));
		}
		for (const code of DK_DEFAULT_PROFESSIONS) {
			expect(danish.get(`DataDk.coverage.kinds.${code}`), code).toBeTruthy();
			expect(english.get(`DataDk.coverage.kinds.${code}`), code).toBeTruthy();
		}
		expect(danish.get("LegalNoticeDk.lead")).toMatch(/e-handelslovens § 7/);
		expect(danish.get("PrivacyDk.authorityLink")).toBe("Datatilsynet");
		// The permission, word for word, and the credit it asks for.
		expect(danish.get("DataDk.licence.body.0")).toContain(
			"hvis du udtrykkeligt angiver Lægemiddelstyrelsen som kilde",
		);
		expect(danish.get("DataDk.licence.list.0")).toContain("Kilde: Lægemiddelstyrelsen");
		// Places, never people: the pharmacist who holds the licence is never named.
		expect(danish.get("PrivacyDk.sections.directory.body.1")).toMatch(/farmaceut/);
		// The privacy notice never names a host, keeps the data in the EEA, and describes no
		// language cookie (the site sets none).
		expect(danish.get("PrivacyDk.sections.recipients.body.0")).toContain(
			"Det Europæiske Økonomiske Samarbejdsområde",
		);
		expect(danish.get("PrivacyDk.sections.technical.body.0")).not.toMatch(/sprog/);
	});
});

describe("the Slovak texts", () => {
	it("only override keys of the English catalog", () => {
		const english = flatten(en);
		expect([...flatten(sk).keys()].filter((key) => !english.has(key))).toEqual([]);
	});

	it("name every Slovak listing and kind of facility, in every catalog and in Slovak", () => {
		for (const catalog of [en, fr, de, es, it_, sk]) {
			const labels = flatten(catalog);
			for (const slug of allSkTaxonomySlugs()) {
				const label =
					labels.get(`taxonomy.profession.${slug}`) ?? labels.get(`taxonomy.listing.${slug}`);
				expect(label, slug).toBeTruthy();
			}
			expect(labels.get("taxonomy.listing.lekarne")).toBeTruthy();
		}
		const slovak = flatten(sk);
		expect(slovak.get("taxonomy.listing.lekarne")).toBe("Lekárne");
		expect(slovak.get("taxonomy.profession.vseobecna-ambulancia-pre-dospelych")).toBe(
			"Všeobecná ambulancia pre dospelých",
		);
		// Slovakia is named in every catalog that names the markets.
		for (const catalog of [
			en,
			fr,
			de,
			es,
			it_,
			nl,
			cz,
			ee,
			pl,
			no,
			fi,
			lt,
			si,
			cy,
			lv,
			se,
			hr,
			da,
			isIS,
		]) {
			expect(flatten(catalog).get("Search.markets.SK")).toBeTruthy();
		}
		expect(messagesFor("en").Search.markets.SK).toBe("Slovakia");
		expect(messagesFor("fr").Search.markets.SK).toBe("Slovaquie");
		expect(messagesFor("sk-SK").Search.markets.SK).toBe("Slovensko");
	});

	it("say that only two of the eight regions are covered", () => {
		const slovak = flatten(messagesFor("sk-SK"));
		for (const key of [
			"HomePage.hook",
			"HomePage.registry.intro",
			"AboutPage.sections.what.body.0",
			"Listing.hubLead",
			"DataSk.coverage.body.0",
			"LegalNoticeSk.sections.service.body.0",
		]) {
			expect(slovak.get(key), key).toMatch(/šesť|dva z ôsmich|len dva|Len dva/);
		}
		expect(slovak.get("SearchPage.regionalGapBody")).toContain("{areas}");
		expect(slovak.get("DataSk.coverage.uncovered")).toContain("{regions}");
	});

	it("write Slovakia's legal pages in Slovak, name the ÚOOÚ and credit both regions", () => {
		const slovak = flatten(messagesFor("sk-SK"));
		const english = flatten(en);
		for (const key of [
			"LegalNoticeSk.title",
			"PrivacySk.lead",
			"TermsSk.title",
			"AccessibilitySk.title",
			"DataSk.title",
			"HomePage.title",
			"AboutPage.lead",
		]) {
			expect(slovak.get(key), key).toBeTruthy();
			expect(slovak.get(key), key).not.toBe(english.get(key));
		}
		for (const code of SK_DEFAULT_PROFESSIONS) {
			expect(slovak.get(`DataSk.coverage.kinds.${code}`), code).toBeTruthy();
			expect(english.get(`DataSk.coverage.kinds.${code}`), code).toBeTruthy();
		}
		expect(slovak.get("LegalNoticeSk.lead")).toMatch(/§ 4 zákona č\. 22\/2004 Z\. z\./);
		expect(slovak.get("PrivacySk.authorityAddress")).toMatch(/^Úrad na ochranu osobných údajov/);
		expect(slovak.get("PrivacySk.lead")).toContain("zákona č. 18/2018 Z. z.");
		// Facilities, never people: the professional representative and mobile numbers are never read.
		expect(slovak.get("PrivacySk.sections.directory.body.2")).toMatch(/odborný zástupca/);
		expect(slovak.get("PrivacySk.sections.directory.body.2")).toMatch(/mobilné/);
		// The article 14 notice and the objection of the person a facility is named after.
		expect(slovak.get("PrivacySk.sections.directory.body.6")).toMatch(/čl\. 14 ods\. 5 písm\. b\)/);
		expect(slovak.get("PrivacySk.sections.objection.body.0")).toMatch(/meno zariadenie nesie/);
		// The privacy notice never names a host and keeps the data in the EEA.
		expect(slovak.get("PrivacySk.sections.recipients.body.0")).toContain(
			"Európskom hospodárskom priestore",
		);
	});
});
describe("the Icelandic texts", () => {
	it("only override keys of the English catalog", () => {
		const english = flatten(en);
		expect([...flatten(isIS).keys()].filter((key) => !english.has(key))).toEqual([]);
	});

	it("name every Icelandic listing and kind of place, in every catalog and in Icelandic", () => {
		for (const catalog of [en, fr, de, es, it_, isIS]) {
			const labels = flatten(catalog);
			for (const slug of allIsTaxonomySlugs()) {
				const label =
					labels.get(`taxonomy.profession.${slug}`) ?? labels.get(`taxonomy.listing.${slug}`);
				expect(label, slug).toBeTruthy();
			}
		}
		const icelandic = flatten(isIS);
		expect(icelandic.get("taxonomy.listing.lyfjabudir")).toBe("Apótek");
		expect(icelandic.get("taxonomy.listing.laeknastodvar")).toBe("Læknastöðvar");
		expect(icelandic.get("taxonomy.profession.lyfjautibuid")).toBe("Lyfjaútibú");
		// Iceland is named in every catalog that names the markets.
		for (const catalog of [
			en,
			fr,
			de,
			es,
			it_,
			nl,
			cz,
			ee,
			pl,
			no,
			fi,
			lt,
			si,
			cy,
			lv,
			se,
			hr,
			da,
			sk,
		]) {
			expect(flatten(catalog).get("Search.markets.IS")).toBeTruthy();
		}
		expect(messagesFor("en").Search.markets.IS).toBe("Iceland");
		expect(messagesFor("fr").Search.markets.IS).toBe("Islande");
		expect(messagesFor("is-IS").Search.markets.IS).toBe("Ísland");
	});

	it("write Iceland's legal pages in Icelandic, list every kind and cite the Medicines Agency's subpages as it asks", () => {
		const icelandic = flatten(messagesFor("is-IS"));
		const english = flatten(en);
		for (const key of [
			"LegalNoticeIs.title",
			"PrivacyIs.lead",
			"TermsIs.title",
			"AccessibilityIs.title",
			"DataIs.title",
			"HomePage.title",
			"AboutPage.lead",
		]) {
			expect(icelandic.get(key), key).toBeTruthy();
			expect(icelandic.get(key), key).not.toBe(english.get(key));
		}
		for (const code of IS_DEFAULT_PROFESSIONS) {
			expect(icelandic.get(`DataIs.coverage.kinds.${code}`), code).toBeTruthy();
			expect(english.get(`DataIs.coverage.kinds.${code}`), code).toBeTruthy();
		}
		expect(icelandic.get("LegalNoticeIs.lead")).toMatch(/lög nr\. 30\/2002/);
		expect(icelandic.get("PrivacyIs.authorityLink")).toBe("Persónuvernd");
		// The permission, word for word, and the credit it asks for.
		expect(icelandic.get("DataIs.licence.body.0")).toContain(
			"svo framarlega sem vísað er í heimildir á viðeigandi undirsíður",
		);
		expect(icelandic.get("DataIs.licence.list.0")).toContain("Heimild: Lyfjastofnun");
		expect(icelandic.get("DataIs.licence.list.0")).toContain("island.is/s/lyfjastofnun/apotek");
		// Places, never people: the pharmacist who holds the licence is never read.
		expect(icelandic.get("PrivacyIs.sections.directory.body.1")).toMatch(/lyfsöluleyfishafi/);
		// The privacy notice never names a host, keeps the data in the EEA, and describes no
		// language cookie (the site sets none).
		expect(icelandic.get("PrivacyIs.sections.recipients.body.0")).toContain(
			"Evrópska efnahagssvæðisins",
		);
		expect(icelandic.get("PrivacyIs.sections.technical.body.0")).not.toMatch(/tungumál/);
	});
});
