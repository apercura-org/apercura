import type { ColleagueLabels } from "~/lib/colleague-labels";

/** "Cardiologist, Lyon": what a public page prints under the name. */
export const colleagueLine = (
	{ occupations }: Pick<ColleagueLabels, "occupations">,
	{ listingSlug, town }: { listingSlug: string | null; town: string | null },
) =>
	[listingSlug ? (occupations[listingSlug] ?? listingSlug) : null, town].filter(Boolean).join(", ");
