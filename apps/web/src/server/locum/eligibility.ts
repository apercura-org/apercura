import "server-only";
import { LOCUM_PROFESSIONS } from "@apercura/core/locum";
import type { LocalDate } from "@apercura/core/time";
import { type SQL, sql } from "drizzle-orm";
import type { Executor } from "~/server/db-executor";
import { todayInParis } from "./clock";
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
function mayReplace(p: SQL, userId: SQL): SQL {
	return sql`(${ownedPage(p)} and exists (
		select 1 from directory.claims c
		join directory.member mb on mb.organization_id = ${p}.owner_org_id and mb.user_id = c.user_id
			and 'owner' = any (regexp_split_to_array(mb.role, '\\s*,\\s*'))
		where c.practitioner_id = ${p}.id and c.status = 'verified' and c.user_id = ${userId}
	))`;
}

/**
 * Condition on a `directory.practitioners` alias: one of the pages this account claimed. Read first
 * as a list of ids, it goes before `mayReplace` wherever the page itself is looked for: an account
 * without any would otherwise have the whole directory read.
 */
const claimedPage = (p: SQL, userId: SQL): SQL => sql`${p}.id = any (array(
	select c.practitioner_id from directory.claims c
	where c.user_id = ${userId} and c.status = 'verified'
))`;

/** Condition on aliases `m` (missions) and `p` (its practitioner): the practice may offer it. */
export const practiceMayOffer = sql`(${ownedPage(sql.raw("p"))} and p.owner_org_id = m.organization_id)`;

/** Name of a department, from a column that holds its code; the code itself when it is unknown. */
export const departmentName = (code: SQL) => sql`coalesce((
	select dp.name from directory.places dp
	where dp.country = ${COUNTRY} and dp.kind = 'department' and dp.code = ${code}
), ${code})`;

/**
 * Who is behind a profile, as alias `lp` of one row for alias `f`: their page, or for a profile
 * without one the page they have claimed since, or else their licence, the approved one before
 * those that ended (a closed application still names who sent it). `licence_until` and
 * `council_code` are null for someone with a page.
 */
export const locumPerson = sql`lateral (
	select 1 as rank, p.id as practitioner_id, p.first_name, p.last_name, p.slug, p.profession_code,
		p.listing_slug, p.civility_code, null::text as council_code, null::date as licence_until,
		false as licence_approved
	from directory.practitioners p where p.id = f.practitioner_id
	union all
	(select 2, p.id, p.first_name, p.last_name, p.slug, p.profession_code, p.listing_slug,
		p.civility_code, null, null, false
	from directory.practitioners p
	where f.practitioner_id is null and ${claimedPage(sql.raw("p"), sql.raw("f.user_id"))}
		and ${mayReplace(sql.raw("p"), sql.raw("f.user_id"))}
	order by p.id limit 1)
	union all
	(select 3, null, l.first_name, l.last_name, null, l.profession_code, l.listing_slug, null,
		l.council_code, l.expires_on, l.status = 'approved'
	from locum.student_licences l
	where f.practitioner_id is null and l.user_id = f.user_id and l.approved_at is not null
	order by (l.status = 'approved') desc, l.approved_at desc limit 1)
	order by rank limit 1
) lp`;

/**
 * Condition on aliases `f` and `lp`: their page, or their approved licence, lets them take
 * replacements. The licence's last day is compared where the days are known: see `licenceCovers`.
 */
export const locumStands = sql`(case when lp.licence_until is null
	then exists (
		select 1 from directory.practitioners lpp
		where lpp.id = lp.practitioner_id and ${mayReplace(sql.raw("lpp"), sql.raw("f.user_id"))}
	)
	else lp.licence_approved and exists (
		select 1 from directory."user" u where u.id = f.user_id and u.frozen_at is null
	)
end)`;

/**
 * Condition on aliases `m` and `lp`: a student may take the mission, which accepts them and ends
 * by the last day of their licence. Always true for someone with a page.
 */
export const licenceCovers = sql`(lp.licence_until is null
	or (m.accepts_students and m.ends_on <= lp.licence_until))`;

/** What a practice reads of a student next to their name. Never the document. */
export interface StudentNote {
	/** Last day of the licence. */
	until: LocalDate;
	/** Department of the council that issued it. */
	council: string;
	/** Revoked, or past its last day. */
	ended: boolean;
}

/** Selects what `studentNote` reads, from alias `lp`. */
export const studentColumns = sql`lp.licence_until::text as licence_until,
	lp.licence_approved, ${departmentName(sql.raw("lp.council_code"))} as licence_council`;

export interface StudentColumns extends Record<string, unknown> {
	licence_until: LocalDate | null;
	licence_approved: boolean;
	licence_council: string | null;
}

export function studentNote(row: StudentColumns, nowMs: number): StudentNote | null {
	if (!row.licence_until || !row.licence_council) return null;
	return {
		until: row.licence_until,
		council: row.licence_council,
		ended: !row.licence_approved || row.licence_until < todayInParis(nowMs),
	};
}

/** A reviewed student licence that counts today. */
interface StudentLicence {
	id: string;
	/** Department of the council that issued it: its code, then its name. */
	councilCode: string;
	council: string;
	/** Last civil day it is valid. */
	expiresOn: LocalDate;
}

interface LocumIdentity {
	name: string;
	professionCode: string;
	listingSlug: string;
	civilityCode: string | null;
	/** Every practice the person belongs to: they cannot apply to any of them. */
	organizationIds: string[];
}

/** What lets a person take replacements, and the facts the rest reads from it, never typed. */
export type LocumStanding = LocumIdentity &
	(
		| { via: "claimed_page"; practitionerId: number; slug: string; licence: null }
		| { via: "student_licence"; practitionerId: null; slug: null; licence: StudentLicence }
	);

/** The standing of who holds a page: all that work longer than a replacement asks for. */
export type PageStanding = Extract<LocumStanding, { via: "claimed_page" }>;

/**
 * The person's standing by their page, or null: the verified claim of an active page that is not
 * withheld, still owned by an organization where they are owner. With `practitionerId`, only that
 * page counts.
 */
export async function pageStanding(
	db: Executor,
	userId: string,
	practitionerId?: number | null,
): Promise<PageStanding | null> {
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
		where ${claimedPage(sql.raw("p"), sql`${userId}`)} and ${mayReplace(sql.raw("p"), sql`${userId}`)}
			${practitionerId ? sql`and p.id = ${practitionerId}` : sql``}
		order by p.id
		limit 1
	`);
	if (!row) return null;
	return {
		via: "claimed_page",
		practitionerId: row.id,
		name: row.name,
		slug: row.slug,
		professionCode: row.profession_code,
		listingSlug: row.listing_slug,
		civilityCode: row.civility_code,
		organizationIds: row.organization_ids,
		licence: null,
	};
}

/**
 * The person's standing as a locum on a civil day, or null. Two ways, and the account is never
 * frozen:
 *
 * - their page (`pageStanding`);
 * - or, without such a page, an administrator approved their student licence and `today` is not
 *   past its last day.
 *
 * With `practitionerId`, only that page counts: an existing profile keeps its page.
 */
export async function locumStanding(
	db: Executor,
	userId: string,
	today: LocalDate,
	practitionerId?: number | null,
): Promise<LocumStanding | null> {
	const page = await pageStanding(db, userId, practitionerId);
	return page ?? (practitionerId ? null : studentStanding(db, userId, today));
}

async function studentStanding(
	db: Executor,
	userId: string,
	today: LocalDate,
): Promise<LocumStanding | null> {
	const [row] = await db.execute<{
		id: string;
		name: string;
		profession_code: string;
		listing_slug: string;
		council_code: string;
		council: string;
		expires_on: LocalDate;
		organization_ids: string[];
	}>(sql`
		select l.id, l.first_name || ' ' || l.last_name as name, l.profession_code, l.listing_slug,
			l.council_code, ${departmentName(sql.raw("l.council_code"))} as council, l.expires_on::text,
			array(select x.organization_id from directory.member x where x.user_id = l.user_id)
				as organization_ids
		from locum.student_licences l join directory."user" u on u.id = l.user_id
		where l.user_id = ${userId} and l.status = 'approved' and l.expires_on >= ${today}::date
			and u.frozen_at is null
	`);
	return row
		? {
				via: "student_licence",
				practitionerId: null,
				name: row.name,
				slug: null,
				professionCode: row.profession_code,
				listingSlug: row.listing_slug,
				civilityCode: null,
				organizationIds: row.organization_ids,
				licence: {
					id: row.id,
					councilCode: row.council_code,
					council: row.council,
					expiresOn: row.expires_on,
				},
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
