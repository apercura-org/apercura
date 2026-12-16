import { TRPCError } from "@trpc/server";
import { structureAgendasEnabled } from "~/server/structures/agendas/config";

/**
 * A structure holds agendas only with FEATURE_STRUCTURES and FEATURE_BOOKING; a practice always
 * reaches its own. After the access checks, so that the answer is the same to everyone allowed.
 */
export function assertMayHoldAgendas({ isStructure }: { isStructure: boolean }) {
	if (isStructure && !structureAgendasEnabled()) {
		throw new TRPCError({ code: "NOT_FOUND", message: "STRUCTURE_AGENDAS_DISABLED" });
	}
}
