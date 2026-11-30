/**
 * Croatian taxonomy: the four kinds of contracted primary-care doctor of the health insurer's
 * lists (Hrvatski zavod za zdravstveno osiguranje, "Popis doktora ugovorenih u djelatnosti …"),
 * one list each, mapped to Croatian listing slugs (docs/adr/0002-multi-country.md, "Croatia").
 *
 * A Croatian page is a doctor, named by the insurer's list: a family doctor (opća/obiteljska
 * medicina), a paediatrician (zdravstvena zaštita predškolske djece), a gynaecologist
 * (zdravstvena zaštita žena) or a dentist (dentalna zdravstvena zaštita, polivalentna). The list a
 * row comes from is its activity (`opca`, `ped`, `gin`, `dent`): it names the practice on the
 * page (`taxonomy.hrActivity.*`).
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

/** Profession codes of the Croatian doctors and their URL slugs. */
export const HR_PROFESSIONS: Readonly<Record<string, { slug: string; enabled: boolean }>> = {
	[HR_FAMILY_DOCTOR]: { slug: "obiteljska-medicina", enabled: true },
	[HR_PAEDIATRICIAN]: { slug: "pedijatrija", enabled: true },
	[HR_GYNAECOLOGIST]: { slug: "ginekologija", enabled: true },
	[HR_DENTIST]: { slug: "dentalna-medicina", enabled: true },
};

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

/** Listing slug of a Croatian doctor: the slug of their kind. */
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
	"api",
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
] as const;

/** True when `slug` can be served as a Croatian listing page. */
export function isHrListingSlug(slug: string): boolean {
	return !(HR_RESERVED_SEGMENTS as readonly string[]).includes(slug) && HR_LISTING_SLUGS.has(slug);
}

/** The profession code whose listing a slug is (`dentalna-medicina` → `HR_DENTIST`), if any. */
export function hrProfessionOfListingSlug(slug: string): string | undefined {
	return Object.entries(HR_PROFESSIONS).find(([, profession]) => profession.slug === slug)?.[0];
}
