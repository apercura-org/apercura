/**
 * Icelandic taxonomy: the kinds of place the Icelandic market lists, mapped to Icelandic listing
 * slugs (docs/adr/0002-multi-country.md, "Iceland").
 *
 * Iceland publishes no open list of its health professionals (the Directorate of Health's
 * register of licences, Starfsleyfaskrá, is searched one person at a time) nor of its hospitals
 * and health centres. The market lists what the Icelandic Medicines Agency (Lyfjastofnun)
 * publishes of the places it supervises, reusable with a reference to its pages:
 * - every pharmacy (apótek, lyfjabúð) of its list "Öll apótek og lyfsölur";
 * - every pharmacy branch (lyfjaútibú) of the same list, run by a pharmacy where there is none,
 *   in three classes (A with a pharmacist, B and C with trained staff): a page of its own, since a
 *   branch is where people of its town get their medicines;
 * - every medical centre (læknastöð) the agency supervises for its medicines, a short list of
 *   private clinics, not every clinic of the country.
 * Never a person: the list's licence-holding pharmacist (lyfsöluleyfishafi) is never read.
 *
 * Labels are not stored here: they live in the i18n catalogs under `taxonomy.*`, keyed by listing
 * slug. Listing slugs are Icelandic, as the agency's own pages name its lists (`lyfjabudir`,
 * `lyfjautibu`, `laeknastodvar`): Norway's pharmacies are `apotek`, so the word Icelanders also use
 * would name two markets. A kind's slug is the word in the definite form (`lyfjabudin`), a key
 * only, never a listing. Slugs never collide with another market's (tested).
 */

/** The pharmacies of Lyfjastofnun's list. */
export const IS_PHARMACY = "IS_PHARMACY";
/** The pharmacy branches (lyfjaútibú, classes A, B and C) of Lyfjastofnun's list. */
export const IS_PHARMACY_BRANCH = "IS_PHARMACY_BRANCH";
/** The medical centres (læknastöðvar) Lyfjastofnun supervises. */
export const IS_MEDICAL_CENTRE = "IS_MEDICAL_CENTRE";
export const IS_HEALTH_CENTRE = "IS_HEALTH_CENTRE";

/** Profession codes of the Icelandic places and their listing. */
export const IS_PROFESSIONS: Readonly<Record<string, { slug: string; enabled: boolean }>> = {
	[IS_PHARMACY]: { slug: "lyfjabudir", enabled: true },
	[IS_PHARMACY_BRANCH]: { slug: "lyfjautibu", enabled: true },
	[IS_MEDICAL_CENTRE]: { slug: "laeknastodvar", enabled: true },
	[IS_HEALTH_CENTRE]: { slug: "heilsugaeslustodvar", enabled: true },
};

export const IS_DEFAULT_PROFESSIONS = Object.keys(IS_PROFESSIONS);

/** The kind of a place in the singular, as its page and cards name it (`taxonomy.profession.*`). */
export const IS_KIND_SLUGS: Readonly<Record<string, string>> = {
	[IS_PHARMACY]: "lyfjabudin",
	[IS_PHARMACY_BRANCH]: "lyfjautibuid",
	[IS_MEDICAL_CENTRE]: "laeknastodin",
	[IS_HEALTH_CENTRE]: "heilsugaeslustodin",
};

/** Listing slug of an Icelandic place: its kind's (no specialty decides a listing). */
export function icelandListingSlugFor(
	professionCode: string,
	_specialtyCode?: string | null | undefined,
): string | null {
	return IS_PROFESSIONS[professionCode]?.slug ?? null;
}

/** Every Icelandic listing slug. */
export function allIsListingSlugs(): Set<string> {
	return new Set(Object.values(IS_PROFESSIONS).map((profession) => profession.slug));
}

/** Every slug of the Icelandic labels (`taxonomy.listing.*`, `taxonomy.profession.*`): listings and kinds. */
export function allIsTaxonomySlugs(): Set<string> {
	return new Set([...allIsListingSlugs(), ...Object.values(IS_KIND_SLUGS)]);
}

const IS_LISTING_SLUGS: ReadonlySet<string> = allIsListingSlugs();

/**
 * First URL segments of the Icelandic pages that can never be a listing slug: the Icelandic route
 * segments of the market (`/is/starfsstod/…`, `/is/yfirlit`) and the technical ones.
 */
export const IS_RESERVED_SEGMENTS = [
	"starfsstod",
	"rekstraradili",
	"yfirlit",
	"leit",
	"pro",
	"rdv",
	"alerte-nouveaux-patients",
	"api",
	"opposition-demarchage",
	"um",
	"open-source",
	"gogn",
	"adgengi",
	"personuvernd",
	"lagalegar-upplysingar",
	"skilmalar",
	"guides",
	"og",
	"sitemaps",
	"_ui",
	"on-duty-pharmacies",
	"locum",
	"a-vefinn-thinn",
	"open-data",
] as const;

/** True when `slug` can be served as an Icelandic listing page. */
export function isIsListingSlug(slug: string): boolean {
	return !(IS_RESERVED_SEGMENTS as readonly string[]).includes(slug) && IS_LISTING_SLUGS.has(slug);
}

/** The profession code whose listing a slug is (`lyfjabudir` → `IS_PHARMACY`), if any. */
export function icelandProfessionOfListingSlug(slug: string): string | undefined {
	return Object.entries(IS_PROFESSIONS).find(([, profession]) => profession.slug === slug)?.[0];
}

/** The kind slug of an Icelandic place's profession (`IS_PHARMACY` → `lyfjabudin`), if any. */
export function icelandKindSlugOf(professionCode: string | null | undefined): string | null {
	return professionCode ? (IS_KIND_SLUGS[professionCode] ?? null) : null;
}
