/**
 * Schema `care`, video consultations (FEATURE_TELECONSULTATION): the appointment types held by
 * video, and for each appointment booked with one, what its call needs to be opened and closed.
 *
 * Of the call itself only three facts stay: when it started, when it ended, and whether each side
 * came, as a role. They are in clear, as the appointment's own times are, and go when the
 * appointment's patient data is erased. No picture, sound, message, device or address.
 */
import { sql } from "drizzle-orm";
import { boolean, check, index, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { appointments, appointmentTypes } from "./care";
import { care } from "./schemas";

const instant = () => timestamp({ withTimezone: true });

/** The types a practice holds by video: one row each, none when the care happens at a place. */
export const videoAppointmentTypes = care.table(
	"video_appointment_types",
	{
		appointmentTypeId: uuid()
			.primaryKey()
			.references(() => appointmentTypes.id, { onDelete: "cascade" }),
		organizationId: text().notNull(),
		createdAt: instant().notNull().defaultNow(),
	},
	(table) => [index("video_appointment_types_organization_idx").on(table.organizationId)],
);

/**
 * The call of one appointment, written when it is booked: a type that changes later never turns
 * an appointment already taken into another kind.
 */
export const videoConsultations = care.table(
	"video_consultations",
	{
		appointmentId: uuid()
			.primaryKey()
			.references(() => appointments.id, { onDelete: "cascade" }),
		organizationId: text().notNull(),
		/**
		 * Random name of the open room on the media server; null before the practitioner opens it and
		 * once it is closed. Never logged, and useless without a token signed by this server.
		 */
		roomName: text(),
		/** Last sign of a patient in the waiting room; erased when the call ends. */
		patientWaitingAt: instant(),
		/** When the practitioner let the patient in; erased when the call ends. */
		admittedAt: instant(),
		startedAt: instant(),
		endedAt: instant(),
		practitionerPresent: boolean().notNull().default(false),
		patientPresent: boolean().notNull().default(false),
		createdAt: instant().notNull().defaultNow(),
	},
	(table) => [
		index("video_consultations_organization_idx").on(table.organizationId),
		// What the scheduled job has to close.
		index("video_consultations_open_idx")
			.on(table.appointmentId)
			.where(
				sql`${table.roomName} is not null or ${table.patientWaitingAt} is not null or ${table.admittedAt} is not null`,
			),
		check(
			"video_consultations_times_check",
			sql`${table.endedAt} is null or ${table.startedAt} is null or ${table.endedAt} >= ${table.startedAt}`,
		),
	],
);
