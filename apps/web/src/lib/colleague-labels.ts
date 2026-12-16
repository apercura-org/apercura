import "server-only";
import { FR_PROFESSIONS, FR_SPECIALTIES } from "@apercura/core/taxonomy";
import type { Locale } from "~/i18n/routing";
import { getTaxonomyLabels } from "./labels";

/** What the messages print of a colleague: each occupation by slug, and the professions to choose from. */
export interface ColleagueLabels {
	occupations: Readonly<Record<string, string>>;
	professions: readonly { code: string; label: string }[];
}

/**
 * The occupations of the French directory, resolved on the server: the client parts get these words
 * only, never the taxonomy of every market.
 */
export async function colleagueLabels(locale: Locale): Promise<ColleagueLabels> {
	const labels = await getTaxonomyLabels(locale);
	const offered = Object.entries(FR_PROFESSIONS).filter(([, { enabled }]) => enabled);
	const slugs = [...offered.map(([, entry]) => entry), ...Object.values(FR_SPECIALTIES)].map(
		({ slug }) => slug,
	);
	return {
		occupations: Object.fromEntries(
			slugs.flatMap((slug) => {
				const label = labels.listing(slug);
				return label ? [[slug, label]] : [];
			}),
		),
		professions: offered.map(([code, { slug }]) => ({
			code,
			label: labels.profession(slug) ?? slug,
		})),
	};
}
