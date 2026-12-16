import type { Database } from "@apercura/db";
import { billingCustomers, member, user } from "@apercura/db/schema";
import { and, asc, eq, isNotNull, isNull } from "drizzle-orm";
import { roleCan } from "~/server/auth/access";
import { proUrl } from "~/server/claims/notify";
import { mailErrorSummary } from "~/server/mail/error-summary";
import { sendNotice } from "~/server/mail/notices";
import { BILLING_LIMITS } from "./config";

/**
 * Emails the owners of the practices whose cap was just reached. An email of its own, with or
 * without FEATURE_NOTIFICATIONS: a service has stopped, and nobody may have the space open. One
 * that cannot be sent is tried again at the next run.
 */
export async function tellReachedCaps(db: Database, nowMs: number): Promise<number> {
	const reached = await db
		.select({
			id: billingCustomers.id,
			organizationId: billingCustomers.organizationId,
			capReachedFor: billingCustomers.capReachedFor,
		})
		.from(billingCustomers)
		.where(
			and(
				isNotNull(billingCustomers.capReachedFor),
				isNull(billingCustomers.capToldAt),
				isNotNull(billingCustomers.organizationId),
			),
		)
		.orderBy(asc(billingCustomers.capReachedFor))
		.limit(BILLING_LIMITS.capBatch);
	let told = 0;
	for (const { id, organizationId, capReachedFor } of reached) {
		if (organizationId === null || capReachedFor === null) continue;
		const team = await db
			.select({ role: member.role, email: user.email, name: user.name, locale: user.locale })
			.from(member)
			.innerJoin(user, eq(user.id, member.userId))
			.where(eq(member.organizationId, organizationId));
		try {
			for (const person of team.filter(({ role }) => roleCan(role, { billing: ["manage"] }))) {
				await sendNotice({
					to: person.email,
					locale: person.locale,
					kind: "billingCapReached",
					values: { name: person.name },
					actionUrl: proUrl("/pro/facturation", person.locale),
				});
			}
		} catch (error) {
			console.error(`Spending cap email failed: ${mailErrorSummary(error)}`);
			continue;
		}
		await db
			.update(billingCustomers)
			.set({ capToldAt: new Date(nowMs) })
			.where(
				// Not if the cap was raised, or reached for another period, in the meantime.
				and(eq(billingCustomers.id, id), eq(billingCustomers.capReachedFor, capReachedFor)),
			);
		told += 1;
	}
	return told;
}
