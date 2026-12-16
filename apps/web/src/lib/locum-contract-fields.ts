import type { ContractProfession } from "@apercura/core/locum/contract";

/*
 * What the contract's forms and the server's validation (`locum-contract-schema.ts`) both read. A
 * module of its own, without zod: the public generator's island loads it.
 */

/** Longest texts and largest numbers of the form, printed next to the fields. */
export const CONTRACT_FIELDS = {
	name: 120,
	address: 200,
	council: 200,
	equipment: 600,
	area: 300,
	/** Days: the delay to pay, and the notice of an early end. */
	paymentDays: 90,
	noticeDays: 90,
	/** Two years, the longest any profession's code provides for. */
	nonInstallationMonths: 24,
	changeRequest: 1000,
	signerName: 200,
} as const;

/** Nurses state a reason for the absence. */
export const needsReason = (profession: ContractProfession) => profession === "60";

/** Doctors and midwives may write a clause; the two others may set the rule of their code aside. */
export const mayRestrictInstallation = (profession: ContractProfession) =>
	profession === "10" || profession === "50";
