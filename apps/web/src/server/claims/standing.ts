import "server-only";
import { type SQL, sql } from "drizzle-orm";

/*
 * Who stands as the practitioner of a page, for the modules where professionals meet each other
 * (replacements, openings, messages). Nothing is remembered: these conditions are read from the
 * database on every call. Each module says which pages count, as a condition on the same alias.
 */

/** Both features are French: the Ordres' rules and the professions are France's. */
const COUNTRY = "FR";

/**
 * Condition on a `directory.practitioners` alias: a live page that `counts`, owned by an
 * organization, whose verified claim belongs to an account that is not frozen.
 */
export function ownedPage(p: SQL, counts: SQL): SQL {
	return sql`(
		${p}.country = ${COUNTRY} and ${counts}
		and ${p}.listing_slug is not null
		and ${p}.status = 'active' and ${p}.withheld_at is null
		and ${p}.claim_status = 'claimed' and ${p}.owner_org_id is not null
		and exists (
			select 1 from directory.claims c join directory."user" u on u.id = c.user_id
			where c.practitioner_id = ${p}.id and c.status = 'verified' and u.frozen_at is null
		)
	)`;
}

/**
 * Condition on a `directory.practitioners` alias: this account speaks for the page. It holds the
 * page's verified claim and owns the organization the page belongs to.
 */
export function heldPage(p: SQL, userId: SQL, counts: SQL): SQL {
	return sql`(${ownedPage(p, counts)} and exists (
		select 1 from directory.claims c
		join directory.member mb on mb.organization_id = ${p}.owner_org_id and mb.user_id = c.user_id
			and 'owner' = any (regexp_split_to_array(mb.role, '\\s*,\\s*'))
		where c.practitioner_id = ${p}.id and c.status = 'verified' and c.user_id = ${userId}
	))`;
}

/**
 * Condition on a `directory.practitioners` alias: one of the pages this account claimed. Read first
 * as a list of ids, it goes before `heldPage` wherever the page itself is looked for: an account
 * without any would otherwise have the whole directory read.
 */
export const claimedPage = (p: SQL, userId: SQL): SQL => sql`${p}.id = any (array(
	select c.practitioner_id from directory.claims c
	where c.user_id = ${userId} and c.status = 'verified'
))`;
