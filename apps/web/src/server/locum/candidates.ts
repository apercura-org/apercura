import "server-only";
import {
	type ApplicationStatus,
	missionStatusOn,
	namesSoftware,
	type ProposalStatus,
	SPECIALTY_PROFESSION,
} from "@apercura/core/locum";
import { locumMissions } from "@apercura/db/schema";
import { and, eq, sql } from "drizzle-orm";
import { at } from "~/server/booking/sql-time";
import type { Executor } from "~/server/db-executor";
import { todayIn, todaySql } from "./clock";
import { LOCUM_LIMITS } from "./config";
import {
	licenceCovers,
	locumPerson,
	locumStands,
	type StudentColumns,
	type StudentNote,
	studentColumns,
	studentNote,
} from "./eligibility";
import { LocumError } from "./errors";
import { engagedMeanwhile, missionPoint, toKm } from "./search";

/*
 * Who suits a mission. One definition, read by the job that matches both ways and by a practice
 * looking for someone: the same profession (and specialty for a doctor), within the distance the
 * locum chose for themselves, free on every half-day of it.
 */

/**
 * Condition on aliases `m`, `f` and `lp` (`locumPerson`): they take replacements, this one included
 * when a licence is what they stand on.
 */
export const activeLocum = sql`(f.active and ${licenceCovers} and ${locumStands})`;

/** Condition on aliases `m`, `s`, `pl`, `f`, `lp` and `base`: the mission suits the locum. */
export const suits = sql`(
	m.status = 'open' and ${activeLocum}
	and lp.profession_code = m.profession_code
	and (m.profession_code <> ${SPECIALTY_PROFESSION} or lp.listing_slug = m.listing_slug)
	and not exists (
		select 1 from directory.member x
		where x.user_id = f.user_id and x.organization_id = m.organization_id
	)
	and st_dwithin(${missionPoint}, base.centroid, f.travel_radius_km * 1000)
	and not ${engagedMeanwhile}
)`;

/**
 * Days of the mission the locum marked as available; null when they marked none from today on,
 * which says nothing about them. Counts as `fittingDays` in @apercura/core does.
 */
const fittingDays = (nowMs: number) => sql`(
	case when exists (
		select 1 from locum.availability v
		where v.profile_id = f.id and v.date >= ${todaySql(sql.raw("m.time_zone"), nowMs)}
	) then (
		select count(*)::int from locum.mission_days d
		join locum.availability v on v.profile_id = f.id and v.date = d.date
			and v.part in ('full', d.part)
		where d.mission_id = m.id
	) end
)`;

/**
 * Missions and locums side by side, for `suits` to choose from: the aliases it names, then
 * `c.meters`, the distance, and `c.days`, the days that fit.
 */
export const missionsAndLocums = (nowMs: number) => sql`
	locum.missions m
	join directory.sites s on s.id = m.site_id
	left join directory.places pl on pl.id = s.place_id
	cross join locum.profiles f
	cross join ${locumPerson}
	join directory.places base on base.id = f.base_place_id
	cross join lateral (
		select round(st_distance(${missionPoint}, base.centroid))::int as meters, ${fittingDays(nowMs)} as days
	) c
`;

/** Where the list of a mission's locums stopped. */
export interface LocumCursor {
	days: number;
	meters: number;
	id: string;
}

/** A locum as a practice finds them: never their phone, their e-mail or their presentation. */
interface FoundLocum {
	profileId: string;
	name: string;
	/** Null: a student has no page. */
	slug: string | null;
	student: StudentNote | null;
	listingSlug: string;
	civilityCode: string | null;
	town: string;
	distanceKm: number;
	software: { name: string; usedByMission: boolean }[];
	/** Null: they marked no day at all, which does not mean they are busy. */
	fittingDays: number | null;
	favourite: boolean;
	refusal: ProposalRefusal | null;
}

/**
 * The locums a practice may propose one of its open missions to: those who chose to be found,
 * most days that fit first, then the nearest. With `only`, the same list limited to some of
 * them: what a proposal is checked against.
 */
export async function missionLocums(
	db: Executor,
	input: {
		organizationId: string;
		missionId: string;
		cursor: LocumCursor | null;
		only?: readonly string[];
		nowMs: number;
	},
) {
	const [mission] = await db
		.select()
		.from(locumMissions)
		.where(
			and(
				eq(locumMissions.id, input.missionId),
				eq(locumMissions.organizationId, input.organizationId),
			),
		);
	if (!mission) throw new LocumError("NOT_FOUND");
	const status = missionStatusOn(
		{ status: mission.status as "open", startsOn: mission.startsOn },
		todayIn(mission.timeZone, input.nowMs),
	);
	if (status !== "open") throw new LocumError("MISSION_NOT_OPEN");
	const size = input.only?.length ?? LOCUM_LIMITS.pageSize;
	const only = input.only
		? sql`and f.id in (${sql.join(
				input.only.map((id) => sql`${id}::uuid`),
				sql`, `,
			)})`
		: sql``;
	const after = input.cursor
		? sql`and (-coalesce(c.days, 0), c.meters, f.id)
			> (${-input.cursor.days}::int, ${input.cursor.meters}::int, ${input.cursor.id}::uuid)`
		: sql``;
	const rows = await db.execute<
		StudentColumns & {
			id: string;
			name: string;
			slug: string | null;
			listing_slug: string;
			civility_code: string | null;
			town: string;
			meters: number;
			software: string[];
			days: number | null;
			favourite: boolean;
			application: ApplicationStatus | null;
			proposal: ProposalStatus | null;
		}
	>(sql`
		select f.id, ${studentColumns}, lp.first_name || ' ' || lp.last_name as name, lp.slug, lp.listing_slug,
			lp.civility_code, base.name as town, c.meters, f.software, c.days,
			exists (
				select 1 from locum.favourite_locums k
				where k.organization_id = m.organization_id and k.profile_id = f.id
			) as favourite,
			(select a.status from locum.applications a
				where a.mission_id = m.id and a.profile_id = f.id
				order by a.created_at desc limit 1) as application,
			(select case when q.status = 'pending' and q.expires_at <= ${at(input.nowMs)}
					then 'closed' else q.status end
				from locum.proposals q
				where q.mission_id = m.id and q.profile_id = f.id
				order by q.created_at desc limit 1) as proposal
		from ${missionsAndLocums(input.nowMs)}
		where m.id = ${mission.id}::uuid and f.findable and ${suits} ${only} ${after}
		order by -coalesce(c.days, 0), c.meters, f.id
		limit ${size + 1}
	`);
	const page = [...rows].slice(0, size);
	const items: FoundLocum[] = page.map((row) => ({
		profileId: row.id,
		name: row.name,
		slug: row.slug,
		student: studentNote(row, input.nowMs),
		listingSlug: row.listing_slug,
		civilityCode: row.civility_code,
		town: row.town,
		distanceKm: toKm(row.meters),
		software: row.software.map((name) => ({
			name,
			usedByMission: namesSoftware(mission.software, name),
		})),
		fittingDays: row.days,
		favourite: row.favourite,
		refusal: proposalRefusal(row),
	}));
	const last = page.at(-1);
	return {
		items,
		nextCursor:
			rows.length > page.length && last
				? { days: last.days ?? 0, meters: last.meters, id: last.id }
				: null,
	};
}

/** Why a mission is not proposed to someone (again), or null when it may be. */
type ProposalRefusal = "applied" | "asked" | "declined";

function proposalRefusal(row: {
	application: ApplicationStatus | null;
	proposal: ProposalStatus | null;
}): ProposalRefusal | null {
	// Their application is waiting: accepting it is enough.
	if (row.application === "pending") return "applied";
	if (row.proposal === "pending") return "asked";
	// They said no to this mission: nobody asks them twice.
	if (row.proposal === "declined") return "declined";
	return null;
}
