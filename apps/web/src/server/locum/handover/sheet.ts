import "server-only";
import type { Database } from "@apercura/db";
import { locumHandoverSheets } from "@apercura/db/schema";
import { eq } from "drizzle-orm";
import type { HandoverSheetData } from "~/lib/locum-handover-schema";
import type { Executor } from "~/server/db-executor";
import { lockConfirmed } from "./engagement";

/** The practice's notes for the locum, or null while it wrote none. */
export async function handoverSheet(
	db: Executor,
	engagementId: string,
): Promise<HandoverSheetData | null> {
	const [row] = await db
		.select({
			software: locumHandoverSheets.software,
			access: locumHandoverSheets.access,
			opening: locumHandoverSheets.opening,
			alarm: locumHandoverSheets.alarm,
			waste: locumHandoverSheets.waste,
			laundry: locumHandoverSheets.laundry,
			onCall: locumHandoverSheets.onCall,
			contacts: locumHandoverSheets.contacts,
		})
		.from(locumHandoverSheets)
		.where(eq(locumHandoverSheets.engagementId, engagementId));
	return row ?? null;
}

/** Writes the whole sheet, while the engagement is confirmed. */
export async function saveHandoverSheet(
	db: Database,
	input: { organizationId: string; engagementId: string; sheet: HandoverSheetData; nowMs: number },
) {
	await db.transaction(async (tx) => {
		const { id } = await lockConfirmed(tx, {
			party: { side: "practice", organizationId: input.organizationId },
			engagementId: input.engagementId,
			nowMs: input.nowMs,
		});
		const values = { ...input.sheet, updatedAt: new Date(input.nowMs) };
		await tx
			.insert(locumHandoverSheets)
			.values({ engagementId: id, ...values })
			.onConflictDoUpdate({ target: locumHandoverSheets.engagementId, set: values });
	});
}
