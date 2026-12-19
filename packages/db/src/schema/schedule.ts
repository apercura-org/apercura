/**
 * What the owner of a claimed page states about their presence, in schema `directory` (app-owned:
 * the import has no access to it): the opening hours of each place, whether it takes new patients,
 * and their leave and closures.
 *
 * For patients, printed on the public page and never derived from the booking agenda
 * (`care.availability_rules` says when online booking offers slots, not when a practice is open).
 * It lives and dies with `practitioner_profiles`: export, account deletion and the purge of a
 * removed practitioner treat these tables alike.
 */
import { sql } from "drizzle-orm";
import {
	boolean,
	check,
	date,
	foreignKey,
	index,
	integer,
	jsonb,
	primaryKey,
	text,
	timestamp,
	uniqueIndex,
	uuid,
} from "drizzle-orm/pg-core";
import { user } from "./auth";
import { practitioners, sites } from "./directory";
import { locumEngagements } from "./locum";
import { directory } from "./schemas";

const createdAt = () => timestamp({ withTimezone: true }).notNull().defaultNow();
const updatedAt = () => timestamp({ withTimezone: true }).notNull().defaultNow();

/** The usual week of one practitioner at one place. No row: the owner stated nothing. */
export const practitionerOpeningHours = directory.table(
	"practitioner_opening_hours",
	{
		practitionerId: integer()
			.notNull()
			.references(() => practitioners.id, { onDelete: "cascade" }),
		siteId: integer()
			.notNull()
			.references(() => sites.id, { onDelete: "cascade" }),
		/**
		 * `{ "1": [{ start: "09:00", end: "12:30" }], … }`: ISO weekday, then its ranges in local
		 * time (`24:00` ends a day), each with an optional `kind` (`walk_in`, `home_visit`, `video`;
		 * none: by appointment at the place). Written and read through `@apercura/core/schedule`.
		 * `{}` when only the note, `by_appointment_only` or dated exceptions are stated.
		 */
		hours: jsonb().notNull().default(sql`'{}'::jsonb`),
		byAppointmentOnly: boolean().notNull().default(false),
		/** Shown closed on the public holidays of the place's market (`@apercura/core/holidays`). */
		closesOnHolidays: boolean().notNull().default(true),
		/** Plain text, 200 characters at most. */
		note: text(),
		/**
		 * The civil day, at the place, the cached pages last printed their dated view from: the
		 * `absences` job expires them when the place's day changes, then writes it.
		 */
		displayedOn: date(),
		createdAt: createdAt(),
		updatedAt: updatedAt(),
	},
	(table) => [
		primaryKey({ columns: [table.practitionerId, table.siteId] }),
		// The cascade from `sites`, which imports delete from in bulk.
		index("practitioner_opening_hours_site_idx").on(table.siteId),
		check("practitioner_opening_hours_hours_check", sql`jsonb_typeof(${table.hours}) = 'object'`),
		check(
			"practitioner_opening_hours_note_check",
			sql`char_length(${table.note}) between 1 and 200`,
		),
	],
);

/**
 * Whether one practitioner takes new patients at one place, as they said on `confirmed_at`. No
 * row: the owner stated nothing. Shown for 90 days after that date (`@apercura/core/new-patients`),
 * then kept for its owner alone, who may confirm it again. Not `care.calendars.accepts_new_patients`,
 * which says who may book online.
 */
export const practitionerNewPatients = directory.table(
	"practitioner_new_patients",
	{
		practitionerId: integer()
			.notNull()
			.references(() => practitioners.id, { onDelete: "cascade" }),
		siteId: integer()
			.notNull()
			.references(() => sites.id, { onDelete: "cascade" }),
		status: text().notNull(),
		/**
		 * France's general practitioners, with the status `open`: also as the patient's family doctor
		 * (médecin traitant) or not. Null for everyone else, and while they have not said.
		 */
		asFamilyDoctor: boolean(),
		/** The last time the owner stated or confirmed it: the date the pages print. */
		confirmedAt: timestamp({ withTimezone: true }).notNull(),
		/** When the owner was told that it is about to go; a confirmation clears it. */
		remindedAt: timestamp({ withTimezone: true }),
		/**
		 * When the cached pages were told that it is no longer shown: the `new-patients` job writes it
		 * once. What is shown is read from `confirmed_at` alone.
		 */
		lapsedAt: timestamp({ withTimezone: true }),
		createdAt: createdAt(),
		updatedAt: updatedAt(),
	},
	(table) => [
		primaryKey({ columns: [table.practitionerId, table.siteId] }),
		// The cascade from `sites`, which imports delete from in bulk.
		index("practitioner_new_patients_site_idx").on(table.siteId),
		check(
			"practitioner_new_patients_status_check",
			sql`${table.status} in ('open', 'waiting_list', 'closed')`,
		),
		check(
			"practitioner_new_patients_family_doctor_check",
			sql`${table.asFamilyDoctor} is null or ${table.status} = 'open'`,
		),
	],
);

/** A leave or a temporary closure: whole days, both ends included, in the place's own time zone. */
export const practitionerAbsences = directory.table(
	"practitioner_absences",
	{
		id: integer().primaryKey().generatedAlwaysAsIdentity(),
		practitionerId: integer()
			.notNull()
			.references(() => practitioners.id, { onDelete: "cascade" }),
		/** Null: every place. */
		siteId: integer().references(() => sites.id, { onDelete: "cascade" }),
		startsOn: date().notNull(),
		endsOn: date().notNull(),
		/** Plain text, 200 characters at most, printed with the dates. */
		note: text(),
		/** Online booking offers no slot on these days. */
		blocksBooking: boolean().notNull().default(true),
		/** Account that entered it; null once that account is deleted. */
		createdBy: text().references(() => user.id, { onDelete: "set null" }),
		/**
		 * The replacement printed with these dates: who replaces is read from the engagement on every
		 * rendering (`locum.engagements`), never copied here. Null: nobody named.
		 */
		engagementId: uuid().references(() => locumEngagements.id, { onDelete: "set null" }),
		/** Entered by publishing that replacement: taking it off the page deletes the absence too. */
		enteredForEngagement: boolean().notNull().default(false),
		/**
		 * What the cached pages were last told (`absencePhase`): the `absences` job compares it with
		 * today's phase, so a page changes once per change of phase, and again if the app was down.
		 */
		displayedPhase: text().notNull().default("scheduled"),
		createdAt: createdAt(),
		updatedAt: updatedAt(),
	},
	(table) => [
		index("practitioner_absences_practitioner_idx").on(table.practitionerId, table.endsOn),
		index("practitioner_absences_site_idx").on(table.siteId),
		index("practitioner_absences_engagement_idx")
			.on(table.engagementId)
			.where(sql`${table.engagementId} is not null`),
		check(
			"practitioner_absences_period_check",
			sql`${table.endsOn} >= ${table.startsOn} and ${table.endsOn} - ${table.startsOn} < 366`,
		),
		check("practitioner_absences_note_check", sql`char_length(${table.note}) between 1 and 200`),
		check(
			"practitioner_absences_displayed_phase_check",
			sql`${table.displayedPhase} in ('scheduled', 'announced', 'running', 'ended')`,
		),
	],
);

/**
 * A short practical notice for patients ("the practice moves to the second floor on 3 March"),
 * written by the page's owner or their team and printed on the page and its practice site from its
 * first day to its last, both included, in the place's own time zone. Five at most current or to
 * come per page (`@apercura/core/announcements`); deleted 90 days after their last day.
 */
export const practitionerAnnouncements = directory.table(
	"practitioner_announcements",
	{
		id: integer().primaryKey().generatedAlwaysAsIdentity(),
		practitionerId: integer()
			.notNull()
			.references(() => practitioners.id, { onDelete: "cascade" }),
		/** `info`, `closure` or `urgent` (a banner at the top of the page). */
		kind: text().notNull(),
		/** Plain text, 80 characters at most. */
		title: text().notNull(),
		/** 600 characters at most, with the little Markdown `@apercura/core/announcements` reads. */
		body: text().notNull(),
		startsOn: date().notNull(),
		endsOn: date().notNull(),
		/** Printed before the others. */
		pinned: boolean().notNull().default(false),
		/** Accounts that wrote and last changed it; null once that account is deleted. */
		createdBy: text().references(() => user.id, { onDelete: "set null" }),
		updatedBy: text().references(() => user.id, { onDelete: "set null" }),
		/**
		 * What the cached pages were last told (`announcementPhase`): the `announcements` job compares
		 * it with today's phase, so a page changes once on its first day and once after its last.
		 */
		displayedPhase: text().notNull().default("scheduled"),
		createdAt: createdAt(),
		updatedAt: updatedAt(),
	},
	(table) => [
		index("practitioner_announcements_practitioner_idx").on(table.practitionerId, table.endsOn),
		check(
			"practitioner_announcements_kind_check",
			sql`${table.kind} in ('info', 'closure', 'urgent')`,
		),
		check(
			"practitioner_announcements_title_check",
			sql`char_length(${table.title}) between 1 and 80`,
		),
		check(
			"practitioner_announcements_body_check",
			sql`char_length(${table.body}) between 1 and 600`,
		),
		check(
			"practitioner_announcements_period_check",
			sql`${table.endsOn} >= ${table.startsOn} and ${table.endsOn} <= (${table.startsOn} + interval '6 months')::date`,
		),
		check(
			"practitioner_announcements_displayed_phase_check",
			sql`${table.displayedPhase} in ('scheduled', 'shown', 'ended')`,
		),
	],
);

/**
 * Special hours of one practitioner at one place on one civil day: its ranges (as a day of
 * `practitioner_opening_hours.hours`) replace the week's; `[]` closes the day, which online
 * booking then offers nothing on. Lives with the place's opening hours: deleting those (a page
 * released, a practitioner purged) deletes these.
 */
export const practitionerHoursExceptions = directory.table(
	"practitioner_hours_exceptions",
	{
		id: integer().primaryKey().generatedAlwaysAsIdentity(),
		practitionerId: integer().notNull(),
		siteId: integer().notNull(),
		day: date().notNull(),
		ranges: jsonb().notNull().default(sql`'[]'::jsonb`),
		/** Plain text, 200 characters at most, printed with the day. */
		note: text(),
		createdAt: createdAt(),
		updatedAt: updatedAt(),
	},
	(table) => [
		foreignKey({
			columns: [table.practitionerId, table.siteId],
			foreignColumns: [practitionerOpeningHours.practitionerId, practitionerOpeningHours.siteId],
			name: "practitioner_hours_exceptions_opening_hours_fk",
		}).onDelete("cascade"),
		uniqueIndex("practitioner_hours_exceptions_day_uq").on(
			table.practitionerId,
			table.siteId,
			table.day,
		),
		check(
			"practitioner_hours_exceptions_ranges_check",
			sql`jsonb_typeof(${table.ranges}) = 'array'`,
		),
		check(
			"practitioner_hours_exceptions_note_check",
			sql`char_length(${table.note}) between 1 and 200`,
		),
	],
);
