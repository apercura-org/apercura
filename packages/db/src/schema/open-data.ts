/**
 * Schema `directory`, the open data files (`FEATURE_OPEN_DATA`, docs/open-data.md): one row per
 * monthly edition, the latest one only. The files are in the object storage under `open-data/{country}/{edition}/`; a
 * reader finds an edition through its row only, and only once it is `published`. The app's table:
 * the import neither reads nor writes it. No personal data.
 */
import { sql } from "drizzle-orm";
import { check, date, integer, jsonb, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";
import { directory } from "./schemas";

export const openDataEditions = directory.table(
	"open_data_editions",
	{
		id: integer().primaryKey().generatedAlwaysAsIdentity(),
		/** Market of the files. */
		country: text().notNull(),
		/** Month of the edition (`2026-12`). */
		edition: text().notNull(),
		/** building, published, failed. */
		status: text().notNull().default("building"),
		/** Rows of the file. */
		rowCount: integer(),
		/** Day of the register's file the edition was made from. */
		sourceDate: date({ mode: "string" }),
		/** `[{ name, mediaType, bytes, sha256 }]` (`OpenDataFile` in `@apercura/core/open-data`). */
		files: jsonb().notNull().default(sql`'[]'::jsonb`),
		/**
		 * Digest of the establishments withheld or suppressed when the files were written
		 * (`apps/web/src/server/open-data/excluded.ts`): another one today withdraws the files.
		 */
		excluded: text(),
		/** Start of the last attempt: a failed one is tried again a few hours later. */
		startedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
		publishedAt: timestamp({ withTimezone: true }),
	},
	(table) => [
		uniqueIndex("open_data_editions_uq").on(table.country, table.edition),
		check("open_data_editions_edition_check", sql`${table.edition} ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'`),
		check(
			"open_data_editions_status_check",
			sql`${table.status} in ('building', 'published', 'failed')`,
		),
		check("open_data_editions_files_check", sql`jsonb_typeof(${table.files}) = 'array'`),
		check(
			"open_data_editions_published_check",
			sql`case when ${table.status} = 'published' then num_nonnulls(${table.rowCount}, ${table.sourceDate}, ${table.excluded}, ${table.publishedAt}) = 4 else ${table.publishedAt} is null end`,
		),
	],
);
