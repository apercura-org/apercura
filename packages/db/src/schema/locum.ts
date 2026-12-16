/**
 * Schema `locum`: replacements between practitioners (`FEATURE_LOCUM`, docs/locum.md).
 *
 * - Practitioners only: no table holds patient data, and no free text may (the forms say so).
 * - Only the app role reaches this schema: not the import, not the read-only role, not the jobs'
 *   login role.
 * - An engagement copies the terms, the days and the printed names of both parties, so editing
 *   the mission, deleting an account or purging a page rewrites nothing: its foreign keys are all
 *   `set null`.
 * - No foreign key to `directory` restricts a deletion there: the purge of a removed practitioner
 *   and of its orphan sites must always go through.
 * - Half-days, not hours: `engagement_days.slot` numbers the two halves of a civil day, and the
 *   constraint `engagement_days_no_overlap` (EXCLUDE USING gist) refuses a second live engagement
 *   on a half-day the locum already gave. It is created by the migration: Drizzle cannot express
 *   it.
 */
import { sql } from "drizzle-orm";
import {
	boolean,
	check,
	customType,
	date,
	index,
	integer,
	numeric,
	primaryKey,
	smallint,
	text,
	timestamp,
	uniqueIndex,
	uuid,
} from "drizzle-orm/pg-core";
import { organization, user } from "./auth";
import { places, practitioners, sites } from "./directory";
import { locum } from "./schemas";

const createdAt = () => timestamp({ withTimezone: true }).notNull().defaultNow();
const updatedAt = () =>
	timestamp({ withTimezone: true })
		.notNull()
		.defaultNow()
		.$onUpdate(() => new Date());

const int4range = customType<{ data: string }>({
	dataType() {
		return "int4range";
	},
});

/** What a mission offers, copied as it stands into the engagement. */
const terms = () => ({
	/** Profession code of the replaced practitioner's page (TRE_G15). */
	professionCode: text().notNull(),
	/** Listing of that page: the profession, or the specialty for a doctor. */
	listingSlug: text().notNull(),
	/** Null: the app prints a factual title (profession and town). */
	title: text(),
	/** Plain text. Never patient data. */
	description: text(),
	/** Share of the fees paid to the locum, in percent. */
	retrocessionPercent: numeric({ precision: 5, scale: 2, mode: "number" }),
	/** Amount guaranteed to the locum per day, in euro cents. */
	dailyMinimumCents: integer(),
	/** Practice software, as the practice writes it. */
	software: text(),
	patientsPerDay: smallint(),
	/** The four facts below: null when the practice does not say. */
	homeVisits: boolean(),
	secretariat: boolean(),
	housing: boolean(),
	onCall: boolean(),
	/** First and last civil days, derived from the days. */
	startsOn: date().notNull(),
	endsOn: date().notNull(),
	/** IANA zone of the site, from its department: what "today" means for this mission. */
	timeZone: text().notNull(),
});

/** A practitioner who takes replacements. Deleted with the account or when the page is lost. */
export const locumProfiles = locum.table(
	"profiles",
	{
		id: uuid().primaryKey().defaultRandom(),
		userId: text()
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		/** The claimed page: profession, specialty and name are read there, never typed. */
		practitionerId: integer()
			.notNull()
			.references(() => practitioners.id, { onDelete: "cascade" }),
		/** Town the distances are measured from. */
		basePlaceId: integer().references(() => places.id, { onDelete: "set null" }),
		travelRadiusKm: smallint().notNull().default(50),
		software: text().array().notNull().default(sql`'{}'::text[]`),
		/** E.164. Shown only to a practice whose engagement with this person is confirmed. */
		phone: text(),
		/** Plain text. Never patient data. */
		presentation: text(),
		active: boolean().notNull().default(true),
		createdAt: createdAt(),
		updatedAt: updatedAt(),
	},
	(table) => [
		uniqueIndex("profiles_user_uq").on(table.userId),
		index("profiles_practitioner_idx").on(table.practitionerId),
		index("profiles_base_place_idx").on(table.basePlaceId),
		check("profiles_radius_check", sql`${table.travelRadiusKm} between 1 and 500`),
		check("profiles_software_check", sql`cardinality(${table.software}) <= 10`),
		check("profiles_presentation_check", sql`char_length(${table.presentation}) <= 1000`),
	],
);

/** A replacement a practice offers, with precise days. */
export const locumMissions = locum.table(
	"missions",
	{
		id: uuid().primaryKey().defaultRandom(),
		organizationId: text()
			.notNull()
			.references(() => organization.id, { onDelete: "cascade" }),
		/** The practitioner to replace; null once their page is purged (the mission then closes). */
		practitionerId: integer().references(() => practitioners.id, { onDelete: "set null" }),
		siteId: integer().references(() => sites.id, { onDelete: "set null" }),
		...terms(),
		/** `draft`, `open`, `filled`, `cancelled` or `expired`. */
		status: text().notNull().default("draft"),
		/** Bumped by every change: a decision names the revision it was taken on. */
		revision: integer().notNull().default(1),
		/**
		 * The revision that last changed the days, the rate or the place. An application keeps the
		 * one it was sent on: terms changed since must be confirmed by the locum before they are
		 * accepted.
		 */
		termsRevision: integer().notNull().default(1),
		publishedAt: timestamp({ withTimezone: true }),
		createdAt: createdAt(),
		updatedAt: updatedAt(),
	},
	(table) => [
		index("missions_organization_idx").on(table.organizationId, table.startsOn),
		index("missions_practitioner_idx").on(table.practitionerId),
		index("missions_site_idx").on(table.siteId),
		index("missions_open_idx")
			.on(table.professionCode, table.startsOn, table.id)
			.where(sql`${table.status} = 'open'`),
		index("missions_ends_on_idx").on(table.endsOn),
		check(
			"missions_status_check",
			sql`${table.status} in ('draft', 'open', 'filled', 'cancelled', 'expired')`,
		),
		check("missions_days_check", sql`${table.startsOn} <= ${table.endsOn}`),
		check("missions_description_check", sql`char_length(${table.description}) <= 2000`),
		check(
			"missions_rate_check",
			sql`num_nonnulls(${table.retrocessionPercent}, ${table.dailyMinimumCents}) >= 1`,
		),
		check("missions_retrocession_check", sql`${table.retrocessionPercent} between 0 and 100`),
		check("missions_daily_minimum_check", sql`${table.dailyMinimumCents} between 1 and 1000000`),
	],
);

/** One civil day of a mission: `full`, `morning` or `afternoon`. */
export const locumMissionDays = locum.table(
	"mission_days",
	{
		missionId: uuid()
			.notNull()
			.references(() => locumMissions.id, { onDelete: "cascade" }),
		date: date().notNull(),
		part: text().notNull(),
	},
	(table) => [
		primaryKey({ name: "mission_days_pk", columns: [table.missionId, table.date] }),
		check("mission_days_part_check", sql`${table.part} in ('full', 'morning', 'afternoon')`),
	],
);

/** A locum's answer to a mission. */
export const locumApplications = locum.table(
	"applications",
	{
		id: uuid().primaryKey().defaultRandom(),
		missionId: uuid()
			.notNull()
			.references(() => locumMissions.id, { onDelete: "cascade" }),
		profileId: uuid()
			.notNull()
			.references(() => locumProfiles.id, { onDelete: "cascade" }),
		/** `missions.terms_revision` the locum last agreed to. */
		termsRevision: integer().notNull(),
		/** Plain text. Never patient data. */
		message: text(),
		/** `pending`, `accepted`, `rejected` or `withdrawn`. */
		status: text().notNull().default("pending"),
		/**
		 * Why a rejected application ended: `declined` (by the practice), `filled`,
		 * `mission_cancelled`, `mission_expired` or `engagement_cancelled`.
		 */
		reason: text(),
		decidedAt: timestamp({ withTimezone: true }),
		createdAt: createdAt(),
		updatedAt: updatedAt(),
	},
	(table) => [
		uniqueIndex("applications_one_live_uq")
			.on(table.profileId, table.missionId)
			.where(sql`${table.status} in ('pending', 'accepted')`),
		index("applications_mission_idx").on(table.missionId),
		check(
			"applications_status_check",
			sql`${table.status} in ('pending', 'accepted', 'rejected', 'withdrawn')`,
		),
		check(
			"applications_reason_check",
			sql`${table.reason} in ('declined', 'filled', 'mission_cancelled', 'mission_expired', 'engagement_cancelled')`,
		),
		check("applications_message_check", sql`char_length(${table.message}) <= 1000`),
	],
);

/**
 * A replacement both sides agreed on: a copy, not a view, of the mission. It needs no mission
 * (`mission_id` is nullable), so an engagement may later start from something else.
 */
export const locumEngagements = locum.table(
	"engagements",
	{
		id: uuid().primaryKey().defaultRandom(),
		missionId: uuid().references(() => locumMissions.id, { onDelete: "set null" }),
		organizationId: text().references(() => organization.id, { onDelete: "set null" }),
		profileId: uuid().references(() => locumProfiles.id, { onDelete: "set null" }),
		/** Names as printed on the day of the agreement. */
		locumName: text().notNull(),
		replacedName: text().notNull(),
		organizationName: text().notNull(),
		siteName: text(),
		addressLine: text(),
		postcode: text(),
		town: text(),
		...terms(),
		/**
		 * `confirmed`, `completed` or `cancelled`. `completed` follows from the last day: the job
		 * writes it, and reads derive it before the job ran.
		 */
		status: text().notNull().default("confirmed"),
		cancelledAt: timestamp({ withTimezone: true }),
		/** `practice` or `locum`. */
		cancelledBy: text(),
		/** `requested`, or what ended it: `account_closed`, `practice_closed`, `page_transferred`. */
		cancelCause: text(),
		/** The short reason typed by the side that cancelled. Never patient data. */
		cancelReason: text(),
		createdAt: createdAt(),
		updatedAt: updatedAt(),
	},
	(table) => [
		uniqueIndex("engagements_one_per_mission_uq")
			.on(table.missionId)
			.where(sql`${table.status} in ('confirmed', 'completed')`),
		index("engagements_organization_idx").on(table.organizationId, table.startsOn),
		index("engagements_profile_idx").on(table.profileId, table.startsOn),
		index("engagements_ends_on_idx").on(table.endsOn),
		check(
			"engagements_status_check",
			sql`${table.status} in ('confirmed', 'completed', 'cancelled')`,
		),
		check("engagements_cancelled_by_check", sql`${table.cancelledBy} in ('practice', 'locum')`),
		check(
			"engagements_cancel_cause_check",
			sql`${table.cancelCause} in ('requested', 'account_closed', 'practice_closed', 'page_transferred')`,
		),
		check(
			"engagements_cancelled_check",
			sql`(${table.status} = 'cancelled') = (${table.cancelledAt} is not null and ${table.cancelledBy} is not null and ${table.cancelCause} is not null)`,
		),
		check("engagements_cancel_reason_check", sql`char_length(${table.cancelReason}) <= 300`),
	],
);

/** One civil day of an engagement, copied from the mission. */
export const locumEngagementDays = locum.table(
	"engagement_days",
	{
		engagementId: uuid()
			.notNull()
			.references(() => locumEngagements.id, { onDelete: "cascade" }),
		date: date().notNull(),
		part: text().notNull(),
		/** The engagement's locum, repeated here for the overlap constraint. */
		profileId: uuid().references(() => locumProfiles.id, { onDelete: "set null" }),
		/** False once the engagement is cancelled: the half-days are free again. */
		live: boolean().notNull().default(true),
		/** Half-days since 1970-01-01: `[2d, 2d+1)` is the morning of day `d`, then its afternoon. */
		slot: int4range()
			.notNull()
			.generatedAlwaysAs(
				sql`int4range((date - '1970-01-01'::date) * 2 + case when part = 'afternoon' then 1 else 0 end, (date - '1970-01-01'::date) * 2 + case when part = 'morning' then 1 else 2 end)`,
			),
	},
	(table) => [
		primaryKey({ name: "engagement_days_pk", columns: [table.engagementId, table.date] }),
		index("engagement_days_profile_idx").on(table.profileId),
		check("engagement_days_part_check", sql`${table.part} in ('full', 'morning', 'afternoon')`),
	],
);
