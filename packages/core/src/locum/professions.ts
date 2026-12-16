import type { LocalDate } from "../time";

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

/**
 * The professions whose rules let a student replace: the council authorises someone who holds a
 * licence de remplacement (doctors) or the level of study the rules ask for (dentists, midwives).
 * Nurses and physiotherapists are replaced by a registered colleague only.
 */
export const STUDENT_PROFESSIONS = ["10", "40", "50"] as const;
export type StudentProfession = (typeof STUDENT_PROFESSIONS)[number];

export function studentsMayReplace(code: string): code is StudentProfession {
	return (STUDENT_PROFESSIONS as readonly string[]).includes(code);
}

export type ApplicationRefusal =
	| "own_practice"
	| "profession"
	| "specialty"
	/** The practice takes registered practitioners only for this mission. */
	| "students"
	/** Some days come after the last day of the student's licence. */
	| "licence";

/** Why this person cannot take this mission, or null when they can. */
export function applicationRefusal(
	person: {
		professionCode: string;
		listingSlug: string;
		organizationIds: readonly string[];
		/** A student's licence; null for someone with a page of their own. */
		licence: { expiresOn: LocalDate } | null;
	},
	mission: {
		professionCode: string;
		listingSlug: string;
		organizationId: string;
		acceptsStudents: boolean;
		endsOn: LocalDate;
	},
): ApplicationRefusal | null {
	if (person.organizationIds.includes(mission.organizationId)) return "own_practice";
	if (person.professionCode !== mission.professionCode) return "profession";
	if (
		person.professionCode === SPECIALTY_PROFESSION &&
		person.listingSlug !== mission.listingSlug
	) {
		return "specialty";
	}
	if (!person.licence) return null;
	if (!mission.acceptsStudents) return "students";
	return mission.endsOn > person.licence.expiresOn ? "licence" : null;
}
