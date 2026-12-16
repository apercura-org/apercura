/**
 * The pages a territory pays for (`FEATURE_TERRITORIES`, docs/territories.md), in schema
 * `directory` (app-owned: the import has no access to them): a set of the directory's places, the
 * text of a public body and its contact. Nothing of a practitioner, of a patient or of a
 * replacement is here: the page reads those where they are, each time.
 *
 * A territory never changes a listing: no query of a listing, a search or a page of a practitioner
 * reads these tables.
 */
import { sql } from "drizzle-orm";
import { check, index, integer, primaryKey, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { organization } from "./auth";
import { places } from "./directory";
import { directory } from "./schemas";

/** What the public body writes: the same columns online and in the draft beside. */
const content = () => ({
	/** Plain text with the few formats of `@apercura/core/territories`, 4000 characters at most. */
	introduction: text(),
	/** Object key of the logo (`photos/{random}.webp`), re-encoded by the server. */
	logoKey: text(),
	/** The body's official site, an http(s) address. */
	website: text(),
	/** A department or a role ("Service attractivité"), as the form asks, not a person. */
	contactName: text(),
	contactEmail: text(),
	/** E.164. */
	contactPhone: text(),
});

/** One page: a department, an intercommunal body or a CPTS. */
export const territories = directory.table(
	"territories",
	{
		id: uuid().primaryKey().defaultRandom(),
		/** The address, `/remplacement/territoires/{slug}`: kept once the page was published. */
		slug: text().notNull().unique("territories_slug_uq"),
		/** As printed, with no article ("Finistère", "CPTS du Pays d’Exemple"). */
		name: text().notNull(),
		/**
		 * The organization whose members write the page. It owns no page of the directory, and its
		 * members have the role `territory`, which opens nothing of a practice.
		 */
		organizationId: text().references(() => organization.id, { onDelete: "set null" }),
		/** `draft`: nobody else sees it. `published`: online. `suspended`: taken down, 404. */
		status: text().notNull().default("draft"),
		...content(),
		/** First publication. */
		publishedAt: timestamp({ withTimezone: true }),
		createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [
		index("territories_organization_idx").on(table.organizationId),
		check("territories_status_check", sql`${table.status} in ('draft', 'published', 'suspended')`),
		check(
			"territories_slug_check",
			sql`char_length(${table.slug}) between 3 and 60 and ${table.slug} ~ '^[a-z0-9]+(-[a-z0-9]+)*$'`,
		),
		check(
			"territories_texts_check",
			sql`char_length(${table.name}) between 1 and 100 and char_length(${table.introduction}) <= 4000`,
		),
		check(
			"territories_published_check",
			sql`${table.status} = 'draft' or ${table.publishedAt} is not null`,
		),
	],
);

/**
 * The places an administrator chose: departments, communes or arrondissements. What is inside them
 * (a department's communes, a city's arrondissements) is read when the page is, never copied here.
 */
export const territoryPlaces = directory.table(
	"territory_places",
	{
		territoryId: uuid()
			.notNull()
			.references(() => territories.id, { onDelete: "cascade" }),
		placeId: integer()
			.notNull()
			.references(() => places.id, { onDelete: "cascade" }),
	},
	(table) => [
		primaryKey({ name: "territory_places_pk", columns: [table.territoryId, table.placeId] }),
		// The cascade from `places`.
		index("territory_places_place_idx").on(table.placeId),
	],
);

/**
 * What the territory's members write, before an administrator read it. An approval copies it to the
 * page, at the revision the administrator had on screen: a text changed meanwhile is read again.
 */
export const territoryDrafts = directory.table(
	"territory_drafts",
	{
		territoryId: uuid()
			.primaryKey()
			.references(() => territories.id, { onDelete: "cascade" }),
		revision: integer().notNull().default(1),
		/** `submitted` waits for an administrator; any change makes it a `draft` again. */
		status: text().notNull().default("draft"),
		...content(),
		/** Why an administrator sent it back. */
		reason: text(),
		submittedAt: timestamp({ withTimezone: true }),
		updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [
		check(
			"territory_drafts_status_check",
			sql`${table.status} in ('draft', 'submitted', 'approved', 'refused')`,
		),
		check("territory_drafts_text_check", sql`char_length(${table.introduction}) <= 4000`),
		check(
			"territory_drafts_reason_check",
			sql`(${table.status} = 'refused') = (${table.reason} is not null)`,
		),
		check(
			"territory_drafts_submitted_check",
			sql`${table.status} <> 'submitted' or ${table.submittedAt} is not null`,
		),
	],
);
