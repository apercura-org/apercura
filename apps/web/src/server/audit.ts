import "server-only";
import type { Database } from "@apercura/db";
import { platformAuditEvents } from "@apercura/db/schema";
import { clientRateLimitKey } from "./rate-limit-key";

export type AuditAction =
	| "claim_document.decrypt"
	| "student_licence.decrypt"
	| "student_licence.approve"
	| "student_licence.refuse"
	| "student_licence.revoke"
	| "claim.approve"
	| "claim.reject"
	| "claim.phone_callback"
	| "claim_letter.print"
	| "claim_letter.sent"
	| "claim_letter.returned"
	| "claim_letter.cancel"
	| "report.decrypt"
	| "report.resolve"
	| "removal_request.decrypt"
	| "removal_request.decide"
	| "contact_request.decrypt"
	| "contact_request.status"
	| "api_request.decrypt"
	| "api_request.status"
	| "api_key.create"
	| "api_key.revoke"
	| "contact_optout.add"
	| "contact_optout.check"
	| "account.export"
	| "account.delete"
	| "organization.close"
	| "structure.transfer"
	| "structure_agenda.accept"
	| "structure_agenda.end"
	| "organization.purge"
	| "practitioner.purge"
	| "territory.create"
	| "territory.update"
	| "territory.publish"
	| "territory.suspend"
	| "territory.editor_add"
	| "territory.editor_remove"
	| "territory.approve"
	| "territory.refuse"
	| "announcement.create"
	| "announcement.update"
	| "announcement.delete";

/**
 * Appends to the platform audit log (append-only for the app role). The IP is
 * stored as the same keyed hash the rate limits use, never in clear.
 */
export async function recordAudit(
	db: Pick<Database, "insert">,
	entry: {
		actor: string;
		action: AuditAction;
		subjectType: string;
		subjectId: string;
		headers?: Headers;
		/** Non-personal facts only (counts): never a name, a national id or typed text. */
		details?: Record<string, number>;
	},
) {
	await db.insert(platformAuditEvents).values({
		actor: entry.actor,
		action: entry.action,
		subjectType: entry.subjectType,
		subjectId: entry.subjectId,
		details: entry.details ?? null,
		ipHash: entry.headers
			? clientRateLimitKey("audit", entry.headers).slice("audit:".length)
			: null,
	});
}
