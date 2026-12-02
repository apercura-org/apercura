import { isFrEstablishmentListingSlug } from "@apercura/core/taxonomy";

/** The page a row of a listing or a search links to. */
export type PageHref =
	| { pathname: "/praticien/[slug]"; params: { slug: string } }
	| { pathname: "/etablissement/[slug]"; params: { slug: string } };

/**
 * True for a row whose page is a French establishment's of FINESS+ (#323: a pharmacy, an EHPAD,
 * a laboratory…), listed by its kind: its page is `/etablissement/{slug}`, never a
 * practitioner's.
 */
export function isEstablishmentRow(row: { listingSlug?: string | null }): boolean {
	return isFrEstablishmentListingSlug(row.listingSlug);
}

/** The page of a row: a French establishment's (`/etablissement`), else the practitioner's. */
export function pageHrefOf(row: { slug: string; listingSlug?: string | null }): PageHref {
	return isEstablishmentRow(row)
		? { pathname: "/etablissement/[slug]", params: { slug: row.slug } }
		: { pathname: "/praticien/[slug]", params: { slug: row.slug } };
}
