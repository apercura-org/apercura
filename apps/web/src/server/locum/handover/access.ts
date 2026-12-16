import "server-only";
import { accessWindow } from "@apercura/core/locum";
import type { Database } from "@apercura/db";
import { calendars, locumAgendaAccess, member } from "@apercura/db/schema";
import { and, eq, inArray, lte, type SQL, sql } from "drizzle-orm";
import { bookingEnabled } from "~/server/booking/config";
import type { Transaction } from "~/server/db-executor";
import { writeAudit } from "~/server/phi";
import { LocumError } from "../errors";
import { licenceStands } from "./active-access";
import { lockConfirmed, ownedPractitionerId } from "./engagement";

/*
 * The locum's temporary access to the replaced practitioner's agenda. Granting and ending it are
 * written to the practice's access log, beside every reading of patient data it allows: the agenda's
 * own rules (second factor, rate limits, log) apply to the locum as to anyone.
 */

/** The practice's access log on the subject: the window, never a name. */
const PURPOSE = {
	granted: "locum_access",
	revoked: "locum_access_revoked",
	cancelled: "locum_access_cancelled",
	closed: "locum_access_closed",
	expired: "locum_access_expired",
} as const;
export type AccessEnd = Exclude<keyof typeof PURPOSE, "granted">;

async function record(
	tx: Transaction,
	row: typeof locumAgendaAccess.$inferSelect,
	event: keyof typeof PURPOSE,
	userId: string | null,
) {
	await writeAudit(
		tx,
		{
			organizationId: row.organizationId,
			actor: userId ? `user:${userId}` : "system:locum",
			userId,
			purpose: PURPOSE[event],
		},
		{
			action: event === "granted" ? "grant_access" : "end_access",
			subjectTable: "agenda_access",
			subjectIds: [row.engagementId],
			fields: [
				`locum:${row.userId}`,
				`practitioner:${row.practitionerId}`,
				`from:${row.startsAt.toISOString()}`,
				`until:${row.expiresAt.toISOString()}`,
			],
		},
	);
}

/**
 * Opens the replaced practitioner's agenda to the locum for the engagement's days and a margin, or
 * changes that margin. Under the engagement's lock: a cancellation either finds the access and
 * ends it, or comes first and refuses it.
 */
export async function grantAgendaAccess(
	db: Database,
	input: {
		organizationId: string;
		engagementId: string;
		marginDays: number;
		userId: string;
		nowMs: number;
	},
) {
	if (!bookingEnabled()) throw new LocumError("AGENDA_OFF");
	const { organizationId, engagementId, marginDays, nowMs } = input;
	return db.transaction(async (tx) => {
		const engagement = await lockConfirmed(tx, {
			party: { side: "practice", organizationId },
			engagementId,
			nowMs,
		});
		const practitionerId = await ownedPractitionerId(tx, organizationId);
		const [calendar] = practitionerId
			? await tx
					.select({ id: calendars.id })
					.from(calendars)
					.where(
						and(
							eq(calendars.organizationId, organizationId),
							eq(calendars.practitionerId, practitionerId),
						),
					)
					.limit(1)
			: [];
		if (!practitionerId || !calendar) throw new LocumError("AGENDA_OFF");
		const [locum] = await tx.execute<{ userId: string }>(sql`
			select f.user_id as "userId" from locum.engagements e
			join locum.profiles f on f.id = e.profile_id
			where e.id = ${engagementId}::uuid and ${licenceStands(nowMs)}
		`);
		if (!locum) throw new LocumError("LOCUM_NOT_ELIGIBLE");
		const [already] = await tx
			.select({ id: member.id })
			.from(member)
			.where(and(eq(member.organizationId, organizationId), eq(member.userId, locum.userId)))
			.limit(1);
		if (already) throw new LocumError("ALREADY_MEMBER");
		const values = {
			organizationId,
			userId: locum.userId,
			practitionerId,
			marginDays,
			...accessWindow({ ...engagement, marginDays }),
			grantedBy: input.userId,
			createdAt: new Date(nowMs),
		};
		const [row] = await tx
			.insert(locumAgendaAccess)
			.values({ engagementId, ...values })
			.onConflictDoUpdate({ target: locumAgendaAccess.engagementId, set: values })
			.returning();
		if (!row) throw new Error("Access not granted");
		await record(tx, row, "granted", input.userId);
		return { from: row.startsAt, until: row.expiresAt };
	});
}

async function endWhere(
	tx: Transaction,
	condition: SQL,
	end: AccessEnd,
	userId: string | null = null,
): Promise<number> {
	const rows = await tx.delete(locumAgendaAccess).where(condition).returning();
	for (const row of rows) await record(tx, row, end, userId);
	return rows.length;
}

/** The practice closes the access early. Closing one that is already closed changes nothing. */
export async function revokeAgendaAccess(
	db: Database,
	input: { organizationId: string; engagementId: string; userId: string },
) {
	await db.transaction((tx) =>
		endWhere(
			tx,
			and(
				eq(locumAgendaAccess.engagementId, input.engagementId),
				eq(locumAgendaAccess.organizationId, input.organizationId),
			) as SQL,
			"revoked",
			input.userId,
		),
	);
}

/** Ends the accesses of some engagements with them. */
export async function endAgendaAccess(
	tx: Transaction,
	engagementIds: readonly string[],
	end: AccessEnd,
) {
	if (engagementIds.length === 0) return;
	await endWhere(tx, inArray(locumAgendaAccess.engagementId, [...engagementIds]), end);
}

/** The job: deletes the accesses that are over. They opened nothing since their last instant. */
export async function expireAgendaAccess(db: Database, nowMs: number): Promise<number> {
	return db.transaction((tx) =>
		endWhere(tx, lte(locumAgendaAccess.expiresAt, new Date(nowMs)), "expired"),
	);
}
