import "server-only";
import { FR_FINESS_SCHEME } from "@apercura/core/taxonomy";
import { timeZoneForDepartment } from "@apercura/core/time";
import { messagingSettings } from "@apercura/db/schema";
import { eq, type SQL, sql } from "drizzle-orm";
import { claimedPage, heldPage } from "~/server/claims/standing";
import type { Executor } from "~/server/db-executor";
import { MessagingError } from "./errors";

/*
 * Who may write to colleagues, and whom they may write to. Every profession of the directory
 * counts; an establishment's page names no person. A student or a member of a practice's team has
 * no page of their own, and takes no part.
 */

/**
 * Condition on a `directory.practitioners` alias: the one rule that lets an account take part, by
 * this page. Read on every call, and again in the transactions that write.
 */
export const speaksFor = (p: SQL, userId: SQL): SQL =>
	heldPage(p, userId, sql`${p}.id_scheme <> ${FR_FINESS_SCHEME}`);

/**
 * A person as the public page prints them, as one row (or none once they no longer take part): the
 * first of their pages when they claimed several.
 */
export const personOf = (userId: SQL) => sql`lateral (
	select p.id as page_id, p.first_name || ' ' || p.last_name as name, p.slug, p.listing_slug,
		pl.name as town, pl.department_code
	from directory.practitioners p left join directory.places pl on pl.id = p.primary_place_id
	where ${claimedPage(sql.raw("p"), userId)} and ${speaksFor(sql.raw("p"), userId)}
	order by p.id
	limit 1
)`;

/** What `personOf` selects. */
export interface PersonColumns extends Record<string, unknown> {
	page_id: number;
	name: string;
	slug: string;
	listing_slug: string;
	town: string | null;
	department_code: string | null;
}

/** The caller, or null when they take no part. */
export async function standing(db: Executor, userId: string) {
	const [row] = await db.execute<PersonColumns>(
		sql`select o.* from ${personOf(sql`${userId}::text`)} o`,
	);
	return row ? { name: row.name, timeZone: timeZoneOf(row.department_code) } : null;
}

/** The caller, or a refusal: `NOT_FOUND` where naming the reason would say that something is there. */
export async function requireStanding(
	db: Executor,
	userId: string,
	refusal: "NOT_ELIGIBLE" | "NOT_FOUND",
) {
	const person = await standing(db, userId);
	if (!person) throw new MessagingError(refusal);
	return person;
}

/** The clock of the caller's own town: what the dates of their messages are printed at. */
function timeZoneOf(departmentCode: string | null): string {
	try {
		if (departmentCode) return timeZoneForDepartment(departmentCode);
	} catch {
		// A department this version does not know.
	}
	return "Europe/Paris";
}

/** Condition on a user id: they left "Colleagues may write to me" on. */
export const takesRequests = (userId: SQL) => sql`not exists (
	select 1 from messaging.settings st where st.user_id = ${userId} and not st.accepts_requests
)`;

export async function messagingSettingsOf(db: Executor, userId: string) {
	const [row] = await db
		.select({ acceptsRequests: messagingSettings.acceptsRequests })
		.from(messagingSettings)
		.where(eq(messagingSettings.userId, userId));
	return { acceptsRequests: row?.acceptsRequests ?? true };
}

export async function saveMessagingSettings(
	db: Executor,
	input: { userId: string; acceptsRequests: boolean },
) {
	await requireStanding(db, input.userId, "NOT_ELIGIBLE");
	await db
		.insert(messagingSettings)
		.values(input)
		.onConflictDoUpdate({
			target: messagingSettings.userId,
			set: { acceptsRequests: input.acceptsRequests, updatedAt: new Date() },
		});
}
