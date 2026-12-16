/**
 * Finnish taxonomy: the kinds of public health service location the Finnish market lists,
 * mapped to Finnish listing slugs (docs/adr/0002-multi-country.md, "Finland").
 *
 * A Finnish page is a service location (palvelupaikka) of the national Finnish Service Catalogue
 * (Suomi.fi-palvelutietovaranto, PTV) where a public organiser (a wellbeing services county, the
 * City of Helsinki, Åland, HUS) gives health care: a health centre, a hospital, an emergency
 * clinic, a dental clinic, a maternity and child health clinic, a mental health or substance
 * abuse service, a rehabilitation unit, a laboratory or imaging unit. A location is listed once,
 * under the kind its services say first (`fiLocationKind`); every service is shown on its page.
 * The catalogue's other locations (schools, libraries, social services, offices) are not
 * listed, nor school and student health care, which a pupil or student reaches through their
 * school.
 *
 * Labels are not stored here: they live in the i18n catalogs under `taxonomy.*`, keyed by
 * listing slug, like the other markets'. Listing slugs are Finnish, diacritics dropped, and
 * never collide with another market's (tested).
 */

/** Hospitals: central and university hospitals, regional and local hospitals, wards. */
export const FI_HOSPITAL = "FI_HOSPITAL";
/** Emergency clinics (päivystys): a hospital's joint emergency department or a health centre's. */
export const FI_EMERGENCY = "FI_EMERGENCY";
/** Health centres (terveysasemat, sote-keskukset): primary care by a doctor or a nurse. */
export const FI_HEALTH_CENTRE = "FI_HEALTH_CENTRE";
/** Dental clinics (hammashoitolat): public oral health care. */
export const FI_DENTAL = "FI_DENTAL";
/** Maternity and child health clinics (neuvolat), family planning clinics included. */
export const FI_CHILD_HEALTH = "FI_CHILD_HEALTH";
/** Mental health and substance abuse services for adults and young people. */
export const FI_MENTAL_HEALTH = "FI_MENTAL_HEALTH";
/** Rehabilitation: physiotherapy, occupational therapy, speech therapy, aids. */
export const FI_REHABILITATION = "FI_REHABILITATION";
/** Laboratories and imaging (sampling points, X-ray). */
export const FI_LABORATORY = "FI_LABORATORY";

/** Profession codes of the Finnish locations and their listing. */
export const FI_PROFESSIONS: Readonly<Record<string, { slug: string; enabled: boolean }>> = {
	[FI_HOSPITAL]: { slug: "sairaalat", enabled: true },
	[FI_EMERGENCY]: { slug: "paivystys", enabled: true },
	[FI_HEALTH_CENTRE]: { slug: "terveysasemat", enabled: true },
	[FI_DENTAL]: { slug: "hammashoitolat", enabled: true },
	[FI_CHILD_HEALTH]: { slug: "neuvolat", enabled: true },
	[FI_MENTAL_HEALTH]: { slug: "mielenterveys-ja-paihdepalvelut", enabled: true },
	[FI_REHABILITATION]: { slug: "kuntoutus", enabled: true },
	[FI_LABORATORY]: { slug: "laboratoriot-ja-kuvantaminen", enabled: true },
};

export const FI_DEFAULT_PROFESSIONS = Object.keys(FI_PROFESSIONS);

/**
 * The kind of a location in the singular, as its page and cards name it
 * (`taxonomy.profession.*`).
 */
export const FI_KIND_SLUGS: Readonly<Record<string, string>> = {
	[FI_HOSPITAL]: "sairaala",
	[FI_EMERGENCY]: "paivystyspiste",
	[FI_HEALTH_CENTRE]: "terveysasema",
	[FI_DENTAL]: "hammashoitola",
	[FI_CHILD_HEALTH]: "neuvola",
	[FI_MENTAL_HEALTH]: "mielenterveys-ja-paihdepalvelupiste",
	[FI_REHABILITATION]: "kuntoutusyksikko",
	[FI_LABORATORY]: "laboratorio-tai-kuvantamisyksikko",
};

/** Listing slug of a Finnish location: its kind's (no specialty decides a listing). */
export function fiListingSlugFor(
	professionCode: string,
	_specialtyCode?: string | null | undefined,
): string | null {
	return FI_PROFESSIONS[professionCode]?.slug ?? null;
}

/** Every Finnish listing slug. */
export function allFiListingSlugs(): Set<string> {
	return new Set(Object.values(FI_PROFESSIONS).map((profession) => profession.slug));
}

/** Every slug of the Finnish labels (`taxonomy.listing.*`, `taxonomy.profession.*`): listings and kinds. */
export function allFiTaxonomySlugs(): Set<string> {
	return new Set([...allFiListingSlugs(), ...Object.values(FI_KIND_SLUGS)]);
}

const FI_LISTING_SLUGS: ReadonlySet<string> = allFiListingSlugs();

/**
 * First URL segments of the Finnish pages that can never be a listing slug: the Finnish route
 * segments of the market (`/fi/toimipiste/…`, `/fi/hakemisto`) and the technical ones.
 */
export const FI_RESERVED_SEGMENTS = [
	"toimipiste",
	"organisaatio",
	"hakemisto",
	"haku",
	"pro",
	"rdv",
	"alerte-nouveaux-patients",
	"api",
	"opposition-demarchage",
	"tietoa",
	"open-source",
	"aineisto",
	"saavutettavuus",
	"tietosuoja",
	"oikeudelliset-tiedot",
	"kayttoehdot",
	"guides",
	"og",
	"sitemaps",
	"_ui",
	"on-duty-pharmacies",
	"locum",
	"omalle-sivustolle",
	"open-data",
] as const;

/** True when `slug` can be served as a Finnish listing page. */
export function isFiListingSlug(slug: string): boolean {
	return !(FI_RESERVED_SEGMENTS as readonly string[]).includes(slug) && FI_LISTING_SLUGS.has(slug);
}

/** The profession code whose listing a slug is (`neuvolat` → `FI_CHILD_HEALTH`), if any. */
export function fiProfessionOfListingSlug(slug: string): string | undefined {
	return Object.entries(FI_PROFESSIONS).find(([, profession]) => profession.slug === slug)?.[0];
}

/** The kind slug of a Finnish location's profession (`FI_DENTAL` → `hammashoitola`), if any. */
export function fiKindSlugOf(professionCode: string | null | undefined): string | null {
	return professionCode ? (FI_KIND_SLUGS[professionCode] ?? null) : null;
}

/**
 * The organisation types of the catalogue whose locations are listed: the wellbeing services
 * counties (`Region`), municipalities (Helsinki, Åland's), joint municipal authorities and other
 * regional bodies (`RegionalOrganization`, HUS), the State and public social and health care
 * units (`SotePublic`). Companies, associations and private units (`Company`, `Organization`,
 * `SotePrivate`) are not: the catalogue describes few of them, and a private practice may be
 * named after its owner.
 */
export const FI_PUBLIC_ORGANIZATION_TYPES: ReadonlySet<string> = new Set([
	"Region",
	"Municipality",
	"RegionalOrganization",
	"State",
	"SotePublic",
]);

/**
 * The organisers of public health care, by business id (Y-tunnus): the 21 wellbeing services
 * counties and the City of Helsinki. Their locations are listed whatever type the catalogue
 * gives them: it types Keski-Suomen hyvinvointialue `Organization`, an association's type, while
 * the other counties are `RegionalOrganization` (#277). Vantaan ja Keravan hyvinvointialue has
 * no business id in the catalogue (its own site gives it): it is kept by its type.
 */
export const FI_ORGANISER_BUSINESS_IDS: Readonly<Record<string, string>> = {
	"3221339-3": "Itä-Uudenmaan hyvinvointialue",
	"3221340-6": "Keski-Uudenmaan hyvinvointialue",
	"3221347-3": "Länsi-Uudenmaan hyvinvointialue",
	"3221356-1": "Vantaan ja Keravan hyvinvointialue",
	"3221065-1": "Varsinais-Suomen hyvinvointialue",
	"3221304-3": "Satakunnan hyvinvointialue",
	"3221307-8": "Kanta-Hämeen hyvinvointialue",
	"3221308-6": "Pirkanmaan hyvinvointialue",
	"3221309-4": "Päijät-Hämeen hyvinvointialue",
	"3221311-5": "Kymenlaakson hyvinvointialue",
	"3221313-1": "Etelä-Karjalan hyvinvointialue",
	"3221315-8": "Etelä-Savon hyvinvointialue",
	"3221316-6": "Pohjois-Savon hyvinvointialue",
	"3221317-4": "Pohjois-Karjalan hyvinvointialue",
	"3221318-2": "Keski-Suomen hyvinvointialue",
	"3221323-8": "Etelä-Pohjanmaan hyvinvointialue",
	"3221324-6": "Pohjanmaan hyvinvointialue",
	"3221325-4": "Keski-Pohjanmaan hyvinvointialue",
	"3221326-2": "Pohjois-Pohjanmaan hyvinvointialue",
	"3221331-8": "Kainuun hyvinvointialue",
	"3221332-6": "Lapin hyvinvointialue",
	"0201256-6": "Helsingin kaupunki",
};

/**
 * The organisers that give specialised care only, by business id: HUS, the hospital district of
 * Uusimaa. A practice of theirs ("Kardiologian vastaanotto, Postitalo") is a hospital's
 * outpatient clinic, never a health station (`FiKindContext.specialisedCare`).
 */
export const FI_SPECIALISED_CARE_BUSINESS_IDS: Readonly<Record<string, string>> = {
	"1567535-0": "HUS-yhtymä",
};

/** True when the organisation gives specialised care only (HUS), by its business id. */
export const isFiSpecialisedCareOrganiser = (organization: {
	businessCode?: string | null | undefined;
}): boolean => {
	const businessCode = organization.businessCode?.trim();
	return Boolean(businessCode && Object.hasOwn(FI_SPECIALISED_CARE_BUSINESS_IDS, businessCode));
};

/**
 * True when the catalogue's organisation is a public organiser whose locations are listed: a
 * wellbeing services county or Helsinki by its business id, else a public type.
 */
export function isFiPublicOrganiser(organization: {
	type: string | null | undefined;
	businessCode?: string | null | undefined;
}): boolean {
	const businessCode = organization.businessCode?.trim();
	if (businessCode && Object.hasOwn(FI_ORGANISER_BUSINESS_IDS, businessCode)) return true;
	return Boolean(organization.type && FI_PUBLIC_ORGANIZATION_TYPES.has(organization.type));
}

/** A code of the health care class (`P5`, `P5.1` … `P5.20`; `P5.21`, food safety, is not care). */
export const FI_HEALTH_CLASS = /^P5(?:\.(?:[1-9]|1\d|20))?$/;

/** A health service given at a location: its classes (`P5.1`) and its name, in Finnish. */
export type FiService = { classes: readonly string[]; name: string | null };

/**
 * Words of a location's name that say it is no place a patient goes to for care, or a place the
 * market does not list: schools and student welfare and health care (whose health care a pupil
 * or student reaches through their school: "opiskeluterveydenhoitajan vastaanotto"), day care,
 * home care and housing services, child welfare (children's homes, special care units: "Naulakallion
 * lastenkoti", "Auroranmäen erityisen huolenpidon yksikkö Nova"), social services, offices and
 * customer service points, transport, occupational health, Kela's offices, supplies
 * distribution. A university hospital (`yliopistollinen sairaala`) is no school: `opisto` and
 * `yliopisto` are read so that "Kuopion yliopistollinen sairaala" stays a hospital.
 */
const NOT_LISTED =
	/koulu|skola|school|lukio|gymnasium|(?<!yli)opisto|yliopisto(?!lli)|opiskeluhuol|opiskeluterv|oppilashuol|lastenkoti|nuorisokoti|barnhem|ungdomshem|erityisen huolenpidon|vastaanottokoti|perhekoti|elevv[åa]rd|studerandeh[äa]lso|p[äa]iv[äa]koti|daghem|varhaiskasvatus|kotihoito|hemv[åa]rd|kotisairaanhoi|kotisairaala|kotiin annettav|kotikuntoutus|ryhm[äa]koti|gruppboende|palvelukoti|hoivakoti|asumis|asuminen|boende|tukiasun|ty[öo]toiminta|ty[öo]paja|p[äa]iv[äa]toiminta|dagverksamhet|sosiaalipalvel|sosiaality[öo]|sosiaalitoimisto|socialbyr[åa]|perhety[öo]|lastensuojelu|barnskydd|olka-|\bolka\b|asiakaspalvelu|asiointipiste|kunnanvirasto|kaupungintalo|virasto|obduktio|kappeli|lyhytaikaishoi|vammaispalvel|kirjasto|bibliotek|ik[äa]ihmisten|seniorikeskus|vanhusten|muistikoti|kuljetus|ty[öo]terveys|f[öo]retagsh[äa]lso|\bkela\b|tarvikejakelu|hoitotarvike|l[äa]hitori|neuvontapiste/i;

/**
 * Words of a location's name, in Finnish or Swedish, that tell its kind, the most specific first.
 * A family centre (`perhekeskus`) is a child health clinic unless the name says which of its
 * services the location is: "Kallion perhekeskuksen fysioterapia" is rehabilitation. A
 * specialist's clinic is a hospital's outpatient clinic, not a health station: "Kardiologian
 * vastaanotto, Postitalo", "Silmätautien verkkokalvovastaanotto", "Sydäntutkimukset ja
 * erikoislääkärin vastaanotto".
 */
const NAME_KINDS: readonly [RegExp, string][] = [
	[/p[äa]ivystys|ensiapu|\bacuta\b|\bjour(?:en|mottagning)?\b|akutmottagning/i, FI_EMERGENCY],
	[/hammas|suun\s*terveyden|suunhoito|suun\s*hoito|tandv[åa]rd|tandklinik|munh[äa]lso/i, FI_DENTAL],
	[/neuvola|perhesuunnittelu|ehk[äa]isy|r[åa]dgivning/i, FI_CHILD_HEALTH],
	[
		/mielenterv|p[äa]ihde|korvaushoito|psykiatri|psykoosi|mieliala|psykososiaal|a-klinikka|nuorisoasema|riippuvuus|mentalv[åa]rd|missbruk/i,
		FI_MENTAL_HEALTH,
	],
	[
		/laboratori|r[öo]ntgen|kuvantami|n[äa]ytteenot(?:to|on)|huslab|fimlab|nordlab|islab|bilddiagnost/i,
		FI_LABORATORY,
	],
	[
		/kuntoutu|fysioterap|apuv[äa]line|toimintaterap|puheterap|jalkaterap|terapiakeskus|rehabiliter|hj[äa]lpmedel/i,
		FI_REHABILITATION,
	],
	[/perhekeskus|familjecent/i, FI_CHILD_HEALTH],
	[
		/sairaala|sjukhus|osasto|poliklinik|avdelning|erikoisl[äa][äa]k[äa]ri|specialistl[äa]kar|(?:logian|iatrian|tautien)\s+\S*vastaanot/i,
		FI_HOSPITAL,
	],
	[
		/terveysasema|terveyskeskus|sote-keskus|sotekeskus|sote-asema|hyvinvointikeskus|hyvinvointiasema|terveyspiste|terveystupa|h[äa]lsostation|h[äa]lsocentral|h[äa]lsov[åa]rdscentral/i,
		FI_HEALTH_CENTRE,
	],
];

/**
 * A doctor's or a nurse's practice (`vastaanotto`) that names no health station: a health centre,
 * unless it is a school's or college's health room (`SCHOOL_HEALTH`) or a specialised care
 * organiser's clinic (`specialisedCare`).
 */
const PRACTICE = /vastaanot|mottagning/i;

/** The class of school and student health care (`Koulu- ja opiskeluterveydenhuolto`). */
const SCHOOL_HEALTH = "P5.9";

/**
 * Services the catalogue files under health care that are not: child welfare ("Lastensuojelu"),
 * which Helsinki's children's homes and reception units give under the emergency class (`P5.5`).
 */
const NOT_HEALTH_SERVICE = /lastensuojelu|barnskydd/i;

/** True for a health service: of the health care class, and not child welfare. */
export const isFiHealthService = (service: FiService): boolean =>
	service.classes.some((code) => FI_HEALTH_CLASS.test(code)) &&
	!(service.name && NOT_HEALTH_SERVICE.test(service.name));

/**
 * The health care subclasses that tell a location's kind when its name does not, once the names
 * of schools, home care and housing services are set aside: not primary care (`P5.1`), which the
 * catalogue's organisers also give social services, home care and supplies distribution.
 */
const CLASS_KINDS: readonly [string, string][] = [
	["P5.5", FI_EMERGENCY],
	["P5.10", FI_DENTAL],
	["P5.2", FI_CHILD_HEALTH],
	["P5.4", FI_LABORATORY],
	["P5.6", FI_HOSPITAL],
	["P5.7", FI_MENTAL_HEALTH],
	["P5.13", FI_REHABILITATION],
];

/** What the catalogue says of a location's organiser. */
export type FiKindContext = {
	/**
	 * The organiser gives specialised care only (HUS): a practice of its is a hospital's
	 * outpatient clinic ("Aivovammavastaanotto, Paciuksenkatu"), never a health station.
	 */
	specialisedCare?: boolean;
};

/**
 * The kind of a service location: none when its name says it is not a place of care the market
 * lists (`NOT_LISTED`: a school, a home care team, an office, a children's home), else from its
 * name ("Hervannan terveysasema", "Keskustan hammashoitola", "Hälsostationen i Jakobstad"), else
 * from the classes of the health services given there (specialised care at "Haavakeskus", a
 * wound centre). A practice that names no health station is a health centre, but none where
 * school and student health care is given ("OSAOn Taivalkosken-toimipisteen terveydenhoitajan
 * vastaanotto", a college's health room) and a hospital's clinic at a specialised care organiser.
 * Null too for a location without a health service (child welfare is none).
 */
export function fiLocationKind(
	names: readonly string[],
	services: readonly FiService[],
	{ specialisedCare = false }: FiKindContext = {},
): string | null {
	const health = services.filter(isFiHealthService);
	if (health.length === 0) return null;
	if (names.some((name) => NOT_LISTED.test(name))) return null;
	const classes = new Set(health.flatMap((service) => service.classes));
	for (const [pattern, kind] of NAME_KINDS) {
		if (names.some((name) => pattern.test(name))) return kind;
	}
	if (names.some((name) => PRACTICE.test(name))) {
		if (classes.has(SCHOOL_HEALTH)) return null;
		return specialisedCare ? FI_HOSPITAL : FI_HEALTH_CENTRE;
	}
	for (const [code, kind] of CLASS_KINDS) if (classes.has(code)) return kind;
	return null;
}
