/**
 * Croatian taxonomy: the kinds of the health insurer's lists of contracted providers (Hrvatski
 * zavod za zdravstveno osiguranje, "Ugovoreni subjekti"), mapped to Croatian listing slugs
 * (docs/adr/0002-multi-country.md, "Croatia").
 *
 * A page of the four lists of contracted doctors is a doctor, named by the insurer's list: a
 * family doctor (opća/obiteljska medicina), a paediatrician (zdravstvena zaštita predškolske
 * djece), a gynaecologist (zdravstvena zaštita žena) or a dentist (dentalna zdravstvena zaštita,
 * polivalentna). The list a row comes from is its activity (`opca`, `ped`, `gin`, `dent`).
 *
 * A page of the insurer's other lists is an institution or a private practice: an outpatient
 * specialist one (a polyclinic, a specialist's private practice, a health centre or a public
 * health institute, listed together as outpatient specialist care, each read as its own kind), a
 * home physiotherapy provider, a home nursing provider, a primary-care laboratory, a pharmacy (or
 * a pharmacy's depot) or a hospital. Their kinds in the singular (`HR_KIND_SLUGS`) name them on
 * their pages and cards.
 *
 * Labels are not stored here: they live in the i18n catalogs under `taxonomy.*`, keyed by listing
 * slug, like the other markets'. Listing slugs are Croatian, without diacritics, and never
 * collide with another market's (tested), so a listing slug always names one market.
 */

/** Family doctors (opća/obiteljska medicina). */
export const HR_FAMILY_DOCTOR = "HR_FAMILY_DOCTOR";
/** Paediatricians of pre-school children (zdravstvena zaštita predškolske djece). */
export const HR_PAEDIATRICIAN = "HR_PAEDIATRICIAN";
/** Gynaecologists (zdravstvena zaštita žena). */
export const HR_GYNAECOLOGIST = "HR_GYNAECOLOGIST";
/** Dentists (dentalna zdravstvena zaštita, polivalentna). */
export const HR_DENTIST = "HR_DENTIST";

/** Polyclinics of the outpatient specialist list (`pol`). */
export const HR_POLYCLINIC = "HR_POLYCLINIC";
/** Specialists' private practices of the outpatient specialist list (`ppv`, `ppz`, `lab`). */
export const HR_SPECIALIST_PRACTICE = "HR_SPECIALIST_PRACTICE";
/** Health centres (domovi zdravlja) of the outpatient specialist list (`dz`). */
export const HR_HEALTH_CENTRE = "HR_HEALTH_CENTRE";
/** Public health institutes (zavodi za javno zdravstvo) of the outpatient specialist list (`zjz`). */
export const HR_PUBLIC_HEALTH_INSTITUTE = "HR_PUBLIC_HEALTH_INSTITUTE";
/** Home physiotherapy providers (fizikalna terapija u kući). */
export const HR_HOME_PHYSIOTHERAPY = "HR_HOME_PHYSIOTHERAPY";
/** Home nursing providers (zdravstvena njega u kući). */
export const HR_HOME_NURSING = "HR_HOME_NURSING";
/** Primary-care medical biochemistry laboratories. */
export const HR_LABORATORY = "HR_LABORATORY";
/** Pharmacies of the list of contracted pharmacies (ljekarnička jedinica, ljekarna). */
export const HR_PHARMACY = "HR_PHARMACY";
/** Pharmacy depots of the same list (ljekarnički depo): a pharmacy's small dispensing point. */
export const HR_PHARMACY_DEPOT = "HR_PHARMACY_DEPOT";
/** Hospitals, clinics, special hospitals, health resorts and hospices of HZZO's directory. */
export const HR_HOSPITAL = "HR_HOSPITAL";

/** The listing of the outpatient specialist list's institutions and practices. */
const HR_SPECIALIST_LISTING = "specijalisticka-zastita";

/** Profession codes of the Croatian pages and their listing's URL slug. */
export const HR_PROFESSIONS: Readonly<Record<string, { slug: string; enabled: boolean }>> = {
	[HR_FAMILY_DOCTOR]: { slug: "obiteljska-medicina", enabled: true },
	[HR_PAEDIATRICIAN]: { slug: "pedijatrija", enabled: true },
	[HR_GYNAECOLOGIST]: { slug: "ginekologija", enabled: true },
	[HR_DENTIST]: { slug: "dentalna-medicina", enabled: true },
	[HR_POLYCLINIC]: { slug: HR_SPECIALIST_LISTING, enabled: true },
	[HR_SPECIALIST_PRACTICE]: { slug: HR_SPECIALIST_LISTING, enabled: true },
	[HR_HEALTH_CENTRE]: { slug: HR_SPECIALIST_LISTING, enabled: true },
	[HR_PUBLIC_HEALTH_INSTITUTE]: { slug: HR_SPECIALIST_LISTING, enabled: true },
	[HR_HOME_PHYSIOTHERAPY]: { slug: "fizikalna-terapija-u-kuci", enabled: true },
	[HR_HOME_NURSING]: { slug: "zdravstvena-njega-u-kuci", enabled: true },
	[HR_LABORATORY]: { slug: "laboratoriji", enabled: true },
	[HR_PHARMACY]: { slug: "ljekarne", enabled: true },
	[HR_PHARMACY_DEPOT]: { slug: "ljekarne", enabled: true },
	[HR_HOSPITAL]: { slug: "bolnice", enabled: true },
};

/**
 * The kind of an establishment in the singular, as its page and cards name it
 * (`taxonomy.profession.*`): a polyclinic, a specialist's practice, a health centre, a public
 * health institute, a laboratory. A doctor has none: their listing names them ("Obiteljska
 * medicina"). Home physiotherapy and home nursing read as their listing's words.
 */
export const HR_KIND_SLUGS: Readonly<Record<string, string>> = {
	[HR_POLYCLINIC]: "poliklinika",
	[HR_SPECIALIST_PRACTICE]: "specijalisticka-ordinacija",
	[HR_HEALTH_CENTRE]: "dom-zdravlja",
	[HR_PUBLIC_HEALTH_INSTITUTE]: "zavod-za-javno-zdravstvo",
	[HR_HOME_PHYSIOTHERAPY]: "fizikalna-terapija-u-kuci",
	[HR_HOME_NURSING]: "zdravstvena-njega-u-kuci",
	[HR_LABORATORY]: "laboratorij",
	[HR_PHARMACY]: "ljekarna",
	[HR_PHARMACY_DEPOT]: "ljekarnicki-depo",
	[HR_HOSPITAL]: "bolnica",
};

/** The kind slug of a Croatian establishment's profession (`HR_POLYCLINIC` → `poliklinika`), if any. */
export function hrKindSlugOf(professionCode: string | null | undefined): string | null {
	return professionCode ? (HR_KIND_SLUGS[professionCode] ?? null) : null;
}

/** True for a listing of the insurer's institutions (`laboratoriji`), not of its doctors. */
export function isHrFacilityListingSlug(slug: string | null | undefined): boolean {
	return Object.entries(HR_PROFESSIONS).some(
		([code, profession]) => profession.slug === slug && Object.hasOwn(HR_KIND_SLUGS, code),
	);
}

/** True for the profession of an institution's page (`HR_LABORATORY`), not a doctor's. */
export function isHrFacilityProfession(code: string | null | undefined): boolean {
	return Boolean(code && Object.hasOwn(HR_KIND_SLUGS, code));
}

/**
 * The kind of an institution of the outpatient specialist list from the list's `tip` (`pol`,
 * `ppv`, `ppz`, `dz`, `zjz`, `lab`); null for a type the list did not use when it was read.
 */
export function hrSpecialistKindOfType(type: string): string | null {
	switch (type.trim().toLowerCase()) {
		case "pol":
			return HR_POLYCLINIC;
		case "ppv":
		case "ppz":
		case "lab":
			return HR_SPECIALIST_PRACTICE;
		case "dz":
			return HR_HEALTH_CENTRE;
		case "zjz":
			return HR_PUBLIC_HEALTH_INSTITUTE;
		default:
			return null;
	}
}

export const HR_DEFAULT_PROFESSIONS = Object.keys(HR_PROFESSIONS);

/** An activity of the insurer's lists: the list a row comes from. */
export type HrActivity = "opca" | "ped" | "gin" | "dent";

/**
 * The activities of the insurer's lists (one list each) and the kind of doctor each is. The key
 * is the activity's code on the page (`skill_code`).
 */
export const HR_ACTIVITIES: Readonly<Record<HrActivity, string>> = {
	/** Opća/obiteljska medicina. */
	opca: HR_FAMILY_DOCTOR,
	/** Zdravstvena zaštita predškolske djece. */
	ped: HR_PAEDIATRICIAN,
	/** Zdravstvena zaštita žena. */
	gin: HR_GYNAECOLOGIST,
	/** Dentalna zdravstvena zaštita (polivalentna). */
	dent: HR_DENTIST,
};

/** The kind of doctor of an activity (`opca` → `HR_FAMILY_DOCTOR`), or null. */
export function hrProfessionOfActivity(code: string | null | undefined): string | null {
	const key = code?.trim() ?? "";
	return Object.hasOwn(HR_ACTIVITIES, key) ? HR_ACTIVITIES[key as HrActivity] : null;
}

/** Listing slug of a Croatian page: its kind's listing. */
export function hrListingSlugFor(
	professionCode: string,
	_specialtyCode?: string | null | undefined,
): string | null {
	return HR_PROFESSIONS[professionCode]?.slug ?? null;
}

/** Every Croatian listing slug. */
export function allHrListingSlugs(): Set<string> {
	return new Set(Object.values(HR_PROFESSIONS).map((profession) => profession.slug));
}

/** Every slug of the Croatian labels (`taxonomy.listing.*`, `taxonomy.profession.*`): listings and kinds. */
export function allHrTaxonomySlugs(): Set<string> {
	return new Set([...allHrListingSlugs(), ...Object.values(HR_KIND_SLUGS)]);
}

const HR_LISTING_SLUGS: ReadonlySet<string> = allHrListingSlugs();

/**
 * First URL segments of the Croatian pages that can never be a listing slug: the Croatian route
 * segments of the app (`/hr/lijecnik/…`, `/hr/imenik`) and the technical ones.
 */
export const HR_RESERVED_SEGMENTS = [
	"lijecnik",
	"ustanova",
	"imenik",
	"trazilica",
	"pro",
	"rdv",
	"alerte-nouveaux-patients",
	"api",
	"opposition-demarchage",
	"o-projektu",
	"open-source",
	"podaci",
	"pristupacnost",
	"zastita-osobnih-podataka",
	"impresum",
	"uvjeti-koristenja",
	"guides",
	"og",
	"sitemaps",
	"_ui",
	"on-duty-pharmacies",
	"locum",
	"na-vasu-stranicu",
	"open-data",
] as const;

/** True when `slug` can be served as a Croatian listing page. */
export function isHrListingSlug(slug: string): boolean {
	return !(HR_RESERVED_SEGMENTS as readonly string[]).includes(slug) && HR_LISTING_SLUGS.has(slug);
}

/**
 * The profession code whose listing a slug is (`dentalna-medicina` → `HR_DENTIST`), if any: the
 * first of a listing's kinds (`specijalisticka-zastita` → `HR_POLYCLINIC`).
 */
export function hrProfessionOfListingSlug(slug: string): string | undefined {
	return Object.entries(HR_PROFESSIONS).find(([, profession]) => profession.slug === slug)?.[0];
}
