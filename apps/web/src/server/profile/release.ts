import {
	practiceSites,
	practitionerAbsences,
	practitionerAnnouncements,
	practitionerNewPatients,
	practitionerOpeningHours,
	practitionerProfiles,
	practitioners,
} from "@apercura/db/schema";
import { eq } from "drizzle-orm";
import type { Transaction } from "../db-executor";
import { deleteStructureLinks } from "../structures/lifecycle";

/**
 * A page goes back to its register's facts: unclaimed, with everything its owner stated deleted
 * (content, opening hours, statements about new patients, absences, announcements, web site,
 * links between a structure and its professionals). Returns the storage key of its photo, for the caller to delete
 * once the transaction is done.
 */
export async function releasePage(tx: Transaction, practitionerId: number): Promise<string | null> {
	const [profile] = await tx
		.select({ photoKey: practitionerProfiles.photoKey })
		.from(practitionerProfiles)
		.where(eq(practitionerProfiles.practitionerId, practitionerId));
	for (const content of [
		practitionerProfiles,
		practitionerOpeningHours,
		practitionerNewPatients,
		practitionerAbsences,
		practitionerAnnouncements,
		practiceSites,
	]) {
		await tx.delete(content).where(eq(content.practitionerId, practitionerId));
	}
	await deleteStructureLinks(tx, practitionerId);
	await tx
		.update(practitioners)
		.set({ claimStatus: "unclaimed", ownerOrgId: null })
		.where(eq(practitioners.id, practitionerId));
	return profile?.photoKey ?? null;
}
