/**
 * Belgian taxonomy: the kinds of place of care the Belgian market lists (docs/adr/0002-multi-country.md,
 * "Belgium"), each its own listing:
 * - from Flanders' care facilities recognised by the Department of Care (Departement Zorg, "Bron:
 *   VAZG", Modellicentie gratis hergebruik): general hospitals and psychiatric hospitals (one
 *   page per campus), care homes (woonzorgcentra), psychiatric care homes (psychiatrische
 *   verzorgingstehuizen), mental-health centres (centra voor geestelijke gezondheidszorg, one page
 *   per site) and home nursing services (diensten voor thuisverpleging);
 * - from Wallonia's establishments for older people (AViQ, CC BY 4.0): its care homes (maisons
 *   de repos), the same kind as Flanders' woonzorgcentra;
 * - from INAMI/RIZIV's list of the maisons médicales paid by the forfait ("libres de droit …
 *   moyennant mention de la source"): the community health centres of the three regions
 *   (wijkgezondheidscentra, maisons médicales), where general practice is paid by a monthly
 *   amount per enrolled patient rather than per consultation.
 *
 * A Belgian page is a place of care, never a person: the Data Protection Authority's decision
 * 149/2023 forbids listing practitioners who did not sign up, so practitioners stay opt-in, and
 * the Walloon list's names of directors and representatives are never read. Brussels' and
 * Wallonia's hospitals have no open list: they are not covered yet.
 *
 * Labels are not stored here: they live in the i18n catalogs under `taxonomy.*`, keyed by listing
 * slug, like the other markets'. One slug per listing, its key in both languages of the market:
 * Dutch, the language of most of the market's people and of most of its lists, in the plural,
 * since the Netherlands' singular slugs (`ziekenhuis`) name the Dutch market. Slugs never collide
 * with another market's (tested). The French pages' URLs write each listing in French
 * (`BE_LISTING_SLUGS_BY_LANGUAGE`, `/be-fr/maisons-de-repos/…`, #262).
 */

/** General hospitals (algemene ziekenhuizen), one page per campus. */
export const BE_HOSPITAL = "BE_HOSPITAL";
/** Psychiatric hospitals (psychiatrische ziekenhuizen), one page per campus. */
export const BE_PSYCHIATRIC_HOSPITAL = "BE_PSYCHIATRIC_HOSPITAL";
/** Care homes: Flanders' woonzorgcentra and Wallonia's maisons de repos. */
export const BE_CARE_HOME = "BE_CARE_HOME";
/** Psychiatric care homes (psychiatrische verzorgingstehuizen). */
export const BE_PSYCHIATRIC_CARE_HOME = "BE_PSYCHIATRIC_CARE_HOME";
/** Mental-health centres (centra voor geestelijke gezondheidszorg), one page per site. */
export const BE_MENTAL_HEALTH_CENTRE = "BE_MENTAL_HEALTH_CENTRE";
/** Home nursing services (diensten voor thuisverpleging). */
export const BE_HOME_NURSING = "BE_HOME_NURSING";
/**
 * Community health centres paid by the forfait (wijkgezondheidscentra, maisons médicales): INAMI's
 * list, in the three regions.
 */
export const BE_COMMUNITY_HEALTH_CENTRE = "BE_COMMUNITY_HEALTH_CENTRE";

/** Profession codes of the Belgian places of care (kinds of place) and their listing slugs. */
export const BE_PROFESSIONS: Readonly<Record<string, { slug: string; enabled: boolean }>> = {
	[BE_HOSPITAL]: { slug: "ziekenhuizen", enabled: true },
	[BE_PSYCHIATRIC_HOSPITAL]: { slug: "psychiatrische-ziekenhuizen", enabled: true },
	[BE_CARE_HOME]: { slug: "woonzorgcentra", enabled: true },
	[BE_PSYCHIATRIC_CARE_HOME]: { slug: "psychiatrische-verzorgingstehuizen", enabled: true },
	[BE_MENTAL_HEALTH_CENTRE]: { slug: "geestelijke-gezondheidszorg", enabled: true },
	[BE_HOME_NURSING]: { slug: "thuisverpleging", enabled: true },
	[BE_COMMUNITY_HEALTH_CENTRE]: { slug: "wijkgezondheidscentra", enabled: true },
};

/**
 * The URL slug of each listing on the French pages (`/be-fr`), by its slug: the listing's French
 * name as France's pages print it (the `taxonomy.listing` labels of the French catalog, tested in
 * the web app), so `/be-fr/maisons-de-repos/…` reads as the Dutch pages' `/be/woonzorgcentra/…`
 * does. The Dutch slug stays the listing's key everywhere else (the read models, the catalogs,
 * the search): only its URLs change (the web app's `~/lib/localized-slugs`).
 */
export const BE_LISTING_SLUGS_BY_LANGUAGE: Readonly<
	Record<"fr", Readonly<Record<string, string>>>
> = {
	fr: {
		ziekenhuizen: "hopitaux",
		"psychiatrische-ziekenhuizen": "hopitaux-psychiatriques",
		woonzorgcentra: "maisons-de-repos",
		"psychiatrische-verzorgingstehuizen": "maisons-de-soins-psychiatriques",
		"geestelijke-gezondheidszorg": "centres-de-sante-mentale",
		thuisverpleging: "services-de-soins-infirmiers-a-domicile",
		wijkgezondheidscentra: "maisons-medicales",
	},
};

export const BE_DEFAULT_PROFESSIONS = [
	BE_HOSPITAL,
	BE_PSYCHIATRIC_HOSPITAL,
	BE_CARE_HOME,
	BE_PSYCHIATRIC_CARE_HOME,
	BE_MENTAL_HEALTH_CENTRE,
	BE_HOME_NURSING,
	BE_COMMUNITY_HEALTH_CENTRE,
] as const;

/** The hospital kinds: what only Flanders' list holds (Brussels' and Wallonia's are not open). */
export const BE_HOSPITAL_KINDS: readonly string[] = [BE_HOSPITAL, BE_PSYCHIATRIC_HOSPITAL];

/** Listing slug of a Belgian place of care: its kind's (no specialty decides a listing). */
export function beListingSlugFor(
	professionCode: string,
	_specialtyCode?: string | null | undefined,
): string | null {
	return BE_PROFESSIONS[professionCode]?.slug ?? null;
}

const BE_LISTING_SLUGS: ReadonlySet<string> = new Set(
	Object.values(BE_PROFESSIONS).map((profession) => profession.slug),
);

/** Every Belgian listing slug. */
export function allBeListingSlugs(): Set<string> {
	return new Set(BE_LISTING_SLUGS);
}

/**
 * First URL segments of the Belgian pages that can never be a listing slug: the route segments of
 * the market's two languages (`/be/zorglocatie/…`, the Netherlands' Dutch words, and
 * `/be-fr/etablissement/…`, Switzerland's French ones) and the technical ones.
 */
export const BE_RESERVED_SEGMENTS = [
	// Dutch (/be)
	"zorglocatie",
	"organisatie",
	"overzicht",
	"zoeken",
	"over",
	"gegevens",
	"toegankelijkheid",
	"privacy",
	"juridische-informatie",
	"voorwaarden",
	// French (/be-fr)
	"etablissement",
	"organisation",
	"annuaire",
	"recherche",
	"a-propos",
	"donnees",
	"accessibilite",
	"confidentialite",
	"mentions-legales",
	"conditions",
	"praticien",
	// Every language
	"pro",
	"rdv",
	"alerte-nouveaux-patients",
	"api",
	"opposition-demarchage",
	"open-source",
	"guides",
	"og",
	"sitemaps",
	"_ui",
	"on-duty-pharmacies",
	"pharmacie-de-garde",
	"locum",
	"remplacement",
	"op-uw-website",
	"sur-votre-site",
	"open-data",
	"donnees-ouvertes",
] as const;

/** True when `slug` can be served as a Belgian listing page. */
export function isBeListingSlug(slug: string): boolean {
	return !(BE_RESERVED_SEGMENTS as readonly string[]).includes(slug) && BE_LISTING_SLUGS.has(slug);
}

/** The profession code of a Belgian listing slug (`woonzorgcentra` → `BE_CARE_HOME`). */
export function beProfessionOfListingSlug(slug: string): string | undefined {
	return Object.entries(BE_PROFESSIONS).find(([, profession]) => profession.slug === slug)?.[0];
}
