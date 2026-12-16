import "server-only";
import { randomUUID } from "node:crypto";
import type { Database } from "@apercura/db";
import { locumConversations, locumMessages, member } from "@apercura/db/schema";
import { and, eq, isNull, type SQL, sql } from "drizzle-orm";
import { roleCan } from "~/server/auth/access";
import type { Executor, Transaction } from "~/server/db-executor";
import { storeReport } from "~/server/gdpr/service";
import { markPathRead } from "~/server/notifications/inbox";
import { notify } from "~/server/notifications/notify";
import { LOCUM_LIMITS } from "./config";
import { locumPerson } from "./eligibility";
import { LocumError } from "./errors";
import { openMessage, sealMessage } from "./message-text";
import { conversationPath } from "./notices";
import { ownProfileId } from "./profile";

/*
 * Messages between a practice and a locum. A conversation is never asked for by naming someone:
 * it is opened from an application, a proposal or a replacement they share, and who may read it
 * is decided from its own two sides on every call. Anyone else gets NOT_FOUND.
 *
 * Locks: the conversation comes after the mission, the profile and the engagement, then its
 * messages, then the accounts to tell. Nobody who holds an application or a proposal asks for a
 * conversation. Writing and closing both take the conversation's row, so nothing is added once a
 * side has closed it.
 */

type Side = "practice" | "locum";

/** `left`: the other side is gone, or the caller's practice is; nobody writes any more. */
export type ConversationState = "open" | "closed" | "left";

/** What the two sides share, and what a conversation may be opened from. */
export const CONVERSATION_LINKS = ["application", "proposal", "engagement"] as const;
export type ConversationLink = (typeof CONVERSATION_LINKS)[number];

interface Pair {
	organizationId: string | null;
	profileId: string | null;
}

/** Reads of a conversation aliased `c`: its state, then each side by name. */
const state = sql`case
	when c.organization_id is null or c.profile_id is null then 'left'
	when c.closed_at is null
		or exists (
			select 1 from locum.applications a join locum.missions m on m.id = a.mission_id
			where a.profile_id = c.profile_id and m.organization_id = c.organization_id
				and a.created_at > c.closed_at
		)
		or exists (
			select 1 from locum.engagements e
			where e.profile_id = c.profile_id and e.organization_id = c.organization_id
				and e.created_at > c.closed_at
		) then 'open'
	else 'closed' end`;
const practiceName = sql`(
	select coalesce((
		select p.first_name || ' ' || p.last_name from directory.practitioners p
		where p.owner_org_id = o.id order by p.id limit 1
	), o.name) from directory.organization o where o.id = c.organization_id
)`;
const locumName = sql`(
	select lp.first_name || ' ' || lp.last_name from locum.profiles f
	cross join ${locumPerson} where f.id = c.profile_id
)`;
/** The practice's clock, from its missions: the dates of the messages are printed at it. */
const timeZone = sql`coalesce((
	select m.time_zone from locum.missions m where m.organization_id = c.organization_id
	order by m.created_at desc limit 1
), 'Europe/Paris')`;

/** The side the account is on, or null: the locum, or a member who may write for the practice. */
async function sideOf(db: Executor, userId: string, pair: Pair): Promise<Side | null> {
	const [row] = await db.execute<{ locum: boolean; role: string | null }>(sql`
		select exists (
				select 1 from locum.profiles f
				where f.id = ${pair.profileId}::uuid and f.user_id = ${userId}
			) as locum,
			(
				select mb.role from directory.member mb
				where mb.organization_id = ${pair.organizationId} and mb.user_id = ${userId} limit 1
			) as role
	`);
	if (row?.locum) return "locum";
	return row?.role && roleCan(row.role, { locum: ["write"] }) ? "practice" : null;
}

async function requireSide(db: Executor, userId: string, pair: Pair): Promise<Side> {
	const side = await sideOf(db, userId, pair);
	if (!side) throw new LocumError("NOT_FOUND");
	return side;
}

/** The two sides of what is named, whatever its status: they have met. */
async function linkedPair(db: Executor, link: ConversationLink, id: string): Promise<Pair> {
	const from = {
		application: sql`select m.organization_id, x.profile_id from locum.applications x
			join locum.missions m on m.id = x.mission_id`,
		proposal: sql`select m.organization_id, x.profile_id from locum.proposals x
			join locum.missions m on m.id = x.mission_id`,
		engagement: sql`select x.organization_id, x.profile_id from locum.engagements x`,
	}[link];
	const [row] = await db.execute<{ organization_id: string | null; profile_id: string | null }>(
		sql`${from} where x.id = ${id}::uuid`,
	);
	return { organizationId: row?.organization_id ?? null, profileId: row?.profile_id ?? null };
}

/** The conversation of the two sides of a link, created the first time someone wants to write. */
export async function openConversation(
	db: Database,
	input: { userId: string; link: ConversationLink; id: string },
) {
	return db.transaction(async (tx) => {
		const pair = await linkedPair(tx, input.link, input.id);
		const { organizationId, profileId } = pair;
		if (!organizationId || !profileId) throw new LocumError("NOT_FOUND");
		await requireSide(tx, input.userId, pair);
		const existing = () =>
			tx
				.select({ id: locumConversations.id })
				.from(locumConversations)
				.where(
					and(
						eq(locumConversations.organizationId, organizationId),
						eq(locumConversations.profileId, profileId),
					),
				);
		const [found] = await existing();
		if (found) return found;
		// A person leaving holds their profile's lock: wait for them, then find nobody. A practice
		// being closed has no member left, and its row goes within the day.
		const [present] = await tx.execute(sql`
			select 1 from locum.profiles f
			where f.id = ${profileId}::uuid and not exists (
				select 1 from care.organization_closures x where x.organization_id = ${organizationId}
			)
			for key share of f
		`);
		if (!present) throw new LocumError("NOT_FOUND");
		await tx.insert(locumConversations).values({ organizationId, profileId }).onConflictDoNothing();
		const [created] = await existing();
		if (!created) throw new Error("Conversation not inserted");
		return created;
	});
}

/** Locks a conversation of the caller's for writing, and reads its state as it now is. */
async function lockConversation(
	tx: Transaction,
	{ userId, conversationId }: { userId: string; conversationId: string },
) {
	const [row] = await tx
		.select()
		.from(locumConversations)
		.where(eq(locumConversations.id, conversationId))
		.for("update");
	if (!row) throw new LocumError("NOT_FOUND");
	const side = await requireSide(tx, userId, row);
	const [now] = await tx.execute<{ state: ConversationState; sender: string | null }>(sql`
		select ${state} as state, ${side === "practice" ? practiceName : locumName} as sender
		from locum.conversations c where c.id = ${conversationId}::uuid
	`);
	return { ...row, side, state: now?.state ?? "left", sender: now?.sender ?? null };
}
type LockedConversation = Awaited<ReturnType<typeof lockConversation>>;

/** Adds a message, and tells the other side unless it already has one it has not read. */
export async function sendMessage(
	db: Database,
	input: { userId: string; conversationId: string; text: string; nowMs: number },
) {
	return db.transaction(async (tx) => {
		const conversation = await lockConversation(tx, input);
		if (conversation.state !== "open") throw new LocumError("CONVERSATION_CLOSED");
		const id = randomUUID();
		const number = conversation.lastNumber + 1;
		const createdAt = new Date(input.nowMs);
		await tx.insert(locumMessages).values({
			id,
			conversationId: conversation.id,
			number,
			side: conversation.side,
			authorUserId: input.userId,
			bodyEnc: sealMessage(input.text, id),
			createdAt,
		});
		await tx
			.update(locumConversations)
			.set({ lastNumber: number, lastMessageAt: createdAt })
			.where(eq(locumConversations.id, conversation.id));
		await tellOtherSide(tx, conversation);
		return { id, number };
	});
}

/**
 * One alert per person until they have read the conversation: its key is how far they had read,
 * which does not move until they do. It holds the name a public page prints, never the text.
 */
async function tellOtherSide(tx: Transaction, conversation: LockedConversation) {
	const { id, side, organizationId, profileId, sender } = conversation;
	if (!sender) return;
	const read = sql`coalesce((
		select r.read_up_to from locum.conversation_reads r
		where r.conversation_id = ${id}::uuid and r.user_id = x.user_id
	), 0)`;
	const people =
		side === "practice"
			? await tx.execute<{ user_id: string; read: number }>(sql`
					select x.user_id, ${read} as read from locum.profiles x where x.id = ${profileId}::uuid
				`)
			: (
					await tx.execute<{ user_id: string; read: number; role: string }>(sql`
						select x.user_id, x.role, ${read} as read from directory.member x
						where x.organization_id = ${organizationId}
					`)
				).filter(({ role }) => roleCan(role, { locum: ["write"] }));
	const marks = new Map<number, string[]>();
	for (const { user_id: userId, read: mark } of people) {
		marks.set(mark, [...(marks.get(mark) ?? []), userId]);
	}
	for (const [mark, to] of marks) {
		await notify(tx, {
			kind: "locum_message",
			to,
			// The practice's side only: someone who leaves it stops seeing the alert.
			...(side === "locum" && organizationId ? { organizationId } : {}),
			params: { sender: sender.slice(0, 200) },
			path: conversationPath(id),
			dedupeKey: `locum-conversation:${id}:${mark}`,
		});
	}
}

/** Deletes one's own message for both sides: the row stays and says so, the text is gone. */
export async function deleteMessage(
	db: Database,
	input: { userId: string; messageId: string; nowMs: number },
) {
	const [message] = await db
		.select({
			id: locumMessages.id,
			organizationId: locumConversations.organizationId,
			profileId: locumConversations.profileId,
		})
		.from(locumMessages)
		.innerJoin(locumConversations, eq(locumConversations.id, locumMessages.conversationId))
		.where(
			and(eq(locumMessages.id, input.messageId), eq(locumMessages.authorUserId, input.userId)),
		);
	if (!message) throw new LocumError("NOT_FOUND");
	await requireSide(db, input.userId, message);
	await db
		.update(locumMessages)
		.set({ bodyEnc: null, deletedAt: new Date(input.nowMs) })
		.where(and(eq(locumMessages.id, message.id), isNull(locumMessages.deletedAt)));
}

/**
 * Either side ends the exchange. Nobody writes again until they share a newer application or
 * replacement: a proposal does not count, or a practice could reopen what a locum closed. The
 * date is the database's, like those it is compared with. Closing twice changes nothing.
 */
export async function closeConversation(
	db: Database,
	input: { userId: string; conversationId: string },
) {
	await db.transaction(async (tx) => {
		const { id, side, state: current } = await lockConversation(tx, input);
		if (current !== "open") return;
		await tx
			.update(locumConversations)
			.set({ closedAt: sql`now()`, closedBy: side })
			.where(eq(locumConversations.id, id));
	});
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
			insert into locum.conversation_reads as r (conversation_id, user_id, read_up_to)
			values (${id}::uuid, ${input.userId}, ${upTo})
			on conflict (conversation_id, user_id) do update
			set read_up_to = greatest(r.read_up_to, excluded.read_up_to)
		`);
		const [unread] = await tx.execute(sql`
			select 1 from locum.messages x
			where x.conversation_id = ${id}::uuid and x.side <> ${side} and x.number > ${upTo}
				and x.deleted_at is null
			limit 1
		`);
		if (!unread) await markPathRead(tx, input.userId, conversationPath(id));
	});
}

/** A conversation and a page of its messages, latest first. The names are those of the authors. */
export async function conversation(
	db: Database,
	input: { userId: string; conversationId: string; cursor: number | null },
) {
	const [row] = await db.execute<{
		id: string;
		organization_id: string | null;
		profile_id: string | null;
		state: ConversationState;
		closed_by: Side | null;
		practice_name: string | null;
		locum_name: string | null;
		time_zone: string;
		read_up_to: number;
	}>(sql`
		select c.id, c.organization_id, c.profile_id, ${state} as state, c.closed_by,
			${practiceName} as practice_name, ${locumName} as locum_name, ${timeZone} as time_zone,
			coalesce((
				select r.read_up_to from locum.conversation_reads r
				where r.conversation_id = c.id and r.user_id = ${input.userId}
			), 0) as read_up_to
		from locum.conversations c where c.id = ${input.conversationId}::uuid
	`);
	if (!row) throw new LocumError("NOT_FOUND");
	const side = await requireSide(db, input.userId, {
		organizationId: row.organization_id,
		profileId: row.profile_id,
	});
	const rows = await db.execute<{
		id: string;
		number: number;
		side: Side;
		author_user_id: string | null;
		author: string | null;
		body_enc: string | null;
		created_at: Date | string;
	}>(sql`
		select x.id, x.number, x.side, x.author_user_id, u.name as author, x.body_enc, x.created_at
		from locum.messages x left join directory."user" u on u.id = x.author_user_id
		where x.conversation_id = ${row.id}::uuid
			${input.cursor ? sql`and x.number < ${input.cursor}` : sql``}
		order by x.number desc
		limit ${LOCUM_LIMITS.messagePageSize + 1}
	`);
	const page = [...rows].slice(0, LOCUM_LIMITS.messagePageSize);
	return {
		id: row.id,
		side,
		/** The other side as its page prints it, null once it has left. */
		other: side === "practice" ? row.locum_name : row.practice_name,
		state: row.state,
		/** Who closed it, when it is closed. */
		closedBy: row.state === "closed" ? row.closed_by : null,
		timeZone: row.time_zone,
		readUpTo: row.read_up_to,
		messages: page.map((message) => ({
			id: message.id,
			number: message.number,
			side: message.side,
			mine: message.author_user_id === input.userId,
			/** A locum is named as on their page; a member of the practice as on their account. */
			author:
				message.author_user_id === null
					? null
					: message.side === "locum"
						? row.locum_name
						: message.author,
			/** Null once deleted. */
			text: message.body_enc === null ? null : openMessage(message.body_enc, message.id),
			at: new Date(message.created_at),
		})),
		nextCursor: rows.length > page.length ? (page.at(-1)?.number ?? null) : null,
	};
}

/**
 * The conversations of one side in which something was written, with what the caller has not read.
 * Never a piece of a message: opening the conversation is what shows its text.
 */
const listed = (side: Side, mine: SQL, userId: string) => sql`
	select c.id, ${state} as state, ${side === "practice" ? locumName : practiceName} as other,
		${timeZone} as time_zone, c.last_message_at,
		(
			select count(*)::int from locum.messages x
			where x.conversation_id = c.id and x.side <> ${side} and x.deleted_at is null
				and x.number > coalesce((
					select r.read_up_to from locum.conversation_reads r
					where r.conversation_id = c.id and r.user_id = ${userId}
				), 0)
		) as unread
	from locum.conversations c
	where ${mine} and c.last_number > 0`;

/** Columns of `listed`, its last date as PostgreSQL prints it once selected. */
interface ListedConversation extends Record<string, unknown> {
	id: string;
	state: ConversationState;
	other: string | null;
	time_zone: string;
	unread: number;
	last_message_at: string;
}

/**
 * Every conversation the account reads, as a locum and for the practices where its role writes: the
 * part of the one inbox (`server/messaging/inbox.ts`) that comes from here, as a query.
 */
export async function locumInbox(db: Executor, userId: string): Promise<SQL> {
	const members = await db
		.select({ organizationId: member.organizationId, role: member.role })
		.from(member)
		.where(eq(member.userId, userId));
	const practices = members
		.filter(({ role }) => roleCan(role, { locum: ["write"] }))
		.map(({ organizationId }) => sql`${organizationId}`);
	return sql`${listed(
		"locum",
		// Nobody is asked for a profile here: most people have none.
		sql`c.profile_id in (select f.id from locum.profiles f where f.user_id = ${userId})`,
		userId,
	)}
		union all ${listed(
			"practice",
			sql`c.organization_id = any (array[${sql.join(practices, sql`, `)}]::text[])`,
			userId,
		)}`;
}

/** The conversations of one side, latest first. */
export async function conversations(
	db: Database,
	input: {
		userId: string;
		/** The practice the procedure checked, or null for the caller's own side as a locum. */
		organizationId: string | null;
		cursor: { at: string; id: string } | null;
	},
) {
	const list = input.organizationId
		? listed("practice", sql`c.organization_id = ${input.organizationId}`, input.userId)
		: listed(
				"locum",
				sql`c.profile_id = ${await ownProfileId(db, input.userId)}::uuid`,
				input.userId,
			);
	const rows = await db.execute<ListedConversation>(sql`
		select v.id, v.state, v.other, v.time_zone, v.unread, v.last_message_at::text
		from (${list}) v
		${input.cursor ? sql`where (v.last_message_at, v.id) < (${input.cursor.at}::timestamptz, ${input.cursor.id}::uuid)` : sql``}
		order by v.last_message_at desc, v.id desc
		limit ${LOCUM_LIMITS.pageSize + 1}
	`);
	const page = [...rows].slice(0, LOCUM_LIMITS.pageSize);
	const last = page.at(-1);
	return {
		items: page.map((row) => ({
			id: row.id,
			state: row.state,
			other: row.other,
			timeZone: row.time_zone,
			unread: row.unread,
			lastAt: new Date(row.last_message_at),
		})),
		nextCursor:
			rows.length > page.length && last ? { at: last.last_message_at, id: last.id } : null,
	};
}

/**
 * Tells the administrators about a conversation, in their queue of reports: the other side's
 * page, what the person wrote and how to answer them. The messages themselves are not sent, and
 * no page shows them to an administrator: the form says to quote what matters.
 */
export async function reportConversation(
	db: Database,
	input: { userId: string; conversationId: string; text: string; contact: string },
) {
	const [row] = await db.execute<{
		organization_id: string | null;
		profile_id: string | null;
		practice_page: number | null;
		locum_page: number | null;
		locum_name: string | null;
	}>(sql`
		select c.organization_id, c.profile_id,
			(select min(p.id) from directory.practitioners p where p.owner_org_id = c.organization_id)
				as practice_page,
			(select f.practitioner_id from locum.profiles f where f.id = c.profile_id) as locum_page,
			${locumName} as locum_name
		from locum.conversations c where c.id = ${input.conversationId}::uuid
	`);
	if (!row) throw new LocumError("NOT_FOUND");
	const side = await requireSide(db, input.userId, {
		organizationId: row.organization_id,
		profileId: row.profile_id,
	});
	const page = side === "practice" ? row.locum_page : row.practice_page;
	// A student has no page for the report to point at: their name opens it instead.
	const unnamed = side === "practice" && page === null ? row.locum_name : null;
	await storeReport(db, {
		practitionerId: page,
		kind: "conversation",
		message: unnamed ? `[${unnamed}]\n\n${input.text}` : input.text,
		contact: input.contact,
	});
}
