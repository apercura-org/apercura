import "server-only";
import type { Database } from "@apercura/db";
import { sql } from "drizzle-orm";
import { at } from "~/server/booking/sql-time";
import type { Executor, Transaction } from "~/server/db-executor";
import { MESSAGING_RETENTION, retentionMonths } from "~/server/retention-config";
import { openMessage } from "./message-text";
import { MESSAGE_KINDS } from "./notices";
import { messagingSettingsOf } from "./people";
import { type SeenConversation, type SeenPerson, seenBy } from "./view";

/*
 * What happens to messages when a person leaves or loses their page, and with time. None of it
 * reads FEATURE_MESSAGING: switching the feature off never leaves personal data behind.
 */

/**
 * Forgets the alerts that name a person to the colleagues they wrote to: they left, or their page
 * went back to its rightful owner. Their texts are another matter: a conversation stops naming
 * them by itself once they no longer stand behind a page, and the other side keeps the exchange.
 */
export async function dropMessageAlerts(tx: Transaction, userId: string) {
	await tx.execute(sql`
		delete from directory.notifications n
		using messaging.conversations c
		where n.kind in (${sql.join(
			MESSAGE_KINDS.map((kind) => sql`${kind}`),
			sql`, `,
		)})
			and n.path = '/pro/messagerie/' || c.id and n.user_id <> ${userId}
			and (c.requester_user_id = ${userId} or c.recipient_user_id = ${userId})
	`);
}

/**
 * An account is deleted: its messages lose their text and their author. The other side keeps what
 * it wrote, read-only, until the retention; a conversation where it wrote nothing goes at once. The
 * account's lock first, as everything that writes here shares it: a message being sent is then
 * seen. Its keys become null, its setting and its read marks go, with the account itself.
 */
export async function leaveMessaging(tx: Transaction, userId: string) {
	await tx.execute(sql`select 1 from directory."user" where id = ${userId} for update`);
	await dropMessageAlerts(tx, userId);
	await tx.execute(sql`
		delete from messaging.conversations c
		where (c.requester_user_id = ${userId} or c.recipient_user_id = ${userId})
			and not exists (
				select 1 from messaging.messages x
				where x.conversation_id = c.id and x.author_user_id <> ${userId}
			)
	`);
	await tx.execute(sql`
		update messaging.messages
		set body_enc = null, author_user_id = null, deleted_at = coalesce(deleted_at, now())
		where author_user_id = ${userId}
	`);
}

/**
 * The `messaging` job: deletes the conversations nobody wrote in for MESSAGING_RETENTION_MONTHS,
 * with their messages. Of one that a person blocked only the row stays, without a single message:
 * the block must outlive the exchange, and ends with either account.
 */
export async function runMessagingJob(db: Database, nowMs: number) {
	const old = sql`c.last_message_at < ${at(nowMs)} - make_interval(months => ${retentionMonths(MESSAGING_RETENTION)})`;
	const deleted = await db.execute(sql`
		delete from messaging.conversations c
		where ${old} and (
			(c.requester_blocked_at is null and c.recipient_blocked_at is null)
			or c.requester_user_id is null or c.recipient_user_id is null
		)
	`);
	const emptied = await db.execute(sql`
		delete from messaging.messages x using messaging.conversations c
		where c.id = x.conversation_id and ${old}
	`);
	return { deleted: deleted.count ?? 0, messages: emptied.count ?? 0 };
}

/**
 * The account's messages for its data export (GDPR art. 15 and 20): its setting, its conversations
 * as it reads them, and what it wrote. What it received was written by other people: only counted.
 */
export async function exportMessaging(db: Executor, userId: string) {
	const conversations = await db.execute<SeenConversation & SeenPerson & { received: number }>(sql`
		select v.id, v.side, v.state, v.name, v.blocked, (
			select count(*)::int from messaging.messages x
			where x.conversation_id = v.id and x.side <> v.side
		) as received
		from ${seenBy(userId)} v order by v.last_message_at, v.id
	`);
	const messages = await db.execute<{
		id: string;
		conversation_id: string;
		body_enc: string | null;
		created_at: Date | string;
		deleted_at: Date | string | null;
	}>(sql`
		select id, conversation_id, body_enc, created_at, deleted_at from messaging.messages
		where author_user_id = ${userId} order by created_at, conversation_id, number
	`);
	return {
		...(await messagingSettingsOf(db, userId)),
		conversations: [...conversations].map((row) => ({
			id: row.id,
			with: row.name,
			openedByYou: row.side === "requester",
			state: row.state,
			blockedByYou: row.blocked,
			received: row.received,
		})),
		written: [...messages].map((row) => ({
			conversationId: row.conversation_id,
			text: row.body_enc === null ? null : openMessage(row.body_enc, row.id),
			createdAt: row.created_at,
			deletedAt: row.deleted_at,
		})),
	};
}
