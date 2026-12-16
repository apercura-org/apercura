/**
 * Schema `care`, the phone assistant (`FEATURE_VOICE_ASSISTANT`, docs/voice-assistant.md): what a
 * practice lets it do, its calls, and the messages it took.
 *
 * What a caller says is health data, from the first word. It is ciphertext under the practice's
 * data key, like an appointment's fields, and it is erased when the call ends unless the practice
 * asked to keep transcripts. Nothing here holds a caller's number in clear.
 */
import { sql } from "drizzle-orm";
import {
	boolean,
	check,
	index,
	integer,
	jsonb,
	smallint,
	text,
	timestamp,
	uniqueIndex,
	uuid,
} from "drizzle-orm/pg-core";
import { organization, user } from "./auth";
import { appointments } from "./care";
import { practitioners } from "./directory";
import { care } from "./schemas";

const createdAt = () => timestamp({ withTimezone: true }).notNull().defaultNow();

/** The assistant of a practice. No row: nobody opened its page yet. */
export const voiceAssistants = care.table(
	"voice_assistants",
	{
		organizationId: text()
			.primaryKey()
			.references(() => organization.id, { onDelete: "cascade" }),
		/** The page whose facts it tells and whose calendars it books. */
		practitionerId: integer()
			.notNull()
			.references(() => practitioners.id, { onDelete: "cascade" }),
		/** What the telephony worker names the practice by: says nothing about it, opens nothing. */
		lineId: uuid().notNull().defaultRandom(),
		enabled: boolean().notNull().default(false),
		/** The name the opening sentence says; null: the name on the page. */
		practiceName: text(),
		/** Language of the opening sentence and of the fixed sentences. */
		language: text().notNull().default("fr"),
		mayBook: boolean().notNull().default(true),
		mayCancel: boolean().notNull().default(true),
		mayTakeMessages: boolean().notNull().default(true),
		mayTakeHomeVisits: boolean().notNull().default(false),
		/** Where calls are transferred (E.164): a number of the practice. Null: no transfer. */
		transferNumber: text(),
		/** Off until the practice turns it on; then every transcript has its last day. */
		keepTranscripts: boolean().notNull().default(false),
		transcriptDays: smallint().notNull().default(30),
		createdAt: createdAt(),
		updatedAt: timestamp({ withTimezone: true })
			.notNull()
			.defaultNow()
			.$onUpdate(() => new Date()),
	},
	(table) => [
		uniqueIndex("voice_assistants_line_uq").on(table.lineId),
		index("voice_assistants_practitioner_idx").on(table.practitionerId),
		check(
			"voice_assistants_language_check",
			sql`${table.language} in ('fr', 'en', 'de', 'es', 'it')`,
		),
		check("voice_assistants_name_check", sql`char_length(${table.practiceName}) between 1 and 120`),
		check(
			"voice_assistants_transfer_check",
			sql`${table.transferNumber} ~ '^\\+[1-9][0-9]{6,14}$'`,
		),
		check("voice_assistants_days_check", sql`${table.transcriptDays} between 1 and 30`),
	],
);

/** One call, or one try of the practice in the simulator. */
export const voiceCalls = care.table(
	"voice_calls",
	{
		id: uuid().primaryKey().defaultRandom(),
		organizationId: text()
			.notNull()
			.references(() => organization.id, { onDelete: "cascade" }),
		/** The worker's own id of the call: starting it twice gives the same call. */
		providerCallId: text(),
		/** A try from the practitioner's space: it does nothing and is erased when it ends. */
		simulated: boolean().notNull().default(false),
		language: text().notNull(),
		/** `live` or `ended`. */
		status: text().notNull().default("live"),
		/** Where the call stands (`CallState` of `@apercura/core/voice`): never personal data. */
		state: jsonb().notNull(),
		/** One of `CALL_OUTCOMES`, once ended. */
		outcome: text(),
		emergency: boolean().notNull().default(false),
		transferred: boolean().notNull().default(false),
		startedAt: createdAt(),
		endedAt: timestamp({ withTimezone: true }),
		tokens: integer().notNull().default(0),
		/** The caller's number, for a message or an appointment; erased when the call ends. */
		callerEnc: text(),
		/** Days the caller was told the transcript is kept, in the opening sentence; null: it is not. */
		keepDays: smallint(),
		/** The conversation: what the next turn needs, then the transcript when it is kept. */
		conversationEnc: text(),
		/** Last instant of the transcript; null when none is kept. */
		transcriptUntil: timestamp({ withTimezone: true }),
		/** Last turn answered, and its answer: the same turn sent again gets the same words. */
		lastTurn: integer().notNull().default(0),
		lastReplyEnc: text(),
		/** One turn at a time, and a crashed one does not block the call for long. */
		leaseToken: uuid(),
		leaseUntil: timestamp({ withTimezone: true }),
	},
	(table) => [
		uniqueIndex("voice_calls_provider_uq").on(table.organizationId, table.providerCallId),
		index("voice_calls_organization_idx").on(table.organizationId, table.startedAt),
		index("voice_calls_live_idx").on(table.startedAt).where(sql`${table.status} = 'live'`),
		index("voice_calls_transcript_idx")
			.on(table.transcriptUntil)
			.where(sql`${table.transcriptUntil} is not null`),
		check("voice_calls_status_check", sql`${table.status} in ('live', 'ended')`),
		check(
			"voice_calls_ended_check",
			sql`(${table.status} = 'ended') = (${table.endedAt} is not null and ${table.outcome} is not null)`,
		),
		// After a call, nothing of what was said stays without a date of erasure.
		check(
			"voice_calls_erased_check",
			sql`${table.status} = 'live' or (${table.callerEnc} is null and ${table.lastReplyEnc} is null and (${table.conversationEnc} is null) = (${table.transcriptUntil} is null))`,
		),
	],
);

/** A message or a request for a home visit, for the practice to handle. */
export const voiceMessages = care.table(
	"voice_messages",
	{
		id: uuid().primaryKey().defaultRandom(),
		organizationId: text()
			.notNull()
			.references(() => organization.id, { onDelete: "cascade" }),
		callId: uuid().references(() => voiceCalls.id, { onDelete: "set null" }),
		/** Turn of the call it was taken in: a turn run again after a crash leaves one message. */
		callTurn: integer().notNull(),
		/** `message` or `home_visit`. */
		kind: text().notNull(),
		nameEnc: text().notNull(),
		/** Null when the caller hid their number and gave none. */
		phoneEnc: text(),
		textEnc: text().notNull(),
		/** Home visits only. */
		addressEnc: text(),
		createdAt: createdAt(),
		handledAt: timestamp({ withTimezone: true }),
		handledBy: text().references(() => user.id, { onDelete: "set null" }),
	},
	(table) => [
		index("voice_messages_organization_idx").on(table.organizationId, table.createdAt),
		uniqueIndex("voice_messages_call_turn_uq").on(table.callId, table.callTurn),
		index("voice_messages_user_idx").on(table.handledBy),
		check("voice_messages_kind_check", sql`${table.kind} in ('message', 'home_visit')`),
	],
);

/**
 * The code that cancels an appointment taken by phone: such a patient has no e-mail, so no link.
 * Only its salted hash is kept, and the row goes with the appointment.
 */
export const voiceBookings = care.table(
	"voice_bookings",
	{
		appointmentId: uuid()
			.primaryKey()
			.references(() => appointments.id, { onDelete: "cascade" }),
		organizationId: text()
			.notNull()
			.references(() => organization.id, { onDelete: "cascade" }),
		codeHash: text().notNull(),
		codeSalt: text().notNull(),
		createdAt: createdAt(),
	},
	(table) => [index("voice_bookings_organization_idx").on(table.organizationId)],
);
