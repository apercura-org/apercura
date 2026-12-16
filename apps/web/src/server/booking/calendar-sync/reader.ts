import { randomUUID } from "node:crypto";
import type { Database } from "@apercura/db";
import { appointments, calendarBusy, calendarLinks, calendars } from "@apercura/db/schema";
import { and, eq, gt, lte, max, sql } from "drizzle-orm";
import type { Transaction } from "~/server/db-executor";
import { notify } from "~/server/notifications/notify";
import { openCalendarState, sealCalendarState } from "~/server/phi";
import { practitionerTransaction } from "../locks";
import { at } from "../sql-time";
import { accountCalendar } from "./accounts/calendar";
import { isAccount, linkTokens } from "./accounts/link-tokens";
import type { ReadWindow } from "./busy-times";
import { SYNC_LIMITS } from "./config";
import { CalendarSyncError, type SyncErrorCode } from "./errors";
import { eventUid } from "./event";
import { type CalendarLink, openSecret } from "./link-secret";
import { type ExternalCalendar, externalCalendar, type ReadResult, readDeadline } from "./provider";

const DAY_MS = 86_400_000;

/** The external calendar of a link, with what it takes to reach it. */
export async function linkedCalendar(
	db: Database,
	link: CalendarLink,
	nowMs: number,
): Promise<ExternalCalendar> {
	const secret = await openSecret(db, link);
	return isAccount(secret)
		? accountCalendar(secret, linkTokens(db, link, secret, nowMs))
		: externalCalendar(secret);
}

/** Reads a calendar over the practitioner's booking horizon. */
export async function readExternal(
	db: Database,
	calendar: { id: string; practitionerId: number },
	external: ExternalCalendar,
	nowMs: number,
	known: { changeTag: string | null; windowUntil: Date | null; state: string | null } | null,
): Promise<{ result: ReadResult; window: ReadWindow }> {
	const [[zone], [longest]] = await Promise.all([
		db
			.select({ timeZone: calendars.timeZone })
			.from(calendars)
			.where(eq(calendars.id, calendar.id)),
		// The times read block every calendar of the practitioner.
		db
			.select({ days: max(calendars.horizonDays) })
			.from(calendars)
			.where(eq(calendars.practitionerId, calendar.practitionerId)),
	]);
	const horizonMs = nowMs + (longest?.days ?? 0) * DAY_MS;
	const window: ReadWindow = {
		fromMs: nowMs,
		untilMs: horizonMs + SYNC_LIMITS.marginDays * DAY_MS,
		timeZone: zone?.timeZone ?? "UTC",
	};
	const result = await external.read({
		window,
		// An unchanged calendar still has to be read again when its known part gets too short.
		knownTag: (known?.windowUntil?.getTime() ?? 0) >= horizonMs ? (known?.changeTag ?? null) : null,
		horizonMs,
		knownState: known?.state ?? null,
		ownEvents: () => ownEvents(db, calendar.practitionerId, nowMs),
		deadlineMs: readDeadline(),
	});
	return { result, window };
}

/**
 * Events this application may have written, or that a calendar app took from the private feed or an
 * email. Only of this practitioner: an appointment they have elsewhere, as a patient, does count.
 */
async function ownEvents(db: Database, practitionerId: number, nowMs: number) {
	const rows = await db
		.select({ id: appointments.id })
		.from(appointments)
		.where(
			and(
				eq(appointments.practitionerId, practitionerId),
				gt(appointments.endsAt, new Date(nowMs)),
			),
		);
	return new Set(rows.map(({ id }) => eventUid(id)));
}

/** Columns of a link whose calendar was just read. */
export function readState(result: ReadResult, window: ReadWindow, nowMs: number) {
	return {
		...(result
			? {
					changeTag: result.tag,
					windowUntil: new Date(result.untilMs ?? window.untilMs),
					...(result.busy ? { unreadEvents: result.busy.unread } : {}),
				}
			: {}),
		nextSyncAt: new Date(nowMs + SYNC_LIMITS.intervalMs),
		lastSyncedAt: new Date(nowMs),
		leaseToken: null,
		leaseUntil: null,
		failures: 0,
		failingSince: null,
		failureNotifiedAt: null,
		lastError: null,
	};
}

/** Replaces the busy times of a link, in the practitioner's transaction. */
export async function storeBusy(
	tx: Transaction,
	link: { id: string; practitionerId: number },
	result: ReadResult,
) {
	if (!result?.busy) return;
	await tx.delete(calendarBusy).where(eq(calendarBusy.linkId, link.id));
	const rows = result.busy.ranges.map((range) => ({
		linkId: link.id,
		practitionerId: link.practitionerId,
		startsAt: new Date(range.startMs),
		endsAt: new Date(range.endMs),
	}));
	for (let index = 0; index < rows.length; index += 1000) {
		await tx.insert(calendarBusy).values(rows.slice(index, index + 1000));
	}
}

/** Takes one link that is due, for as long as a reading can last. */
async function claim(db: Database, nowMs: number, linkId?: string): Promise<CalendarLink | null> {
	const token = randomUUID();
	const only = linkId ? sql`and id = ${linkId}::uuid` : sql``;
	const [claimed] = await db.execute<{ id: string }>(sql`
		with due as (
			select id from care.calendar_links
			where next_sync_at <= ${at(nowMs)}
				-- Nothing to ask until the person gives the access again.
				and last_error is distinct from 'SYNC_RECONNECT'
				and (lease_until is null or lease_until < ${at(nowMs)})
				${only}
			order by next_sync_at
			limit 1
			for update skip locked
		)
		update care.calendar_links l
		set lease_token = ${token}, lease_until = ${at(nowMs + SYNC_LIMITS.leaseMs)}
		from due where l.id = due.id
		returning l.id
	`);
	if (!claimed) return null;
	const [link] = await db
		.select()
		.from(calendarLinks)
		.where(and(eq(calendarLinks.id, claimed.id), eq(calendarLinks.leaseToken, token)));
	return link ?? null;
}

/** One that cannot be read any more only costs a full reading. */
async function knownState(db: Database, link: CalendarLink): Promise<string | null> {
	if (!link.syncStateEnc) return null;
	try {
		return await openCalendarState(db, link.organizationId, link.id, link.syncStateEnc);
	} catch {
		return null;
	}
}

async function syncLink(db: Database, link: CalendarLink, nowMs: number): Promise<boolean> {
	// Unlinked, or set up again, while its calendar was being read: the result is dropped.
	const mine = and(
		eq(calendarLinks.id, link.id),
		link.leaseToken ? eq(calendarLinks.leaseToken, link.leaseToken) : sql`false`,
	);
	try {
		const { result, window } = await readExternal(
			db,
			{ id: link.calendarId, practitionerId: link.practitionerId },
			await linkedCalendar(db, link, nowMs),
			nowMs,
			{ ...link, state: await knownState(db, link) },
		);
		const syncStateEnc =
			result?.state === undefined
				? undefined
				: await sealCalendarState(db, link.organizationId, link.id, result.state);
		await practitionerTransaction(db, link.practitionerId, async (tx) => {
			const [kept] = await tx
				.update(calendarLinks)
				.set({ ...readState(result, window, nowMs), ...(syncStateEnc ? { syncStateEnc } : {}) })
				.where(mine)
				.returning({ id: calendarLinks.id });
			if (kept) await storeBusy(tx, link, result);
		});
		return true;
	} catch (error) {
		await recordFailure(db, link, mine, syncErrorCode(error), retryAfterMs(error), nowMs);
		return false;
	}
}

/** The kind of an error: what a server answered, or an address, must not reach a log. */
export function syncErrorCode(error: unknown): SyncErrorCode {
	if (error instanceof CalendarSyncError) return error.code;
	const name = error instanceof Error ? error.name : typeof error;
	if (name !== "OtherAddressError") console.error(`Calendar sync failed: ${name}`);
	return "SYNC_UNREACHABLE";
}

/** How long the server asked to be left alone. */
export const retryAfterMs = (error: unknown): number =>
	error instanceof CalendarSyncError ? error.retryAfterMs : 0;

/**
 * The busy times already known keep blocking until they end. After a day of failures the
 * practitioner is told, once until the calendar answers again.
 */
async function recordFailure(
	db: Database,
	link: CalendarLink,
	mine: ReturnType<typeof and>,
	code: SyncErrorCode,
	askedDelayMs: number,
	nowMs: number,
) {
	const { backoffMs, notifyAfterMs } = SYNC_LIMITS;
	const since = link.failingSince ?? new Date(nowMs);
	const tell = link.failureNotifiedAt === null && nowMs - since.getTime() >= notifyAfterMs;
	const delayMs = Math.max(
		backoffMs[Math.min(link.failures, backoffMs.length - 1)] ?? notifyAfterMs,
		askedDelayMs,
	);
	await db.transaction(async (tx) => {
		const [kept] = await tx
			.update(calendarLinks)
			.set({
				failures: link.failures + 1,
				failingSince: since,
				lastError: code,
				nextSyncAt: new Date(nowMs + delayMs),
				leaseToken: null,
				leaseUntil: null,
				...(tell ? { failureNotifiedAt: new Date(nowMs) } : {}),
			})
			.where(mine)
			.returning({ id: calendarLinks.id });
		if (kept && tell) {
			await notify(tx, {
				to: { membersWho: { agenda: ["open"] } },
				organizationId: link.organizationId,
				kind: "calendar_sync_failed",
				params: {},
				path: "/pro/agenda/reglages",
				dedupeKey: `calendar-sync:${link.id}:${since.getTime()}`,
			});
		}
	});
}

/** Reads the calendars that are due, a few at once, until `untilMs` (real time). */
export async function syncDueCalendars(
	db: Database,
	options: { nowMs: number; untilMs: number; linkId?: string },
): Promise<{ read: number; failed: number }> {
	const total = { read: 0, failed: 0 };
	const work = async () => {
		while (Date.now() < options.untilMs) {
			const link = await claim(db, options.nowMs, options.linkId);
			if (!link) return;
			if (await syncLink(db, link, options.nowMs)) total.read += 1;
			else total.failed += 1;
		}
	};
	const workers = options.linkId ? 1 : SYNC_LIMITS.concurrency;
	await Promise.all(Array.from({ length: workers }, work));
	return total;
}

/** Busy times that are over are of no use to anyone. */
export async function purgePastBusy(db: Database, nowMs: number): Promise<number> {
	const deleted = await db
		.delete(calendarBusy)
		.where(lte(calendarBusy.endsAt, new Date(nowMs)))
		.returning({ linkId: calendarBusy.linkId });
	return deleted.length;
}
