/**
 * Schema `care`, text message reminders (FEATURE_SMS, docs/sms.md): what each practice chose, the
 * patients' consent, and the messages to send. No number nor text is ever stored here: the number
 * stays encrypted with the appointment, and both are read and composed when the message leaves.
 */
import { sql } from "drizzle-orm";
import {
	boolean,
	check,
	date,
	index,
	integer,
	smallint,
	text,
	timestamp,
	uniqueIndex,
	uuid,
} from "drizzle-orm/pg-core";
import { organization } from "./auth";
import { appointments } from "./care";
import { care } from "./schemas";

const instant = () => timestamp({ withTimezone: true });

/** What a practice chose for its reminders. No row: they are off. */
export const smsSettings = care.table(
	"sms_settings",
	{
		organizationId: text()
			.primaryKey()
			.references(() => organization.id, { onDelete: "cascade" }),
		enabled: boolean().notNull().default(false),
		/** How long before the appointment the reminder leaves: 24 or 48 hours. */
		delayHours: smallint().notNull().default(24),
		/** Message parts the practice accepts to send in a month (UTC); the server's own cap applies too. */
		monthlyCap: integer().notNull(),
		updatedAt: instant().notNull().defaultNow(),
	},
	(table) => [
		check("sms_settings_delay_check", sql`${table.delayHours} in (24, 48)`),
		check("sms_settings_cap_check", sql`${table.monthlyCap} between 1 and 100000`),
	],
);

/**
 * The consent of a patient to a text message about one appointment, given on the booking form by a
 * box they ticked themselves. No row: they never agreed. The row outlives a withdrawal, which it
 * dates, and is deleted with the patient's data.
 */
export const smsConsents = care.table(
	"sms_consents",
	{
		appointmentId: uuid()
			.primaryKey()
			.references(() => appointments.id, { onDelete: "cascade" }),
		organizationId: text().notNull(),
		consentedAt: instant().notNull(),
		withdrawnAt: instant(),
	},
	(table) => [index("sms_consents_organization_idx").on(table.organizationId)],
);

/**
 * Text messages to send, one at most per appointment and kind, whatever moves the appointment. The
 * row is what keeps a second one from leaving, so it stays until the appointment is over.
 */
export const smsOutbox = care.table(
	"sms_outbox",
	{
		/** Also the reference given to the provider, which its delivery report may quote. */
		id: uuid().primaryKey().defaultRandom(),
		organizationId: text().notNull(),
		appointmentId: uuid()
			.notNull()
			.references(() => appointments.id, { onDelete: "cascade" }),
		kind: text().notNull().default("reminder"),
		/**
		 * `pending`, `sending`, `sent`, `skipped` (it had no reason to leave any more) or `failed`.
		 * `failed` is final: a message that may have left is never sent again.
		 */
		status: text().notNull().default("pending"),
		attempts: integer().notNull().default(0),
		nextAttemptAt: instant().notNull().defaultNow(),
		leaseToken: uuid(),
		leaseUntil: instant(),
		/** Parts counted against the month's cap, and the first day of that month (UTC). */
		segments: integer(),
		month: date({ mode: "string" }),
		provider: text(),
		/** The provider's own number for the message, which its delivery report quotes. */
		providerMessageId: text(),
		/** Why it was skipped or failed: a code, never the provider's words, which may hold the number. */
		lastError: text(),
		sentAt: instant(),
		/** What the delivery report said: `delivered` or `undelivered`. */
		delivery: text(),
		reportedAt: instant(),
		createdAt: instant().notNull().defaultNow(),
	},
	(table) => [
		uniqueIndex("sms_outbox_appointment_kind_uq").on(table.appointmentId, table.kind),
		index("sms_outbox_due_idx")
			.on(table.nextAttemptAt)
			.where(sql`${table.status} in ('pending', 'sending')`),
		index("sms_outbox_month_idx").on(table.organizationId, table.month),
		index("sms_outbox_provider_message_idx")
			.on(table.provider, table.providerMessageId)
			.where(sql`${table.providerMessageId} is not null`),
		check("sms_outbox_kind_check", sql`${table.kind} in ('reminder')`),
		check(
			"sms_outbox_status_check",
			sql`${table.status} in ('pending', 'sending', 'sent', 'skipped', 'failed')`,
		),
		check("sms_outbox_month_check", sql`(${table.segments} is null) = (${table.month} is null)`),
		check("sms_outbox_delivery_check", sql`${table.delivery} in ('delivered', 'undelivered')`),
	],
);
