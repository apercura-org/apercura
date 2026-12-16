import { WAITLIST_MAX_ALERTS } from "@apercura/core/booking";
import { instantToLocalDate } from "@apercura/core/time";
import type { Database } from "@apercura/db";
import { appointments, otpChallenges, waitlistAlerts, waitlistEntries } from "@apercura/db/schema";
import { and, eq, gt, sql } from "drizzle-orm";
import { bookingLinkQuery } from "~/components/booking/preselection";
import { toLocale } from "~/i18n/locales";
import { type AuditContext, readWaitlistEmail, revealOtpCode } from "~/server/phi";
import { videoTypePlace } from "~/server/teleconsultation/texts";
import { type CalendarRow, findCalendar, findType } from "../availability";
import { waitlistEnabled } from "../config";
import { BookingError } from "../errors";
import {
	appOrigin,
	formatSlot,
	practitionerPageUrl,
	waitlistWithdrawalAction,
	waitlistWithdrawalPage,
} from "../format";
import {
	loadPlace,
	type OutboxRow,
	type RenderedMail,
	renderMail,
	translator,
} from "../mail-content";
import type { WaitlistEmailKind } from "../outbox";
import type { MailDelivery } from "../outbox-worker";
import { endEntries } from "./lifecycle";
import { bookableStarts } from "./openings";
import { withdrawalToken } from "./withdraw";

type EntryRow = typeof waitlistEntries.$inferSelect;
type AlertRow = typeof waitlistAlerts.$inferSelect;

/** Template keys (namespace `booking.email`) of the waiting list's emails. */
const TEMPLATE: Record<WaitlistEmailKind, string> = {
	waitlist_code: "waitlistCode",
	waitlist_joined: "waitlistJoined",
	waitlist_alert: "waitlistAlert",
};

/**
 * What an outbox row of the waiting list still has to send, or null when it has nothing left to
 * say: the entry is gone, the calendar no longer offers the list or, for an alert, the start was
 * taken before the email left.
 */
export async function waitlistDelivery(
	db: Database,
	row: OutboxRow & { waitlistEntryId: string; waitlistAlertId: string | null },
	nowMs: number,
): Promise<MailDelivery | null> {
	const kind = row.kind as WaitlistEmailKind;
	const [entry] = await db
		.select()
		.from(waitlistEntries)
		.where(
			and(
				eq(waitlistEntries.id, row.waitlistEntryId),
				eq(waitlistEntries.status, kind === "waitlist_code" ? "unconfirmed" : "active"),
			),
		)
		.limit(1);
	if (!entry) {
		return null;
	}
	const calendar = await findCalendar(db, entry.calendarId);
	const offered = waitlistEnabled() && calendar.waitlistEnabled;
	if (kind !== "waitlist_alert") {
		return offered
			? {
					compose: () => compose(db, kind, row, entry, null),
					sent: async () => {
						if (row.otpChallengeId) {
							await db
								.update(otpChallenges)
								.set({ codeEnc: null })
								.where(eq(otpChallenges.id, row.otpChallengeId));
						}
					},
					failed: (permanent) => dropUndeliverable(db, entry, permanent, nowMs),
				}
			: null;
	}

	const [alert] = row.waitlistAlertId
		? await db
				.select()
				.from(waitlistAlerts)
				.where(and(eq(waitlistAlerts.id, row.waitlistAlertId), eq(waitlistAlerts.status, "queued")))
				.limit(1)
		: [];
	if (!alert) {
		return null;
	}
	if (!offered || !(await stillWorthTelling(db, calendar, entry, alert, nowMs))) {
		await db
			.update(waitlistAlerts)
			.set({ status: "skipped", goneAt: new Date(nowMs) })
			.where(eq(waitlistAlerts.id, alert.id));
		return null;
	}
	return {
		compose: () => compose(db, kind, row, entry, alert),
		sent: () => recordAlert(db, entry.id, alert.id, nowMs),
		failed: async (permanent) => {
			await db
				.update(waitlistAlerts)
				.set({ status: "skipped" })
				.where(eq(waitlistAlerts.id, alert.id));
			await dropUndeliverable(db, entry, permanent, nowMs);
		},
	};
}

/** Whether the start is still bookable right now, by the rules of the booking panel. */
async function stillWorthTelling(
	db: Database,
	calendar: CalendarRow,
	entry: EntryRow,
	alert: AlertRow,
	nowMs: number,
): Promise<boolean> {
	const startMs = alert.startsAt.getTime();
	const day = instantToLocalDate(startMs, calendar.timeZone).toString();
	if (calendar.status !== "open" || day > entry.lastDate) {
		return false;
	}
	try {
		const type = await findType(db, calendar.id, alert.appointmentTypeId);
		if (!(await bookableStarts(db, calendar, type, day, nowMs)).includes(startMs)) {
			return false;
		}
	} catch (error) {
		if (error instanceof BookingError) return false;
		throw error;
	}
	const [asking] = await db
		.select({ id: appointments.id })
		.from(appointments)
		.where(
			and(
				eq(appointments.calendarId, calendar.id),
				eq(appointments.emailBidx, entry.emailBidx),
				eq(appointments.status, "pending"),
				gt(appointments.expiresAt, new Date(nowMs)),
				gt(appointments.bookedAt, entry.confirmedAt ?? new Date(nowMs)),
			),
		)
		.limit(1);
	return !asking;
}

/** An alert left: it counts towards the six hours and the five alerts of its entry. */
async function recordAlert(db: Database, entryId: string, alertId: string, nowMs: number) {
	const now = new Date(nowMs);
	await db.transaction(async (tx) => {
		const [entry] = await tx
			.update(waitlistEntries)
			.set({
				alertsSent: sql`least(${waitlistEntries.alertsSent} + 1, ${WAITLIST_MAX_ALERTS})`,
				lastAlertAt: now,
				updatedAt: now,
			})
			.where(eq(waitlistEntries.id, entryId))
			.returning({ alertsSent: waitlistEntries.alertsSent });
		await tx
			.update(waitlistAlerts)
			.set({ status: "sent", sentAt: now })
			.where(eq(waitlistAlerts.id, alertId));
		if (entry && entry.alertsSent >= WAITLIST_MAX_ALERTS) {
			await endEntries(tx, eq(waitlistEntries.id, entryId), "alert_limit", nowMs);
		}
	});
}

/** An address that does not exist leaves the list; an outage of the mail server removes nobody. */
async function dropUndeliverable(db: Database, entry: EntryRow, permanent: boolean, nowMs: number) {
	if (!permanent) {
		return;
	}
	await db.transaction(async (tx) => {
		await endEntries(tx, eq(waitlistEntries.id, entry.id), "undeliverable", nowMs);
		await tx
			.delete(waitlistEntries)
			.where(and(eq(waitlistEntries.id, entry.id), eq(waitlistEntries.status, "unconfirmed")));
	});
}

/**
 * The email itself: who, when and where, never the reason for the visit nor the specialty. Its
 * booking link names the calendar, the reason's id and the start, nothing about the person.
 */
async function compose(
	db: Database,
	kind: WaitlistEmailKind,
	row: OutboxRow,
	entry: EntryRow,
	alert: AlertRow | null,
): Promise<RenderedMail[]> {
	const audit: AuditContext = {
		organizationId: entry.organizationId,
		actor: "system:notify",
		purpose: `notify:${kind}`,
		requestId: row.id,
	};
	const to = await readWaitlistEmail(db, audit, entry.id);
	const code = row.otpChallengeId ? await revealOtpCode(db, audit, row.otpChallengeId) : null;
	if (!to || (kind === "waitlist_code" && !code)) {
		return [];
	}
	const locale = toLocale(entry.locale);
	const t = translator(locale);
	const key = TEMPLATE[kind];
	const frame = {
		lang: locale,
		preview: t(`${key}.preview`),
		wordmark: t("wordmark"),
		runningHead: t("waitlistRunningHead"),
		footer: t("footer"),
		title: t(`${key}.title`),
		paragraphs: [t(`${key}.body`)],
	};
	if (kind === "waitlist_code") {
		const { html, text } = await renderMail({
			...frame,
			code,
			notes: [t("code.expiry"), t("waitlistCode.ignore")],
		});
		return [{ to: [to], subject: t("code.subject", { code: code ?? "" }), html, text }];
	}

	const place = await loadPlace(db, entry.calendarId, locale);
	const token = withdrawalToken(entry.id);
	const withdrawal = {
		href: `${appOrigin()}${waitlistWithdrawalPage(locale, token)}`,
		label: t("waitlistWithdrawAction"),
	};
	const who = { label: t("labels.with"), value: place.practitionerName };
	const byVideo = await videoTypePlace(db, entry.appointmentTypeId, locale);
	const where = byVideo
		? [{ label: t("labels.place"), value: byVideo }]
		: place.address
			? [{ label: t("labels.address"), value: place.address }]
			: [];
	const headers = {
		"List-Unsubscribe": `<${appOrigin()}${waitlistWithdrawalAction(locale, token)}>`,
		"List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
	};
	if (!alert) {
		const until = formatSlot(Date.parse(`${entry.lastDate}T12:00:00Z`), "UTC", locale).date;
		const { html, text } = await renderMail({
			...frame,
			details: [who, ...where, { label: t("labels.lastDate"), value: until }],
			notes: [t("waitlistJoined.frequency"), t("waitlistJoined.erased")],
			secondary: withdrawal,
		});
		return [{ to: [to], subject: t(`${key}.subject`), html, text, headers }];
	}

	const slot = formatSlot(alert.startsAt.getTime(), place.timeZone, locale);
	const isLast = entry.alertsSent + 1 >= WAITLIST_MAX_ALERTS;
	const { html, text } = await renderMail({
		...frame,
		details: [
			who,
			{ label: t("labels.date"), value: slot.date },
			{ label: t("labels.time"), value: slot.time },
			...where,
		],
		action: {
			href: `${practitionerPageUrl(locale, place.practitionerSlug)}${bookingLinkQuery({
				calendarId: entry.calendarId,
				typeId: alert.appointmentTypeId,
				startsAt: alert.startsAt,
			})}`,
			label: t("waitlistAlert.action"),
			fallback: t("fallback"),
		},
		notes: [
			t("waitlistAlert.shared"),
			t("waitlistAlert.move"),
			...(isLast ? [t("waitlistAlert.last")] : []),
		],
		secondary: isLast ? null : withdrawal,
	});
	return [
		{ to: [to], subject: t(`${key}.subject`, { date: slot.shortDate }), html, text, headers },
	];
}
