import type { LocumProfession, StudentProfession } from "./professions";

/*
 * "Before you start": the steps each profession's code of conduct asks for around a replacement.
 * Facts only, each with the article it comes from (Code de la santé publique unless noted); the
 * sentences are in the catalogs (`LocumRules.rules.<key>`). State no rule here that was not checked
 * against its official text.
 */

export interface LocumRule {
	/** Message key of the sentence, unique across professions. */
	key: string;
	/** Articles of the Code de la santé publique, as cited. */
	articles: readonly string[];
	/** Cited text that is not the Code: a message key under `LocumRules.sources`. */
	source?: "nursesConvention";
}

export const LOCUM_RULES: Readonly<Record<LocumProfession, readonly LocumRule[]>> = {
	"10": [
		{ key: "doctorCouncil", articles: ["R.4127-65"] },
		{ key: "doctorContract", articles: ["R.4127-91", "L.4113-9"] },
	],
	"40": [
		{ key: "dentistCouncil", articles: ["R.4127-275"] },
		{ key: "dentistContract", articles: ["R.4127-275", "R.4127-279"] },
		{ key: "dentistContractSent", articles: ["L.4113-9"] },
	],
	"50": [
		{ key: "midwifeCouncil", articles: ["R.4127-357"] },
		{ key: "midwifeContract", articles: ["R.4127-361"] },
	],
	"60": [
		{ key: "nurseAuthorisation", articles: ["R.4312-83"] },
		{ key: "nurseStops", articles: ["R.4312-84"] },
		{ key: "nurseContract", articles: ["R.4312-85"] },
		{ key: "nurseFund", articles: [], source: "nursesConvention" },
	],
	"70": [
		{ key: "physioCouncil", articles: ["R.4321-107"] },
		{ key: "physioContract", articles: ["L.4113-9"] },
	],
};

/** The steps added when the locum is a student with a licence, after those above. */
export const STUDENT_RULES: Readonly<Record<StudentProfession, readonly LocumRule[]>> = {
	"10": [
		{ key: "doctorStudentAuthorisation", articles: ["L.4131-2", "D.4131-2"] },
		{ key: "doctorStudentLicence", articles: ["D.4131-2"] },
	],
	"40": [{ key: "dentistStudentAuthorisation", articles: ["L.4141-4", "D.4141-2"] }],
	"50": [{ key: "midwifeStudentAuthorisation", articles: ["L.4151-6", "D.4151-16"] }],
};

/** Why a student cannot replace in the two other professions. */
export const REGISTERED_ONLY_RULES: Readonly<
	Record<Exclude<LocumProfession, StudentProfession>, LocumRule>
> = {
	"60": { key: "nurseRegisteredOnly", articles: ["R.4312-83", "L.4311-15"] },
	"70": { key: "physioRegisteredOnly", articles: ["R.4321-107"] },
};
