/**
 * Schema `care`, rounds of home visits (FEATURE_HOME_ROUNDS): how a practice counts the travel
 * between its visits, what each visit adds to its appointment, and the travel times a routing
 * server gave between communes.
 */
import { sql } from "drizzle-orm";
import {
	boolean,
	check,
	index,
	integer,
	primaryKey,
	text,
	timestamp,
	uuid,
} from "drizzle-orm/pg-core";
import { appointments, calendars } from "./care";
import { care } from "./schemas";

const instant = () => timestamp({ withTimezone: true });

/** `fixed`: the travel time of each type. `distance`: from the communes, that time as the least. */
export const TRAVEL_MODES = ["fixed", "distance"] as const;

/** A calendar without a row keeps the fixed travel time. */
export const homeRoundSettings = care.table(
	"home_round_settings",
	{
		calendarId: uuid()
			.primaryKey()
			.references(() => calendars.id, { onDelete: "cascade" }),
		organizationId: text().notNull(),
		travelMode: text().notNull().default("fixed"),
		/** Average speed of the straight-line rule: `town` or `country`. */
		pace: text().notNull().default("town"),
		updatedAt: instant().notNull().defaultNow(),
	},
	(table) => [
		check("home_round_settings_mode_check", sql`${table.travelMode} in ('fixed', 'distance')`),
		check("home_round_settings_pace_check", sql`${table.pace} in ('town', 'country')`),
	],
);

/** What a round needs of a home visit. Deleted when the appointment's patient data is purged. */
export const homeVisits = care.table("home_visits", {
	appointmentId: uuid()
		.primaryKey()
		.references(() => appointments.id, { onDelete: "cascade" }),
	organizationId: text().notNull(),
	/**
	 * Keyed hash of the patient's commune (the practice's index key, as `email_bidx`). The server
	 * finds the commune among those of the practice's service areas, without decrypting the
	 * patient's address each time slots are looked for. Null for an address the practice left out.
	 */
	communeBidx: text(),
	/** The practice may propose another time. A time given to a patient is fixed until it says so. */
	movable: boolean().notNull().default(false),
});

/** Travel times a self-hosted routing server gave between two commune centres. */
export const communeTravelTimes = care.table(
	"commune_travel_times",
	{
		fromCode: text().notNull(),
		toCode: text().notNull(),
		/** Null when the server found no road between them: the straight line is used. */
		seconds: integer(),
		fetchedAt: instant().notNull(),
	},
	(table) => [
		primaryKey({ columns: [table.fromCode, table.toCode] }),
		index("commune_travel_times_fetched_idx").on(table.fetchedAt),
		check("commune_travel_times_seconds_check", sql`${table.seconds} >= 0`),
	],
);
