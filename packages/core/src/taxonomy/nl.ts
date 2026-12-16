/**
 * Dutch taxonomy: the kinds of place of care the Dutch market lists, mapped to Dutch listing
 * slugs (docs/adr/0002-multi-country.md, "Netherlands").
 *
 * The Netherlands publishes no open list of its health professionals (the BIG register is
 * searched one person at a time, docs/data-requests/nl-big-register.md). The market lists what is
 * open:
 * - every pharmacy of the Health and Youth Care Inspectorate's register of established
 *   pharmacists (IGJ, "Register van gevestigde apothekers", CC0): community pharmacies, dispensing
 *   outpatient pharmacies and hospital pharmacies, once per site, never per pharmacist;
 * - every hospital location of RIVM's list (VZinfo, "Ziekenhuislocaties"): general, academic and
 *   children's hospitals, and the outpatient clinics (buitenpoliklinieken) hospitals run away
 *   from their main sites;
 * - every GP out-of-hours post of RIVM's map (VZinfo, "Locaties huisartsenspoedposten"): where a
 *   patient goes in the evening, at night and at weekends (huisartsenpost, HAP).
 *
 * Labels are not stored here: they live in the i18n catalogs under `taxonomy.*`, keyed by listing
 * slug. Listing slugs are Dutch, in the singular as Dutch directories write them (`apotheek`,
 * `ziekenhuis`, `huisartsenpost`): Germany's pharmacies are `apotheken`, so the plural would
 * name two markets. A kind's slug is the word RIVM's and IGJ's lists use for one site
 * (`ziekenhuislocatie`, `huisartsenspoedpost`), a key only, never a listing. Slugs never collide
 * with another market's (tested).
 */

/** The pharmacies of the IGJ register (one per site). */
export const NL_PHARMACY = "NL_PHARMACY";
/** The hospital locations of RIVM's list: general, academic and children's hospitals. */
export const NL_HOSPITAL = "NL_HOSPITAL";
/** The outpatient clinics a hospital runs away from its main sites (buitenpoliklinieken). */
export const NL_OUTPATIENT_CLINIC = "NL_OUTPATIENT_CLINIC";

/** The GP out-of-hours posts of RIVM's map (huisartsenposten, huisartsenspoedposten). */
export const NL_OUT_OF_HOURS_POST = "NL_OUT_OF_HOURS_POST";

/** Profession codes of the Dutch places of care and their listing. */
export const NL_PROFESSIONS: Readonly<Record<string, { slug: string; enabled: boolean }>> = {
	[NL_HOSPITAL]: { slug: "ziekenhuis", enabled: true },
	[NL_OUTPATIENT_CLINIC]: { slug: "buitenpolikliniek", enabled: true },
	[NL_PHARMACY]: { slug: "apotheek", enabled: true },
	[NL_OUT_OF_HOURS_POST]: { slug: "huisartsenpost", enabled: true },
};

export const NL_DEFAULT_PROFESSIONS = Object.keys(NL_PROFESSIONS);

/** The kind of a place in the singular, as its page and cards name it (`taxonomy.profession.*`). */
export const NL_KIND_SLUGS: Readonly<Record<string, string>> = {
	[NL_HOSPITAL]: "ziekenhuislocatie",
	[NL_OUTPATIENT_CLINIC]: "polikliniek",
	[NL_PHARMACY]: "apotheekvestiging",
	[NL_OUT_OF_HOURS_POST]: "huisartsenspoedpost",
};

/** Listing slug of a Dutch place of care: its kind's (no specialty decides a listing). */
export function nlListingSlugFor(
	professionCode: string,
	_specialtyCode?: string | null | undefined,
): string | null {
	return NL_PROFESSIONS[professionCode]?.slug ?? null;
}

/** Every Dutch listing slug. */
export function allNlListingSlugs(): Set<string> {
	return new Set(Object.values(NL_PROFESSIONS).map((profession) => profession.slug));
}

/** Every slug of the Dutch labels (`taxonomy.listing.*`, `taxonomy.profession.*`): listings and kinds. */
export function allNlTaxonomySlugs(): Set<string> {
	return new Set([...allNlListingSlugs(), ...Object.values(NL_KIND_SLUGS)]);
}

const NL_LISTING_SLUGS: ReadonlySet<string> = allNlListingSlugs();

/**
 * First URL segments of the Dutch pages that can never be a listing slug: the Dutch route
 * segments of the market (`/nl/zorglocatie/…`, `/nl/overzicht`) and the technical ones.
 */
export const NL_RESERVED_SEGMENTS = [
	"zorglocatie",
	"organisatie",
	"overzicht",
	"zoeken",
	"pro",
	"rdv",
	"alerte-nouveaux-patients",
	"api",
	"opposition-demarchage",
	"over",
	"open-source",
	"gegevens",
	"toegankelijkheid",
	"privacy",
	"juridische-informatie",
	"voorwaarden",
	"guides",
	"og",
	"sitemaps",
	"_ui",
	"on-duty-pharmacies",
	"locum",
	"op-uw-website",
	"open-data",
] as const;

/** True when `slug` can be served as a Dutch listing page. */
export function isNlListingSlug(slug: string): boolean {
	return !(NL_RESERVED_SEGMENTS as readonly string[]).includes(slug) && NL_LISTING_SLUGS.has(slug);
}

/** The profession code whose listing a slug is (`apotheek` → `NL_PHARMACY`), if any. */
export function nlProfessionOfListingSlug(slug: string): string | undefined {
	return Object.entries(NL_PROFESSIONS).find(([, profession]) => profession.slug === slug)?.[0];
}

/** The kind slug of a Dutch place's profession (`NL_HOSPITAL` → `ziekenhuislocatie`), if any. */
export function nlKindSlugOf(professionCode: string | null | undefined): string | null {
	return professionCode ? (NL_KIND_SLUGS[professionCode] ?? null) : null;
}
