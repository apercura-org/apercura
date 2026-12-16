import type { LocumDay } from "../days";

/**
 * Professions with a contract of ours (TRE_G15): doctors, midwives, nurses, physiotherapists.
 * Dentists have none: theirs must conform to the model of their Ordre (R.4127-275 of the Code de la
 * santé publique), which may not be reproduced here.
 */
export const CONTRACT_PROFESSIONS = ["10", "50", "60", "70"] as const;
export type ContractProfession = (typeof CONTRACT_PROFESSIONS)[number];

export function hasContract(professionCode: string): professionCode is ContractProfession {
	return (CONTRACT_PROFESSIONS as readonly string[]).includes(professionCode);
}

/** The dentists' own model contract, on their Ordre's site. */
export const DENTIST_MODEL_URL = "https://www.ordre-chirurgiens-dentistes.fr/download/53110/";

/** The two parties: the replaced practitioner (the practice) and the one who replaces them. */
export const CONTRACT_SIDES = ["practice", "locum"] as const;
export type ContractSide = (typeof CONTRACT_SIDES)[number];

/**
 * Why a nurse is away, which their contract states. Nothing medical on purpose: an illness is a
 * "personal" reason, and the form says not to write more.
 */
export const ABSENCE_REASONS = ["leave", "training", "duties", "personal"] as const;
export type AbsenceReason = (typeof ABSENCE_REASONS)[number];

/** One party, as printed. The last two are typed by the party; empty until then. */
export interface ContractPerson {
	name: string;
	rpps: string;
	address: string;
	/**
	 * Council of the Ordre the person is registered with, and their number there if any. Of a
	 * student, who is registered with none: the council that issued their licence.
	 */
	council: string;
	/**
	 * Last day of the replacement licence of a student, empty when it is not known. Absent for
	 * someone registered with the Ordre: it is what tells one from the other.
	 */
	licenceUntil?: string;
}

/** Whether the person replaces as a student, on a licence rather than a registration. */
export const isStudent = (person: ContractPerson) => person.licenceUntil !== undefined;

export interface ContractTerms {
	/** Who collects the fees of the care given by the locum. */
	collectedBy: ContractSide;
	/** Share of these fees that goes to the locum, in percent. */
	retrocessionPercent: number;
	/** Guaranteed to the locum per full day, half of it for a half-day; null: no guarantee. */
	dailyMinimumCents: number | null;
	/** Days after the last day within which the balance is paid. */
	paymentDays: number;
	/** Travel allowances: all to the locum, or shared as the fees are. */
	travelAllowances: "locum" | "shared";
	/** Premises and equipment lent to the locum, in the practice's words. */
	equipment: string;
	/** Nurses only, null for the others. */
	absenceReason: AbsenceReason | null;
	/** Optional clause: either party may end the contract with this many days' notice. */
	noticeDays: number | null;
	/** Optional clause, doctors and midwives only: nothing forbids an installation without it. */
	nonInstallation: { months: number; area: string } | null;
	/** Optional clause, nurses and physiotherapists only: the parties set the legal rule aside. */
	installationWaiver: boolean;
}

/** Everything the parties put in a contract. The wording comes from the profession's template. */
export interface ContractContent {
	profession: ContractProfession;
	replaced: ContractPerson;
	locum: ContractPerson;
	/** Where the care is given, on one line. */
	place: string;
	days: readonly LocumDay[];
	terms: ContractTerms;
	/** The signed contract this one amends. */
	amends: { reference: string; signedOn: string } | null;
}

/** The printed document, without any layout. */
export type ContractBlock =
	| { kind: "heading"; text: string }
	| { kind: "paragraph"; text: string; tone?: "strong" | "muted" }
	| { kind: "list"; items: string[] }
	| { kind: "facts"; facts: { label: string; value: string }[] };

export interface ContractDocument {
	title: string;
	/** The wording used, recorded with every signature. */
	templateVersion: string;
	blocks: ContractBlock[];
}
