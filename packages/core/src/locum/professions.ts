/*
 * Who may take part: the five French professions whose Ordre frames replacements. A doctor is
 * matched by specialty (the listing of their page), the others by profession alone.
 */

/** TRE_G15 codes: doctors, dentists, midwives, nurses, physiotherapists. */
export const LOCUM_PROFESSIONS = ["10", "40", "50", "60", "70"] as const;
export type LocumProfession = (typeof LOCUM_PROFESSIONS)[number];

/** Doctors replace within their own specialty only; the other professions have none. */
export const SPECIALTY_PROFESSION = "10";

export function isLocumProfession(code: string): code is LocumProfession {
	return (LOCUM_PROFESSIONS as readonly string[]).includes(code);
}

export type ApplicationRefusal = "own_practice" | "profession" | "specialty";

/** Why this person cannot apply to this mission, or null when they can. */
export function applicationRefusal(
	person: { professionCode: string; listingSlug: string; organizationIds: readonly string[] },
	mission: { professionCode: string; listingSlug: string; organizationId: string },
): ApplicationRefusal | null {
	if (person.organizationIds.includes(mission.organizationId)) return "own_practice";
	if (person.professionCode !== mission.professionCode) return "profession";
	if (
		person.professionCode === SPECIALTY_PROFESSION &&
		person.listingSlug !== mission.listingSlug
	) {
		return "specialty";
	}
	return null;
}
