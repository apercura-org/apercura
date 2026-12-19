/**
 * How an activity is presented to patients. Drives the public page layout and
 * the call to action (book, call, go through the establishment, nothing).
 */
export const PRACTICE_KINDS = [
	"office",
	"health_center",
	"hospital",
	"locum",
	"non_clinical",
] as const;

export type PracticeKind = (typeof PRACTICE_KINDS)[number];

/** Kinds that make a practitioner reachable by patients at a fixed place. */
export const PATIENT_FACING_KINDS: readonly PracticeKind[] = [
	"office",
	"health_center",
	"hospital",
];

/** How a source role or activity genre affects the practice kind. */
export type ActivityClass = "clinical" | "locum" | "non_clinical";

export type ProfessionEntry = {
	/** URL slug of the profession, also the listing slug when no specialty applies. */
	slug: string;
	/** Imported by default (v1 scope). Other professions are mapped but opt-in. */
	enabled: boolean;
	/**
	 * Only self-employed activities (TRE_R23 mode `L`) are imported: nurses, the
	 * other paramedical professions (physiotherapists, chiropodists, speech
	 * therapists, orthoptists, occupational therapists, dietitians, psychomotor
	 * therapists, foot orthotists) and the protected titles, whose salaried
	 * activities (hospitals, care homes, health centers) patients do not book. A
	 * person with no self-employed activity is not imported at all.
	 */
	liberalOnly?: boolean;
	/**
	 * A title protected by law, not a health profession of the public health code
	 * (osteopaths, psychotherapists, chiropractors, psychologists): their pages say so, never
	 * call them health professionals, and describe them with no medical schema.org type.
	 */
	protectedTitle?: boolean;
	/**
	 * No Ameli specialty code matches the profession, so the directory has no agreement facts
	 * for it: its pages print no agreement, Carte Vitale or reimbursement facts, only what the
	 * practitioner states about their fees.
	 */
	notContracted?: boolean;
};

export type SpecialtyEntry = {
	/** Profession the specialty belongs to (G15 code). */
	profession: string;
	/** URL slug. Several source codes can share one slug (reforms, options). */
	slug: string;
};

export type PracticeKindResult = {
	kind: PracticeKind;
	/** Source codes absent from the mapping tables (reported by the import). */
	unknownCodes: string[];
};
