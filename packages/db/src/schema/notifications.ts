/**
 * Notifications of the practitioner space, in the app, by email and by Web Push, in schema
 * `directory` (app-owned: the import has no access to any of them).
 *
 * Nothing here is health data, and nothing may identify a patient: a notification says that
 * something happened and links to the page that shows it. The texts are not stored: `kind` and
 * `params` are rendered in the reader's language (apps/web/src/server/notifications).
 */
import { sql } from "drizzle-orm";
import {
	boolean,
	check,
	foreignKey,
	index,
	integer,
	jsonb,
	primaryKey,
	text,
	timestamp,
	uniqueIndex,
	uuid,
} from "drizzle-orm/pg-core";
import { organization, user } from "./auth";
import { directory } from "./schemas";

const createdAt = () => timestamp({ withTimezone: true }).notNull().defaultNow();

/** One event told to one account. Deleted 90 days later (`jobs:tick notifications`). */
export const notifications = directory.table(
	"notifications",
	{
		id: uuid().primaryKey().defaultRandom(),
		userId: text()
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		/**
		 * Practice the event belongs to, null for the account's own events. Someone who left the
		 * practice no longer sees its notifications.
		 */
		organizationId: text().references(() => organization.id, { onDelete: "cascade" }),
		/** `bookings`, `patient_messages`, `account`, `locum` or `messages`: what has channels. */
		topic: text().notNull(),
		/** Key of the kinds registry of the app, e.g. `claim_approved`. */
		kind: text().notNull(),
		/** Ids, dates, counts and public professional names only: never patient data or free text. */
		params: jsonb().$type<Record<string, string | number>>().notNull().default({}),
		/** Page it opens, without the locale prefix: always inside the practitioner space. */
		path: text().notNull(),
		/** Business key, unique per account: notifying twice is a no-op. */
		dedupeKey: text().notNull(),
		/** Emailed at once instead of waiting for the topic's hourly email. */
		urgent: boolean().notNull().default(false),
		readAt: timestamp({ withTimezone: true }),
		createdAt: createdAt(),
	},
	(table) => [
		uniqueIndex("notifications_user_dedupe_uq").on(table.userId, table.dedupeKey),
		index("notifications_user_created_idx").on(table.userId, table.createdAt, table.id),
		index("notifications_unread_idx").on(table.userId).where(sql`${table.readAt} is null`),
		index("notifications_organization_idx").on(table.organizationId),
		index("notifications_created_idx").on(table.createdAt),
		check(
			"notifications_topic_check",
			sql`${table.topic} in ('bookings', 'patient_messages', 'account', 'locum', 'messages')`,
		),
		check(
			"notifications_path_check",
			sql`${table.path} ~ '^/pro(/[A-Za-z0-9_-]+)+([?][A-Za-z0-9_=&-]+)?$'`,
		),
	],
);

/**
 * A browser that accepted Web Push. The endpoint and both keys are secrets (whoever holds them
 * can send to the device): no grant to the read-only role, never exported nor shown.
 */
export const pushSubscriptions = directory.table(
	"push_subscriptions",
	{
		id: uuid().primaryKey().defaultRandom(),
		userId: text()
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		/** Secret URL given by the browser, on a known push service (checked again when sending). */
		endpoint: text().notNull(),
		/** Public key of the browser (P-256, base64url), to encrypt for it. */
		p256dh: text().notNull(),
		/** Authentication secret of the browser (16 bytes, base64url). */
		auth: text().notNull(),
		/** Browser and system read from the user agent, e.g. `Firefox, macOS`; empty when unknown. */
		label: text().notNull(),
		createdAt: createdAt(),
		/** Last message the push service accepted, or the registration. Deleted 180 days later. */
		lastUsedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [
		uniqueIndex("push_subscriptions_endpoint_uq").on(table.endpoint),
		index("push_subscriptions_user_idx").on(table.userId),
		index("push_subscriptions_last_used_idx").on(table.lastUsedAt),
	],
);

/**
 * One message to send outside the app: one row for the email, one per device for push, so that a
 * retry never sends again to a device already served. Deleted 30 days after its terminal status.
 */
export const notificationDeliveries = directory.table(
	"notification_deliveries",
	{
		id: uuid().primaryKey().defaultRandom(),
		notificationId: uuid()
			.notNull()
			.references(() => notifications.id, { onDelete: "cascade" }),
		/** `email` or `push`. */
		channel: text().notNull(),
		/** Device of a push; null for an email, and once the device is gone. */
		subscriptionId: uuid(),
		/** `pending`, `sending`, then `sent`, `skipped` (no longer wanted) or `dead` (gave up). */
		status: text().notNull().default("pending"),
		attempts: integer().notNull().default(0),
		nextAttemptAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
		leaseToken: uuid(),
		leaseUntil: timestamp({ withTimezone: true }),
		/** Technical error of the last attempt (never an address nor an endpoint). */
		lastError: text(),
		/** When it reached `sent`, `skipped` or `dead`. */
		finishedAt: timestamp({ withTimezone: true }),
		createdAt: createdAt(),
	},
	(table) => [
		// Named here: the generated name is one character over PostgreSQL's limit.
		foreignKey({
			name: "notification_deliveries_subscription_id_fk",
			columns: [table.subscriptionId],
			foreignColumns: [pushSubscriptions.id],
		}).onDelete("set null"),
		uniqueIndex("notification_deliveries_target_uq").on(
			table.notificationId,
			table.channel,
			table.subscriptionId,
		),
		index("notification_deliveries_due_idx")
			.on(table.channel, table.nextAttemptAt)
			.where(sql`${table.status} in ('pending', 'sending')`),
		index("notification_deliveries_finished_idx").on(table.finishedAt),
		index("notification_deliveries_subscription_idx").on(table.subscriptionId),
		check("notification_deliveries_channel_check", sql`${table.channel} in ('email', 'push')`),
		check(
			"notification_deliveries_status_check",
			sql`${table.status} in ('pending', 'sending', 'sent', 'skipped', 'dead')`,
		),
	],
);

/** Channels an account chose for a topic. No row: the defaults of the app (`kinds.ts`). */
export const notificationPreferences = directory.table(
	"notification_preferences",
	{
		userId: text()
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		topic: text().notNull(),
		email: boolean().notNull(),
		push: boolean().notNull(),
		updatedAt: timestamp({ withTimezone: true })
			.notNull()
			.defaultNow()
			.$onUpdate(() => new Date()),
	},
	(table) => [
		primaryKey({ columns: [table.userId, table.topic] }),
		check(
			"notification_preferences_topic_check",
			sql`${table.topic} in ('bookings', 'patient_messages', 'account', 'locum', 'messages')`,
		),
	],
);
