/**
 * The small web site a practitioner publishes from their claimed page, in schema `directory`
 * (app-owned: the import has no access to it).
 *
 * Only the choices that belong to the site are here: its address, its look, the order of its
 * sections, a welcome text and the legal facts its publisher confirmed. What the site says about
 * the practice (presentation, hours, fees, places) is read live from the page at each visit, never
 * copied, so that a correction or a withdrawal holds everywhere at once.
 */
import { sql } from "drizzle-orm";
import { check, index, integer, jsonb, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";
import { organization, user } from "./auth";
import { practitioners } from "./directory";
import { directory } from "./schemas";

/** The site of one claimed page. No row: its owner never opened one. */
export const practiceSites = directory.table(
	"practice_sites",
	{
		practitionerId: integer()
			.primaryKey()
			.references(() => practitioners.id, { onDelete: "cascade" }),
		/**
		 * The organization that owned the page when the site was made. The site answers only while the
		 * page still belongs to it and its claim stands.
		 */
		organizationId: text()
			.notNull()
			.references(() => organization.id, { onDelete: "cascade" }),
		/** The account that publishes the site: it goes with the account. */
		userId: text()
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		/** The address, `/site/{slug}` (`@apercura/core/practice-site`). */
		slug: text().notNull(),
		/** One of the named presets (`PRACTICE_SITE_THEMES`). */
		theme: text().notNull().default("paper"),
		/**
		 * `[{ "kind": "hours", "visible": true }, …]`: every known section once, in the order of the
		 * page. Read through `@apercura/core/practice-site`, which completes an older list.
		 */
		sections: jsonb().notNull().default(sql`'[]'::jsonb`),
		/** Plain text, 2000 characters at most, like the page's presentation. */
		welcome: text(),
		/** Legal notice: who publishes the site, as its owner stated it. */
		legalName: text(),
		/** Several lines. */
		legalAddress: text(),
		/** 14 digits, optional. */
		legalSiret: text(),
		/** When the owner confirmed the three facts above; null again as soon as one changes. */
		legalConfirmedAt: timestamp({ withTimezone: true }),
		/** Null: a draft, which nobody else can see. */
		publishedAt: timestamp({ withTimezone: true }),
		createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [
		uniqueIndex("practice_sites_slug_uq").on(table.slug),
		// The cascades from `organization` and `user`.
		index("practice_sites_organization_idx").on(table.organizationId),
		index("practice_sites_user_idx").on(table.userId),
		// One DNS label: letters, digits and single hyphens inside.
		check(
			"practice_sites_slug_check",
			sql`char_length(${table.slug}) between 3 and 63 and ${table.slug} ~ '^[a-z0-9]+(-[a-z0-9]+)*$'`,
		),
		check("practice_sites_theme_check", sql`${table.theme} in ('paper', 'lagoon', 'mist', 'ink')`),
		check("practice_sites_sections_check", sql`jsonb_typeof(${table.sections}) = 'array'`),
		check(
			"practice_sites_texts_check",
			sql`char_length(${table.welcome}) <= 2000 and char_length(${table.legalName}) <= 160 and char_length(${table.legalAddress}) <= 300`,
		),
		check("practice_sites_siret_check", sql`${table.legalSiret} ~ '^[0-9]{14}$'`),
		// A site cannot be public without the legal notice the law asks for.
		check(
			"practice_sites_published_check",
			sql`${table.publishedAt} is null or (${table.legalConfirmedAt} is not null and ${table.legalName} is not null and ${table.legalAddress} is not null)`,
		),
	],
);
