import "server-only";
import { sql } from "drizzle-orm";
import type { Executor } from "~/server/db-executor";
import { MESSAGING_LIMITS } from "./config";
import { type PersonColumns, requireStanding, speaksFor, takesRequests } from "./people";

/**
 * Colleagues the caller may write to, by name: each word typed starts a word of the name, accents
 * aside. Read from the claims, a handful next to the directory. Nothing says that someone was left
 * out: they turned first messages off, one blocked the other, or their page is not claimed.
 */
export async function searchColleagues(
	db: Executor,
	input: {
		userId: string;
		q: string;
		/** Null: every profession. */
		professionCode: string | null;
		/** Null: anywhere. A city also counts for its arrondissements. */
		placeId: number | null;
	},
) {
	await requireStanding(db, input.userId, "NOT_ELIGIBLE");
	const p = sql.raw("p");
	const other = sql.raw("cl.user_id");
	const rows = await db.execute<PersonColumns>(sql`
		with typed as materialized (
			select q, string_to_array(q, ' ') as words from (select directory.text_norm(${input.q}) as q) t
		), claimed as materialized (
			select c.user_id, c.practitioner_id from directory.claims c
			where c.status = 'verified' and c.user_id <> ${input.userId}
		)
		select p.first_name || ' ' || p.last_name as name, p.slug, p.listing_slug, pl.name as town
		from claimed cl
		cross join typed
		join directory.practitioners p on p.id = cl.practitioner_id
		left join directory.places pl on pl.id = p.primary_place_id
		where length(typed.q) >= 2
			and not exists (
				select 1 from unnest(typed.words) as w(word)
				where ' ' || directory.text_norm(p.first_name || ' ' || p.last_name)
					not like '% ' || w.word || '%'
			)
			${input.professionCode === null ? sql`` : sql`and p.profession_code = ${input.professionCode}`}
			${input.placeId === null ? sql`` : sql`and (pl.id = ${input.placeId} or pl.parent_id = ${input.placeId})`}
			and ${takesRequests(other)}
			and not exists (
				select 1 from messaging.conversations b
				where (b.requester_blocked_at is not null or b.recipient_blocked_at is not null) and (
					(b.requester_user_id = ${input.userId} and b.recipient_user_id = ${other})
					or (b.recipient_user_id = ${input.userId} and b.requester_user_id = ${other})
				)
			)
			and ${speaksFor(p, other)}
		order by directory.text_norm(p.last_name), directory.text_norm(p.first_name), p.id
		limit ${MESSAGING_LIMITS.searchResults}
	`);
	return [...rows].map((row) => ({
		name: row.name,
		slug: row.slug,
		listingSlug: row.listing_slug,
		town: row.town,
	}));
}
