/**
 * Schema `billing` (`FEATURE_BILLING`, docs/billing.md): which practice pays for which service, and
 * what it used. Stripe keeps the cards, the addresses and the invoices: none of them is here, only
 * Stripe's identifiers. Only the app role reaches these tables, and none holds patient data: a
 * usage is a kind, a number and a time.
 */
import { sql } from "drizzle-orm";
import {
	check,
	index,
	integer,
	jsonb,
	text,
	timestamp,
	uniqueIndex,
	uuid,
} from "drizzle-orm/pg-core";
import { organization } from "./auth";
import { billing } from "./schemas";

const createdAt = () => timestamp({ withTimezone: true }).notNull().defaultNow();
const updatedAt = () =>
	timestamp({ withTimezone: true })
		.notNull()
		.defaultNow()
		.$onUpdate(() => new Date());

/**
 * A practice as a customer. It outlives its organization for as long as Stripe must be told to
 * stop: the job cancels what is left of it, then deletes the row.
 */
export const billingCustomers = billing.table(
	"customers",
	{
		id: uuid().primaryKey().defaultRandom(),
		/** Null once the practice closed or changed hands: nobody reads this customer any more. */
		organizationId: text().references(() => organization.id, { onDelete: "set null" }),
		/** `cus_…`. Null until the first checkout: a cap may be set before. */
		stripeCustomerId: text(),
		/** What the practice accepts to spend on usage over a billing period; null: no cap. */
		spendingCapCents: integer(),
		/** Start of the period whose cap was reached, so that it is said once; null: not reached. */
		capReachedFor: timestamp({ withTimezone: true }),
		/** When the email about that cap left. */
		capToldAt: timestamp({ withTimezone: true }),
		/** The practice closed or changed hands: its subscriptions must end. */
		closedAt: timestamp({ withTimezone: true }),
		/** Attempts to end them, and when the next one is due. */
		attempts: integer().notNull().default(0),
		nextAttemptAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
		createdAt: createdAt(),
		updatedAt: updatedAt(),
	},
	(table) => [
		uniqueIndex("customers_organization_uq").on(table.organizationId),
		uniqueIndex("customers_stripe_uq").on(table.stripeCustomerId),
		index("customers_closed_idx")
			.on(table.nextAttemptAt)
			.where(sql`${table.closedAt} is not null or ${table.organizationId} is null`),
		index("customers_cap_untold_idx")
			.on(table.capReachedFor)
			.where(sql`${table.capReachedFor} is not null and ${table.capToldAt} is null`),
		check("customers_cap_check", sql`${table.spendingCapCents} between 0 and 1000000`),
		check("customers_stripe_check", sql`${table.stripeCustomerId} ~ '^cus_[A-Za-z0-9_]+$'`),
	],
);

/** A subscription as Stripe last described it. Never edited here: each sync writes it again. */
export const billingSubscriptions = billing.table(
	"subscriptions",
	{
		/** `sub_…`. */
		id: text().primaryKey(),
		customerId: uuid()
			.notNull()
			.references(() => billingCustomers.id, { onDelete: "cascade" }),
		/** Key of the plan in BILLING_PLANS; null when none has its prices. */
		planKey: text(),
		/** Stripe's own status. */
		status: text().notNull(),
		/** What each kind of usage costs (`UsageRates`), read from the subscription's prices. */
		rates: jsonb().$type<Record<string, unknown>>().notNull().default({}),
		currentPeriodStart: timestamp({ withTimezone: true }).notNull(),
		currentPeriodEnd: timestamp({ withTimezone: true }).notNull(),
		/** When it stops, once the practice asked for it in the portal. */
		cancelAt: timestamp({ withTimezone: true }),
		startedAt: timestamp({ withTimezone: true }).notNull(),
		/** When the read this row comes from was started: an older read never replaces it. */
		syncedAt: timestamp({ withTimezone: true }).notNull(),
	},
	(table) => [
		index("subscriptions_customer_idx").on(table.customerId),
		index("subscriptions_period_idx").on(table.currentPeriodEnd),
		check("subscriptions_id_check", sql`${table.id} ~ '^sub_[A-Za-z0-9_]+$'`),
		check(
			"subscriptions_status_check",
			sql`${table.status} in ('incomplete', 'incomplete_expired', 'trialing', 'active', 'past_due', 'canceled', 'unpaid', 'paused')`,
		),
		check(
			"subscriptions_period_check",
			sql`${table.currentPeriodStart} <= ${table.currentPeriodEnd}`,
		),
	],
);

/** Events Stripe sent, so that each is handled once. Only its id, its type and whose it is. */
export const billingEvents = billing.table(
	"events",
	{
		/** `evt_…`. */
		id: text().primaryKey(),
		type: text().notNull(),
		stripeCustomerId: text().notNull(),
		receivedAt: createdAt(),
		processedAt: timestamp({ withTimezone: true }),
		attempts: integer().notNull().default(0),
		/** Also the lease of whoever is handling it. */
		nextAttemptAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [
		index("events_due_idx").on(table.nextAttemptAt).where(sql`${table.processedAt} is null`),
		index("events_received_idx").on(table.receivedAt),
	],
);

/** What a practice used, one row per minute or message, and whether Stripe knows. */
export const billingUsage = billing.table(
	"usage",
	{
		/** Also the identifier Stripe deduplicates on. */
		id: uuid().primaryKey().defaultRandom(),
		/** The practice, through its customer: the two are one to one while the practice is open. */
		customerId: uuid()
			.notNull()
			.references(() => billingCustomers.id, { onDelete: "cascade" }),
		kind: text().notNull(),
		quantity: integer().notNull(),
		/** The caller's key for what was used: a second record with it counts nothing. */
		idempotencyKey: text().notNull(),
		occurredAt: timestamp({ withTimezone: true }).notNull(),
		reportedAt: timestamp({ withTimezone: true }),
		attempts: integer().notNull().default(0),
		nextAttemptAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
		/**
		 * First request whose answer is unknown: Stripe may have counted it. It remembers an
		 * identifier for a day, so nothing is sent again after that.
		 */
		unsureSince: timestamp({ withTimezone: true }),
		/** Given up, never billed: too old for Stripe, or unsure for a day. */
		abandonedAt: timestamp({ withTimezone: true }),
	},
	(table) => [
		uniqueIndex("usage_key_uq").on(table.customerId, table.idempotencyKey),
		index("usage_period_idx").on(table.customerId, table.occurredAt),
		index("usage_occurred_idx").on(table.occurredAt),
		index("usage_due_idx")
			.on(table.nextAttemptAt)
			.where(sql`${table.reportedAt} is null and ${table.abandonedAt} is null`),
		check("usage_kind_check", sql`${table.kind} in ('voice_minute', 'sms')`),
		check("usage_quantity_check", sql`${table.quantity} between 1 and 100000`),
		check("usage_key_check", sql`char_length(${table.idempotencyKey}) between 1 and 200`),
	],
);
