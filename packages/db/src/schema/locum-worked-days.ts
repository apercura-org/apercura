/**
 * Schema `locum`, the days worked before a replacement was cancelled (docs/locum-corrections.md):
 * one side lists them, the other confirms, and the statements then cover those only. Both tables
 * die with their engagement. Only the app role reaches them.
 */
import { sql } from "drizzle-orm";
import {
	check,
	date,
	foreignKey,
	index,
	primaryKey,
	text,
	timestamp,
	unique,
	uniqueIndex,
	uuid,
} from "drizzle-orm/pg-core";
import { locumEngagementDays, locumEngagements } from "./locum";
import { locum } from "./schemas";

/**
 * A list of worked days: proposed by one side, then agreed. An engagement has one of each at most:
 * a new proposal takes the place of the one that waited, and the list it corrects holds until it
 * is confirmed in turn.
 */
export const locumWorkedDayLists = locum.table(
	"worked_day_lists",
	{
		id: uuid().primaryKey().defaultRandom(),
		engagementId: uuid()
			.notNull()
			.references(() => locumEngagements.id, { onDelete: "cascade" }),
		/** `locum` or `practice`: the other side confirms. */
		proposedBy: text().notNull(),
		proposedAt: timestamp({ withTimezone: true }).notNull(),
		/** When the other side confirmed it; null while it waits. */
		agreedAt: timestamp({ withTimezone: true }),
	},
	(table) => [
		unique("worked_day_lists_engagement_uq").on(table.id, table.engagementId),
		uniqueIndex("worked_day_lists_one_proposed_uq")
			.on(table.engagementId)
			.where(sql`${table.agreedAt} is null`),
		uniqueIndex("worked_day_lists_one_agreed_uq")
			.on(table.engagementId)
			.where(sql`${table.agreedAt} is not null`),
		check("worked_day_lists_proposed_by_check", sql`${table.proposedBy} in ('locum', 'practice')`),
	],
);

/** One day of a list. Both foreign keys hold it to a day of the engagement; no row: none was. */
export const locumWorkedDays = locum.table(
	"worked_days",
	{
		listId: uuid().notNull(),
		engagementId: uuid().notNull(),
		date: date().notNull(),
		/** What was worked of it: a day planned in full may have been cut to one half. */
		part: text().notNull(),
	},
	(table) => [
		primaryKey({ name: "worked_days_pk", columns: [table.listId, table.date] }),
		foreignKey({
			name: "worked_days_list_fk",
			columns: [table.listId, table.engagementId],
			foreignColumns: [locumWorkedDayLists.id, locumWorkedDayLists.engagementId],
		}).onDelete("cascade"),
		foreignKey({
			name: "worked_days_engagement_day_fk",
			columns: [table.engagementId, table.date],
			foreignColumns: [locumEngagementDays.engagementId, locumEngagementDays.date],
		}).onDelete("cascade"),
		index("worked_days_engagement_day_idx").on(table.engagementId, table.date),
		check("worked_days_part_check", sql`${table.part} in ('full', 'morning', 'afternoon')`),
	],
);
