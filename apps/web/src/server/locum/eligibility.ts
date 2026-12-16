import "server-only";
import { LOCUM_PROFESSIONS } from "@apercura/core/locum";
import { type SQL, sql } from "drizzle-orm";
import type { Executor } from "~/server/db-executor";
import { LocumError } from "./errors";

/*
 * Who may take part in a replacement. Nothing is remembered: both answers are read from the
 * database on every call, and again inside the transaction that commits the two sides.
 */

/** Replacements are a French feature: the Ordres' rules and the professions are France's. */
const COUNTRY = "FR";

const professions = sql.join(
	LOCUM_PROFESSIONS.map((code) => sql`${code}`),
	sql`, `,
);

/**
 * Condition on a `directory.practitioners` alias: a live page of one of the five professions,
 * owned by an organization, whose verified claim belongs to an account that is not frozen.
 */
function ownedPage(p: SQL): SQL {
	return sql`(
		${p}.country = ${COUNTRY} and ${p}.profession_code in (${professions})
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
 * Condition on a `directory.practitioners` alias: the page lets this account take replacements.
 * The account holds the page's verified claim and owns the organization it belongs to.
 */
export function mayReplace(p: SQL, userId: SQL): SQL {
	return sql`(${ownedPage(p)} and exists (
		select 1 from directory.claims c
		join directory.member mb on mb.organization_id = ${p}.owner_org_id and mb.user_id = c.user_id
			and 'owner' = any (regexp_split_to_array(mb.role, '\\s*,\\s*'))
		where c.practitioner_id = ${p}.id and c.status = 'verified' and c.user_id = ${userId}
	))`;
}

/** Condition on aliases `m` (missions) and `p` (its practitioner): the practice may offer it. */
export const practiceMayOffer = sql`(${ownedPage(sql.raw("p"))} and p.owner_org_id = m.organization_id)`;

/** What lets a person take replacements, and the facts the rest reads from it, never typed. */
export interface LocumStanding {
	/** How it was established. A reviewed student licence may become a second way. */
	via: "claimed_page";
	practitionerId: number;
	name: string;
	slug: string;
	professionCode: string;
	listingSlug: string;
	civilityCode: string | null;
	/** Every practice the person belongs to: they cannot apply to any of them. */
	organizationIds: string[];
}

/**
 * The person's standing as a locum, or null: they hold the verified claim of an active page that
 * is not withheld, still owned by an organization where they are owner, and their account is not
 * frozen. With `practitionerId`, only that page counts (an existing profile keeps its page).
 */
export async function locumStanding(
	db: Executor,
	userId: string,
	practitionerId?: number,
): Promise<LocumStanding | null> {
	const [row] = await db.execute<{
		id: number;
		name: string;
		slug: string;
		profession_code: string;
		listing_slug: string;
		civility_code: string | null;
		organization_ids: string[];
	}>(sql`
		select p.id, p.first_name || ' ' || p.last_name as name, p.slug, p.profession_code,
			p.listing_slug, p.civility_code,
			array(select x.organization_id from directory.member x where x.user_id = ${userId})
				as organization_ids
		from directory.practitioners p
		where ${mayReplace(sql.raw("p"), sql`${userId}`)}
			${practitionerId === undefined ? sql`` : sql`and p.id = ${practitionerId}`}
		order by p.id
		limit 1
	`);
	return row
		? {
				via: "claimed_page",
				practitionerId: row.id,
				name: row.name,
				slug: row.slug,
				professionCode: row.profession_code,
				listingSlug: row.listing_slug,
				civilityCode: row.civility_code,
				organizationIds: row.organization_ids,
			}
		: null;
}

/** The practitioner an organization may offer a replacement for. */
interface ReplacedPractitioner {
	id: number;
	name: string;
	slug: string;
	professionCode: string;
	listingSlug: string;
	civilityCode: string | null;
	organizationName: string;
}

/** The organization's practitioner, or null when its page does not allow a replacement. */
async function replacedPractitioner(
	db: Executor,
	organizationId: string,
): Promise<ReplacedPractitioner | null> {
	const [row] = await db.execute<{
		id: number;
		name: string;
		slug: string;
		profession_code: string;
		listing_slug: string;
		civility_code: string | null;
		organization_name: string;
	}>(sql`
		select p.id, p.first_name || ' ' || p.last_name as name, p.slug, p.profession_code,
			p.listing_slug, p.civility_code, o.name as organization_name
		from directory.practitioners p
		join directory.organization o on o.id = p.owner_org_id
		where p.owner_org_id = ${organizationId} and ${ownedPage(sql.raw("p"))}
		order by p.id
		limit 1
	`);
	return row
		? {
				id: row.id,
				name: row.name,
				slug: row.slug,
				professionCode: row.profession_code,
				listingSlug: row.listing_slug,
				civilityCode: row.civility_code,
				organizationName: row.organization_name,
			}
		: null;
}

export async function requireReplacedPractitioner(db: Executor, organizationId: string) {
	const practitioner = await replacedPractitioner(db, organizationId);
	if (!practitioner) throw new LocumError("PRACTICE_NOT_ELIGIBLE");
	return practitioner;
}

/** A place a mission may be for, as printed. */
export interface MissionSite {
	id: number;
	name: string | null;
	addressLine: string | null;
	postcode: string | null;
	town: string | null;
	departmentCode: string | null;
}

/** The practitioner's places: neither hidden by them nor removed from the registry. */
export async function missionSites(db: Executor, practitionerId: number): Promise<MissionSite[]> {
	const rows = await db.execute<{
		id: number;
		name: string | null;
		address_line: string | null;
		postcode: string | null;
		town: string | null;
		department_code: string | null;
	}>(sql`
		select s.id, coalesce(s.name, s.finess_name) as name,
			coalesce(s.geo_address_line, s.address_line) as address_line, s.postcode,
			coalesce(pl.name, s.commune_label) as town, pl.department_code
		from directory.sites s
		left join directory.places pl on pl.id = s.place_id
		join lateral (
			select bool_or(a.is_primary) as is_primary, min(a.id) as first_id
			from directory.activities a
			where a.site_id = s.id and a.practitioner_id = ${practitionerId}
				and a.removed_at is null and not a.hidden
				and a.practice_kind in ('office', 'health_center', 'hospital')
		) link on link.first_id is not null
		where s.removed_at is null and s.id in (
			select site_id from directory.activities where practitioner_id = ${practitionerId}
		)
		order by link.is_primary desc, link.first_id
	`);
	return [...rows].map((row) => ({
		id: row.id,
		name: row.name,
		addressLine: row.address_line,
		postcode: row.postcode,
		town: row.town,
		departmentCode: row.department_code,
	}));
}
