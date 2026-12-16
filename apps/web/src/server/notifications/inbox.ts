import type { Database } from "@apercura/db";
import { notificationPreferences, notifications } from "@apercura/db/schema";
import { and, eq, isNull, sql } from "drizzle-orm";
import type { Locale } from "~/i18n/locales";
import type { Executor } from "~/server/db-executor";
import { type Channels, DEFAULT_CHANNELS, type NotificationTopic, offeredTopics } from "./kinds";
import { notificationText } from "./text";

const PAGE_SIZE = 30;

/** An account's notifications, without those of a practice it is no longer a member of. */
function visibleTo(userId: string) {
	return and(
		eq(notifications.userId, userId),
		sql`(${notifications.organizationId} is null or exists (
			select 1 from directory.member m
			where m.organization_id = ${notifications.organizationId} and m.user_id = ${userId}
		))`,
	);
}

export async function unreadCount(db: Database, userId: string): Promise<number> {
	return db.$count(notifications, and(visibleTo(userId), isNull(notifications.readAt)));
}

/** A page of an account's notifications, newest first, written in `locale`. */
export async function listNotifications(
	db: Database,
	userId: string,
	options: { locale: Locale; cursor?: string },
) {
	const rows = await db
		.select({
			id: notifications.id,
			kind: notifications.kind,
			params: notifications.params,
			path: notifications.path,
			readAt: notifications.readAt,
			createdAt: notifications.createdAt,
		})
		.from(notifications)
		.where(
			and(
				visibleTo(userId),
				// The row itself is the cursor: its timestamp is finer than a JavaScript date.
				options.cursor
					? sql`(${notifications.createdAt}, ${notifications.id}) < (
							select c.created_at, c.id from directory.notifications c
							where c.id = ${options.cursor} and c.user_id = ${userId}
						)`
					: undefined,
			),
		)
		.orderBy(sql`${notifications.createdAt} desc, ${notifications.id} desc`)
		.limit(PAGE_SIZE + 1);
	const items = rows.slice(0, PAGE_SIZE).map(({ kind, params, ...row }) => ({
		...row,
		...notificationText(options.locale, kind, params),
	}));
	return { items, next: rows.length > PAGE_SIZE ? (items.at(-1)?.id ?? null) : null };
}

/** Marks one notification read, or all of them. Another account's id changes nothing. */
export async function markRead(db: Database, userId: string, id?: string): Promise<void> {
	await db
		.update(notifications)
		.set({ readAt: new Date() })
		.where(
			and(
				eq(notifications.userId, userId),
				isNull(notifications.readAt),
				id ? eq(notifications.id, id) : undefined,
			),
		);
}

/** Marks read what led to a page whose content the account has now seen. */
export async function markPathRead(db: Executor, userId: string, path: string): Promise<void> {
	await db
		.update(notifications)
		.set({ readAt: new Date() })
		.where(
			and(
				eq(notifications.userId, userId),
				isNull(notifications.readAt),
				eq(notifications.path, path),
			),
		);
}

/**
 * The same for everyone in a practice, when what the page shows is read once for all of them: the
 * first to open it settles the alert of the others.
 */
export async function markPathReadInPractice(
	db: Executor,
	organizationId: string,
	path: string,
): Promise<void> {
	await db
		.update(notifications)
		.set({ readAt: new Date() })
		.where(
			and(
				eq(notifications.organizationId, organizationId),
				isNull(notifications.readAt),
				eq(notifications.path, path),
			),
		);
}

/** Channels of each topic in use, the defaults where the account chose nothing. */
export async function listPreferences(
	db: Database,
	userId: string,
): Promise<({ topic: NotificationTopic } & Channels)[]> {
	const rows = await db
		.select()
		.from(notificationPreferences)
		.where(eq(notificationPreferences.userId, userId));
	return offeredTopics().map((topic) => {
		const { email, push } = rows.find((row) => row.topic === topic) ?? DEFAULT_CHANNELS[topic];
		return { topic, email, push };
	});
}

export async function setPreference(
	db: Database,
	userId: string,
	{ topic, ...channels }: { topic: NotificationTopic } & Channels,
): Promise<void> {
	await db
		.insert(notificationPreferences)
		.values({ userId, topic, ...channels })
		.onConflictDoUpdate({
			target: [notificationPreferences.userId, notificationPreferences.topic],
			set: channels,
		});
}
