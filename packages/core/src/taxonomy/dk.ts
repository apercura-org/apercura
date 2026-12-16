/**
 * Danish taxonomy: the kinds of place of care the Danish market lists, mapped to Danish listing
 * slugs (docs/adr/0002-multi-country.md, "Denmark").
 *
 * Denmark's national register of health-care units (SOR) has no licence yet
 * (docs/data-requests/dk-sor.md). The market lists what is open: the units of the Danish Medicines
 * Agency's list that dispense prescriptions ("Liste over receptekspederende enheder",
 * Lægemiddelstyrelsen), each a counter people walk into:
 * - the pharmacies (apoteker), each run under a pharmacy licence (apoteksbevilling), and those
 *   a pharmacist runs under an additional licence (tillægsbevilling);
 * - their branches (apoteksfilialer), a smaller pharmacy a pharmacy runs elsewhere, which
 *   dispenses prescriptions too.
 * The list's online-only pharmacies (internetapoteker) have no counter and are left out; the
 * pharmacy outlets (apoteksudsalg), over-the-counter outlets (håndkøbsudsalg) and collection
 * points (medicinudleveringssteder) are not on it.
 *
 * Labels are not stored here: they live in the i18n catalogs under `taxonomy.*`, keyed by listing
 * slug. The one listing is `apoteker`, the Danish plural (Norway's is `apotek`, Sweden's
 * `apoteken`), and holds both kinds, which a page and its card name apart: a pharmacy
 * (`folkeapotek`, the word Danish law uses for the pharmacies open to the public, as against
 * hospital pharmacies) or a branch (`apoteksfilial`). A kind's slug is a key only, never a
 * listing. Slugs never collide with another market's (tested).
 */

/** The pharmacies of the Medicines Agency's list, under a licence or an additional licence. */
export const DK_PHARMACY = "DK_PHARMACY";
/** The branches (apoteksfilialer) a pharmacy runs under its licence. */
export const DK_PHARMACY_BRANCH = "DK_PHARMACY_BRANCH";

/** The listing slug of the Danish pharmacies and their branches. */
export const DK_PHARMACY_LISTING = "apoteker";

/** Profession codes of the Danish places of care and their listing. */
export const DK_PROFESSIONS: Readonly<Record<string, { slug: string; enabled: boolean }>> = {
	[DK_PHARMACY]: { slug: DK_PHARMACY_LISTING, enabled: true },
	[DK_PHARMACY_BRANCH]: { slug: DK_PHARMACY_LISTING, enabled: true },
};

export const DK_DEFAULT_PROFESSIONS = Object.keys(DK_PROFESSIONS);

/** The kind of a place in the singular, as its page and cards name it (`taxonomy.profession.*`). */
export const DK_KIND_SLUGS: Readonly<Record<string, string>> = {
	[DK_PHARMACY]: "folkeapotek",
	[DK_PHARMACY_BRANCH]: "apoteksfilial",
};

/** Listing slug of a Danish place of care: its kind's (no specialty decides a listing). */
export function dkListingSlugFor(
	professionCode: string,
	_specialtyCode?: string | null | undefined,
): string | null {
	return DK_PROFESSIONS[professionCode]?.slug ?? null;
}

/** Every Danish listing slug. */
export function allDkListingSlugs(): Set<string> {
	return new Set(Object.values(DK_PROFESSIONS).map((profession) => profession.slug));
}

/** Every slug of the Danish labels (`taxonomy.listing.*`, `taxonomy.profession.*`): listings and kinds. */
export function allDkTaxonomySlugs(): Set<string> {
	return new Set([...allDkListingSlugs(), ...Object.values(DK_KIND_SLUGS)]);
}

const DK_LISTING_SLUGS: ReadonlySet<string> = allDkListingSlugs();

/**
 * First URL segments of the Danish pages that can never be a listing slug: the Danish route
 * segments of the market (`/dk/virksomhed/…`, `/dk/oversigt`) and the technical ones.
 */
export const DK_RESERVED_SEGMENTS = [
	"virksomhed",
	"organisation",
	"oversigt",
	"soeg",
	"pro",
	"rdv",
	"alerte-nouveaux-patients",
	"api",
	"opposition-demarchage",
	"om",
	"open-source",
	"data",
	"tilgaengelighed",
	"privatliv",
	"juridisk-information",
	"vilkaar",
	"guides",
	"og",
	"sitemaps",
	"_ui",
	"on-duty-pharmacies",
	"locum",
	"paa-jeres-hjemmeside",
	"open-data",
] as const;

/** True when `slug` can be served as a Danish listing page. */
export function isDkListingSlug(slug: string): boolean {
	return !(DK_RESERVED_SEGMENTS as readonly string[]).includes(slug) && DK_LISTING_SLUGS.has(slug);
}

/**
 * The profession code whose listing a slug is (`apoteker` → `DK_PHARMACY`), if any: the listing
 * holds the branches too, under the pharmacies' code.
 */
export function dkProfessionOfListingSlug(slug: string): string | undefined {
	return Object.entries(DK_PROFESSIONS).find(([, profession]) => profession.slug === slug)?.[0];
}

/** The kind slug of a Danish place's profession (`DK_PHARMACY_BRANCH` → `apoteksfilial`), if any. */
export function dkKindSlugOf(professionCode: string | null | undefined): string | null {
	return professionCode ? (DK_KIND_SLUGS[professionCode] ?? null) : null;
}
