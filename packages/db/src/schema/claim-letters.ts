/**
 * The letters that prove a claim (FEATURE_CLAIM_BY_POST), in schema `directory` (app-owned: the
 * import has no access to them): a code sent to the address the register holds, printed and posted
 * by an administrator (docs/claim-by-post.md).
 */
import { sql } from "drizzle-orm";
import { check, index, integer, smallint, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";
import { user } from "./auth";
import { claims } from "./claims";
import { practitioners } from "./directory";
import { directory } from "./schemas";

export const claimLetters = directory.table(
	"claim_letters",
	{
		id: text().primaryKey(),
		claimId: text()
			.notNull()
			.references(() => claims.id, { onDelete: "cascade" }),
		/** The claim's page and account, repeated for the limits and the unique index below. */
		practitionerId: integer()
			.notNull()
			.references(() => practitioners.id, { onDelete: "cascade" }),
		userId: text()
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		/**
		 * `requested`: to print and post. `sent`: posted. Then, for good: `used` (the right code was
		 * typed), `returned` (the post brought it back), `cancelled`, `expired` or `failed` (too many
		 * wrong codes).
		 */
		status: text().notNull().default("requested"),
		/** Why it was cancelled: `claimant`, `admin`, `address_changed` or `claim_closed`. */
		cancelReason: text(),
		/** The addressee and the lines of the address, as the register held them that day. */
		recipient: text().notNull(),
		addressLines: text().array().notNull(),
		/** The address without accents, case nor punctuation: compared with the register's. */
		addressKey: text().notNull(),
		/** HMAC of the code, under a key of the app, while it can be typed; then null. */
		codeHash: text(),
		/** The code under the platform key, for the print: null once the letter has left. */
		codeEnc: text(),
		/** Wrong codes typed. */
		attempts: smallint().notNull().default(0),
		requestedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
		printedAt: timestamp({ withTimezone: true }),
		sentAt: timestamp({ withTimezone: true }),
		/** 30 days after it was printed, then after it left. */
		expiresAt: timestamp({ withTimezone: true }),
		remindedAt: timestamp({ withTimezone: true }),
		closedAt: timestamp({ withTimezone: true }),
		/** Administrator who last handled it. */
		handledBy: text(),
	},
	(table) => [
		// One letter at a time per page and account.
		uniqueIndex("claim_letters_one_live_uq")
			.on(table.practitionerId, table.userId)
			.where(sql`${table.status} in ('requested', 'sent')`),
		index("claim_letters_claim_idx").on(table.claimId),
		index("claim_letters_user_idx").on(table.userId),
		index("claim_letters_live_idx")
			.on(table.requestedAt)
			.where(sql`${table.status} in ('requested', 'sent')`),
		index("claim_letters_closed_idx").on(table.closedAt),
		check(
			"claim_letters_status_check",
			sql`${table.status} in ('requested', 'sent', 'used', 'returned', 'cancelled', 'expired', 'failed')`,
		),
		check(
			"claim_letters_reason_check",
			sql`(${table.status} = 'cancelled') = (${table.cancelReason} is not null) and ${table.cancelReason} in ('claimant', 'admin', 'address_changed', 'claim_closed')`,
		),
		check(
			"claim_letters_closed_check",
			sql`(${table.status} in ('requested', 'sent')) = (${table.closedAt} is null)`,
		),
		// The code can be typed while the letter is under way, and read until it leaves.
		check(
			"claim_letters_code_check",
			sql`(${table.codeHash} is not null) = (${table.status} in ('requested', 'sent')) and (${table.codeEnc} is not null) = (${table.status} = 'requested')`,
		),
		check(
			"claim_letters_sent_check",
			sql`${table.status} <> 'sent' or (${table.sentAt} is not null and ${table.expiresAt} is not null)`,
		),
	],
);
