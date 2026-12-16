import "server-only";
import { locumEngagements, locumHandoverSheets } from "@apercura/db/schema";
import { eq, inArray } from "drizzle-orm";
import type { Transaction } from "~/server/db-executor";
import { type AccessEnd, endAgendaAccess } from "./access";
import { unlinkAbsences } from "./publication";

/**
 * Takes back what was handed over, with the engagement or with one of its sides: the access to
 * the agenda, the name on the page and the practical notes. Never asks for FEATURE_LOCUM. The
 * caller expires the pages returned once its transaction is committed (`expireSchedulePages`).
 */
export async function endHandover(
	tx: Transaction,
	of: { engagementId: string } | { organizationId: string } | { profileId: string },
	end: AccessEnd,
): Promise<{ practitionerIds: number[] }> {
	const engagements = await tx
		.select({ id: locumEngagements.id })
		.from(locumEngagements)
		.where(
			"engagementId" in of
				? eq(locumEngagements.id, of.engagementId)
				: "organizationId" in of
					? eq(locumEngagements.organizationId, of.organizationId)
					: eq(locumEngagements.profileId, of.profileId),
		);
	const ids = engagements.map((row) => row.id);
	if (ids.length === 0) return { practitionerIds: [] };
	await endAgendaAccess(tx, ids, end);
	await tx.delete(locumHandoverSheets).where(inArray(locumHandoverSheets.engagementId, ids));
	return { practitionerIds: await unlinkAbsences(tx, ids) };
}
