import { member } from "@apercura/db/schema";
import { eq, sql } from "drizzle-orm";
import { type Permissions, roleCan } from "~/server/auth/access";
import type { Transaction } from "~/server/db-executor";
import { notificationsEnabled, vapidKeys } from "./config";
import {
	DEFAULT_CHANNELS,
	isNotificationPath,
	NOTIFICATION_KINDS,
	type NotificationKind,
	type NotificationParams,
} from "./kinds";

/** One event to tell one or several accounts about. */
export type NotifyInput = {
	[Kind in NotificationKind]: {
		/**
		 * Accounts to tell (unknown and frozen ones are left out), or the members of
		 * `organizationId` whose role grants these permissions.
		 */
		to: readonly string[] | { membersWho: Permissions };
		/** Practice the event belongs to: someone who leaves it stops seeing the notification. */
		organizationId?: string;
		kind: Kind;
		params: NotificationParams<Kind>;
		/** Page to open, without locale prefix, inside the practitioner space. */
		path: string;
		/** Business key, e.g. `claim:{id}:approved`: a second call with it is a no-op. */
		dedupeKey: string;
		/** Emailed at once instead of waiting for the topic's hourly email. */
		urgent?: boolean;
	};
}[NotificationKind];

/**
 * Writes a notification for each account, and what must leave the app for it: an email row, and
 * a push row for each of its devices, following its preferences. Called INSIDE the caller's
 * transaction, so that the notification exists if and only if the event does; nothing is sent
 * here (`jobs:tick notifications` does). Does nothing when FEATURE_NOTIFICATIONS is off.
 *
 * One statement: the accounts and the devices are locked against deletion while the rows that
 * reference them are written, so a concurrent account deletion cannot fail the caller.
 */
export async function notify(tx: Transaction, input: NotifyInput): Promise<void> {
	if (!notificationsEnabled()) return;
	const { topic, params: schema } = NOTIFICATION_KINDS[input.kind];
	const params = schema.parse(input.params);
	if (!isNotificationPath(input.path)) {
		throw new Error(`Not a page of the practitioner space: ${input.path}`);
	}
	const userIds = await recipients(tx, input);
	if (userIds.length === 0) return;
	const defaults = DEFAULT_CHANNELS[topic];
	await tx.execute(sql`
		with target as (
			select id from directory."user"
			where id in (${sql.join(
				userIds.map((id) => sql`${id}`),
				sql`, `,
			)}) and frozen_at is null
			order by id
			for key share
		), created as (
			insert into directory.notifications
				(user_id, organization_id, topic, kind, params, path, dedupe_key, urgent)
			select id, ${input.organizationId ?? null}, ${topic}, ${input.kind},
				${JSON.stringify(params)}::jsonb, ${input.path}, ${input.dedupeKey}, ${input.urgent ?? false}
			from target
			on conflict (user_id, dedupe_key) do nothing
			returning id, user_id
		), emails as (
			insert into directory.notification_deliveries (notification_id, channel)
			select created.id, 'email'
			from created
			left join directory.notification_preferences p
				on p.user_id = created.user_id and p.topic = ${topic}
			where coalesce(p.email, ${defaults.email})
		), device as (
			select id, user_id from directory.push_subscriptions
			where ${vapidKeys() !== null} and user_id in (select id from target)
			order by id
			for key share
		)
		insert into directory.notification_deliveries (notification_id, channel, subscription_id)
		select created.id, 'push', device.id
		from created
		join device on device.user_id = created.user_id
		left join directory.notification_preferences p
			on p.user_id = created.user_id and p.topic = ${topic}
		where coalesce(p.push, ${defaults.push})
	`);
}

async function recipients(tx: Transaction, input: NotifyInput): Promise<readonly string[]> {
	if (!("membersWho" in input.to)) return input.to;
	const { membersWho } = input.to;
	if (!input.organizationId) throw new Error("Members of which practice?");
	const rows = await tx
		.select({ userId: member.userId, role: member.role })
		.from(member)
		.where(eq(member.organizationId, input.organizationId));
	return rows.filter((row) => roleCan(row.role, membersWho)).map((row) => row.userId);
}
