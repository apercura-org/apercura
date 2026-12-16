import "server-only";
import { randomUUID } from "node:crypto";
import type { Database } from "@apercura/db";
import { messagingConversations, messagingMessages } from "@apercura/db/schema";
import { and, eq, isNull, sql } from "drizzle-orm";
import type { Executor, Transaction } from "~/server/db-executor";
import { storeReport } from "~/server/gdpr/service";
import { markPathRead } from "~/server/notifications/inbox";
import { MESSAGING_LIMITS } from "./config";
import { MessagingError } from "./errors";
import { openMessage, sealMessage } from "./message-text";
import { directPath, tell } from "./notices";
import { type PersonColumns, requireStanding, speaksFor, takesRequests } from "./people";
import {
	type DirectState,
	readUpToOf,
	type SeenConversation,
	type SeenPerson,
	type Side,
	seenBy,
} from "./view";

/*
 * The conversation of two professionals. The first message asks: its author waits for an answer
 * before writing again. Who may read or write is decided from the conversation's own two people on
 * every call; anyone else, an administrator included, gets NOT_FOUND.
 *
 * Locks: the two accounts (shared, in the order of their ids), then the conversation, then its
 * messages. An account being deleted is locked first too, so it is seen here either whole or gone.
 */

/** The two people of `userId`'s conversations, shared against the deletion of either account. */
async function holdPeople(tx: Transaction, userIds: readonly (string | null)[]) {
	await tx.execute(sql`
		select 1 from directory."user" u
		where u.id = any (array[${sql.join(
			userIds.map((id) => sql`${id}`),
			sql`, `,
		)}]::text[])
		order by u.id
		for key share
	`);
}

/** Locks a conversation of the caller's and reads it as it now is, with the caller's name. */
async function lockConversation(
	tx: Transaction,
	{ userId, conversationId }: { userId: string; conversationId: string },
) {
	const [pair] = await tx
		.select({
			requester: messagingConversations.requesterUserId,
			recipient: messagingConversations.recipientUserId,
		})
		.from(messagingConversations)
		.where(eq(messagingConversations.id, conversationId));
	if (!pair || (pair.requester !== userId && pair.recipient !== userId)) {
		throw new MessagingError("NOT_FOUND");
	}
	await holdPeople(tx, [pair.requester, pair.recipient]);
	await tx.execute(sql`
		select 1 from messaging.conversations where id = ${conversationId}::uuid for update
	`);
	const { name } = await requireStanding(tx, userId, "NOT_FOUND");
	const [row] = await tx.execute<SeenConversation>(sql`
		select v.id, v.side, v.other_id, v.state, v.last_number
		from ${seenBy(userId)} v where v.id = ${conversationId}::uuid
	`);
	if (!row) throw new MessagingError("NOT_FOUND");
	return {
		id: row.id,
		side: row.side,
		otherId: row.other_id,
		state: row.state,
		lastNumber: row.last_number,
		name,
	};
}
type LockedConversation = Awaited<ReturnType<typeof lockConversation>>;

async function answer(
	tx: Transaction,
	conversationId: string,
	status: "open" | "declined",
	nowMs: number,
) {
	await tx
		.update(messagingConversations)
		.set({ status, decidedAt: new Date(nowMs) })
		.where(eq(messagingConversations.id, conversationId));
}

/** Adds a message under the conversation's lock. Answering a request accepts it. */
async function write(
	tx: Transaction,
	conversation: LockedConversation,
	input: { userId: string; text: string; nowMs: number },
) {
	const { id, side, otherId, state, lastNumber } = conversation;
	// Nothing written yet: this is the request itself.
	const asks = state === "waiting" && lastNumber === 0;
	if (state === "waiting" && !asks) throw new MessagingError("ALREADY_ASKED");
	const answers = state === "request" || state === "declined";
	if (!otherId || !(asks || answers || state === "open")) {
		throw new MessagingError("CONVERSATION_CLOSED");
	}
	if (answers) await answer(tx, id, "open", input.nowMs);
	const messageId = randomUUID();
	const number = lastNumber + 1;
	const createdAt = new Date(input.nowMs);
	await tx.insert(messagingMessages).values({
		id: messageId,
		conversationId: id,
		number,
		side,
		authorUserId: input.userId,
		bodyEnc: sealMessage(input.text, messageId),
		createdAt,
	});
	await tx
		.update(messagingConversations)
		.set({ lastNumber: number, lastMessageAt: createdAt })
		.where(eq(messagingConversations.id, id));
	const [read] = await tx.execute<{ up_to: number }>(sql`
		select ${readUpToOf("c", otherId)} as up_to
		from messaging.conversations c where c.id = ${id}::uuid
	`);
	await tell(tx, {
		kind: asks ? "message_request" : "message_received",
		to: otherId,
		sender: conversation.name,
		conversationId: id,
		since: read?.up_to ?? 0,
	});
	return { conversationId: id, messageId, number };
}

/**
 * The person behind a public page and the conversation the caller already has with them. Someone
 * who turned first messages off is only found by those they already write to. Every other case is
 * one refusal, so that nothing tells an unclaimed page from a person who does not wish it.
 */
export async function reachable(db: Executor, input: { userId: string; slug: string }) {
	await requireStanding(db, input.userId, "NOT_ELIGIBLE");
	const [row] = await db.execute<
		PersonColumns & { user_id: string; conversation_id: string | null }
	>(sql`
		select cl.user_id, c.id as conversation_id, p.id as page_id,
			p.first_name || ' ' || p.last_name as name, p.slug, p.listing_slug, pl.name as town
		from directory.practitioners p
		join directory.claims cl on cl.practitioner_id = p.id and cl.status = 'verified'
		left join directory.places pl on pl.id = p.primary_place_id
		left join messaging.conversations c
			on (c.requester_user_id = ${input.userId} and c.recipient_user_id = cl.user_id)
			or (c.recipient_user_id = ${input.userId} and c.requester_user_id = cl.user_id)
		where p.slug = ${input.slug} and ${speaksFor(sql.raw("p"), sql.raw("cl.user_id"))}
			and cl.user_id <> ${input.userId}
			and (c.id is not null or ${takesRequests(sql.raw("cl.user_id"))})
	`);
	if (!row) throw new MessagingError("UNAVAILABLE");
	return {
		userId: row.user_id,
		conversationId: row.conversation_id,
		person: {
			name: row.name,
			slug: row.slug,
			listingSlug: row.listing_slug,
			town: row.town,
		},
	};
}

/** The conversation of two people, created when they have none. Two at once make one. */
async function conversationOf(
	tx: Transaction,
	input: { userId: string; otherId: string; status: "pending" | "open"; nowMs: number },
): Promise<string> {
	await tx
		.insert(messagingConversations)
		.values({
			requesterUserId: input.userId,
			recipientUserId: input.otherId,
			status: input.status,
			...(input.status === "open" ? { decidedAt: new Date(input.nowMs) } : {}),
			lastMessageAt: new Date(input.nowMs),
		})
		.onConflictDoNothing();
	const [row] = await tx.execute<{ id: string }>(sql`
		select id from messaging.conversations
		where least(requester_user_id, recipient_user_id) = least(${input.userId}::text, ${input.otherId}::text)
			and greatest(requester_user_id, recipient_user_id) = greatest(${input.userId}::text, ${input.otherId}::text)
			and requester_user_id is not null and recipient_user_id is not null
	`);
	if (!row) throw new Error("Conversation not inserted");
	return row.id;
}

/** Writes to a colleague by their page: a request, or the next message when they already have one. */
export async function startConversation(
	db: Database,
	input: { userId: string; slug: string; text: string; nowMs: number },
) {
	return db.transaction(async (tx) => {
		const found = await reachable(tx, input);
		await holdPeople(tx, [input.userId, found.userId]);
		// Again under the locks: the account may have gone, or its setting changed.
		const { userId: otherId } = await reachable(tx, input);
		const conversationId = await conversationOf(tx, { ...input, otherId, status: "pending" });
		const conversation = await lockConversation(tx, { userId: input.userId, conversationId });
		return write(tx, conversation, input);
	});
}

export async function sendMessage(
	db: Database,
	input: { userId: string; conversationId: string; text: string; nowMs: number },
) {
	return db.transaction(async (tx) => write(tx, await lockConversation(tx, input), input));
}

/** Accepts a request, also after having declined it: from then on both write. */
export async function acceptRequest(
	db: Database,
	input: { userId: string; conversationId: string; nowMs: number },
) {
	await db.transaction(async (tx) => {
		const { id, state, otherId, name } = await lockConversation(tx, input);
		if (state === "open") return;
		if ((state !== "request" && state !== "declined") || !otherId) {
			throw new MessagingError("CONVERSATION_CLOSED");
		}
		await answer(tx, id, "open", input.nowMs);
		await tell(tx, {
			kind: "message_request_accepted",
			to: otherId,
			sender: name,
			conversationId: id,
			since: "accepted",
		});
	});
}

/** Declines a request. Its author is told nothing and cannot ask again. */
export async function declineRequest(
	db: Database,
	input: { userId: string; conversationId: string; nowMs: number },
) {
	await db.transaction(async (tx) => {
		const { id, state } = await lockConversation(tx, input);
		if (state === "declined") return;
		if (state === "open") throw new MessagingError("ALREADY_OPEN");
		if (state !== "request") throw new MessagingError("CONVERSATION_CLOSED");
		await answer(tx, id, "declined", input.nowMs);
		await markPathRead(tx, input.userId, directPath(id));
	});
}

/** Blocks the other person, or undoes one's own block. The other side is never told whose it is. */
export async function setBlocked(
	db: Database,
	input: { userId: string; conversationId: string; blocked: boolean },
) {
	await db.transaction(async (tx) => {
		const { id, side } = await lockConversation(tx, input);
		const column = side === "requester" ? "requesterBlockedAt" : "recipientBlockedAt";
		await tx
			.update(messagingConversations)
			.set({
				[column]: input.blocked ? sql`coalesce(${messagingConversations[column]}, now())` : null,
			})
			.where(eq(messagingConversations.id, id));
		if (input.blocked) await markPathRead(tx, input.userId, directPath(id));
	});
}

/** Deletes one's own message for both sides: the row stays and says so, the text is gone. */
export async function deleteMessage(
	db: Database,
	input: { userId: string; messageId: string; nowMs: number },
) {
	await requireStanding(db, input.userId, "NOT_FOUND");
	const deleted = await db
		.update(messagingMessages)
		.set({
			bodyEnc: null,
			deletedAt: sql`coalesce(${messagingMessages.deletedAt}, ${new Date(input.nowMs).toISOString()}::timestamptz)`,
		})
		.where(
			and(
				eq(messagingMessages.id, input.messageId),
				eq(messagingMessages.authorUserId, input.userId),
			),
		)
		.returning({ id: messagingMessages.id });
	if (deleted.length === 0) throw new MessagingError("NOT_FOUND");
}

/**
 * Remembers how far the caller has read; it never goes back. Their alert is settled with it once
 * nothing of the other side's is left to read, so that no e-mail follows.
 */
export async function markConversationRead(
	db: Database,
	input: { userId: string; conversationId: string; upTo: number },
) {
	await db.transaction(async (tx) => {
		const { id, side, lastNumber } = await lockConversation(tx, input);
		const upTo = Math.min(input.upTo, lastNumber);
		await tx.execute(sql`
			insert into messaging.conversation_reads as r (conversation_id, user_id, read_up_to)
			values (${id}::uuid, ${input.userId}, ${upTo})
			on conflict (conversation_id, user_id) do update
			set read_up_to = greatest(r.read_up_to, excluded.read_up_to)
		`);
		const [unread] = await tx
			.select({ id: messagingMessages.id })
			.from(messagingMessages)
			.where(
				and(
					eq(messagingMessages.conversationId, id),
					sql`${messagingMessages.side} <> ${side}`,
					sql`${messagingMessages.number} > ${upTo}`,
					isNull(messagingMessages.deletedAt),
				),
			)
			.limit(1);
		if (!unread) await markPathRead(tx, input.userId, directPath(id));
	});
}

/** A conversation and a page of its messages, latest first. */
export async function directConversation(
	db: Database,
	input: { userId: string; conversationId: string; cursor: number | null },
) {
	const { name: ownName, timeZone } = await requireStanding(db, input.userId, "NOT_FOUND");
	const [row] = await db.execute<SeenConversation & SeenPerson & { read_up_to: number }>(sql`
		select v.*, ${readUpToOf("v", input.userId)} as read_up_to
		from ${seenBy(input.userId)} v where v.id = ${input.conversationId}::uuid
	`);
	if (!row) throw new MessagingError("NOT_FOUND");
	const rows = await db.execute<{
		id: string;
		number: number;
		side: Side;
		body_enc: string | null;
		created_at: Date | string;
	}>(sql`
		select x.id, x.number, x.side, x.body_enc, x.created_at from messaging.messages x
		where x.conversation_id = ${row.id}::uuid
			${input.cursor ? sql`and x.number < ${input.cursor}` : sql``}
		order by x.number desc
		limit ${MESSAGING_LIMITS.messagePageSize + 1}
	`);
	const page = [...rows].slice(0, MESSAGING_LIMITS.messagePageSize);
	return {
		id: row.id,
		state: row.state as DirectState,
		/** The other person as their public page prints them, null once they no longer take part. */
		other:
			row.name && row.slug && row.listing_slug
				? { name: row.name, slug: row.slug, listingSlug: row.listing_slug, town: row.town }
				: null,
		timeZone,
		readUpTo: row.read_up_to,
		messages: page.map((message) => ({
			id: message.id,
			number: message.number,
			mine: message.side === row.side,
			author: message.side === row.side ? ownName : row.name,
			/** Null once deleted. */
			text: message.body_enc === null ? null : openMessage(message.body_enc, message.id),
			at: new Date(message.created_at),
		})),
		nextCursor: rows.length > page.length ? (page.at(-1)?.number ?? null) : null,
	};
}

/**
 * Tells the administrators about a conversation, in their queue of reports: the other person's
 * page, what the caller wrote and how to answer them. The messages are not sent, and no page shows
 * them to an administrator: the form says to quote what matters.
 */
export async function reportConversation(
	db: Database,
	input: { userId: string; conversationId: string; text: string; contact: string },
) {
	await requireStanding(db, input.userId, "NOT_FOUND");
	const [row] = await db.execute<{ page_id: number | null }>(sql`
		select v.page_id from ${seenBy(input.userId)} v where v.id = ${input.conversationId}::uuid
	`);
	if (!row) throw new MessagingError("NOT_FOUND");
	await storeReport(db, {
		practitionerId: row.page_id,
		kind: "conversation",
		message: input.text,
		contact: input.contact,
	});
}

/**
 * The conversation of two people who already agreed to a contact elsewhere, without a request. A
 * block stays, and so does a refusal given after that agreement, unless its author comes back.
 */
export async function openDirectly(
	tx: Transaction,
	input: { userId: string; otherId: string; agreedAt: Date; nowMs: number },
) {
	await holdPeople(tx, [input.userId, input.otherId]);
	const conversationId = await conversationOf(tx, { ...input, status: "open" });
	await tx.execute(sql`
		update messaging.conversations
		set status = 'open', decided_at = ${new Date(input.nowMs).toISOString()}::timestamptz
		where id = ${conversationId}::uuid and (
			status = 'pending' or (status = 'declined' and (
				recipient_user_id = ${input.userId}
				or decided_at < ${input.agreedAt.toISOString()}::timestamptz
			))
		)
	`);
	return { conversationId };
}
