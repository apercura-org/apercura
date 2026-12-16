import type { Database } from "@apercura/db";
import { smsOutbox } from "@apercura/db/schema";
import { and, eq, isNull, ne, or } from "drizzle-orm";
import type { DeliveryReport, SmsProvider } from "./provider";

/**
 * Keeps what a delivery report says of a message this provider took. Reports may be repeated or
 * come out of order: a message once delivered stays so. Returns whether anything changed.
 */
export async function applyReport(
	db: Database,
	provider: SmsProvider["name"],
	report: DeliveryReport,
	nowMs: number,
): Promise<boolean> {
	const { message, status } = report;
	const updated = await db
		.update(smsOutbox)
		.set({ delivery: status, reportedAt: new Date(nowMs) })
		.where(
			and(
				"reference" in message
					? eq(smsOutbox.id, message.reference)
					: and(
							eq(smsOutbox.provider, provider),
							eq(smsOutbox.providerMessageId, message.providerMessageId),
						),
				// One sent, being sent, or that failed without an answer: never one still waiting.
				or(
					eq(smsOutbox.status, "sending"),
					eq(smsOutbox.status, "sent"),
					eq(smsOutbox.status, "failed"),
				),
				or(isNull(smsOutbox.delivery), ne(smsOutbox.delivery, "delivered")),
			),
		)
		.returning({ id: smsOutbox.id });
	return updated.length > 0;
}
