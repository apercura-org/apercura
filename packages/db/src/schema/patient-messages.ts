/**
 * Schema `care`, messages between a practice and the patient of an appointment
 * (FEATURE_PATIENT_MESSAGES, docs/patient-messages.md).
 *
 * They are health data. The text is encrypted like the patient's details in `appointments`
 * (`server/phi`, the practice's data key), and everything here goes with the appointment: when its
 * patient data is erased, and when the practice is closed. The read-only role reads none of it.
 */
import { sql } from "drizzle-orm";
import {
	check,
	foreignKey,
	index,
	integer,
	text,
	timestamp,
	uniqueIndex,
	uuid,
} from "drizzle-orm/pg-core";
import { user } from "./auth";
import { appointments } from "./care";
import { care } from "./schemas";

const instant = () => timestamp({ withTimezone: true });

/** The thread of one appointment, created with its first message or when it is closed. */
export const messageThreads = care.table(
	"message_threads",
	{
		appointmentId: uuid()
			.primaryKey()
			.references(() => appointments.id, { onDelete: "cascade" }),
		organizationId: text().notNull(),
		/** Number of the latest message; they count from 1 in their thread. */
		lastNumber: integer().notNull().default(0),
		lastMessageAt: instant(),
		/** How far somebody of the practice has read: its members share one mark. */
		practiceReadUpTo: integer().notNull().default(0),
		/** How far the patient has read, from the page that manages the appointment. */
		patientReadUpTo: integer().notNull().default(0),
		/** Set while the practice keeps the thread closed: nobody writes. */
		closedAt: instant(),
		createdAt: instant().notNull().defaultNow(),
	},
	(table) => [
		index("message_threads_list_idx").on(
			table.organizationId,
			table.lastMessageAt,
			table.appointmentId,
		),
		check(
			"message_threads_read_check",
			sql`${table.practiceReadUpTo} between 0 and ${table.lastNumber} and ${table.patientReadUpTo} between 0 and ${table.lastNumber}`,
		),
		check(
			"message_threads_last_check",
			sql`(${table.lastNumber} = 0) = (${table.lastMessageAt} is null)`,
		),
	],
);

/** One message. Never changed once written: it leaves with its thread. */
export const appointmentMessages = care.table(
	"appointment_messages",
	{
		id: uuid().primaryKey().defaultRandom(),
		appointmentId: uuid().notNull(),
		organizationId: text().notNull(),
		number: integer().notNull(),
		/** `patient` or `practice`. */
		side: text().notNull(),
		/** Member of the practice who wrote it; null for a patient, and once the account is gone. */
		authorUserId: text().references(() => user.id, { onDelete: "set null" }),
		/** Encrypted text (AAD `appointment_messages.text_enc.<id>`). */
		textEnc: text().notNull(),
		createdAt: instant().notNull().defaultNow(),
	},
	(table) => [
		// Named here: the generated name is over PostgreSQL's limit.
		foreignKey({
			name: "appointment_messages_thread_fk",
			columns: [table.appointmentId],
			foreignColumns: [messageThreads.appointmentId],
		}).onDelete("cascade"),
		uniqueIndex("appointment_messages_number_uq").on(table.appointmentId, table.number),
		index("appointment_messages_author_idx").on(table.authorUserId),
		check("appointment_messages_side_check", sql`${table.side} in ('patient', 'practice')`),
		check(
			"appointment_messages_author_check",
			sql`${table.side} = 'practice' or ${table.authorUserId} is null`,
		),
	],
);
