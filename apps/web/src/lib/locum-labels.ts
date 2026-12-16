import "server-only";
import {
	LOCUM_PROFESSIONS,
	SPECIALTY_PROFESSION,
	type StudentProfession,
} from "@apercura/core/locum";
import { FR_PROFESSIONS, FR_SPECIALTIES } from "@apercura/core/taxonomy";
import type { Locale } from "~/i18n/routing";
import { getTaxonomyLabels } from "./labels";

/** The printed occupation of each listing a replacement can be for, by slug. */
export type LocumLabels = Readonly<Record<string, string>>;

/**
 * The occupations the replacement pages print, resolved on the server: their client parts get
 * these words only, never the taxonomy of every market.
 */
export async function locumLabels(locale: Locale): Promise<LocumLabels> {
	const labels = await getTaxonomyLabels(locale);
	const slugs = new Set(LOCUM_PROFESSIONS.map((code) => FR_PROFESSIONS[code]?.slug));
	for (const specialty of Object.values(FR_SPECIALTIES)) {
		if ((LOCUM_PROFESSIONS as readonly string[]).includes(specialty.profession)) {
			slugs.add(specialty.slug);
		}
	}
	return Object.fromEntries(
		[...slugs].flatMap((slug) => {
			const label = labels.listing(slug);
			return slug && label ? [[slug, label]] : [];
		}),
	);
}

/**
 * The listings a student's licence can be for, by profession: the specialties of doctors, general
 * practice among them, and the profession itself for the two others. The same slugs as a page's
 * and a mission's, so that a licence is matched like a page.
 */
export function studentListings(): Record<StudentProfession, string[]> {
	const specialties = Object.values(FR_SPECIALTIES)
		.filter((specialty) => specialty.profession === SPECIALTY_PROFESSION)
		.map((specialty) => specialty.slug);
	const own = (code: StudentProfession) => FR_PROFESSIONS[code]?.slug ?? [];
	return { "10": [...new Set(specialties)], "40": [own("40")].flat(), "50": [own("50")].flat() };
}
