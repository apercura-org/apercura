import "server-only";
import { sql } from "drizzle-orm";
import { type PersonColumns, personOf } from "./people";

/*
 * A conversation as one of its two people reads it. Everything that shows or changes one goes
 * through here, so that what must not be told to the other side is decided once.
 */

export type Side = "requester" | "recipient";

/**
 * - `open`: both may write;
 * - `request`: the other person wrote first and waits for the viewer's answer;
 * - `declined`: the viewer said no; they may still change their mind;
 * - `waiting`: the viewer wrote first and has no answer. Also what they go on reading once declined
 *   or blocked before an answer: neither is told;
 * - `blocked`: the viewer blocked the other, and alone may undo it;
 * - `closed`: the other blocked the viewer, which the page does not say;
 * - `left`: the other account is gone, or its page is no longer theirs.
 */
export type DirectState =
	| "open"
	| "request"
	| "declined"
	| "waiting"
	| "blocked"
	| "closed"
	| "left";

/** Columns of `seenBy`; the other person's are null once they no longer take part. */
export interface SeenConversation extends Record<string, unknown> {
	id: string;
	side: Side;
	other_id: string | null;
	state: DirectState;
	last_number: number;
	last_message_at: string;
	blocked: boolean;
}
export type SeenPerson = { [Column in keyof PersonColumns]: PersonColumns[Column] | null };

/** The account's conversations, as a table expression. */
export const seenBy = (userId: string) => sql`(
	select c.id, s.side, s.other_id, c.last_number, c.last_message_at, o.*,
		s.blocked_at is not null as blocked,
		case
			when o.page_id is null then 'left'
			when s.blocked_at is not null then 'blocked'
			when s.side = 'requester' and c.status <> 'open' then 'waiting'
			when s.other_blocked_at is not null then 'closed'
			when c.status = 'pending' then 'request'
			when c.status = 'declined' then 'declined'
			else 'open'
		end as state
	from messaging.conversations c
	cross join lateral (
		select 'requester' as side, c.recipient_user_id as other_id,
			c.requester_blocked_at as blocked_at, c.recipient_blocked_at as other_blocked_at
		where c.requester_user_id = ${userId}
		union all
		select 'recipient', c.requester_user_id, c.recipient_blocked_at, c.requester_blocked_at
		where c.recipient_user_id = ${userId}
	) s
	left join ${personOf(sql.raw("s.other_id"))} o on true
	where c.requester_user_id = ${userId} or c.recipient_user_id = ${userId}
)`;

/** Messages of the other side the account has not seen, from aliases with these columns. */
export const unreadOf = (v: string, userId: string) => sql`(
	select count(*)::int from messaging.messages x
	where x.conversation_id = ${sql.raw(v)}.id and x.side <> ${sql.raw(v)}.side
		and x.deleted_at is null and x.number > ${readUpToOf(v, userId)}
)`;

export const readUpToOf = (v: string, userId: string) => sql`coalesce((
	select r.read_up_to from messaging.conversation_reads r
	where r.conversation_id = ${sql.raw(v)}.id and r.user_id = ${userId}
), 0)`;
