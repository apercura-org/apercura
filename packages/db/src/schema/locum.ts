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
		/** Practices may find this person from one of their missions. Off until they turn it on. */
		findable: boolean().notNull().default(false),
		/** Bumped by what changes the missions that suit them: the profile, their days, a cancellation. */
		revision: integer().notNull().default(1),
		/** The revision the job last matched with the open missions; null before the first time. */
		matchedRevision: integer(),
		/** When they were last told of new missions: once an hour at most. */
		digestedAt: timestamp({ withTimezone: true }),
		createdAt: createdAt(),
		updatedAt: updatedAt(),
	},
	(table) => [
		uniqueIndex("profiles_user_uq").on(table.userId),
		index("profiles_unmatched_idx")
			.on(table.id)
			.where(sql`${table.matchedRevision} is distinct from ${table.revision}`),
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
		/** When the job last matched it with the locum profiles; null once something changed. */
		matchedAt: timestamp({ withTimezone: true }),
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
		index("missions_matched_at_idx")
			.on(table.matchedAt.asc().nullsFirst())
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

/**
 * A civil day a locum says they can work, whole or half. A day without a row is unknown, never
 * "busy". Past days are deleted by the job.
 */
export const locumAvailability = locum.table(
	"availability",
	{
		profileId: uuid()
			.notNull()
			.references(() => locumProfiles.id, { onDelete: "cascade" }),
		date: date().notNull(),
		part: text().notNull(),
	},
	(table) => [
		primaryKey({ name: "availability_pk", columns: [table.profileId, table.date] }),
		index("availability_date_idx").on(table.date),
		check("availability_part_check", sql`${table.part} in ('full', 'morning', 'afternoon')`),
	],
);

/**
 * The open missions that suit a locum, computed by the job for the mission's latest revision and
 * deleted once it is no longer open. Never an order of merit: the distance and the days that fit
 * are all there is.
 */
export const locumMissionMatches = locum.table(
	"mission_matches",
	{
		missionId: uuid()
			.notNull()
			.references(() => locumMissions.id, { onDelete: "cascade" }),
		profileId: uuid()
			.notNull()
			.references(() => locumProfiles.id, { onDelete: "cascade" }),
		/** `missions.revision` it was computed for. */
		revision: integer().notNull(),
		/** From the locum's base town to the place, as the crow flies. */
		meters: integer().notNull(),
		/** Days of the mission the locum marked as available; null when they marked none at all. */
		fittingDays: smallint(),
		createdAt: createdAt(),
	},
	(table) => [
		primaryKey({ name: "mission_matches_pk", columns: [table.missionId, table.profileId] }),
		index("mission_matches_profile_idx").on(table.profileId),
	],
);

/**
 * What a locum was already told of, so that nobody hears twice of an unchanged mission: the
 * matches above are computed again whenever something moves, this is not.
 */
export const locumMissionAlerts = locum.table(
	"mission_alerts",
	{
		missionId: uuid()
			.notNull()
			.references(() => locumMissions.id, { onDelete: "cascade" }),
		profileId: uuid()
			.notNull()
			.references(() => locumProfiles.id, { onDelete: "cascade" }),
		/** `missions.terms_revision` they were told of. */
		termsRevision: integer().notNull(),
		alertedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [
		primaryKey({ name: "mission_alerts_pk", columns: [table.missionId, table.profileId] }),
		index("mission_alerts_profile_idx").on(table.profileId),
	],
);

/** A practice asks one locum to take a mission; accepting it makes the engagement. */
export const locumProposals = locum.table(
	"proposals",
	{
		id: uuid().primaryKey().defaultRandom(),
		missionId: uuid()
			.notNull()
			.references(() => locumMissions.id, { onDelete: "cascade" }),
		profileId: uuid()
			.notNull()
			.references(() => locumProfiles.id, { onDelete: "cascade" }),
		/** `pending`, `accepted`, `declined` (by the locum) or `closed`. */
		status: text().notNull().default("pending"),
		/** Why it closed: `expired`, `filled`, `mission_cancelled` or `engagement_cancelled`. */
		reason: text(),
		/** After the delay the practice chose, at the latest when the mission's first day starts. */
		expiresAt: timestamp({ withTimezone: true }).notNull(),
		decidedAt: timestamp({ withTimezone: true }),
		createdAt: createdAt(),
		updatedAt: updatedAt(),
	},
	(table) => [
		uniqueIndex("proposals_one_live_uq")
			.on(table.profileId, table.missionId)
			.where(sql`${table.status} in ('pending', 'accepted')`),
		index("proposals_mission_idx").on(table.missionId, table.createdAt),
		index("proposals_expires_at_idx").on(table.expiresAt).where(sql`${table.status} = 'pending'`),
		check(
			"proposals_status_check",
			sql`${table.status} in ('pending', 'accepted', 'declined', 'closed')`,
		),
		check(
			"proposals_reason_check",
			sql`${table.reason} in ('expired', 'filled', 'mission_cancelled', 'engagement_cancelled')`,
		),
		check(
			"proposals_closed_check",
			sql`(${table.status} = 'closed') = (${table.reason} is not null)`,
		),
	],
);

/** The locums a practice keeps in mind. Private to the practice: the locum is never told. */
export const locumFavouriteLocums = locum.table(
	"favourite_locums",
	{
		organizationId: text()
			.notNull()
			.references(() => organization.id, { onDelete: "cascade" }),
		profileId: uuid()
			.notNull()
			.references(() => locumProfiles.id, { onDelete: "cascade" }),
		createdAt: createdAt(),
	},
	(table) => [
		primaryKey({ name: "favourite_locums_pk", columns: [table.organizationId, table.profileId] }),
		index("favourite_locums_profile_idx").on(table.profileId),
	],
);

/** The practices a locum keeps in mind. Private to the locum: the practice is never told. */
export const locumFavouritePractices = locum.table(
	"favourite_practices",
	{
		profileId: uuid()
			.notNull()
			.references(() => locumProfiles.id, { onDelete: "cascade" }),
		organizationId: text()
			.notNull()
			.references(() => organization.id, { onDelete: "cascade" }),
		createdAt: createdAt(),
	},
	(table) => [
		primaryKey({
			name: "favourite_practices_pk",
			columns: [table.profileId, table.organizationId],
		}),
		index("favourite_practices_organization_idx").on(table.organizationId),
	],
);
