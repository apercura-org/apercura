import type { SmsDelay } from "@apercura/core/sms";
import type { Database } from "@apercura/db";
import { calendars, organization, smsOutbox, smsSettings } from "@apercura/db/schema";
import { asc, eq, sql } from "drizzle-orm";
import type { Locale } from "~/i18n/locales";
import { BookingError } from "../booking/errors";
import { manageUrl } from "../booking/format";
import { smsBilling } from "./billing";
import { serverMonthlyCap, smsEnabled } from "./config";
import { reminderText } from "./message";
import { smsMonth } from "./outbox";

const DAY_MS = 86_400_000;

function assertOffered() {
	if (!smsEnabled()) throw new BookingError("NOT_FOUND");
}

/** A link as long as a patient's, that opens nothing. */
const EXAMPLE_TOKEN = "x".repeat(43);

/** What a practice chose, this month's count, and a message as its patients receive it. */
export async function smsSettingsOf(
	db: Database,
	input: { organizationId: string; locale: Locale; nowMs: number },
) {
	assertOffered();
	const { organizationId, nowMs } = input;
	const month = smsMonth(nowMs);
	const [[practice], [settings], [calendar], [counts], allowed] = await Promise.all([
		db
			.select({ name: organization.name })
			.from(organization)
			.where(eq(organization.id, organizationId)),
		db.select().from(smsSettings).where(eq(smsSettings.organizationId, organizationId)),
		db
			.select({ timeZone: calendars.timeZone })
			.from(calendars)
			.where(eq(calendars.organizationId, organizationId))
			.orderBy(asc(calendars.createdAt))
			.limit(1),
		db
			.select({
				segments: sql<number>`coalesce(sum(${smsOutbox.segments})
					filter (where ${smsOutbox.month} = ${month}), 0)::int`,
				sent: sql<number>`count(*) filter (where ${smsOutbox.month} = ${month}
					and ${smsOutbox.status} = 'sent')::int`,
				undelivered: sql<number>`count(*) filter (where ${smsOutbox.month} = ${month}
					and ${smsOutbox.delivery} = 'undelivered')::int`,
				capped: sql<number>`count(*) filter (where ${smsOutbox.lastError} = 'CAP_REACHED'
					and ${smsOutbox.createdAt} >= ${month}::date)::int`,
			})
			.from(smsOutbox)
			.where(eq(smsOutbox.organizationId, organizationId)),
		smsBilling.allowed(db, organizationId, nowMs),
	]);
	const maxCap = serverMonthlyCap();
	return {
		enabled: settings?.enabled ?? false,
		delayHours: (settings?.delayHours === 48 ? 48 : 24) as SmsDelay,
		monthlyCap: Math.min(settings?.monthlyCap ?? maxCap, maxCap),
		/** The server's own limit, which the practice cannot pass. */
		maxMonthlyCap: maxCap,
		/** Whether the practice may turn the reminders on (what it pays for, when anything). */
		allowed,
		month: {
			segments: counts?.segments ?? 0,
			sent: counts?.sent ?? 0,
			undelivered: counts?.undelivered ?? 0,
			capped: counts?.capped ?? 0,
		},
		example: reminderText({
			startsAtMs: nowMs + 2 * DAY_MS,
			timeZone: calendar?.timeZone ?? "Europe/Paris",
			locale: input.locale,
			practiceName: practice?.name ?? "",
			byVideo: false,
			link: manageUrl(input.locale, EXAMPLE_TOKEN),
		}),
	};
}

interface SmsSettingsInput {
	enabled: boolean;
	delayHours: SmsDelay;
	monthlyCap: number;
}

/**
 * Saves what a practice chose. Turning the reminders off keeps the patients' consents: they count
 * again if it turns them back on before the appointment, and end with it otherwise.
 */
export async function saveSmsSettings(
	db: Database,
	organizationId: string,
	input: SmsSettingsInput,
	nowMs: number,
) {
	assertOffered();
	if (input.monthlyCap > serverMonthlyCap()) throw new BookingError("INVALID_INPUT");
	if (input.enabled && !(await smsBilling.allowed(db, organizationId, nowMs))) {
		throw new BookingError("SMS_NOT_INCLUDED");
	}
	const values = { ...input, updatedAt: new Date(nowMs) };
	await db
		.insert(smsSettings)
		.values({ organizationId, ...values })
		.onConflictDoUpdate({ target: smsSettings.organizationId, set: values });
	return { saved: true as const };
}
