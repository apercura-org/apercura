import "server-only";
import type { Database } from "@apercura/db";
import { type SQL, sql } from "drizzle-orm";
import type { Executor, Transaction } from "~/server/db-executor";
import { openMessage } from "./message-text";
import { conversationPath } from "./notices";

/*
 * What happens to messages when a side or an author leaves, and with time. Like the rest of
 * `lifecycle.ts`, none of it reads FEATURE_LOCUM.
 */

/**
 * A side leaves: its messages lose their text and their author, and the conversation its name.
 * The other side keeps the exchange, read-only, until its retention; with nobody left, it goes.
 * The alerts that named the side that left go too.
 */
async function leave(tx: Transaction, side: "practice" | "locum", mine: SQL) {
	const left = await tx.execute<{ id: string; alone: boolean }>(sql`
		select c.id, (c.organization_id is null or c.profile_id is null) as alone
		from locum.conversations c where ${mine} order by c.id for update
	`);
	if (left.length === 0) return;
	const ids = (rows: readonly { id: string }[]) =>
		sql`array[${sql.join(
			rows.map(({ id }) => sql`${id}`),
			sql`, `,
		)}]::uuid[]`;
	await tx.execute(sql`
		update locum.messages
		set body_enc = null, author_user_id = null, deleted_at = coalesce(deleted_at, now())
		where conversation_id = any (${ids(left)}) and side = ${side}
	`);
	await tx.execute(sql`
		delete from directory.notifications where kind = 'locum_message' and path in (${sql.join(
			[...left].map(({ id }) => sql`${conversationPath(id)}`),
			sql`, `,
		)})
	`);
	const alone = left.filter((row) => row.alone);
	if (alone.length > 0) {
		await tx.execute(sql`delete from locum.conversations where id = any (${ids(alone)})`);
	}
	await tx.execute(sql`
		update locum.conversations
		set ${sql.raw(side === "practice" ? "organization_id" : "profile_id")} = null
		where id = any (${ids(left)})
	`);
}

/** A practice closes: to be called before the organization goes, under its missions' locks. */
export const leaveAsPractice = (tx: Transaction, organizationId: string) =>
	leave(tx, "practice", sql`c.organization_id = ${organizationId}`);

/** A locum leaves or loses their page: to be called under the profile's lock, before it goes. */
export const leaveAsLocum = (tx: Transaction, profileId: string) =>
	leave(tx, "locum", sql`c.profile_id = ${profileId}::uuid`);

/**
 * An account is deleted: what it wrote for a practice that goes on loses its text and its author.
 * The account's lock first: a message being sent holds a share of it, and is then seen here.
 */
export async function eraseAuthor(tx: Transaction, userId: string) {
	await tx.execute(sql`select 1 from directory."user" where id = ${userId} for update`);
	await tx.execute(sql`
		update locum.messages
		set body_enc = null, author_user_id = null, deleted_at = coalesce(deleted_at, now())
		where author_user_id = ${userId}
	`);
}

/** Deletes the conversations nobody wrote in since `before`, with their messages. */
export async function purgeConversations(db: Database, before: SQL): Promise<number> {
	const purged = await db.execute(
		sql`delete from locum.conversations where last_message_at < ${before}`,
	);
	return purged.count ?? 0;
}

/**
 * What the account wrote, on either side, with its text, for its data export. What it received
 * was written by other people: it is only counted.
 */
export async function exportMessages(db: Executor, userId: string) {
	const rows = await db.execute<{
		id: string;
		conversation_id: string;
		side: string;
		body_enc: string | null;
		created_at: Date | string;
		deleted_at: Date | string | null;
	}>(sql`
		select id, conversation_id, side, body_enc, created_at, deleted_at from locum.messages
		where author_user_id = ${userId} order by created_at, id
	`);
	const [received] = await db.execute<{ count: number }>(sql`
		select count(*)::int as count from locum.messages x
		join locum.conversations c on c.id = x.conversation_id
		join locum.profiles f on f.id = c.profile_id
		where f.user_id = ${userId} and x.side = 'practice'
	`);
	return {
		written: [...rows].map((row) => ({
			conversationId: row.conversation_id,
			as: row.side,
			text: row.body_enc === null ? null : openMessage(row.body_enc, row.id),
			createdAt: row.created_at,
			deletedAt: row.deleted_at,
		})),
		receivedAsLocum: received?.count ?? 0,
	};
}
