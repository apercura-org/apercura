import type { Database } from "@apercura/db";
import { sql } from "drizzle-orm";
import type { MailTransport } from "~/server/booking/outbox-worker";
import { at } from "~/server/booking/sql-time";
import { notificationsEnabled, vapidKeys } from "./config";
import { type DeliveryResult, deliverEmails } from "./email";
import { deliverPushes } from "./push";
import { type PushSender, webPushSender } from "./push-sender";

const DAY_MS = 86_400_000;
/** How long a notification stays in the list, read or not. */
export const NOTIFICATION_RETENTION_MS = 90 * DAY_MS;
/** Finished deliveries are kept this long (delivery questions), then deleted. */
export const DELIVERY_RETENTION_MS = 30 * DAY_MS;
/** A browser no message reached for this long is forgotten. */
export const DEVICE_RETENTION_MS = 180 * DAY_MS;

export interface NotificationsJobOptions {
	now: () => number;
	/** SMTP by default. */
	transport?: MailTransport;
	/** The push services by default, when the VAPID keys are set; null sends nothing. */
	sendPush?: PushSender | null;
}

/** Deletes what is past its retention (the deliveries of a deleted notification go with it). */
export async function purgeNotifications(db: Database, nowMs: number) {
	const notifications = await db.execute(sql`
		delete from directory.notifications
		where created_at <= ${at(nowMs - NOTIFICATION_RETENTION_MS)}
	`);
	const deliveries = await db.execute(sql`
		delete from directory.notification_deliveries
		where finished_at <= ${at(nowMs - DELIVERY_RETENTION_MS)}
	`);
	const devices = await db.execute(sql`
		delete from directory.push_subscriptions
		where last_used_at <= ${at(nowMs - DEVICE_RETENTION_MS)}
	`);
	return {
		notifications: notifications.count ?? 0,
		deliveries: deliveries.count ?? 0,
		devices: devices.count ?? 0,
	};
}

/**
 * One `jobs:tick notifications`: the emails and the push messages due, then the retention. The
 * retention runs with FEATURE_NOTIFICATIONS off too: what was stored while it was on still has
 * to go.
 */
export async function runNotifications(db: Database, options: NotificationsJobOptions) {
	let emails: DeliveryResult | null = null;
	let pushes: DeliveryResult | null = null;
	if (notificationsEnabled()) {
		emails = await deliverEmails(db, options);
		const vapid = vapidKeys();
		const send =
			options.sendPush === undefined ? (vapid ? webPushSender(vapid) : null) : options.sendPush;
		if (send) pushes = await deliverPushes(db, { now: options.now, send });
	}
	return { emails, pushes, purged: await purgeNotifications(db, options.now()) };
}
