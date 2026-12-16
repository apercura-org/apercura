import "server-only";
import type { Database } from "@apercura/db";
import { sql } from "drizzle-orm";
import { locumEnabled } from "~/server/locum/config";
import { type ConversationState, locumInbox } from "~/server/locum/messages";
import { MESSAGING_LIMITS } from "./config";
import { standing } from "./people";
import { type DirectState, type SeenPerson, seenBy, unreadOf } from "./view";

/*
 * One list over two modules. Each keeps its own tables and its own rules on who reads what: this
 * reads both, orders them together and knows where the caller stopped.
 */

/** The last row of a page: the request flag, the moment of its last message, its id. */
export interface InboxCursor {
	request: boolean;
	at: string;
	id: string;
}

interface InboxRow extends Record<string, unknown> {
	module: "direct" | "locum";
	id: string;
	state: DirectState | ConversationState;
	name: string | null;
	listing_slug: SeenPerson["listing_slug"];
	town: SeenPerson["town"];
	time_zone: string | null;
	unread: number;
	request: boolean;
	last_message_at: string;
}

/**
 * The account's conversations: the requests it received first, then all the others, the latest
 * first. Those about replacements come with FEATURE_LOCUM on, for whoever could already read them.
 * Never a piece of a message: opening the conversation is what shows its text.
 */
export async function inbox(db: Database, input: { userId: string; cursor: InboxCursor | null }) {
	const { userId, cursor } = input;
	const person = await standing(db, userId);
	// An empty conversation is listed for one thing only: undoing the block its reader put on it.
	const direct = sql`
		select 'direct' as module, v.id, v.state, v.name, v.listing_slug, v.town,
			null::text as time_zone, ${unreadOf("v", userId)} as unread,
			v.state = 'request' as request, v.last_message_at
		from ${seenBy(userId)} v where ${person !== null} and (v.last_number > 0 or v.blocked)`;
	const locum = locumEnabled()
		? sql`union all
			select 'locum', r.id, r.state, r.other, null, null, r.time_zone, r.unread, false,
				r.last_message_at
			from (${await locumInbox(db, userId)}) r`
		: sql``;
	const rows = await db.execute<InboxRow>(sql`
		select i.module, i.id, i.state, i.name, i.listing_slug, i.town, i.time_zone, i.unread, i.request,
			i.last_message_at::text
		from (${direct} ${locum}) i
		${cursor ? sql`where (i.request, i.last_message_at, i.id) < (${cursor.request}, ${cursor.at}::timestamptz, ${cursor.id}::uuid)` : sql``}
		order by i.request desc, i.last_message_at desc, i.id desc
		limit ${MESSAGING_LIMITS.pageSize + 1}
	`);
	const page = [...rows].slice(0, MESSAGING_LIMITS.pageSize);
	const last = page.at(-1);
	return {
		items: page.map((row) => ({
			module: row.module,
			id: row.id,
			state: row.state,
			/** The other side as its public page prints it, null once it has left. */
			name: row.name,
			listingSlug: row.listing_slug,
			town: row.town,
			timeZone: row.time_zone ?? person?.timeZone ?? "Europe/Paris",
			unread: row.unread,
			lastAt: new Date(row.last_message_at),
		})),
		nextCursor:
			rows.length > page.length && last
				? { request: last.request, at: last.last_message_at, id: last.id }
				: null,
	};
}
