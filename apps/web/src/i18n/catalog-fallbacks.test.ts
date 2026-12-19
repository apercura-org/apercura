import { type MessageFormatElement, parse, TYPE } from "@formatjs/icu-messageformat-parser";
import { describe, expect, it } from "vitest";
import { forMarket } from "~/lib/market-messages";
import at from "../../messages/at.json";
import cy from "../../messages/cy.json";
import cz from "../../messages/cz.json";
import da from "../../messages/da.json";
import de from "../../messages/de.json";
import deCH from "../../messages/de-CH.json";
import deDE from "../../messages/de-DE.json";
import ee from "../../messages/ee.json";
import en from "../../messages/en.json";
import es from "../../messages/es.json";
import esES from "../../messages/es-ES.json";
import fi from "../../messages/fi.json";
import fr from "../../messages/fr.json";
import frBE from "../../messages/fr-BE.json";
import frCH from "../../messages/fr-CH.json";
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
import { messagesFor } from "./catalogs";
import { CATALOG_LANGUAGES, LOCALES, type Locale, type MarketCountry, marketOf } from "./locales";

/*
 * A catalog that is not English falls back to the English source for every key it lacks
 * (`messagesFor`): Czechia's is the English catalog with the Czech texts on top, Austria's the
 * German one with Austria's overrides. These tests make sure no message a locale's pages read
 * comes from that fallback, so an English sentence never shows on a Czech or Polish page.
 */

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

const source = flatten(en);

/** The catalogs written in a locale's language, over the English source (as `messagesFor` merges them). */
const OWN_LAYERS: Readonly<Record<Exclude<Locale, "en" | "en-GB" | "en-IE" | "en-MT">, unknown[]>> =
	{
		fr: [fr],
		de: [de],
		es: [es],
		it: [it_],
		"de-AT": [de, at],
		"de-DE": [de, deDE],
		"de-CH": [de, deCH],
		"es-ES": [es, esES],
		"it-IT": [it_, itIT],
		"fr-CH": [fr, frCH],
		"it-CH": [it_, itCH],
		"cs-CZ": [cz],
		"et-EE": [ee],
		"pl-PL": [pl],
		"nb-NO": [no],
		"fi-FI": [fi],
		"lt-LT": [lt],
		"sl-SI": [si],
		"el-CY": [cy],
		"lv-LV": [lv],
		"sv-SE": [se],
		"hr-HR": [hr],
		"nl-NL": [nl],
		"nl-BE": [nl, nlBE],
		"fr-BE": [fr, frBE],
		"da-DK": [da],
		"sk-SK": [sk],
		"is-IS": [isIS],
	};

/** Market suffixes of the namespaces of a market's own pages (`PrivacyCz`, `DataSe`, `ImpressumAt`). */
const LEGAL_NAMESPACE =
	/^(?:LegalNotice|Impressum|Privacy|Terms|Accessibility|Data)(At|Gb|Cz|Es|It|De|Ch|Ee|Pl|No|Ie|Fi|Lt|Si|Cy|Lv|Se|Mt|Hr|Nl|Be|Sk|Dk|Is)$/;

/**
 * Parts of the catalog only some markets' pages read, by key prefix (the longest prefix wins).
 * A key under none of them is read by every market's pages.
 */
const MARKETS_OF: Readonly<Record<string, readonly MarketCountry[]>> = {
	// France's own pages: its legal pages, its guides, and its registries' vocabulary of a person
	// (RPPS modes and roles, Assurance Maladie sectors); Austria's doctors carry titles too.
	LegalPage: ["FR"],
	PrivacyPage: ["FR"],
	TermsPage: ["FR"],
	// What the two pages above say of each module of the practitioner space.
	LegalModules: ["FR"],
	AccessibilityPage: ["FR"],
	DataPage: ["FR"],
	Guides: ["FR"],
	// The locum fee split calculator and its link on the practitioners' page.
	Retrocession: ["FR"],
	PublicTools: ["FR"],
	"taxonomy.mode": ["FR"],
	"taxonomy.role": ["FR"],
	"taxonomy.billingSector": ["FR"],
	"taxonomy.billingAgreement": ["FR"],
	"taxonomy.optam": ["FR"],
	"taxonomy.title": ["FR", "AT"],
	// France's register block (`getRegistryFigures`): the professions only France imports and
	// its total; and the Ameli directory as a phone's source (#290) and an address's (#370), only
	// French pages have.
	"HomePage.registry.physiotherapists": ["FR"],
	"HomePage.registry.chiropodists": ["FR"],
	"HomePage.registry.speechTherapists": ["FR"],
	"HomePage.registry.orthoptists": ["FR"],
	"HomePage.registry.total": ["FR"],
	// The professions France imports since the protected titles were added (2026-12-19): their
	// home figures, the protected-title notice, the fees of a profession without agreement facts
	// and the specialties a psychologist or an osteopath declares.
	"HomePage.registry.footOrthotists": ["FR"],
	"HomePage.registry.occupationalTherapists": ["FR"],
	"HomePage.registry.dietitians": ["FR"],
	"HomePage.registry.psychomotorTherapists": ["FR"],
	"HomePage.registry.psychologists": ["FR"],
	"HomePage.registry.osteopaths": ["FR"],
	"HomePage.registry.psychotherapists": ["FR"],
	"HomePage.registry.chiropractors": ["FR"],
	"Practitioner.protectedTitle": ["FR"],
	"PractitionerPage.fees.headingOwn": ["FR"],
	"PractitionerPage.fees.fromOwnerFees": ["FR"],
	"PractitionerPage.declaredSpecialties": ["FR"],
	"PractitionerPage.declaredSpecialtiesNote": ["FR"],
	"Profile.expertise": ["FR"],
	"Editor.specialties": ["FR"],
	"PractitionerPage.phoneSource": ["FR"],
	"PractitionerPage.addressSource": ["FR"],
	// The practitioner landing still tells France's story (RPPS numbers, Pro Santé Connect, French
	// medical ethics): another market needs a text of its own, not a translation of France's.
	"ProPage.title": ["FR"],
	"ProPage.lead": ["FR"],
	"ProPage.search": ["FR"],
	"ProPage.stepsHeading": ["FR"],
	"ProPage.steps": ["FR"],
	"ProPage.sampleHeading": ["FR"],
	"ProPage.sampleNote": ["FR"],
	"ProPage.factsHeading": ["FR"],
	"ProPage.facts": ["FR"],
	// Online booking, and the agenda and team that run it, only France has (`features.booking`);
	// so does a claim through Pro Santé Connect (`features.eIdentityClaim`).
	booking: ["FR"],
	Agenda: ["FR"],
	PatientMessages: ["FR"],
	"auth.app.nav.patientMessages": ["FR"],
	// Rounds of home visits, part of the agenda.
	HomeRounds: ["FR"],
	Team: ["FR"],
	// Appointments held by video are part of online booking.
	Teleconsultation: ["FR"],
	"ScheduleEditor.agenda": ["FR"],
	// Shown where there is online booking only (`notificationsOffered`).
	Notifications: ["FR"],
	// The family doctor a patient declares (médecin traitant) is France's.
	"Schedule.newPatients.familyDoctor": ["FR"],
	"Schedule.newPatients.notFamilyDoctor": ["FR"],
	// Replacements between practitioners: France's professions and the rules of its Ordres.
	Locum: ["FR"],
	LocumContract: ["FR"],
	LocumHandover: ["FR"],
	LocumRules: ["FR"],
	"auth.app.nav.locum": ["FR"],
	// Collaborations and successions: the same professions, the same rules.
	Openings: ["FR"],
	OpeningRules: ["FR"],
	OpeningsPage: ["FR"],
	// Reminders by text message, with the booking they are about.
	Sms: ["FR"],
	// The alerts about new patients, offered on France's pages only (`newPatientAlertsOffered`).
	NewPatientAlerts: ["FR"],
	// Announcements, printed on France's pages and edited in its space only (`announcementsShown`).
	Announcements: ["FR"],
	Territories: ["FR"],
	// The files given back as open data are France's.
	OpenDataPage: ["FR"],
	"auth.app.nav.openings": ["FR"],
	// Messages between professionals: open to the pages claimed in France.
	Messaging: ["FR"],
	"auth.app.nav.messages": ["FR"],
	// Paid services are sold to practices in France only (`billingOffered`).
	Billing: ["FR"],
	"emails.billingCapReached": ["FR"],
	// The phone assistant books in France's agendas and gives France's emergency numbers.
	VoiceAssistant: ["FR"],
	"auth.app.nav.assistant": ["FR"],
	// The replacement a practitioner's page names, which only an engagement enters.
	"Schedule.replaced": ["FR"],
	"Schedule.replacedDay": ["FR"],
	"Schedule.replacedDates": ["FR"],
	"Schedule.replacedSome": ["FR"],
	"Schedule.replacedByStudent": ["FR"],
	"auth.app.licence": ["FR"],
	"emails.licenceApproved": ["FR"],
	"emails.licenceRefused": ["FR"],
	"emails.licenceRevoked": ["FR"],
	"emails.licenceReminder": ["FR"],
	// Practice sites are France's: their legal notice, and the rules the editor recalls
	// (`practiceSitesOffered`).
	"auth.app.nav.practiceSite": ["FR"],
	PracticeSite: ["FR"],
	PracticeSiteEditor: ["FR"],
	// Establishments managed by their structure are France's (`structuresOffered`), and so are the
	// emails to their team and their professionals.
	"auth.app.nav.structures": ["FR"],
	"auth.security.data.structureEffect": ["FR"],
	"Claim.documents.kind.structure_mandate": ["FR"],
	"Claim.structure": ["FR"],
	// A code sent by post to the register's address: France's claim policy only.
	ClaimLetter: ["FR"],
	"Claim.methods.letter": ["FR"],
	"emails.claimLetterSent": ["FR"],
	"emails.claimLetterReminder": ["FR"],
	"emails.claimLetterReturned": ["FR"],
	"emails.claimLetterCancelled": ["FR"],
	"Establishment.structure": ["FR"],
	"PractitionerPage.structures": ["FR"],
	Structures: ["FR"],
	StructureAgendas: ["FR"],
	"emails.structureInvitation": ["FR"],
	"emails.structureSuperseded": ["FR"],
	"emails.structureTeamInvitation": ["FR"],
	"emails.structureVerified": ["FR"],
	Invitation: ["FR"],
	"Onboarding.steps.booking": ["FR"],
	"Claim.psc": ["FR"],
	// The poster is printed in French whatever the locale (`pro/partager/affiche`).
	"Share.poster.sheet": ["FR"],
	// Pharmacies on duty: the markets with a duty rota (`DUTY_MARKETS`).
	Duty: ["CY", "ES", "IT"],
	// The guide pages of on-duty pharmacies: each market's own channels, rules and numbers
	// (`DUTY_INFO`), read by its own pages only; `DutyInfo` by every market's.
	"DutyMarkets.FR": ["FR"],
	"DutyMarkets.AT": ["AT"],
	"DutyMarkets.GB": ["GB"],
	"DutyMarkets.CZ": ["CZ"],
	"DutyMarkets.ES": ["ES"],
	"DutyMarkets.IT": ["IT"],
	"DutyMarkets.DE": ["DE"],
	"DutyMarkets.CH": ["CH"],
	"DutyMarkets.EE": ["EE"],
	"DutyMarkets.PL": ["PL"],
	"DutyMarkets.NO": ["NO"],
	"DutyMarkets.IE": ["IE"],
	"DutyMarkets.FI": ["FI"],
	"DutyMarkets.LT": ["LT"],
	"DutyMarkets.SI": ["SI"],
	"DutyMarkets.CY": ["CY"],
	"DutyMarkets.LV": ["LV"],
	"DutyMarkets.SE": ["SE"],
	"DutyMarkets.MT": ["MT"],
	"DutyMarkets.HR": ["HR"],
	"DutyMarkets.NL": ["NL"],
	"DutyMarkets.BE": ["BE"],
	"DutyMarkets.DK": ["DK"],
	"DutyMarkets.SK": ["SK"],
	"DutyMarkets.IS": ["IS"],
	// The about page's market-neutral texts, read where the catalog's own about text is France's
	// (`aboutReadsMarketTexts`).
	"AboutPage.market": ["AT", "DE", "CH", "GB", "IE", "MT", "ES", "IT"],
	// Switzerland's coverage page.
	SwissCoverage: ["CH"],
	// The facts a market's establishment pages print from its own registers.
	"PractitionerPage.swiss": ["CH"],
	"PractitionerPage.germanFacts": ["DE"],
	"PractitionerPage.latvianFacts": ["LV"],
	"PractitionerPage.slovenia": ["SI"],
	"PractitionerPage.estonianFacts": ["EE"],
	"PractitionerPage.polish": ["PL"],
	"PractitionerPage.norwegianFacts": ["NO"],
	"PractitionerPage.irish": ["IE"],
	"PractitionerPage.finnishFacts": ["FI"],
	"PractitionerPage.cypriotFacts": ["CY"],
	"PractitionerPage.dutchFacts": ["NL"],
	"PractitionerPage.belgianFacts": ["BE"],
	"PractitionerPage.danishFacts": ["DK"],
	"PractitionerPage.icelandicFacts": ["IS"],
	"PractitionerPage.croatianFacts": ["HR"],
	"PractitionerPage.slovakFacts": ["SK"],
	"PractitionerPage.swedishFacts": ["SE"],
	"PractitionerPage.britishFacts": ["GB"],
	"PractitionerPage.licensedServices": ["LT"],
	"PractitionerPage.facilityType": ["IT"],
	"PractitionerPage.beds": ["IT", "PL"],
	// What a listing covers when it does not cover the whole market (`listingCoverageOf`).
	"Listing.pharmacyCoverage": ["DE"],
	"Listing.careHomeCoverage": ["DE"],
	"Listing.hospiceCoverage": ["DE"],
	"Listing.gpCoverage": ["LV"],
	"Listing.healthCentreCoverage": ["SE"],
	// Croatia's listings of institutions, and its places' counts of doctors and institutions.
	"Listing.croatian": ["HR"],
	// France's listings of establishments of FINESS+, its places' counts of pages, and what an
	// establishment's own page says without practitioners (#323): establishment pages are
	// France's only (`/etablissement`).
	"Listing.establishments": ["FR"],
	"Establishment.metaDescriptionOwn": ["FR"],
	"Establishment.metaDescriptionOwnShort": ["FR"],
	"Establishment.metaDescriptionOwnNoPlace": ["FR"],
	"Establishment.leadOwn": ["FR"],
	"Establishment.leadOwnNoPlace": ["FR"],
	"Establishment.specialties": ["FR"],
	"Establishment.action.callDirect": ["FR"],
	"Establishment.sourceFiness": ["FR"],
	"Establishment.sourceFinessAmeli": ["FR"],
	// A place with its preposition, where a province shares its chief town's name (`placeInText`).
	"Listing.placeIn": ["BE"],
	// The areas a market's sources leave out, said by its search and listings (`AREA_GAPS`, #347).
	"AreaGap.cyNorth": ["CY"],
	"AreaGap.aland": ["FI"],
	"AreaGap.beBrussels": ["BE"],
	"AreaGap.beGermanCommunity": ["BE"],
	// A registry's name or publisher in a page's language, on the data and privacy pages of the
	// markets that print it (`inPageLanguage`, `components/legal-page.tsx`).
	"Institutional.registries.cz-nrpzs": ["CZ"],
	"Institutional.registries.at-wien": ["AT"],
	"Institutional.registries.at-sbg": ["AT"],
	"Institutional.registries.at-sbg-zahn": ["AT"],
	"Institutional.registries.geonames": [
		"AT",
		"BE",
		"CY",
		"DK",
		"EE",
		"FI",
		"IS",
		"IT",
		"LT",
		"LV",
		"NL",
		"SE",
	],
	"Institutional.registries.be-geonames": ["BE"],
	"Institutional.registries.be-inami-mm": ["BE"],
	// Read by no locale's pages: the root page outside every market (in English and French), the
	// development gallery (`/_ui`, not served in production), and the platform staff's screens.
	International: [],
	Gallery: [],
	Admin: [],
	"auth.app.nav.adminLicences": [],
	"auth.app.nav.adminFigures": [],
	"auth.app.nav.adminApi": [],
	"auth.app.nav.adminOptouts": [],
	// The API for professionals' software: France's pages, and our own administrators' screens.
	ProApi: ["FR"],
	"ProApi.admin": [],
	"emails.adminLicences": [],
	"auth.app.nav.adminLetters": [],
	"emails.adminLetters": [],
	"Claim.identifiers": [],
};

/** True when the pages of `market` read the message `key`. */
function readBy(key: string, market: MarketCountry): boolean {
	const namespace = key.split(".")[0] ?? "";
	const legal = LEGAL_NAMESPACE.exec(namespace);
	if (legal) return legal[1]?.toUpperCase() === market;
	const parts = key.split(".");
	for (let length = parts.length; length > 0; length--) {
		const markets = MARKETS_OF[parts.slice(0, length).join(".")];
		if (markets) return markets.includes(market);
	}
	return true;
}

/**
 * Messages a catalog may leave to the English source, by key: nothing in them is a word of any
 * language. Kept short and explained, one reason each.
 */
const LANGUAGE_NEUTRAL: ReadonlySet<string> = new Set([
	// The brand's name, printed on a page's badge.
	"Share.badge.brand",
]);

/**
 * Messages one catalog leaves to the English source on purpose, by locale, each with its reason.
 */
const LEFT_TO_ENGLISH: Readonly<Partial<Record<Locale, ReadonlySet<string>>>> = {
	// Cyprus's texts claim no hosting certification (catalogs.test.ts): the HDS pillar shows only
	// when the deployment names an HDS-certified host (`getPillars`).
	"el-CY": new Set([
		"HomePage.pillars.hostedInFrance.title",
		"HomePage.pillars.hostedInFrance.description",
	]),
};

/** True when a message is only arguments, numbers and punctuation ("{count, number}/{limit, number}"). */
function hasNoWords(message: string): boolean {
	const words: string[] = [];
	const walk = (elements: MessageFormatElement[]) => {
		for (const element of elements) {
			if (element.type === TYPE.literal) words.push(element.value);
			if (element.type === TYPE.plural || element.type === TYPE.select) {
				for (const option of Object.values(element.options)) walk(option.value);
			}
			if (element.type === TYPE.tag) walk(element.children);
		}
	};
	walk(parse(message, { ignoreTag: false }));
	return !/\p{L}/u.test(words.join(""));
}

const TRANSLATED = LOCALES.filter(
	(locale) => CATALOG_LANGUAGES[locale] !== "en",
) as (keyof typeof OWN_LAYERS)[];

describe.each(TRANSLATED)("the %s catalog", (locale) => {
	const market = marketOf(locale);
	const own = new Set(OWN_LAYERS[locale].flatMap((layer) => [...flatten(layer).keys()]));
	// What the locale's pages and client islands receive: other markets' listing labels pruned.
	const read = flatten(forMarket(messagesFor(locale) as Record<string, unknown>, market));

	it("falls back to the English source for no message its pages read", () => {
		const fallbacks = [...read.keys()].filter(
			(key) =>
				!own.has(key) &&
				readBy(key, market) &&
				!LANGUAGE_NEUTRAL.has(key) &&
				!LEFT_TO_ENGLISH[locale]?.has(key) &&
				!hasNoWords(source.get(key) ?? ""),
		);
		expect(fallbacks).toEqual([]);
	});
});

/** The arguments of a message directly followed by a number, through every plural and select branch. */
function argumentsBeforeNumbers(message: string): string[] {
	const found: string[] = [];
	const isNumber = (element: MessageFormatElement | undefined) =>
		element?.type === TYPE.pound || element?.type === TYPE.number || element?.type === TYPE.plural;
	const walk = (elements: MessageFormatElement[]) => {
		for (const [index, element] of elements.entries()) {
			if (element.type === TYPE.argument) {
				const next = elements[index + 1];
				const spaced = next?.type === TYPE.literal && /^[\s ]*$/.test(next.value);
				if (isNumber(next) || (spaced && isNumber(elements[index + 2]))) found.push(element.value);
			}
			if (element.type === TYPE.plural || element.type === TYPE.select) {
				for (const option of Object.values(element.options)) walk(option.value);
			}
			if (element.type === TYPE.tag) walk(element.children);
		}
	};
	walk(parse(message, { ignoreTag: false }));
	return found;
}

describe("every catalog", () => {
	it("never prints a number right after a place, where they would read as one", () => {
		// "v lokalitě Praha 1 116 zařízení": 1,116 places in Praha, or 116 in Praha 1?
		const merged: string[] = [];
		for (const locale of LOCALES) {
			for (const [key, message] of flatten(messagesFor(locale))) {
				const before = argumentsBeforeNumbers(message);
				if (before.length > 0) merged.push(`${locale} ${key} (${before.join(", ")})`);
			}
		}
		expect([...new Set(merged)]).toEqual([]);
	});
});
