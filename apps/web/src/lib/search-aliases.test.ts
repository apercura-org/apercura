import {
	allAtListingSlugs,
	allBeListingSlugs,
	allChListingSlugs,
	allCyListingSlugs,
	allCzListingSlugs,
	allDeListingSlugs,
	allDkListingSlugs,
	allEeListingSlugs,
	allEsListingSlugs,
	allFiListingSlugs,
	allGbListingSlugs,
	allHrListingSlugs,
	allIeListingSlugs,
	allIsListingSlugs,
	allItListingSlugs,
	allLtListingSlugs,
	allLvListingSlugs,
	allMtListingSlugs,
	allNlListingSlugs,
	allNoListingSlugs,
	allPlListingSlugs,
	allSeListingSlugs,
	allSiListingSlugs,
	allSkListingSlugs,
	FR_PROFESSIONS,
	isFrEstablishmentListingSlug,
	professionOfListingSlug,
	SEARCH_ALIASES,
} from "@apercura/core/taxonomy";
import { describe, expect, it } from "vitest";
import { messagesFor } from "~/i18n/catalogs";
import { LOCALES, type MarketCountry, marketOf } from "~/i18n/locales";
import {
	labelForms,
	normalizeText,
	resolveListing,
	resolveSearchTerm,
	type SearchTerm,
	suggestListings,
} from "./listing-index";

const MARKETS = [
	"FR",
	"AT",
	"GB",
	"CZ",
	"ES",
	"IT",
	"DE",
	"CH",
	"EE",
	"PL",
	"NO",
	"IE",
	"FI",
	"LT",
	"SI",
	"CY",
	"LV",
	"SE",
	"MT",
	"HR",
	"NL",
	"BE",
	"DK",
	"SK",
	"IS",
] as const satisfies readonly MarketCountry[];

/** The listings of each market (France: its imported professions only). */
const LISTED: Record<MarketCountry, (slug: string) => boolean> = {
	FR: (slug) => {
		if (isFrEstablishmentListingSlug(slug)) return true;
		const profession = professionOfListingSlug(slug);
		return Boolean(profession && FR_PROFESSIONS[profession]?.enabled);
	},
	AT: (slug) => allAtListingSlugs().has(slug),
	GB: (slug) => allGbListingSlugs().has(slug),
	CZ: (slug) => allCzListingSlugs().has(slug),
	ES: (slug) => allEsListingSlugs().has(slug),
	IT: (slug) => allItListingSlugs().has(slug),
	DE: (slug) => allDeListingSlugs().has(slug),
	CH: (slug) => allChListingSlugs().has(slug),
	EE: (slug) => allEeListingSlugs().has(slug),
	PL: (slug) => allPlListingSlugs().has(slug),
	NO: (slug) => allNoListingSlugs().has(slug),
	IE: (slug) => allIeListingSlugs().has(slug),
	FI: (slug) => allFiListingSlugs().has(slug),
	LT: (slug) => allLtListingSlugs().has(slug),
	SI: (slug) => allSiListingSlugs().has(slug),
	CY: (slug) => allCyListingSlugs().has(slug),
	LV: (slug) => allLvListingSlugs().has(slug),
	SE: (slug) => allSeListingSlugs().has(slug),
	MT: (slug) => allMtListingSlugs().has(slug),
	HR: (slug) => allHrListingSlugs().has(slug),
	NL: (slug) => allNlListingSlugs().has(slug),
	BE: (slug) => allBeListingSlugs().has(slug),
	DK: (slug) => allDkListingSlugs().has(slug),
	SK: (slug) => allSkListingSlugs().has(slug),
	IS: (slug) => allIsListingSlugs().has(slug),
};

/** Slugs a market maps but does not list yet: France's professions not imported. */
const MAPPED: Record<MarketCountry, (slug: string) => boolean> = {
	FR: (slug) => Object.values(FR_PROFESSIONS).some((p) => p.slug === slug && !p.enabled),
	AT: () => false,
	GB: () => false,
	CZ: () => false,
	ES: () => false,
	IT: () => false,
	DE: () => false,
	CH: () => false,
	EE: () => false,
	PL: () => false,
	NO: () => false,
	IE: () => false,
	FI: () => false,
	LT: () => false,
	SI: () => false,
	CY: () => false,
	LV: () => false,
	SE: () => false,
	MT: () => false,
	HR: () => false,
	NL: () => false,
	BE: () => false,
	DK: () => false,
	SK: () => false,
	IS: () => false,
};

const listing = (slug: string): SearchTerm => ({ kind: "listing", slug });
const UNLISTED: SearchTerm = { kind: "unlisted" };

/** Every alias of a market's table with what it must resolve to. */
function aliasCases(country: MarketCountry): [string, SearchTerm][] {
	return Object.entries(SEARCH_ALIASES[country]).flatMap(([, aliases]) => [
		...[
			...Object.entries(aliases.listings),
			...Object.entries(aliases.localListings ?? {}),
		].flatMap(([slug, words]) =>
			words.map((word): [string, SearchTerm] => [
				word,
				LISTED[country](slug) ? listing(slug) : UNLISTED,
			]),
		),
		...(aliases.unlisted ?? []).map((word): [string, SearchTerm] => [word, UNLISTED]),
	]);
}

describe.each(MARKETS)("the %s search aliases", (country) => {
	it("name only slugs the market lists, or maps without listing them yet", () => {
		const unknown = Object.values(SEARCH_ALIASES[country]).flatMap((aliases) =>
			[...Object.keys(aliases.listings), ...Object.keys(aliases.localListings ?? {})].filter(
				(slug) => !LISTED[country](slug) && !MAPPED[country](slug),
			),
		);
		expect(unknown).toEqual([]);
	});

	it.each(aliasCases(country))("resolve %j", (word, expected) => {
		expect(resolveSearchTerm(word, country)).toEqual(expected);
		// Upper case, without accents, plural.
		const plain = word.normalize("NFKD").replace(/\p{Mark}/gu, "");
		expect(resolveSearchTerm(plain.toUpperCase(), country)).toEqual(expected);
		// A word ending in "s" (or a Greek final sigma, written "s") has no plural in "s".
		if (!/[sς]$/.test(word)) expect(resolveSearchTerm(`  ${word}s `, country)).toEqual(expected);
	});

	it("never hide an official label of the market", () => {
		const shadowed: string[] = [];
		for (const locale of LOCALES.filter((locale) => marketOf(locale) === country)) {
			const labels = messagesFor(locale).taxonomy.listing as Record<string, string>;
			for (const [slug, message] of Object.entries(labels)) {
				if (!LISTED[country](slug)) continue;
				for (const form of labelForms(message)) {
					if (resolveListing(form, country) !== slug) shadowed.push(`${locale} ${form} (${slug})`);
				}
			}
		}
		expect(shadowed).toEqual([]);
	});
});

/** The words of the issue and others people type, per market. */
const EVERYDAY: Record<MarketCountry, [string, SearchTerm][]> = {
	FR: [
		["dentiste", listing("chirurgien-dentiste")],
		["Dentistes", listing("chirurgien-dentiste")],
		["un dentiste", listing("chirurgien-dentiste")],
		["généraliste", listing("medecin-generaliste")],
		["generaliste", listing("medecin-generaliste")],
		["médecin traitant", listing("medecin-generaliste")],
		["Médecin de famille", listing("medecin-generaliste")],
		["mon médecin traitant", listing("medecin-generaliste")],
		["ophtalmo", listing("ophtalmologue")],
		["gynéco", listing("gynecologue")],
		["psy", listing("psychiatre")],
		["ORL", listing("orl")],
		["dermato", listing("dermatologue")],
		["cardio", listing("cardiologue")],
		["pédiatre", listing("pediatre")],
		["sage femme", listing("sage-femme")],
		["sages-femmes", listing("sage-femme")],
		["infirmière libérale", listing("infirmier")],
		["infirmiers libéraux", listing("infirmier")],
		["orthodontiste", listing("orthodontiste")],
		["chirurgien-dentiste", listing("chirurgien-dentiste")],
		["médecin", listing("medecin")],
		["médecin généraliste", listing("medecin-generaliste")],
		// The interface languages of the France pages.
		["dentist", listing("chirurgien-dentiste")],
		["GP", listing("medecin-generaliste")],
		["Zahnarzt", listing("chirurgien-dentiste")],
		["Zahnaerztin", listing("chirurgien-dentiste")],
		["médico de cabecera", listing("medecin-generaliste")],
		["medico di base", listing("medecin-generaliste")],
		// The paramedical professions France imports since #290, in everyday words too.
		["kinésithérapeute", listing("masseur-kinesitherapeute")],
		["kiné", listing("masseur-kinesitherapeute")],
		["kine", listing("masseur-kinesitherapeute")],
		["kinesitherapie", listing("masseur-kinesitherapeute")],
		["physio", listing("masseur-kinesitherapeute")],
		["physiotherapist", listing("masseur-kinesitherapeute")],
		["Physiotherapeut", listing("masseur-kinesitherapeute")],
		["fisioterapeuta", listing("masseur-kinesitherapeute")],
		["orthophoniste", listing("orthophoniste")],
		["podologue", listing("pedicure-podologue")],
		["pédicure-podologue", listing("pedicure-podologue")],
		["Orthoptiste", listing("orthoptiste")],
		// The protected titles and the other paramedical professions France imports since
		// 2026-12-19.
		["psychologue", listing("psychologue")],
		["psychologist", listing("psychologue")],
		["ostéopathe", listing("osteopathe")],
		["ostéo", listing("osteopathe")],
		["chiropraticien", listing("chiropracteur")],
		["psychothérapie", listing("psychotherapeute")],
		["ergothérapeute", listing("ergotherapeute")],
		["diététicienne", listing("dieteticien")],
		["psychomotricien", listing("psychomotricien")],
		["podo-orthésiste", listing("podo-orthesiste")],
		// The establishments of FINESS+, by kind (#323).
		["pharmacie", listing("pharmacie")],
		["pharmacie de garde", listing("pharmacie")],
		["EHPAD", listing("ehpad")],
		["maison de retraite", listing("ehpad")],
		["labo", listing("laboratoire")],
		["prise de sang", listing("laboratoire")],
		["hôpital", listing("hopital")],
		["CHU", listing("hopital")],
		["CMP", listing("centre-medico-psychologique")],
		["maison médicale", listing("maison-de-sante")],
		["dialyse", listing("centre-de-dialyse")],
		["planning familial", listing("centre-de-sante-sexuelle")],
		// Professions France maps but does not import.
		["pharmacien", UNLISTED],
		["Pharmacienne", UNLISTED],
		["opticien", UNLISTED],
		["audioprothésiste", UNLISTED],
		["maison de santé pluridisciplinaire", listing("maison-de-sante")],
	],
	AT: [
		["Hausarzt", listing("allgemeinmedizin")],
		["Hausärztin", listing("allgemeinmedizin")],
		["Hausaerztin", listing("allgemeinmedizin")],
		["der Hausarzt", listing("allgemeinmedizin")],
		["Zahnarzt", listing("zahnaerzte")],
		["Zahnärzte", listing("zahnaerzte")],
		["Kinderarzt", listing("kinderheilkunde")],
		["Frauenarzt", listing("frauenheilkunde")],
		["Augenarzt", listing("augenheilkunde")],
		["HNO", listing("hals-nasen-ohrenheilkunde")],
		["HNO Arzt", listing("hals-nasen-ohrenheilkunde")],
		["Hautarzt", listing("dermatologie")],
		["Internist", listing("innere-medizin")],
		["Gefäßchirurg", listing("gefaesschirurgie")],
		["Gefässchirurg", listing("gefaesschirurgie")],
		["Gefäßchirurgie", listing("gefaesschirurgie")],
		["Allgemeinmedizin", listing("allgemeinmedizin")],
		["Apotheke", UNLISTED],
		["Physiotherapeutin", UNLISTED],
	],
	GB: [
		["GP", listing("gp-practices")],
		["GPs", listing("gp-practices")],
		["the GP", listing("gp-practices")],
		["doctor", listing("gp-practices")],
		["doctors", listing("gp-practices")],
		["doctor's surgery", listing("gp-practices")],
		["family doctor", listing("gp-practices")],
		["surgery", listing("gp-practices")],
		["GP practices", listing("gp-practices")],
		["dentist", listing("dental-practices")],
		["dental", listing("dental-practices")],
		["NHS dentist", listing("dental-practices")],
		["chemist", listing("pharmacies")],
		["pharmacy", listing("pharmacies")],
		["Pharmacies", listing("pharmacies")],
		["optician", listing("opticians")],
		["optometrist", listing("opticians")],
		["care home", listing("care-homes")],
		["nursing home", listing("care-homes")],
		["hospital", listing("hospital-services")],
		["A&E", listing("hospital-services")],
		["hospice", listing("hospices")],
		["walk-in centre", listing("urgent-care-centres")],
		["urgent treatment centre", listing("urgent-care-centres")],
		["physio", UNLISTED],
		["cardiologist", UNLISTED],
	],
	CZ: [
		["zubař", listing("zubni-lekar")],
		["zubar", listing("zubni-lekar")],
		["zubní", listing("zubni-lekar")],
		["zubní lékař", listing("zubni-lekar")],
		["stomatolog", listing("zubni-lekar")],
		["praktik", listing("prakticky-lekar")],
		["praktický lékař", listing("prakticky-lekar")],
		["Praktičtí lékaři", listing("prakticky-lekar")],
		["obvodní lékař", listing("prakticky-lekar")],
		["lékárna", listing("lekarna")],
		["lékárny", listing("lekarna")],
		["pediatr", listing("detsky-lekar")],
		["dětský lékař", listing("detsky-lekar")],
		["gynekolog", listing("gynekolog")],
		["fyzioterapeut", listing("fyzioterapeut")],
		["rehabilitace", listing("fyzioterapeut")],
		["psycholog", listing("psycholog")],
		["logoped", listing("logoped")],
		["porodní asistentka", listing("porodni-asistentka")],
		["dentist", listing("zubni-lekar")],
		["nemocnice", UNLISTED],
	],
	ES: [
		["dentista", listing("dentistas")],
		["Dentistas", listing("dentistas")],
		["un dentista", listing("dentistas")],
		["el dentista", listing("dentistas")],
		["odontólogo", listing("dentistas")],
		["clínica dental", listing("dentistas")],
		["médico de cabecera", listing("centros-de-salud")],
		["medico de cabecera", listing("centros-de-salud")],
		["médico de familia", listing("centros-de-salud")],
		["centro de salud", listing("centros-de-salud")],
		["ambulatorio", listing("centros-de-salud")],
		["consultorio", listing("centros-de-salud")],
		["médico", listing("centros-de-salud")],
		["médico general", listing("medicina-general")],
		["pediatra", listing("pediatras")],
		["farmacia", listing("farmacias")],
		["Farmacias", listing("farmacias")],
		["fisio", listing("fisioterapeutas")],
		["fisioterapeuta", listing("fisioterapeutas")],
		["ginecólogo", listing("ginecologos")],
		["ginecóloga", listing("ginecologos")],
		["oculista", listing("oftalmologos")],
		["oftalmólogo", listing("oftalmologos")],
		["traumatólogo", listing("traumatologos")],
		["otorrino", listing("otorrinos")],
		["dermatólogo", listing("dermatologos")],
		["psicólogo", listing("psicologos")],
		["psiquiatra", listing("psiquiatras")],
		["podólogo", listing("podologos")],
		["logopeda", listing("logopedas")],
		["matrona", listing("matronas")],
		["enfermera", listing("enfermeria")],
		["urgencias", listing("hospitales")],
		["hospital", listing("hospitales")],
		["dentist", listing("dentistas")],
		["GP", listing("centros-de-salud")],
		["óptica", UNLISTED],
		["laboratorio", UNLISTED],
	],
	IT: [
		["farmacia", listing("farmacie")],
		["Farmacie", listing("farmacie")],
		["la farmacia", listing("farmacie")],
		["una farmacia", listing("farmacie")],
		["farmacia di turno", listing("farmacie")],
		["dispensario farmaceutico", listing("farmacie")],
		["parafarmacia", listing("parafarmacie")],
		["ospedale", listing("ospedali")],
		["l'ospedale", listing("ospedali")],
		["pronto soccorso", listing("ospedali")],
		["policlinico", listing("ospedali")],
		["casa di cura", listing("case-di-cura")],
		["clinica privata", listing("case-di-cura")],
		["pharmacie", listing("farmacie")],
		["hôpital", listing("ospedali")],
		["pharmacy", listing("farmacie")],
		["hospital", listing("ospedali")],
		["Apotheke", listing("farmacie")],
		["Krankenhaus", listing("ospedali")],
		// The regional lists' kinds (#331).
		["guardia medica", listing("guardia-medica")],
		["continuità assistenziale", listing("guardia-medica")],
		["RSA", listing("rsa")],
		["casa di riposo", listing("rsa")],
		["consultorio", listing("consultori")],
		["poliambulatorio", listing("poliambulatori")],
		["ambulatorio", listing("poliambulatori")],
		["ambulatori", listing("poliambulatori")],
		["casa della comunità", listing("poliambulatori")],
		["laboratorio analisi", listing("laboratori-analisi")],
		["centro prelievi", listing("laboratori-analisi")],
		["SerD", listing("serd")],
		["centro di salute mentale", listing("salute-mentale")],
		["hospice", listing("hospice")],
		["nursing home", listing("rsa")],
		["Pflegeheim", listing("rsa")],
		["medico di base", UNLISTED],
		["dentista", UNLISTED],
		["pediatra", UNLISTED],
		["ottico", UNLISTED],
	],
	DE: [
		["Krankenhaus", listing("krankenhaeuser")],
		["Krankenhäuser", listing("krankenhaeuser")],
		["ein Krankenhaus", listing("krankenhaeuser")],
		["das Krankenhaus", listing("krankenhaeuser")],
		["Klinik", listing("krankenhaeuser")],
		["Klinikum", listing("krankenhaeuser")],
		["Notaufnahme", listing("krankenhaeuser")],
		["Geburtsklinik", listing("krankenhaeuser")],
		["Kreißsaal", listing("krankenhaeuser")],
		["Kreisssaal", listing("krankenhaeuser")],
		["Uniklinik", listing("krankenhaeuser")],
		["Kinderklinik", listing("kinderkliniken")],
		["Kinderkrankenhaus", listing("kinderkliniken")],
		["Psychiatrie", listing("psychiatrische-kliniken")],
		["Psychosomatik", listing("psychiatrische-kliniken")],
		["Reha", listing("reha-kliniken")],
		["Rehaklinik", listing("reha-kliniken")],
		["Kurklinik", listing("reha-kliniken")],
		["Apotheke", listing("apotheken")],
		["Apotheken", listing("apotheken")],
		["Apotheker", listing("apotheken")],
		// Visitors' languages.
		["hospital", listing("krankenhaeuser")],
		["hôpital", listing("krankenhaeuser")],
		["urgences", listing("krankenhaeuser")],
		["pharmacie", listing("apotheken")],
		["pharmacy", listing("apotheken")],
		// The practices OpenStreetMap maps (#376), by the doctor's word.
		["Hausarzt", listing("hausarztpraxen")],
		["Hausärztin", listing("hausarztpraxen")],
		["Zahnarzt", listing("zahnarztpraxen")],
		["Kinderarzt", listing("kinderarztpraxen")],
		["Frauenärztin", listing("frauenarztpraxen")],
		["HNO", listing("hno-praxen")],
		["Kardiologe", listing("internistische-praxen")],
		["Physiotherapie", listing("physiotherapiepraxen")],
		["Psychotherapeutin", listing("psychotherapeutische-praxen")],
		["Arzt", listing("arztpraxen")],
		["médecin", listing("arztpraxen")],
		["généraliste", listing("hausarztpraxen")],
		["dentist", listing("zahnarztpraxen")],
		// The other professions are not listed yet.
		["Hebamme", UNLISTED],
		["Heilpraktiker", UNLISTED],
		["Pflegedienst", UNLISTED],
		["midwife", UNLISTED],
	],
	CH: [
		["Spital", listing("spital")],
		["das Spital", listing("spital")],
		["Kantonsspital", listing("spital")],
		["Notfall", listing("spital")],
		["hôpital", listing("spital")],
		["l'hôpital", listing("spital")],
		["urgences", listing("spital")],
		["ospedale", listing("spital")],
		["pronto soccorso", listing("spital")],
		["hospital", listing("spital")],
		["Psychiatrie", listing("psychiatrische-klinik")],
		["clinique psychiatrique", listing("psychiatrische-klinik")],
		["Reha", listing("rehaklinik")],
		["Geburtshaus", listing("geburtshaus")],
		["maison de naissance", listing("geburtshaus")],
		["Altersheim", listing("pflegeheim")],
		["Pflegeheim", listing("pflegeheim")],
		["EMS", listing("pflegeheim")],
		["casa per anziani", listing("pflegeheim")],
		["Apotheke", listing("apotheke")],
		["pharmacie", listing("apotheke")],
		["farmacia", listing("apotheke")],
		["pharmacy", listing("apotheke")],
		["Arzt", UNLISTED],
		["Hausarzt", UNLISTED],
		["Zahnarzt", UNLISTED],
		["médecin", UNLISTED],
		["medico", UNLISTED],
	],
	EE: [
		["perearst", listing("perearstikeskused")],
		["Perearst", listing("perearstikeskused")],
		["perearsti", listing("perearstikeskused")],
		["perearstikeskus", listing("perearstikeskused")],
		["haigla", listing("haiglad")],
		["EMO", listing("haiglad")],
		["keskhaigla", listing("haiglad")],
		["hambaarst", listing("hambaravi")],
		["hambaravi", listing("hambaravi")],
		["ortodont", listing("hambaravi")],
		["silmaarst", listing("eriarstiabi")],
		["kardioloog", listing("eriarstiabi")],
		["günekoloog", listing("eriarstiabi")],
		["koduõde", listing("oendusabi")],
		["õendusabi", listing("oendusabi")],
		["ämmaemand", listing("ammaemandusabi")],
		["füsioterapeut", listing("fusioteraapia")],
		["psühholoog", listing("psuhholoogiline-ravi")],
		["logopeed", listing("logopeedia")],
		["apteek", listing("apteegid")],
		["apteegid", listing("apteegid")],
		["Apteek", listing("apteegid")],
		// Russian (the audit's words), in Cyrillic, in capitals or as a Latin transliteration.
		["больница", listing("haiglad")],
		["БОЛЬНИЦА", listing("haiglad")],
		["аптека", listing("apteegid")],
		["Аптеки", listing("apteegid")],
		["стоматолог", listing("hambaravi")],
		["зубной врач", listing("hambaravi")],
		["семейный врач", listing("perearstikeskused")],
		["поликлиника", listing("eriarstiabi")],
		["окулист", listing("eriarstiabi")],
		["медсестра", listing("oendusabi")],
		["медсёстры", listing("oendusabi")],
		["bolnitsa", listing("haiglad")],
		// Visitors' languages.
		["pharmacy", listing("apteegid")],
		["dentist", listing("hambaravi")],
		["family doctor", listing("perearstikeskused")],
		["hôpital", listing("haiglad")],
		["pharmacie", listing("apteegid")],
	],
	PL: [
		["szpital", listing("szpitale")],
		["SOR", listing("szpitale")],
		["lekarz rodzinny", listing("przychodnie-poz")],
		["poradnia lekarza rodzinnego", listing("przychodnie-poz")],
		["poradnia lekarzy rodzinnych", listing("przychodnie-poz")],
		["przychodnia", listing("przychodnie-poz")],
		["POZ", listing("przychodnie-poz")],
		["dentysta", listing("stomatologia")],
		["stomatolog", listing("stomatologia")],
		["ginekolog", listing("poradnie-ginekologiczne")],
		["kardiolog", listing("poradnie-kardiologiczne")],
		["okulista", listing("poradnie-okulistyczne")],
		["psychiatra", listing("poradnie-zdrowia-psychicznego")],
		["fizjoterapeuta", listing("rehabilitacja")],
		["laboratorium", listing("diagnostyka")],
		["hospicjum", listing("hospicja")],
		["dentist", listing("stomatologia")],
		["hospital", listing("szpitale")],
		["apteka", UNLISTED],
		["pharmacy", UNLISTED],
	],
	NO: [
		["fastlege", listing("legekontorer")],
		["Fastlege", listing("legekontorer")],
		["legesenter", listing("legekontorer")],
		["legevakt", listing("legevakter")],
		["sykehus", listing("sykehus")],
		["sjukehus", listing("sykehus")],
		["DPS", listing("psykisk-helsevern")],
		["BUP", listing("psykisk-helsevern")],
		["øyelege", listing("legespesialister")],
		["hudlege", listing("legespesialister")],
		["tannlege", listing("tannklinikker")],
		["kjeveortoped", listing("tannklinikker")],
		["sykehjem", listing("sykehjem")],
		["sjukeheim", listing("sykehjem")],
		["apotek", listing("apotek")],
		["Apotek", listing("apotek")],
		["fysioterapeut", UNLISTED],
		["psykolog", UNLISTED],
		// Visitors' languages.
		["pharmacy", listing("apotek")],
		["dentist", listing("tannklinikker")],
		["family doctor", listing("legekontorer")],
		["hôpital", listing("sykehus")],
		["pharmacie", listing("apotek")],
	],
	IE: [
		["pharmacy", listing("pharmacy")],
		["chemist", listing("pharmacy")],
		["the chemist's", listing("pharmacy")],
		["nursing home", listing("nursing-homes")],
		["care home", listing("nursing-homes")],
		["hospital", listing("hospitals")],
		["A&E", listing("hospitals")],
		["health centre", listing("health-centres")],
		["primary care centre", listing("health-centres")],
		["pharmacie", listing("pharmacy")],
		["Krankenhaus", listing("hospitals")],
		["GP", UNLISTED],
		["dentist", UNLISTED],
		["GP practice", UNLISTED],
		["general practice", UNLISTED],
	],
	FI: [
		["terveyskeskus", listing("terveysasemat")],
		["Terveysasema", listing("terveysasemat")],
		["lääkäri", listing("terveysasemat")],
		["laakari", listing("terveysasemat")],
		["sote-keskus", listing("terveysasemat")],
		["hammaslääkäri", listing("hammashoitolat")],
		["hammashoitola", listing("hammashoitolat")],
		["neuvola", listing("neuvolat")],
		["äitiysneuvola", listing("neuvolat")],
		["päivystys", listing("paivystys")],
		["ensiapu", listing("paivystys")],
		["sairaala", listing("sairaalat")],
		["keskussairaala", listing("sairaalat")],
		["psykiatri", listing("mielenterveys-ja-paihdepalvelut")],
		["A-klinikka", listing("mielenterveys-ja-paihdepalvelut")],
		["fysioterapia", listing("kuntoutus")],
		["laboratorio", listing("laboratoriot-ja-kuvantaminen")],
		["röntgen", listing("laboratoriot-ja-kuvantaminen")],
		// Visitors' languages.
		["dentist", listing("hammashoitolat")],
		["health centre", listing("terveysasemat")],
		["dentiste", listing("hammashoitolat")],
		// No pharmacy and no private clinic in the Finnish Service Catalogue.
		["apteekki", UNLISTED],
		["pharmacy", UNLISTED],
		["lääkäriasema", UNLISTED],
	],
	LT: [
		["ligoninė", listing("ligonines")],
		["Ligoninės", listing("ligonines")],
		["ligonine", listing("ligonines")],
		["šeimos gydytojas", listing("seimos-medicina")],
		["seimos gydytojas", listing("seimos-medicina")],
		["poliklinika", listing("seimos-medicina")],
		["PSPC", listing("seimos-medicina")],
		["odontologas", listing("odontologijos-klinikos")],
		["dantų gydytojas", listing("odontologijos-klinikos")],
		["stomatologas", listing("odontologijos-klinikos")],
		["kardiologas", listing("medicinos-centrai")],
		["klinika", listing("medicinos-centrai")],
		["psichologas", listing("psichikos-sveikatos-centrai")],
		["kineziterapeutas", listing("reabilitacija")],
		["slauga namuose", listing("slauga")],
		["laboratorija", listing("laboratorijos")],
		["dentist", listing("odontologijos-klinikos")],
		["hôpital", listing("ligonines")],
		["Zahnarzt", listing("odontologijos-klinikos")],
		["vaistinė", UNLISTED],
		["pharmacy", UNLISTED],
	],
	SI: [
		["zdravnik", listing("druzinski-zdravnik")],
		["osebni zdravnik", listing("druzinski-zdravnik")],
		["družinski zdravnik", listing("druzinski-zdravnik")],
		["druzinska zdravnica", listing("druzinski-zdravnik")],
		["splošna ambulanta", listing("druzinski-zdravnik")],
		["GP", listing("druzinski-zdravnik")],
		["pediater", listing("otroski-zdravnik")],
		["šolski zdravnik", listing("otroski-zdravnik")],
		["ginekologinja", listing("ginekolog")],
		["Ginekologi", listing("ginekolog")],
		["zobar", listing("zobozdravnik")],
		["Zobozdravniki", listing("zobozdravnik")],
		["dentist", listing("zobozdravnik")],
		["mladinski zobozdravnik", listing("zobozdravnik")],
		["lekarna", UNLISTED],
		["bolnišnica", UNLISTED],
		["urgenca", UNLISTED],
	],
	HR: [
		["liječnik", listing("obiteljska-medicina")],
		["obiteljski liječnik", listing("obiteljska-medicina")],
		["doktor opće medicine", listing("obiteljska-medicina")],
		["GP", listing("obiteljska-medicina")],
		["pedijatar", listing("pedijatrija")],
		["ginekologinja", listing("ginekologija")],
		["zubar", listing("dentalna-medicina")],
		["stomatolog", listing("dentalna-medicina")],
		["doktor dentalne medicine", listing("dentalna-medicina")],
		["dentist", listing("dentalna-medicina")],
		["ljekarna", listing("ljekarne")],
		["bolnica", listing("bolnice")],
		["laboratorij", listing("laboratoriji")],
		["poliklinika", listing("specijalisticka-zastita")],
		["hitna pomoć", UNLISTED],
	],
	CY: [
		["φαρμακείο", listing("farmakeia")],
		["Φαρμακείο", listing("farmakeia")],
		["φαρμακειο", listing("farmakeia")],
		["φαρμακοποιός", listing("farmakeia")],
		["εφημερεύον φαρμακείο", listing("farmakeia")],
		["νοσοκομείο", listing("nosokomeia")],
		["ΤΑΕΠ", listing("nosokomeia")],
		["κέντρο υγείας", listing("kentra-ygeias")],
		["προσωπικός ιατρός", listing("kentra-ygeias")],
		["γιατρός", listing("kentra-ygeias")],
		["οδοντίατρος", UNLISTED],
		["φυσιοθεραπευτής", UNLISTED],
		// Greek typed in Latin letters, as many keyboards do.
		["farmakeio", listing("farmakeia")],
		// Visitors' languages.
		["pharmacy", listing("farmakeia")],
		["hospital", listing("nosokomeia")],
		["health centre", listing("kentra-ygeias")],
		["dentist", UNLISTED],
		["pharmacie", listing("farmakeia")],
	],
	LV: [
		["ģimenes ārsts", listing("gimenes-arstu-prakses")],
		["gimenes arsts", listing("gimenes-arstu-prakses")],
		["ģimenes ārste", listing("gimenes-arstu-prakses")],
		["ģimenes ārsta prakse", listing("gimenes-arstu-prakses")],
		["GP", listing("gimenes-arstu-prakses")],
		["médecin généraliste", listing("gimenes-arstu-prakses")],
		["slimnīca", listing("slimnicas")],
		["traumpunkts", listing("slimnicas")],
		["hospital", listing("slimnicas")],
		["aptieka", listing("aptiekas")],
		["aptiekas filiāle", listing("aptiekas")],
		["pharmacie", listing("aptiekas")],
		["zobārsts", UNLISTED],
		["ginekologs", UNLISTED],
		["dentist", UNLISTED],
		// Russian, in Cyrillic, in capitals or as a Latin transliteration.
		["больница", listing("slimnicas")],
		["Больница", listing("slimnicas")],
		["аптека", listing("aptiekas")],
		["АПТЕКА", listing("aptiekas")],
		["семейный врач", listing("gimenes-arstu-prakses")],
		["приёмный покой", listing("slimnicas")],
		["apteka", listing("aptiekas")],
		["стоматолог", UNLISTED],
		["поликлиника", UNLISTED],
	],
	SE: [
		["apotek", listing("apoteken")],
		["Apoteket", listing("apoteken")],
		["apotekare", listing("apoteken")],
		["vårdcentral", listing("vardcentraler")],
		["Vardcentralen", listing("vardcentraler")],
		["hälsocentral", listing("vardcentraler")],
		["husläkare", listing("vardcentraler")],
		["läkare", listing("vardcentraler")],
		["sjukhus", UNLISTED],
		["tandläkare", UNLISTED],
		["fysioterapeut", UNLISTED],
		// Visitors' languages.
		["pharmacy", listing("apoteken")],
		["pharmacie", listing("apoteken")],
		["health centre", listing("vardcentraler")],
		["médecin généraliste", listing("vardcentraler")],
	],
	MT: [
		["pharmacy", listing("community-pharmacies")],
		["Pharmacies", listing("community-pharmacies")],
		["chemist", listing("community-pharmacies")],
		["the chemist's", listing("community-pharmacies")],
		["spiżerija", listing("community-pharmacies")],
		["spizerija", listing("community-pharmacies")],
		["Community pharmacy", listing("community-pharmacies")],
		["pharmacie", listing("community-pharmacies")],
		["Apotheke", listing("community-pharmacies")],
		["farmacia", listing("community-pharmacies")],
		// Hospitals and individual practitioners are not listed in Malta.
		["hospital", UNLISTED],
		["health centre", listing("primary-care-centres")],
		["GP", UNLISTED],
		["dentist", UNLISTED],
		["sptar", UNLISTED],
		["GP practice", UNLISTED],
		["general practice", UNLISTED],
	],
	NL: [
		["apotheek", listing("apotheek")],
		["Apotheken", listing("apotheek")],
		["apotheker", listing("apotheek")],
		["ziekenhuisapotheek", listing("apotheek")],
		["ziekenhuis", listing("ziekenhuis")],
		["Ziekenhuizen", listing("ziekenhuis")],
		["spoedeisende hulp", listing("ziekenhuis")],
		["UMC", listing("ziekenhuis")],
		["polikliniek", listing("buitenpolikliniek")],
		["buitenpoli", listing("buitenpolikliniek")],
		["huisartsenpost", listing("huisartsenpost")],
		["Huisartsenposten", listing("huisartsenpost")],
		["HAP", listing("huisartsenpost")],
		["spoedpost", listing("huisartsenpost")],
		["dokterswacht", listing("huisartsenpost")],
		["huisartsenspoedpost", listing("huisartsenpost")],
		// Not listed: no open list of GPs' practices, dentists or physiotherapists.
		["huisarts", UNLISTED],
		["tandarts", UNLISTED],
		["fysiotherapeut", UNLISTED],
		// Visitors' languages.
		["pharmacy", listing("apotheek")],
		["hôpital", listing("ziekenhuis")],
		["Apotheke", listing("apotheek")],
		["out-of-hours GP", listing("huisartsenpost")],
		["médecin de garde", listing("huisartsenpost")],
	],
	BE: [
		["woonzorgcentrum", listing("woonzorgcentra")],
		["rusthuis", listing("woonzorgcentra")],
		["WZC", listing("woonzorgcentra")],
		["maison de repos", listing("woonzorgcentra")],
		["MRS", listing("woonzorgcentra")],
		["ziekenhuis", listing("ziekenhuizen")],
		["hôpital", listing("ziekenhuizen")],
		["spoed", listing("ziekenhuizen")],
		["PZ", listing("psychiatrische-ziekenhuizen")],
		["hôpital psychiatrique", listing("psychiatrische-ziekenhuizen")],
		["PVT", listing("psychiatrische-verzorgingstehuizen")],
		["CGG", listing("geestelijke-gezondheidszorg")],
		["centre de santé mentale", listing("geestelijke-gezondheidszorg")],
		["thuisverpleging", listing("thuisverpleging")],
		["soins infirmiers à domicile", listing("thuisverpleging")],
		["maison médicale", listing("wijkgezondheidscentra")],
		["Maisons médicales", listing("wijkgezondheidscentra")],
		["MM", listing("wijkgezondheidscentra")],
		["wijkgezondheidscentrum", listing("wijkgezondheidscentra")],
		["WGC", listing("wijkgezondheidscentra")],
		["medisch huis", listing("wijkgezondheidscentra")],
		["community health centre", listing("wijkgezondheidscentra")],
		// Not listed: practitioners are opt-in, the pharmacies' national list is not open.
		["huisarts", UNLISTED],
		["tandarts", UNLISTED],
		["apotheek", UNLISTED],
		["pharmacie", UNLISTED],
		["médecin généraliste", UNLISTED],
		// Visitors' languages.
		["care home", listing("woonzorgcentra")],
		["hospital", listing("ziekenhuizen")],
	],
	DK: [
		["apotek", listing("apoteker")],
		["apoteker", listing("apoteker")],
		["Apoteket", listing("apoteker")],
		["filial", listing("apoteker")],
		["vagtapotek", listing("apoteker")],
		// Not listed yet: their national register (SOR) has no open licence.
		["læge", UNLISTED],
		["tandlæge", UNLISTED],
		["sygehus", UNLISTED],
		// Visitors' languages.
		["pharmacy", listing("apoteker")],
		["Apotheke", listing("apoteker")],
	],

	SK: [
		["lekáreň", listing("lekarne")],
		["lekaren", listing("lekarne")],
		["zubár", listing("zubne-ambulancie")],
		["zubný lekár", listing("zubne-ambulancie")],
		["všeobecný lekár", listing("vseobecni-lekari-pre-dospelych")],
		["obvodný lekár", listing("vseobecni-lekari-pre-dospelych")],
		["detský lekár", listing("vseobecni-lekari-pre-deti-a-dorast")],
		["pediater", listing("vseobecni-lekari-pre-deti-a-dorast")],
		["gynekológ", listing("gynekologicke-ambulancie")],
		["nemocnica", listing("nemocnice")],
		["pohotovosť", listing("pohotovostne-sluzby")],
		// Visitors' languages.
		["pharmacy", listing("lekarne")],
		["chemist", listing("lekarne")],
	],
	IS: [
		["apótek", listing("lyfjabudir")],
		["Apótekið", listing("lyfjabudir")],
		["lyfjabúð", listing("lyfjabudir")],
		["lyfjaútibú", listing("lyfjautibu")],
		["læknastöð", listing("laeknastodvar")],
		["læknastofa", listing("laeknastodvar")],
		// Not listed: Iceland publishes no open list of them.
		["sjúkrahús", UNLISTED],
		["heilsugæsla", listing("heilsugaeslustodvar")],
		["tannlæknir", UNLISTED],
		// Visitors' languages.
		["pharmacy", listing("lyfjabudir")],
		["clinic", listing("laeknastodvar")],
	],
};

describe.each(MARKETS)("the everyday words of %s", (country) => {
	it.each(EVERYDAY[country])("%j", (word, expected) => {
		expect(resolveSearchTerm(word, country)).toEqual(expected);
	});
});

describe("a name", () => {
	it.each([
		["Dupont", "FR"],
		// An institution's proper name, also a word of its kind (#288).
		["Kliinikum", "EE"],
		["Regionaalhaigla", "EE"],
		["Diagnostyka", "PL"],
		["Fictif", "FR"],
		["Jean-Pierre Fictif", "FR"],
		["Essai", "FR"],
		["Beispiel", "AT"],
		["Fictional Medical Centre", "GB"],
		["Kentish Example Practice", "GB"],
		["Jana Ukázková", "CZ"],
		["Ana María Ejemplo Sanz", "ES"],
		["Farmacia Ejemplo Mayor", "ES"],
		["Rossi", "IT"],
		["Farmacia Esempio", "IT"],
		["Kantonsspital Beispiel AG", "CH"],
		["Muster", "CH"],
		["Example Pharmacy Cork", "IE"],
		["Ana Primer", "SI"],
		["Kolar", "SI"],
		["Ana Primjer", "HR"],
		["Horvat", "HR"],
		["Exempel Storgatan", "SE"],
		["Example Pharmacy Sliema", "MT"],
		["Voorbeeldapotheek Centrum", "NL"],
		["", "FR"],
	] as const)("%j is a name search in %s", (word, country) => {
		expect(resolveSearchTerm(word, country)).toBeNull();
	});

	it("is not read with another market's words", () => {
		expect(resolveSearchTerm("zubař", "FR")).toBeNull();
		expect(resolveListing("Hausarzt", "GB")).toBeNull();
		expect(resolveListing("GP", "AT")).toBe("allgemeinmedizin");
		expect(resolveListing("chirurgien-dentiste", "CZ")).toBeNull();
		expect(resolveListing("zubař", "ES")).toBeNull();
		// Unless it is a typo away from one of the market's own words, for the same care (#215):
		// one edit from Czechia's English "dentist", from Spain's "dentista".
		expect(resolveListing("dentiste", "CZ")).toBe("zubni-lekar");
		expect(resolveListing("dentiste", "ES")).toBe("dentistas");
		expect(resolveListing("zubař", "IT")).toBeNull();
		// France lists its pharmacies since #323, and "farmacia" names them in its Spanish interface.
		expect(resolveListing("farmacia", "FR")).toBe("pharmacie");
		expect(resolveListing("lékárna", "FR")).toBeNull();
		expect(resolveListing("Spital", "AT")).toBeNull();
		expect(resolveListing("zubař", "CH")).toBeNull();
		expect(resolveListing("zubař", "SI")).toBeNull();
		expect(resolveListing("Hausarzt", "HR")).toBeNull();
		expect(resolveListing("zobar", "CZ")).toBeNull();
	});
});

describe("the suggestions of “Qui ?”", () => {
	const slugs = (query: string, locale: Parameters<typeof suggestListings>[1]) =>
		suggestListings(query, locale).map((entry) => entry.slug);

	it("offer the listing an everyday word names, in the locale's language", () => {
		expect(slugs("Hausar", "de-AT")).toContain("allgemeinmedizin");
		expect(slugs("zubař", "cs-CZ")).toContain("zubni-lekar");
		expect(slugs("médico de cab", "es-ES")).toEqual(["centros-de-salud"]);
		expect(slugs("oculis", "es-ES")).toEqual(["oftalmologos"]);
		expect(slugs("doctor", "en-GB")).toEqual(["gp-practices"]);
		expect(slugs("farmacia di", "it-IT")).toEqual(["farmacie"]);
		expect(slugs("pronto", "it-IT")).toEqual(["ospedali"]);
		expect(slugs("Apothe", "de-CH")).toEqual(["apotheke"]);
		expect(slugs("EMS", "fr-CH")).toEqual(["pflegeheim"]);
		expect(slugs("casa per an", "it-CH")).toEqual(["pflegeheim"]);
		expect(slugs("zoba", "sl-SI")).toEqual(["zobozdravnik"]);
		expect(slugs("osebni zdr", "sl-SI")).toEqual(["druzinski-zdravnik"]);
		expect(slugs("zuba", "hr-HR")).toEqual(["dentalna-medicina"]);
		expect(slugs("obiteljski lij", "hr-HR")).toEqual(["obiteljska-medicina"]);
		expect(slugs("médecin trait", "fr")).toEqual(["medecin-generaliste"]);
		expect(slugs("dentist", "en")).toContain("chirurgien-dentiste");
		// #290: physiotherapists, chiropodists and speech therapists are listed in France.
		expect(slugs("kiné", "fr")).toEqual(["masseur-kinesitherapeute"]);
		expect(slugs("physio", "en")).toEqual(["masseur-kinesitherapeute"]);
		expect(slugs("podolog", "fr")).toEqual(["pedicure-podologue"]);
		expect(slugs("orthophon", "fr")).toEqual(["orthophoniste"]);
		// The psychologists and osteopaths France imports since 2026-12-19 (and the mental health
		// centres, #323).
		expect(slugs("psycholog", "fr")).toContain("psychologue");
		expect(slugs("psycholog", "fr")).toContain("centre-medico-psychologique");
		expect(slugs("ostéo", "fr")).toEqual(["osteopathe"]);
		expect(slugs("φαρμακ", "el-CY")).toEqual(["farmakeia"]);
		expect(slugs("Κέντρο Υγ", "el-CY")).toEqual(["kentra-ygeias"]);
		expect(slugs("νοσοκ", "el-CY")).toEqual(["nosokomeia"]);
	});

	it("never offer care the market does not list", () => {
		expect(slugs("opticien", "fr")).toEqual([]);
		expect(slugs("Apotheke", "de-AT")).toEqual([]);
		expect(slugs("physiotherapist", "en-GB")).toEqual([]);
		expect(slugs("óptica", "es-ES")).toEqual([]);
		expect(slugs("dentista", "it-IT")).toEqual([]);
		expect(slugs("Zahnarzt", "de-CH")).toEqual([]);
		// Italy's own German word for its pharmacies (South Tyrol), as the search reads it: never
		// Switzerland's listing.
		expect(slugs("Apotheke", "it-IT")).toEqual(["farmacie"]);
		expect(slugs("οδοντίατρος", "el-CY")).toEqual([]);
	});

	it("read a word naming care as that care, never as the start of another (#352)", () => {
		// Hospitals, which Sweden does not list: never its pharmacies for "sjukhusapotek".
		expect(slugs("sjukhus", "sv-SE")).toEqual([]);
		expect(slugs("sjukhusapo", "sv-SE")).toEqual(["apoteken"]);
		// A physiotherapist, which Austria does not list: never its physiologists.
		expect(slugs("Physio", "de-AT")).toEqual([]);
		// An audiologist, not listed in France: never the cardiologists a typo away.
		expect(slugs("audiologist", "en")).toEqual([]);
		// The listing a word names comes first, then the longer words it starts.
		expect(slugs("Arzt", "de-AT")[0]).toBe("allgemeinmedizin");
		expect(slugs("neuro", "fr")[0]).toBe("neurologue");
		expect(slugs("neuro", "fr")).toContain("neurochirurgien");
	});

	it.each(MARKETS)(
		"never let a word of %s lead to a listing it only starts, over the care it names (#352)",
		(country) => {
			const wrong: string[] = [];
			for (const locale of LOCALES.filter((locale) => marketOf(locale) === country)) {
				const labels = messagesFor(locale).taxonomy.listing as Record<string, string>;
				const words = new Set([
					...aliasCases(country).map(([word]) => word),
					...Object.entries(labels)
						.filter(([slug]) => LISTED[country](slug))
						.flatMap(([, message]) => labelForms(message)),
				]);
				for (const word of words) {
					const term = resolveSearchTerm(word, country);
					const suggested = suggestListings(word, locale, 50);
					if (term?.kind === "listing" && suggested[0]?.slug !== term.slug) {
						wrong.push(`${locale} ${word}: ${suggested[0]?.slug} before ${term.slug}`);
					}
					if (term?.kind !== "unlisted") continue;
					const typed = normalizeText(word).split(" ");
					for (const entry of suggested) {
						const whole = entry.keys.some((key) => {
							const own = new Set(key.split(" ").flatMap((w) => [w, w.replace(/s$/, "")]));
							return typed.every((w) => own.has(w) || own.has(w.replace(/s$/, "")));
						});
						if (!whole) wrong.push(`${locale} ${word}: ${entry.slug}, care not listed`);
					}
				}
			}
			expect(wrong).toEqual([]);
		},
	);
});
