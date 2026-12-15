import { createHmac, timingSafeEqual } from "node:crypto";
import type { Database } from "@apercura/db";
import { notificationPreferences, user } from "@apercura/db/schema";
import { and, eq, sql } from "drizzle-orm";
import { DEFAULT_CHANNELS, NOTIFICATION_TOPICS, type NotificationTopic } from "./kinds";

/**
 * The link that stops the emails of one topic without signing in (RFC 8058: a mail client posts
 * it on its own, with no cookie). The token names the account and the topic, signed with a key
 * derived from BETTER_AUTH_SECRET. All it can do is turn those emails off, so it never expires:
 * a message read a year later can still be stopped.
 */
export interface UnsubscribeTarget {
	userId: string;
	topic: NotificationTopic;
}

function signature(target: UnsubscribeTarget, secret: string): string {
	const key = createHmac("sha256", secret).update("apercura:notifications-unsubscribe").digest();
	return createHmac("sha256", key).update(`${target.topic}:${target.userId}`).digest("base64url");
}

function configuredSecret(): string {
	const secret = process.env.BETTER_AUTH_SECRET;
	if (!secret) throw new Error("BETTER_AUTH_SECRET is not set: no unsubscribe link can be signed");
	return secret;
}

export function unsubscribeToken(target: UnsubscribeTarget, secret = configuredSecret()): string {
	const user = Buffer.from(target.userId, "utf8").toString("base64url");
	return `${target.topic}.${user}.${signature(target, secret)}`;
}

/** The account and topic of a token this server signed, else null. */
export function readUnsubscribeToken(
	token: string,
	secret = configuredSecret(),
): UnsubscribeTarget | null {
	const [name, user, signed, ...rest] = token.slice(0, 1_000).split(".");
	const topic = NOTIFICATION_TOPICS.find((candidate) => candidate === name);
	if (!topic || !user || !signed || rest.length > 0) return null;
	const target = { topic, userId: Buffer.from(user, "base64url").toString("utf8") };
	const expected = Buffer.from(signature(target, secret));
	const given = Buffer.from(signed);
	return given.length === expected.length && timingSafeEqual(given, expected) ? target : null;
}

/** Whether an account still gets the emails of a topic; null when the account is gone. */
export async function receivesTopicEmails(
	db: Database,
	{ userId, topic }: UnsubscribeTarget,
): Promise<boolean | null> {
	const [row] = await db
		.select({ email: notificationPreferences.email })
		.from(user)
		.leftJoin(
			notificationPreferences,
			and(eq(notificationPreferences.userId, user.id), eq(notificationPreferences.topic, topic)),
		)
		.where(eq(user.id, userId));
	return row ? (row.email ?? DEFAULT_CHANNELS[topic].email) : null;
}

/** Turns the emails of a topic off, the other channel unchanged. A no-op for a deleted account. */
export async function stopTopicEmails(db: Database, target: UnsubscribeTarget): Promise<void> {
	await db
		.insert(notificationPreferences)
		.select(
			db
				.select({
					userId: user.id,
					topic: sql<string>`${target.topic}`.as("topic"),
					email: sql<boolean>`false`.as("email"),
					push: sql<boolean>`${DEFAULT_CHANNELS[target.topic].push}::boolean`.as("push"),
					updatedAt: sql<Date>`now()`.as("updated_at"),
				})
				.from(user)
				.where(eq(user.id, target.userId)),
		)
		.onConflictDoUpdate({
			target: [notificationPreferences.userId, notificationPreferences.topic],
			set: { email: false, updatedAt: new Date() },
		});
}
