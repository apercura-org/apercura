/**
 * United Kingdom taxonomy: the kinds of practice and care service the open lists
 * give (docs/adr/0002-multi-country.md, "United Kingdom"). The UK pages list
 * practices and services, not people: GP practices, dental practices, community
 * pharmacies and opticians, each from the open data of the nation that runs them
 * (NHS England's Organisation Data Service for England and Wales, Public Health
 * Scotland, the Business Services Organisation in Northern Ireland), and the care
 * homes, hospitals, hospices and urgent care centres the care regulators and the
 * NHS register (the CQC in England, the Care Inspectorate in Scotland, the RQIA in
 * Northern Ireland, NHS Wales's care home sites through ODS, Public Health
 * Scotland's hospitals). Individual clinicians are not open data (the GMC register
 * needs a licence), so there is no specialty.
 *
 * Labels are not stored here: they live in the i18n catalogs under `taxonomy.*`,
 * keyed by listing slug, like the French and Austrian ones. Listing slugs are
 * English and never collide with a French or Austrian one (tested), so a listing
 * slug always names one market.
 */

/** GP practices (general practice surgeries, NHS GP contracts). */
export const GB_GP_PRACTICE = "GB_GP";

/** Dental practices providing NHS dentistry. */
export const GB_DENTAL_PRACTICE = "GB_DENTAL";

/** Community pharmacies on the NHS pharmaceutical lists. */
export const GB_PHARMACY = "GB_PHARMACY";

/** Opticians: optical practices (sight tests and glasses). */
export const GB_OPTICIAN = "GB_OPTICIAN";

/** Care homes (residential and nursing homes for adults). */
export const GB_CARE_HOME = "GB_CARE_HOME";

/** Hospitals, NHS and independent, mental health hospitals included. */
export const GB_HOSPITAL = "GB_HOSPITAL";

/** Hospices. */
export const GB_HOSPICE = "GB_HOSPICE";

/** Urgent care centres (urgent treatment centres, walk-in centres, minor injury units). */
export const GB_URGENT_CARE = "GB_URGENT_CARE";

/**
 * Profession codes of the UK sources (kinds of practice) and their URL slugs. Ireland reads the
 * same English catalog and lists its hospitals under `hospitals`, and Spain names a kind
 * `hospital`, so the UK's are under `hospital-services` (as Ireland's pharmacies are under
 * `pharmacy`, the UK's under `pharmacies`): a listing slug always names one market.
 */
export const GB_PROFESSIONS: Readonly<Record<string, { slug: string; enabled: boolean }>> = {
	[GB_GP_PRACTICE]: { slug: "gp-practices", enabled: true },
	[GB_DENTAL_PRACTICE]: { slug: "dental-practices", enabled: true },
	[GB_PHARMACY]: { slug: "pharmacies", enabled: true },
	[GB_OPTICIAN]: { slug: "opticians", enabled: true },
	[GB_CARE_HOME]: { slug: "care-homes", enabled: true },
	[GB_HOSPITAL]: { slug: "hospital-services", enabled: true },
	[GB_HOSPICE]: { slug: "hospices", enabled: true },
	[GB_URGENT_CARE]: { slug: "urgent-care-centres", enabled: true },
};

export const GB_DEFAULT_PROFESSIONS = [
	GB_GP_PRACTICE,
	GB_DENTAL_PRACTICE,
	GB_PHARMACY,
	GB_OPTICIAN,
	GB_CARE_HOME,
	GB_HOSPITAL,
	GB_HOSPICE,
	GB_URGENT_CARE,
] as const;

/** Listing slug of a UK practice: its kind's (`gp-practices`). The sources name no specialty. */
export function gbListingSlugFor(
	professionCode: string,
	_specialtyCode?: string | null | undefined,
): string | null {
	return GB_PROFESSIONS[professionCode]?.slug ?? null;
}

const GB_LISTING_SLUGS: ReadonlySet<string> = new Set(
	Object.values(GB_PROFESSIONS).map((profession) => profession.slug),
);

/** Every UK listing slug. */
export function allGbListingSlugs(): Set<string> {
	return new Set(GB_LISTING_SLUGS);
}

/**
 * First URL segments of the UK pages that can never be a listing slug: the English
 * route segments of the app (`/gb/practice/…`, `/gb/directory`) and the technical
 * ones.
 */
export const GB_RESERVED_SEGMENTS = [
	"practice",
	"establishment",
	"directory",
	"search",
	"pro",
	"rdv",
	"alerte-nouveaux-patients",
	"api",
	"opposition-demarchage",
	"about",
	"open-source",
	"data",
	"accessibility",
	"privacy",
	"legal-notice",
	"terms",
	"guides",
	"og",
	"sitemaps",
	"_ui",
	"on-duty-pharmacies",
	"locum",
	"on-your-website",
	"open-data",
] as const;

/** True when `slug` can be served as a UK listing page. */
export function isGbListingSlug(slug: string): boolean {
	return !(GB_RESERVED_SEGMENTS as readonly string[]).includes(slug) && GB_LISTING_SLUGS.has(slug);
}

/** The profession code of a UK listing slug (`gp-practices` -> `GB_GP`). */
export function gbProfessionOfListingSlug(slug: string): string | undefined {
	return Object.entries(GB_PROFESSIONS).find(([, profession]) => profession.slug === slug)?.[0];
}
