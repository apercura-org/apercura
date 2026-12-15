import type { NewPatientsStatus } from "@apercura/core/new-patients";

/**
 * The `Schedule.newPatients` message of a statement: the same words on the public page, the
 * result cards and the editor's choices.
 */
export function newPatientsKey(
	status: NewPatientsStatus,
	asFamilyDoctor: boolean | null,
): "open" | "familyDoctor" | "notFamilyDoctor" | "waitingList" | "closed" {
	if (status === "waiting_list") return "waitingList";
	if (status === "closed") return "closed";
	if (asFamilyDoctor === null) return "open";
	return asFamilyDoctor ? "familyDoctor" : "notFamilyDoctor";
}
