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
 * - What both sides agreed on stays as it is: triggers refuse any change to an accepted statement
 *   and to its days, and the app's role can neither update nor delete a fee note.
 * - Contracts are the exception to "rewrites nothing": they belong to their engagement and go with
 *   it, but nothing edits a signed one.
 */
import { sql } from "drizzle-orm";
import {
	type AnyPgColumn,
	bigint,
	boolean,
	check,
	customType,
	date,
	foreignKey,
	index,
	integer,
	jsonb,
	numeric,
	primaryKey,
	smallint,
	text,
	timestamp,
	unique,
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

/**
 * A student's licence de remplacement, as they typed it and as an administrator reviewed it. An
 * approved one lets them take replacements until its last day, without a page of the directory.
 * One pending and one approved at most per person: a renewal waits beside the licence it renews.
 */
export const locumStudentLicences = locum.table(
	"student_licences",
	{
		id: uuid().primaryKey().defaultRandom(),
		userId: text()
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		/**
		 * `pending`, `approved`, `refused`, `withdrawn`, `revoked`, `replaced` (by its renewal) or
		 * `expired`. The last one follows from the last day: the job writes it, reads never wait for it.
		 */
		status: text().notNull().default("pending"),
		firstName: text().notNull(),
		lastName: text().notNull(),
		professionCode: text().notNull(),
		/** The profession, or the specialty for a doctor: the same listings as a page's. */
		listingSlug: text().notNull(),
		/** Department of the council that issued it (INSEE code). */
		councilCode: text().notNull(),
		/** Last civil day it is valid. */
		expiresOn: date().notNull(),
		rpps: text(),
		/** Random object key (`licences/{random}`); the object is a platform-key ciphertext. */
		storageKey: text().notNull(),
		contentType: text().notNull(),
		byteSize: integer().notNull(),
		/** 30 days after the decision; the claim documents' job deletes the object after it. */
		purgeAfter: timestamp({ withTimezone: true }),
		purgedAt: timestamp({ withTimezone: true }),
		decidedAt: timestamp({ withTimezone: true }),
		/** User id of the administrator. Not a foreign key: the decision outlives their account. */
		decidedBy: text(),
		/** Why it was refused or revoked: the person reads it. */
		reason: text(),
		/** When it was approved; kept once it is replaced, revoked or expired. */
		approvedAt: timestamp({ withTimezone: true }),
		/** How and when the council confirmed it, as the administrator states it. */
		councilChannel: text(),
		councilConfirmedOn: date(),
		/** When an approved licence stopped counting: replaced, revoked or expired. */
		endedAt: timestamp({ withTimezone: true }),
		/** When the person was told that its last day is near: once. */
		remindedAt: timestamp({ withTimezone: true }),
		createdAt: createdAt(),
		updatedAt: updatedAt(),
	},
	(table) => [
		uniqueIndex("student_licences_one_pending_uq")
			.on(table.userId)
			.where(sql`${table.status} = 'pending'`),
		uniqueIndex("student_licences_one_approved_uq")
			.on(table.userId)
			.where(sql`${table.status} = 'approved'`),
		index("student_licences_user_idx").on(table.userId),
		index("student_licences_live_idx")
			.on(table.status, table.expiresOn)
			.where(sql`${table.status} in ('pending', 'approved')`),
		index("student_licences_purge_idx")
			.on(table.purgeAfter)
			.where(sql`${table.purgedAt} is null and ${table.purgeAfter} is not null`),
		check(
			"student_licences_status_check",
			sql`${table.status} in ('pending', 'approved', 'refused', 'withdrawn', 'revoked', 'replaced', 'expired')`,
		),
		check("student_licences_profession_check", sql`${table.professionCode} in ('10', '40', '50')`),
		check("student_licences_rpps_check", sql`${table.rpps} ~ '^[0-9]{11}$'`),
		check("student_licences_reason_check", sql`char_length(${table.reason}) <= 1000`),
		check(
			"student_licences_channel_check",
			sql`${table.councilChannel} in ('phone', 'email', 'letter', 'online')`,
		),
		check(
			"student_licences_decided_check",
			sql`(${table.status} in ('pending', 'withdrawn')) = (${table.decidedAt} is null)`,
		),
		check(
			"student_licences_approved_check",
			sql`(${table.status} in ('approved', 'revoked', 'replaced', 'expired')) = (num_nonnulls(${table.approvedAt}, ${table.councilChannel}, ${table.councilConfirmedOn}) = 3)`,
		),
		check(
			"student_licences_ended_check",
			sql`(${table.status} in ('revoked', 'replaced', 'expired')) = (${table.endedAt} is not null)`,
		),
	],
);

/** Someone who takes replacements. Deleted with the account or when the page is lost. */
export const locumProfiles = locum.table(
	"profiles",
	{
		id: uuid().primaryKey().defaultRandom(),
		userId: text()
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		/**
		 * What the person's right to replace comes from: `claimed_page`, or `student_licence` (their
		 * row of `student_licences`). Name, profession and specialty are read there, never typed here.
		 */
		via: text().notNull().default("claimed_page"),
		practitionerId: integer().references(() => practitioners.id, { onDelete: "cascade" }),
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
		check("profiles_via_check", sql`${table.via} in ('claimed_page', 'student_licence')`),
		check(
			"profiles_standing_check",
			sql`(${table.via} = 'claimed_page') = (${table.practitionerId} is not null)`,
		),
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
		/** Whether a student with a licence may take it. Means nothing for nurses and physiotherapists. */
		acceptsStudents: boolean().notNull().default(true),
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
		/**
		 * For a student, their licence as it was that day: the department of the council that issued it
		 * and its last day. Null for a locum with a page.
		 */
		studentCouncilCode: text(),
		studentLicenceUntil: date(),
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
		/**
		 * Who receives the patients' payments, `locum` or `practice`: that side writes the statements.
		 * Null until one of them says so; a later change leaves the statements already written alone.
		 */
		feesCollectedBy: text(),
		/** When the locum agreed to have their name printed on the replaced practitioner's page. */
		nameConsentAt: timestamp({ withTimezone: true }),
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
		check(
			"engagements_student_check",
			sql`(${table.studentCouncilCode} is null) = (${table.studentLicenceUntil} is null)`,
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
		check(
			"engagements_fees_collected_by_check",
			sql`${table.feesCollectedBy} in ('locum', 'practice')`,
		),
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

/**
 * Who a practice's fee notes are from: typed once by an owner or a practitioner of it. A locum's
 * are those of the practice that holds their own page, or their profile's while they are a student.
 * Erased as soon as that person leaves.
 */
export const locumBillingDetails = locum.table(
	"billing_details",
	{
		id: uuid().primaryKey().defaultRandom(),
		organizationId: text().references(() => organization.id, { onDelete: "cascade" }),
		/** A student has no practice: the details are then their profile's. */
		profileId: uuid().references(() => locumProfiles.id, { onDelete: "cascade" }),
		name: text().notNull(),
		/** "Entrepreneur individuel": the abbreviation "EI" is then printed after the name. */
		soleTrader: boolean().notNull(),
		addressLine: text().notNull(),
		postcode: text().notNull(),
		town: text().notNull(),
		siren: text().notNull(),
		/**
		 * Number of the last fee note. Incremented in the transaction that writes the note, under this
		 * row's lock: two notes at once get two numbers in a row, and a failed one leaves no gap.
		 */
		lastNumber: integer().notNull().default(0),
		createdAt: createdAt(),
		updatedAt: updatedAt(),
	},
	(table) => [
		uniqueIndex("billing_details_organization_uq").on(table.organizationId),
		uniqueIndex("billing_details_profile_uq").on(table.profileId),
		check(
			"billing_details_issuer_check",
			sql`num_nonnulls(${table.organizationId}, ${table.profileId}) = 1`,
		),
		check("billing_details_siren_check", sql`${table.siren} ~ '^[0-9]{9}$'`),
	],
);

/**
 * What was collected during an engagement, or one of its months, and who owes the other how much.
 * Written by the side that collected, answered by the other. Amounts only: never patient data.
 * Two constraints of the migration keep one statement being written and one accepted per period
 * of an engagement (`statements_one_open`, `statements_one_accepted`).
 */
export const locumStatements = locum.table(
	"statements",
	{
		id: uuid().primaryKey().defaultRandom(),
		engagementId: uuid()
			.notNull()
			.references(() => locumEngagements.id, { onDelete: "cascade" }),
		/** The accepted statement this one replaces, once accepted itself. Same period. */
		correctsId: uuid().references((): AnyPgColumn => locumStatements.id, { onDelete: "set null" }),
		/** `YYYY-MM`, or null for the whole engagement. */
		month: text(),
		/** First and last day of the engagement in that period. */
		startsOn: date().notNull(),
		endsOn: date().notNull(),
		/** `locum` or `practice`, as the engagement said when the statement was started. */
		collectedBy: text().notNull(),
		/**
		 * The terms, from the concluded contract, else from the engagement; the writer may adjust them
		 * and the other side reads both.
		 */
		locumShareBps: integer(),
		travelShareBps: integer(),
		dailyMinimumCents: integer(),
		/** One short accounting note. Never patient data. */
		note: text(),
		/** `draft`, `sent`, `contested`, `accepted` or `superseded` (by an accepted correction). */
		status: text().notNull().default("draft"),
		/** Bumped by every change: an answer names the revision it was given on. */
		revision: integer().notNull().default(1),
		/** Why the other side contested it. Erased once the statement is accepted. */
		contestReason: text(),
		/** The debt, written when the statement is sent; 0 and no one when nothing is owed. */
		dueCents: bigint({ mode: "number" }),
		/** `locum` or `practice`. */
		dueFrom: text(),
		sentAt: timestamp({ withTimezone: true }),
		acceptedAt: timestamp({ withTimezone: true }),
		/**
		 * The day it counts for in the yearly summary: the one it was accepted on, or for a correction
		 * that of the statement it replaces.
		 */
		countedOn: date(),
		createdAt: createdAt(),
		updatedAt: updatedAt(),
	},
	(table) => [
		unique("statements_engagement_uq").on(table.id, table.engagementId),
		index("statements_engagement_idx").on(table.engagementId, table.startsOn),
		index("statements_corrects_idx").on(table.correctsId),
		check(
			"statements_status_check",
			sql`${table.status} in ('draft', 'sent', 'contested', 'accepted', 'superseded')`,
		),
		check("statements_period_check", sql`${table.startsOn} <= ${table.endsOn}`),
		check("statements_collected_by_check", sql`${table.collectedBy} in ('locum', 'practice')`),
		check("statements_locum_share_check", sql`${table.locumShareBps} between 0 and 10000`),
		check("statements_travel_share_check", sql`${table.travelShareBps} between 0 and 10000`),
		check("statements_daily_minimum_check", sql`${table.dailyMinimumCents} between 1 and 1000000`),
		check("statements_note_check", sql`char_length(${table.note}) <= 300`),
		check("statements_contest_reason_check", sql`char_length(${table.contestReason}) <= 300`),
		check(
			"statements_due_check",
			sql`${table.dueCents} >= 0 and (${table.dueCents} = 0) = (${table.dueFrom} is null) and (${table.dueFrom} is null or ${table.dueFrom} in ('locum', 'practice'))`,
		),
		check(
			"statements_accepted_check",
			sql`${table.status} not in ('accepted', 'superseded') or num_nonnulls(${table.dueCents}, ${table.sentAt}, ${table.acceptedAt}, ${table.countedOn}) = 4`,
		),
	],
);

/** One worked day of a statement. Both foreign keys hold it to a day of the engagement. */
export const locumStatementDays = locum.table(
	"statement_days",
	{
		statementId: uuid().notNull(),
		engagementId: uuid().notNull(),
		date: date().notNull(),
		/** Fees collected that day, in cents: a total, never an act. */
		feesCents: integer().notNull(),
		/** Travel allowances of the day, apart from the fees. */
		travelCents: integer().notNull().default(0),
		/**
		 * `full`, `morning` or `afternoon`, as the statement counted the day: what was planned, or what
		 * was worked of it before a cancellation. Null on older rows: as the engagement planned it.
		 */
		part: text(),
	},
	(table) => [
		primaryKey({ name: "statement_days_pk", columns: [table.statementId, table.date] }),
		foreignKey({
			name: "statement_days_statement_fk",
			columns: [table.statementId, table.engagementId],
			foreignColumns: [locumStatements.id, locumStatements.engagementId],
		}).onDelete("cascade"),
		foreignKey({
			name: "statement_days_engagement_day_fk",
			columns: [table.engagementId, table.date],
			foreignColumns: [locumEngagementDays.engagementId, locumEngagementDays.date],
		}).onDelete("cascade"),
		index("statement_days_engagement_day_idx").on(table.engagementId, table.date),
		check("statement_days_fees_check", sql`${table.feesCents} between 0 and 5000000`),
		check("statement_days_travel_check", sql`${table.travelCents} between 0 and 5000000`),
		check("statement_days_part_check", sql`${table.part} in ('full', 'morning', 'afternoon')`),
	],
);

/**
 * The note the side that is owed money issues on an accepted statement, as printed that day: a
 * copy of both parties' details. Kept with the engagement when either of them leaves. A credit
 * note is a row of its own here (`creditsId`), so that both share one series of numbers: it
 * cancels the whole of the note it names, once a correction says something else is due.
 */
export const locumFeeNotes = locum.table(
	"fee_notes",
	{
		id: uuid().primaryKey().defaultRandom(),
		statementId: uuid()
			.notNull()
			.references(() => locumStatements.id, { onDelete: "cascade" }),
		/** Whose series the number belongs to; null once these details are erased. */
		billingDetailsId: uuid().references(() => locumBillingDetails.id, { onDelete: "set null" }),
		/** 1, 2, 3… without a gap for each issuer. */
		number: integer().notNull(),
		/**
		 * The note of the corrected statement, which this one cancels and replaces: without
		 * FEATURE_LOCUM_CORRECTIONS, there is no credit note between the two.
		 */
		replacesId: uuid().references((): AnyPgColumn => locumFeeNotes.id, { onDelete: "set null" }),
		/** Set on a credit note: the note it cancels, of the same statement and for its amount. */
		creditsId: uuid(),
		issuedOn: date().notNull(),
		issuerName: text().notNull(),
		issuerSoleTrader: boolean().notNull(),
		issuerAddressLine: text().notNull(),
		issuerPostcode: text().notNull(),
		issuerTown: text().notNull(),
		issuerSiren: text().notNull(),
		clientName: text().notNull(),
		clientAddressLine: text().notNull(),
		clientPostcode: text().notNull(),
		clientTown: text().notNull(),
		/** The issuer's own choice: `care` (exempt, care) or `occasional` (occasional replacement). */
		vat: text().notNull(),
		/** Day it is to be paid by, when the issuer states one. */
		dueOn: date(),
		createdAt: createdAt(),
	},
	(table) => [
		unique("fee_notes_statement_id_uq").on(table.id, table.statementId),
		uniqueIndex("fee_notes_statement_uq")
			.on(table.statementId)
			.where(sql`${table.creditsId} is null`),
		uniqueIndex("fee_notes_credits_uq").on(table.creditsId),
		foreignKey({
			name: "fee_notes_credits_fk",
			columns: [table.creditsId, table.statementId],
			foreignColumns: [table.id, table.statementId],
		}).onDelete("cascade"),
		uniqueIndex("fee_notes_number_uq").on(table.billingDetailsId, table.number),
		index("fee_notes_replaces_idx").on(table.replacesId),
		check("fee_notes_number_check", sql`${table.number} > 0`),
		check("fee_notes_vat_check", sql`${table.vat} in ('care', 'occasional')`),
		check(
			"fee_notes_credit_check",
			sql`${table.creditsId} is null or (${table.creditsId} <> ${table.id} and ${table.replacesId} is null and ${table.dueOn} is null)`,
		),
	],
);

/**
 * The messages between one practice and one locum who already have something in common: an
 * application, a direct proposal or a replacement. Locked before its messages, after everything
 * else of the module (the mission, the profile, the answer): see `locum/messages.ts` in the app.
 */
export const locumConversations = locum.table(
	"conversations",
	{
		id: uuid().primaryKey().defaultRandom(),
		/** Null once that side has left: the other keeps what it wrote, and nobody writes any more. */
		organizationId: text().references(() => organization.id, { onDelete: "set null" }),
		profileId: uuid().references(() => locumProfiles.id, { onDelete: "set null" }),
		/** Number of the last message, 0 before the first one. */
		lastNumber: integer().notNull().default(0),
		/** Date of the last message, of the opening before the first one: the retention's start. */
		lastMessageAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
		/**
		 * The last time a side closed it, at the database's clock. An application or a replacement
		 * created later opens it again: nothing is written here, reads compare the dates.
		 */
		closedAt: timestamp({ withTimezone: true }),
		/** `practice` or `locum`. */
		closedBy: text(),
		createdAt: createdAt(),
	},
	(table) => [
		uniqueIndex("conversations_pair_uq").on(table.organizationId, table.profileId),
		index("conversations_profile_idx").on(table.profileId),
		index("conversations_last_message_at_idx").on(table.lastMessageAt),
		check("conversations_closed_by_check", sql`${table.closedBy} in ('practice', 'locum')`),
		check(
			"conversations_closed_check",
			sql`(${table.closedAt} is null) = (${table.closedBy} is null)`,
		),
	],
);

/** Append-only, but for its author who may delete one: the row stays, its text does not. */
export const locumMessages = locum.table(
	"messages",
	{
		id: uuid().primaryKey().defaultRandom(),
		conversationId: uuid()
			.notNull()
			.references(() => locumConversations.id, { onDelete: "cascade" }),
		/** 1, 2, 3… in its conversation: the order, the pages and what each person has read. */
		number: integer().notNull(),
		/** `practice` or `locum`. */
		side: text().notNull(),
		/** Null once the account is deleted or its side has left: the name goes with it. */
		authorUserId: text().references(() => user.id, { onDelete: "set null" }),
		/** Encrypted plain text (the platform key). Null once deleted. Never patient data. */
		bodyEnc: text(),
		deletedAt: timestamp({ withTimezone: true }),
		createdAt: createdAt(),
	},
	(table) => [
		uniqueIndex("messages_conversation_number_uq").on(table.conversationId, table.number),
		index("messages_author_idx").on(table.authorUserId),
		check("messages_side_check", sql`${table.side} in ('practice', 'locum')`),
		check(
			"messages_deleted_check",
			sql`(${table.bodyEnc} is null) = (${table.deletedAt} is not null)`,
		),
	],
);

/** How far each person has read a conversation: every member of a practice reads for themselves. */
export const locumConversationReads = locum.table(
	"conversation_reads",
	{
		conversationId: uuid()
			.notNull()
			.references(() => locumConversations.id, { onDelete: "cascade" }),
		userId: text()
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		/** Number of the last message they have seen. */
		readUpTo: integer().notNull(),
	},
	(table) => [
		primaryKey({
			name: "conversation_reads_pk",
			columns: [table.conversationId, table.userId],
		}),
		index("conversation_reads_user_idx").on(table.userId),
	],
);

/**
 * A replacement contract, or an amendment of one (`FEATURE_LOCUM_CONTRACTS`). `signed` is final:
 * the trigger `contracts_keep_signed` (migration 0070) lets only the follow-up columns change, and
 * `contracts_release_documents` queues the files a row no longer names for deletion.
 */
export const locumContracts = locum.table(
	"contracts",
	{
		id: uuid().primaryKey().defaultRandom(),
		engagementId: uuid()
			.notNull()
			.references(() => locumEngagements.id, { onDelete: "cascade" }),
		/** The concluded contract this one amends. */
		amendsId: uuid().references((): AnyPgColumn => locumContracts.id, { onDelete: "cascade" }),
		/** Page of the replaced practitioner: only the holder of its verified claim signs for it. */
		replacedPractitionerId: integer().references(() => practitioners.id, { onDelete: "set null" }),
		/** `draft`, `proposed`, `partly_signed`, `signed`, `signed_on_paper` or `void`. */
		status: text().notNull().default("draft"),
		/** 0 until the first proposal, then one more for each document to sign. */
		version: integer().notNull().default(0),
		/** What the parties agreed on (`ContractContent` of @apercura/core). Never patient data. */
		content: jsonb().notNull(),
		/** Wording of the proposed document, and the date written in it. */
		templateVersion: text(),
		proposedAt: timestamp({ withTimezone: true }),
		/** The document to sign, encrypted in the object storage, and the SHA-256 of its bytes. */
		documentKey: text(),
		documentSha256: text(),
		/** The same document with its signature page. */
		signedKey: text(),
		signedSha256: text(),
		/** When both sides had signed, on screen or (as declared) on paper. */
		concludedAt: timestamp({ withTimezone: true }),
		/** What a side asked to change, until the next proposal. Never patient data. */
		changeRequest: text(),
		changeRequestedBy: text(),
		/** Day each side says it sent the contract to its council: ends its reminders. */
		practiceSentOn: date(),
		locumSentOn: date(),
		/** Rounds of reminders already sent about it, two at most. */
		councilReminders: smallint().notNull().default(0),
		/** A side that asks for it keeps the contract past LOCUM_RETENTION_MONTHS. */
		practiceKeeps: boolean().notNull().default(false),
		locumKeeps: boolean().notNull().default(false),
		createdAt: createdAt(),
		updatedAt: updatedAt(),
	},
	(table) => [
		uniqueIndex("contracts_one_open_uq")
			.on(table.engagementId)
			.where(sql`${table.status} in ('draft', 'proposed', 'partly_signed')`),
		uniqueIndex("contracts_one_original_uq")
			.on(table.engagementId)
			.where(sql`${table.amendsId} is null and ${table.status} <> 'void'`),
		index("contracts_engagement_idx").on(table.engagementId),
		index("contracts_amends_idx").on(table.amendsId),
		index("contracts_replaced_practitioner_idx").on(table.replacedPractitionerId),
		check(
			"contracts_status_check",
			sql`${table.status} in ('draft', 'proposed', 'partly_signed', 'signed', 'signed_on_paper', 'void')`,
		),
		check(
			"contracts_document_check",
			sql`${table.status} in ('draft', 'void') or num_nulls(${table.documentKey}, ${table.documentSha256}, ${table.templateVersion}, ${table.proposedAt}) = 0`,
		),
		check(
			"contracts_signed_check",
			sql`${table.status} <> 'signed' or num_nulls(${table.signedKey}, ${table.signedSha256}) = 0`,
		),
		check(
			"contracts_concluded_check",
			sql`(${table.status} in ('signed', 'signed_on_paper')) = (${table.concludedAt} is not null)`,
		),
		check("contracts_council_reminders_check", sql`${table.councilReminders} between 0 and 2`),
		check("contracts_change_request_check", sql`char_length(${table.changeRequest}) <= 1000`),
		check(
			"contracts_change_requested_by_check",
			sql`${table.changeRequestedBy} in ('practice', 'locum')`,
		),
	],
);

/**
 * What happened to a contract, in order: the audit trail of its signatures. Append-only: the app
 * may read and add rows, never change or delete one (they go with their contract).
 */
export const locumContractEvents = locum.table(
	"contract_events",
	{
		id: bigint({ mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
		contractId: uuid()
			.notNull()
			.references(() => locumContracts.id, { onDelete: "cascade" }),
		version: integer().notNull(),
		/**
		 * `proposed`, `completed`, `change_requested`, `signed`, `signed_on_paper`, `reopened`,
		 * `voided` or `sent_to_council`.
		 */
		kind: text().notNull(),
		/** `practice` or `locum`. */
		side: text().notNull(),
		userId: text().references(() => user.id, { onDelete: "set null" }),
		at: timestamp({ withTimezone: true }).notNull(),
		/** For `proposed`, `completed` and `signed`: the exact document, and the wording it uses. */
		documentSha256: text(),
		templateVersion: text(),
		/** For `signed`: the name as typed, and when the person's second factor was last checked. */
		signerName: text(),
		mfaVerifiedAt: timestamp({ withTimezone: true }),
	},
	(table) => [
		index("contract_events_contract_idx").on(table.contractId, table.id),
		index("contract_events_user_idx").on(table.userId),
		/** One signature per side and version, whatever the app does. */
		uniqueIndex("contract_events_one_signature_uq")
			.on(table.contractId, table.version, table.side)
			.where(sql`${table.kind} = 'signed'`),
		check(
			"contract_events_kind_check",
			sql`${table.kind} in ('proposed', 'completed', 'change_requested', 'signed', 'signed_on_paper', 'reopened', 'voided', 'sent_to_council')`,
		),
		check("contract_events_side_check", sql`${table.side} in ('practice', 'locum')`),
		check(
			"contract_events_signed_check",
			sql`${table.kind} <> 'signed' or num_nulls(${table.documentSha256}, ${table.templateVersion}, ${table.signerName}, ${table.mfaVerifiedAt}) = 0`,
		),
	],
);
