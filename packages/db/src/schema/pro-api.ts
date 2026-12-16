/**
 * Schema `directory`, the API for professionals' software (`FEATURE_PRO_API`,
 * `FEATURE_PRO_API_PAGE`, docs/pro-api.md): its keys and their use, the requests for access, and
 * the people who do not want to be approached by the sales person. Only the app role reaches them.
 */
import { sql } from "drizzle-orm";
import {
	check,
	date,
	index,
	integer,
	primaryKey,
	text,
	timestamp,
	uniqueIndex,
	uuid,
} from "drizzle-orm/pg-core";
import { directory } from "./schemas";

const instant = () => timestamp({ withTimezone: true });

/** A key of the API, created by an administrator for an organisation and shown once. */
export const apiKeys = directory.table(
	"api_keys",
	{
		id: uuid().primaryKey().defaultRandom(),
		organizationName: text().notNull(),
		/** The first characters of the key, to recognise it in a list: it opens nothing. */
		keyPrefix: text().notNull(),
		/** SHA-256 of the whole key, which is random: the only form stored. */
		keyHash: text().notNull(),
		/** Parts of the API it opens: `practitioners`, `establishments`, `duty`, `places`. */
		scopes: text().array().notNull(),
		quotaPerMinute: integer().notNull(),
		quotaPerDay: integer().notNull(),
		expiresAt: instant().notNull(),
		revokedAt: instant(),
		/** Administrator who created it. */
		createdBy: text(),
		createdAt: instant().notNull().defaultNow(),
	},
	(table) => [
		uniqueIndex("api_keys_hash_uq").on(table.keyHash),
		check("api_keys_name_check", sql`char_length(${table.organizationName}) between 1 and 200`),
		check(
			"api_keys_scopes_check",
			sql`cardinality(${table.scopes}) > 0 and ${table.scopes} <@ array['practitioners', 'establishments', 'duty', 'places']::text[]`,
		),
		check("api_keys_quota_check", sql`${table.quotaPerMinute} > 0 and ${table.quotaPerDay} > 0`),
	],
);

/** Requests counted against a key's daily quota, by UTC day. */
export const apiKeyUsage = directory.table(
	"api_key_usage",
	{
		keyId: uuid()
			.notNull()
			.references(() => apiKeys.id, { onDelete: "cascade" }),
		day: date().notNull(),
		requests: integer().notNull().default(0),
	},
	(table) => [primaryKey({ columns: [table.keyId, table.day] })],
);

/**
 * A request for access to the API. What was typed (organisation, role, need, volume, work e-mail)
 * is one encrypted JSON (platform key, AAD `api_requests.content_enc.<id>`). Deleted
 * `API_REQUEST_RETENTION_MONTHS` after it was sent, whatever its status.
 */
export const apiRequests = directory.table(
	"api_requests",
	{
		id: text().primaryKey(),
		/** `new`, `contacted` or `closed`. */
		status: text().notNull().default("new"),
		contentEnc: text().notNull(),
		/** Interface locale of the form, to write back in that language. */
		locale: text().notNull().default("fr"),
		/** Administrator who last changed the status. */
		handledBy: text(),
		createdAt: instant().notNull().defaultNow(),
		updatedAt: instant().notNull().defaultNow(),
	},
	(table) => [
		index("api_requests_queue_idx").on(table.status, table.createdAt),
		index("api_requests_created_idx").on(table.createdAt),
		check("api_requests_status_check", sql`${table.status} in ('new', 'contacted', 'closed')`),
	],
);

/**
 * Someone who does not want to be approached commercially: an e-mail address or a phone number,
 * as a keyed hash, or a page, by its register's number (no foreign key: the objection outlives a
 * page that leaves the register and comes back). Kept without a limit: it is what keeps the
 * objection honoured.
 */
export const contactOptouts = directory.table(
	"contact_optouts",
	{
		id: uuid().primaryKey().defaultRandom(),
		/** `email`, `phone` or `page`. */
		kind: text().notNull(),
		valueHash: text(),
		country: text(),
		idScheme: text(),
		nationalId: text(),
		/** `form` (the person) or `admin` (told to us another way). */
		source: text().notNull(),
		/** Administrator who added it. */
		createdBy: text(),
		createdAt: instant().notNull().defaultNow(),
	},
	(table) => [
		uniqueIndex("contact_optouts_value_uq").on(table.kind, table.valueHash),
		uniqueIndex("contact_optouts_page_uq").on(table.country, table.idScheme, table.nationalId),
		check("contact_optouts_kind_check", sql`${table.kind} in ('email', 'phone', 'page')`),
		check("contact_optouts_source_check", sql`${table.source} in ('form', 'admin')`),
		check(
			"contact_optouts_value_check",
			sql`case when ${table.kind} = 'page' then ${table.valueHash} is null and num_nonnulls(${table.country}, ${table.idScheme}, ${table.nationalId}) = 3 else ${table.valueHash} is not null and num_nonnulls(${table.country}, ${table.idScheme}, ${table.nationalId}) = 0 end`,
		),
	],
);
