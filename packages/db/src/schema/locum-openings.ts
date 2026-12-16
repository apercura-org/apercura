/**
 * Schema `locum`, the openings (`FEATURE_OPENINGS`, docs/openings.md): what a practice looks for in
 * the long term (a collaboration, a partner, a successor, a room to let) and the answers to it.
 * Only the app role reaches them, and no table holds patient data.
 */
import { sql } from "drizzle-orm";
import {
	boolean,
	check,
	date,
	index,
	integer,
	numeric,
	text,
	timestamp,
	uniqueIndex,
	uuid,
} from "drizzle-orm/pg-core";
import { organization, user } from "./auth";
import { practitioners, sites } from "./directory";
import { locum } from "./schemas";

const createdAt = () => timestamp({ withTimezone: true }).notNull().defaultNow();
const updatedAt = () =>
	timestamp({ withTimezone: true })
		.notNull()
		.defaultNow()
		.$onUpdate(() => new Date());

/** An opening of a practice. It goes with the organization or the practitioner's page. */
export const locumOpenings = locum.table(
	"openings",
	{
		id: uuid().primaryKey().defaultRandom(),
		organizationId: text()
			.notNull()
			.references(() => organization.id, { onDelete: "cascade" }),
		practitionerId: integer()
			.notNull()
			.references(() => practitioners.id, { onDelete: "cascade" }),
		siteId: integer().references(() => sites.id, { onDelete: "set null" }),
		/** `collaboration`, `assistant`, `association`, `succession` or `premises`. */
		kind: text().notNull(),
		/** Bumped by every change: an action names the revision it was decided on. */
		revision: integer().notNull().default(1),
		/** Expired is never stored: 90 days after `confirmedAt`, every read derives it. */
		status: text().notNull().default("draft"),
		/** Profession and listing of the practitioner's page when the opening was last saved. */
		professionCode: text().notNull(),
		listingSlug: text().notNull(),
		/** First day, or the first of the month; null: as soon as possible. */
		availableFrom: date(),
		/** Only the month of `availableFrom` was given. */
		availableMonth: boolean().notNull().default(false),
		daysPerWeek: numeric({ precision: 2, scale: 1, mode: "number" }),
		/** Plain text. Never patient data, nor the practitioner's name when `showName` is off. */
		description: text(),
		software: text(),
		/** Null when the practice does not say. */
		secretariat: boolean(),
		homeVisits: boolean(),
		/** What the practice asks for, as it states it: one of the two at most, never a succession. */
		monthlyFeeCents: integer(),
		feePercent: numeric({ precision: 5, scale: 2, mode: "number" }),
		/** Also on the public page, for people without an account. Off until the practice turns it on. */
		isPublic: boolean().notNull().default(false),
		/**
		 * Whether the practitioner's name, page and address may be printed. Off for a succession until
		 * the practice turns it on; always on for the other kinds.
		 */
		showName: boolean().notNull(),
		publishedAt: timestamp({ withTimezone: true }),
		/** Last time the practice said the opening still stands. */
		confirmedAt: timestamp({ withTimezone: true }),
		/** When the practice was told that the opening is about to expire; reset by a confirmation. */
		remindedAt: timestamp({ withTimezone: true }),
		/** Filled or withdrawn: the retention's start. */
		endedAt: timestamp({ withTimezone: true }),
		createdAt: createdAt(),
		updatedAt: updatedAt(),
	},
	(table) => [
		index("openings_organization_idx").on(table.organizationId, table.createdAt),
		index("openings_practitioner_idx").on(table.practitionerId),
		index("openings_site_idx").on(table.siteId),
		index("openings_published_idx")
			.on(table.professionCode, table.publishedAt)
			.where(sql`${table.status} = 'published'`),
		check(
			"openings_kind_check",
			sql`${table.kind} in ('collaboration', 'assistant', 'association', 'succession', 'premises')`,
		),
		check(
			"openings_status_check",
			sql`${table.status} in ('draft', 'published', 'filled', 'withdrawn')`,
		),
		check(
			"openings_published_check",
			sql`${table.status} not in ('published', 'filled') or num_nonnulls(${table.publishedAt}, ${table.confirmedAt}) = 2`,
		),
		check(
			"openings_ended_check",
			sql`(${table.status} in ('filled', 'withdrawn')) = (${table.endedAt} is not null)`,
		),
		check(
			"openings_available_month_check",
			sql`not ${table.availableMonth} or (${table.availableFrom} is not null and extract(day from ${table.availableFrom}) = 1)`,
		),
		check("openings_days_check", sql`${table.daysPerWeek} between 0.5 and 7`),
		check("openings_description_check", sql`char_length(${table.description}) <= 2000`),
		check("openings_software_check", sql`char_length(${table.software}) <= 80`),
		check("openings_monthly_fee_check", sql`${table.monthlyFeeCents} between 1 and 10000000`),
		check("openings_fee_percent_check", sql`${table.feePercent} between 0 and 100`),
		check(
			"openings_costs_check",
			sql`num_nonnulls(${table.monthlyFeeCents}, ${table.feePercent}) <= case when ${table.kind} = 'succession' then 0 else 1 end`,
		),
		check("openings_name_check", sql`${table.kind} = 'succession' or ${table.showName}`),
	],
);

/**
 * A practitioner's answer to an opening: one per person, ever. The text goes when they withdraw
 * it, and the whole row with their account or their page.
 */
export const locumOpeningAnswers = locum.table(
	"opening_answers",
	{
		id: uuid().primaryKey().defaultRandom(),
		openingId: uuid()
			.notNull()
			.references(() => locumOpenings.id, { onDelete: "cascade" }),
		userId: text()
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		/** The claimed page they answered with: the practice reads the name there. */
		practitionerId: integer()
			.notNull()
			.references(() => practitioners.id, { onDelete: "cascade" }),
		/**
		 * `pending`, `accepted` (the two sides see each other's e-mail), `declined`, `withdrawn` by
		 * its author, or `closed` with the opening.
		 */
		status: text().notNull().default("pending"),
		/** Encrypted with the platform key, bound to the row; null once withdrawn. */
		messageEnc: text(),
		createdAt: createdAt(),
		decidedAt: timestamp({ withTimezone: true }),
	},
	(table) => [
		uniqueIndex("opening_answers_person_uq").on(table.openingId, table.userId),
		index("opening_answers_user_idx").on(table.userId, table.createdAt),
		index("opening_answers_practitioner_idx").on(table.practitionerId),
		check(
			"opening_answers_status_check",
			sql`${table.status} in ('pending', 'accepted', 'declined', 'withdrawn', 'closed')`,
		),
		check(
			"opening_answers_decided_check",
			sql`(${table.status} = 'pending') = (${table.decidedAt} is null)`,
		),
		check(
			"opening_answers_message_check",
			sql`(${table.status} = 'withdrawn') = (${table.messageEnc} is null)`,
		),
	],
);
