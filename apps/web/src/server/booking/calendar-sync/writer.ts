import type { Database } from "@apercura/db";
import { appointments, calendarLinks, calendarWrites, member, user } from "@apercura/db/schema";
import { and, eq, sql } from "drizzle-orm";
import { createTranslator } from "next-intl";
import { messagesFor } from "~/i18n/catalogs";
import { toLocale } from "~/i18n/locales";
import { escapeText, foldLine, icsUtc } from "~/lib/ics";
import { retryDelay } from "../outbox-worker";
import { at } from "../sql-time";
import { SYNC_LIMITS } from "./config";
import { externalCalendar } from "./provider";
import { eventUid, openSecret, syncErrorCode } from "./reader";

/** Statuses whose event is in the external calendar; any other one deletes it. */
const WRITTEN = ["confirmed", "completed", "no_show"];

/**
 * The event of an appointment, for the practitioner's eyes in a calendar that others may see or
 * host: never the patient, the place nor that anyone in particular comes. The reason only when the
 * practitioner asked for it.
 */
export function appointmentEvent(event: {
	appointmentId: string;
	revision: number;
	startsAt: Date;
	endsAt: Date;
	stampedAt: Date;
	summary: string;
}): string {
	const lines = [
		"BEGIN:VCALENDAR",
		"VERSION:2.0",
		"PRODID:-//Apercura//Calendar sync//EN",
		"CALSCALE:GREGORIAN",
		"BEGIN:VEVENT",
		`UID:${eventUid(event.appointmentId)}`,
		`DTSTAMP:${icsUtc(event.stampedAt)}`,
		`SEQUENCE:${event.revision}`,
		`DTSTART:${icsUtc(event.startsAt)}`,
		`DTEND:${icsUtc(event.endsAt)}`,
		`SUMMARY:${escapeText(event.summary)}`,
		"STATUS:CONFIRMED",
		"TRANSP:OPAQUE",
		"CLASS:PRIVATE",
		"END:VEVENT",
		"END:VCALENDAR",
	];
	return `${lines.map(foldLine).join("\r\n")}\r\n`;
}

/** "Appointment" in the language of the practice's owner. */
async function appointmentLabel(db: Database, organizationId: string): Promise<string> {
	const [owner] = await db
		.select({ locale: user.locale })
		.from(member)
		.innerJoin(user, eq(user.id, member.userId))
		.where(and(eq(member.organizationId, organizationId), eq(member.role, "owner")))
		.limit(1);
	const locale = toLocale(owner?.locale);
	const t = createTranslator({ locale, messages: messagesFor(locale), namespace: "Agenda.feed" });
	return t("appointment");
}

interface ClaimedWrite {
	appointment_id: string;
	link_id: string;
	version: number;
	attempts: number;
}

async function claimWrite(
	db: Database,
	nowMs: number,
	failing: ReadonlySet<string>,
	linkId?: string,
): Promise<ClaimedWrite | null> {
	const only = linkId ? sql`and link_id = ${linkId}::uuid` : sql``;
	const without =
		failing.size > 0
			? sql`and link_id not in (${sql.join(
					[...failing].map((id) => sql`${id}::uuid`),
					sql`, `,
				)})`
			: sql``;
	const [row] = await db.execute<ClaimedWrite & Record<string, unknown>>(sql`
		with due as (
			select appointment_id from care.calendar_writes
			where status = 'pending' and next_attempt_at <= ${at(nowMs)}
				and (lease_until is null or lease_until < ${at(nowMs)})
				${only} ${without}
			order by next_attempt_at
			limit 1
			for update skip locked
		)
		update care.calendar_writes w
		set lease_until = ${at(nowMs + SYNC_LIMITS.leaseMs)}, attempts = w.attempts + 1
		from due where w.appointment_id = due.appointment_id
		returning w.appointment_id, w.link_id, w.version, w.attempts
	`);
	return row ?? null;
}

/** Makes the external event say what the appointment says now. */
async function send(db: Database, write: ClaimedWrite, nowMs: number) {
	const [row] = await db
		.select({ appointment: appointments, link: calendarLinks })
		.from(appointments)
		.innerJoin(calendarLinks, eq(calendarLinks.id, write.link_id))
		.where(eq(appointments.id, write.appointment_id));
	// Unlinked meanwhile, and the row is gone with the link.
	if (!row) return;
	const { appointment, link } = row;
	const calendar = externalCalendar(await openSecret(db, link));
	if (!WRITTEN.includes(appointment.status)) {
		await calendar.remove?.(appointment.id);
		return;
	}
	const label = await appointmentLabel(db, link.organizationId);
	await calendar.put?.(
		appointment.id,
		appointmentEvent({
			appointmentId: appointment.id,
			revision: appointment.revision,
			startsAt: appointment.startsAt,
			endsAt: appointment.endsAt,
			stampedAt: new Date(nowMs),
			summary:
				link.writeReason && appointment.typeName ? `${label} · ${appointment.typeName}` : label,
		}),
	);
}

/**
 * Sends the appointments waiting for their external calendar, one at a time, until `untilMs`
 * (real time). Each request writes the appointment's present state under its own address, so a
 * repeated or late one changes nothing. Failures follow the delays of the emails
 * ({@link retryDelay}); a calendar that fails once is left alone until the next run.
 */
export async function processCalendarWrites(
	db: Database,
	options: { nowMs: number; untilMs: number; linkId?: string },
): Promise<{ sent: number; failed: number }> {
	const result = { sent: 0, failed: 0 };
	const failing = new Set<string>();
	while (Date.now() < options.untilMs) {
		const write = await claimWrite(db, options.nowMs, failing, options.linkId);
		if (!write) break;
		let failure: string | null = null;
		try {
			await send(db, write, options.nowMs);
			result.sent += 1;
		} catch (error) {
			failure = syncErrorCode(error);
			failing.add(write.link_id);
			result.failed += 1;
		}
		const delay = failure === null ? null : retryDelay(write.attempts);
		const done = failure === null ? "sent" : delay === null ? "dead" : "pending";
		// Changed during the request: whatever it did, the new state still has to go.
		const unchanged = sql`version = ${write.version}`;
		await db
			.update(calendarWrites)
			.set({
				leaseUntil: null,
				lastError: failure,
				status: sql`case when ${unchanged} then ${done} else 'pending' end`,
				nextAttemptAt: at(options.nowMs + (delay ?? 0)),
			})
			.where(
				and(
					eq(calendarWrites.appointmentId, write.appointment_id),
					eq(calendarWrites.linkId, write.link_id),
				),
			);
	}
	return result;
}
