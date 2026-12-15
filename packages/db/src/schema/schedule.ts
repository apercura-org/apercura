/**
 * What the owner of a claimed page states about their presence, in schema `directory` (app-owned:
 * the import has no access to it): the opening hours of each place, and their leave and closures.
 *
 * Free text for patients, printed on the public page and never derived from the booking agenda
 * (`care.availability_rules` says when online booking offers slots, not when a practice is open).
 * It lives and dies with `practitioner_profiles`: export, account deletion and the purge of a
 * removed practitioner treat the three tables alike.
 */
import { sql } from "drizzle-orm";
import {
	boolean,
	check,
	date,
	index,
	integer,
	jsonb,
	primaryKey,
	text,
	timestamp,
} from "drizzle-orm/pg-core";
import { user } from "./auth";
import { practitioners, sites } from "./directory";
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
		 * time (`24:00` ends a day). Written and read through `@apercura/core/schedule`. `{}` when
		 * only the note or `by_appointment_only` is stated.
		 */
		hours: jsonb().notNull().default(sql`'{}'::jsonb`),
		byAppointmentOnly: boolean().notNull().default(false),
		/** Plain text, 200 characters at most. */
		note: text(),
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
