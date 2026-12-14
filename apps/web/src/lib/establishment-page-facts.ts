import type { TaxonomyLabels } from "~/lib/labels";
import type { EstablishmentPage } from "~/server/queries/establishment";

/*
 * What an establishment's page prints, decided once for the page (`/[locale]/etablissement/[slug]`)
 * and the MCP server's `get_page`, so an assistant never reads more than the page shows.
 */

/**
 * Whether the page is indexed: an establishment of a kind listed (#323), or a place where a
 * practitioner with an indexed page works.
 */
export function establishmentIndexable(
	page: Pick<EstablishmentPage, "establishment" | "practitioners">,
): boolean {
	return (
		Boolean(page.establishment?.indexable) ||
		page.practitioners.some((practitioner) => practitioner.indexable)
	);
}

/** What the establishment is: its kind of FINESS+ (#323), else the kind of place. */
export function establishmentKindOf(
	page: Pick<EstablishmentPage, "establishment" | "kind">,
	labels: TaxonomyLabels,
): string | null {
	const own = page.establishment
		? labels.occupation(page.establishment.listingSlug, "other", page.establishment.professionCode)
		: null;
	return own ?? labels.practiceKind(page.kind);
}

/**
 * The key of the page's source line (`Establishment` namespace): the registry and FINESS+ for a
 * place where practitioners work, FINESS+ (and Ameli's list of health centres for its phone or
 * its care) for an establishment alone (#323).
 */
export function establishmentSourceKey(
	page: Pick<EstablishmentPage, "establishment" | "practitioners" | "phoneSource">,
): "source" | "sourceFinessAmeli" | "sourceFiness" {
	const own = page.establishment;
	if (page.practitioners.length > 0) return "source";
	return own && (page.phoneSource === "ameli" || own.specialties.length > 0)
		? "sourceFinessAmeli"
		: "sourceFiness";
}
