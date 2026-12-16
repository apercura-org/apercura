import type { calendarLinks } from "@apercura/db/schema";
import type { Executor } from "~/server/db-executor";
import { openCalendarSecret } from "~/server/phi";
import type { CalendarSecret } from "./provider";

export type CalendarLink = typeof calendarLinks.$inferSelect;

export async function openSecret(
	db: Executor,
	link: Pick<CalendarLink, "id" | "organizationId" | "secretEnc">,
): Promise<CalendarSecret> {
	const text = await openCalendarSecret(db, link.organizationId, link.id, link.secretEnc);
	return JSON.parse(text) as CalendarSecret;
}
