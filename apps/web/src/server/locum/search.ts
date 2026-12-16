import "server-only";
import {
	type ApplicationRefusal,
	type ApplicationStatus,
	applicationRefusal,
	type DayPart,
	isUrgent,
	type ProposalStatus,
	proposalStatusAt,
} from "@apercura/core/locum";
import type { Database } from "@apercura/db";
import { locumMissions } from "@apercura/db/schema";
import { eq, type SQL, sql } from "drizzle-orm";
import { at } from "~/server/booking/sql-time";
import type { Executor } from "~/server/db-executor";
import { todayIn, todayInParis, todaySql } from "./clock";
import { LOCUM_LIMITS } from "./config";
import { practiceMayOffer } from "./eligibility";
import { LocumError } from "./errors";
import { isFavourite } from "./favourites";
import { missionDays, missionFacts, siteLabel } from "./missions";
import { type ActiveLocum, requireLocum } from "./profile";

/*
 * What a locum sees of the missions: open ones, whose first day has not passed, from a practice
 * whose page may still offer them. All of it is checked on read, never left to the job.
 */

/** Condition on alias `m`: its site is still a visible place of its practitioner. */
export const siteStillOffered = sql`exists (
	select 1 from directory.activities a join directory.sites x on x.id = a.site_id
	where a.practitioner_id = m.practitioner_id and a.site_id = m.site_id
		and a.removed_at is null and not a.hidden and x.removed_at is null
)`;

/** Open today, from a practice that may offer it: aliases `m` (missions) and `p`. */
export const offered = (nowMs: number): SQL => sql`(
	m.status = 'open' and m.starts_on >= ${todaySql(sql.raw("m.time_zone"), nowMs)}
	and ${practiceMayOffer} and ${siteStillOffered}
)`;

/** The site's position, or its town's centre; null when neither is known. */
export const missionPoint = sql`coalesce(s.location, pl.centroid)`;

/**
 * Condition on aliases `m` and `mm` (mission_matches): the match was computed for the days, the
 * rate and the place the mission has now.
 */
export const currentMatch = sql`(m.id = mm.mission_id and mm.revision >= m.terms_revision)`;

/** Condition on aliases `m` and `f`: the locum has given one of the mission's half-days already. */
export const engagedMeanwhile = sql`exists (
	select 1 from locum.mission_days d
	join locum.engagement_days g on g.profile_id = f.id and g.live and g.date = d.date
		and (g.part = d.part or 'full' in (g.part, d.part))
	where d.mission_id = m.id
)`;

/** Sorts after every real distance: a mission without a position is shown last, never hidden. */
const NO_DISTANCE = 2_147_483_647;

export interface MissionSearch {
	sort: "distance" | "start";
	/** Town to measure from instead of the profile's base. */
	placeId: number | null;
	/** Null: any distance. */
	radiusKm: number | null;
	/** First day on or after, last day on or before. */
	from: string | null;
	to: string | null;
	minRetrocession: number | null;
	minDailyCents: number | null;
	cursor: { meters: number; date: string; id: string } | null;
}

interface FoundMission {
	id: string;
	title: string | null;
	listingSlug: string;
	town: string | null;
	postcode: string | null;
	/** Null: neither the site nor the town has a position, or the person has no base town. */
	distanceKm: number | null;
	startsOn: string;
	endsOn: string;
	days: number;
	retrocessionPercent: number | null;
	dailyMinimumCents: number | null;
	urgent: boolean;
	refusal: ApplicationRefusal | null;
	application: ApplicationStatus | null;
}

/**
 * Open missions of the person's profession, by distance or by start. A student does not see those
 * that take registered practitioners only.
 */
export async function searchMissions(
	db: Database,
	userId: string,
	input: MissionSearch,
	nowMs: number,
) {
	const { standing, profile } = await requireLocum(db, userId, todayInParis(nowMs));
	const placeId = input.placeId ?? profile.basePlaceId;
	const meters = sql`coalesce(round(st_distance(${missionPoint}, base.point))::int, ${NO_DISTANCE}::int)`;
	const order =
		input.sort === "distance" ? sql`${meters}, m.starts_on, m.id` : sql`m.starts_on, m.id`;
	const after = !input.cursor
		? sql``
		: input.sort === "distance"
			? sql`and (${meters}, m.starts_on, m.id) > (${input.cursor.meters}::int, ${input.cursor.date}::date, ${input.cursor.id}::uuid)`
			: sql`and (m.starts_on, m.id) > (${input.cursor.date}::date, ${input.cursor.id}::uuid)`;
	const rows = await db.execute<{
		id: string;
		organization_id: string;
		profession_code: string;
		listing_slug: string;
		accepts_students: boolean;
		title: string | null;
		town: string | null;
		postcode: string | null;
		meters: number;
		starts_on: string;
		ends_on: string;
		time_zone: string;
		days: number;
		first_part: DayPart;
		retrocession_percent: string | null;
		daily_minimum_cents: number | null;
		application: ApplicationStatus | null;
	}>(sql`
		select m.id, m.organization_id, m.profession_code, m.listing_slug, m.accepts_students, m.title,
			coalesce(pl.name, s.commune_label) as town, s.postcode, ${meters} as meters,
			m.starts_on::text, m.ends_on::text, m.time_zone,
			(select count(*)::int from locum.mission_days d where d.mission_id = m.id) as days,
			(select d.part from locum.mission_days d
				where d.mission_id = m.id and d.date = m.starts_on) as first_part,
			m.retrocession_percent::text, m.daily_minimum_cents,
			(select a.status from locum.applications a
				where a.mission_id = m.id and a.profile_id = ${profile.id}
					and a.status in ('pending', 'accepted')) as application
		from locum.missions m
		join directory.practitioners p on p.id = m.practitioner_id
		join directory.sites s on s.id = m.site_id
		left join directory.places pl on pl.id = s.place_id
		cross join (
			select (select centroid from directory.places where id = ${placeId}::int) as point
		) base
		where m.profession_code = ${standing.professionCode} and ${offered(nowMs)}
			${standing.licence ? sql`and m.accepts_students` : sql``}
			${input.radiusKm === null ? sql`` : sql`and (${missionPoint} is null or base.point is null or st_dwithin(${missionPoint}, base.point, ${input.radiusKm * 1000}))`}
			${input.from ? sql`and m.starts_on >= ${input.from}::date` : sql``}
			${input.to ? sql`and m.ends_on <= ${input.to}::date` : sql``}
			${input.minRetrocession === null ? sql`` : sql`and m.retrocession_percent >= ${input.minRetrocession}`}
			${input.minDailyCents === null ? sql`` : sql`and m.daily_minimum_cents >= ${input.minDailyCents}`}
			${after}
		order by ${order}
		limit ${LOCUM_LIMITS.pageSize + 1}
	`);
	const page = [...rows].slice(0, LOCUM_LIMITS.pageSize);
	const items: FoundMission[] = page.map((row) => ({
		id: row.id,
		title: row.title,
		listingSlug: row.listing_slug,
		town: row.town,
		postcode: row.postcode,
		distanceKm: row.meters === NO_DISTANCE ? null : toKm(row.meters),
		startsOn: row.starts_on,
		endsOn: row.ends_on,
		days: row.days,
		retrocessionPercent:
			row.retrocession_percent === null ? null : Number(row.retrocession_percent),
		dailyMinimumCents: row.daily_minimum_cents,
		urgent: isUrgent({ date: row.starts_on, part: row.first_part }, row.time_zone, nowMs),
		refusal: refusalFor({ standing, profile }, row),
		application: row.application,
	}));
	const last = page.at(-1);
	return {
		items,
		nextCursor:
			rows.length > page.length && last
				? { meters: last.meters, date: last.starts_on, id: last.id }
				: null,
	};
}

/** The last mission of a page of "for you". */
export interface ForYouCursor {
	date: string;
	meters: number;
	id: string;
}

/**
 * The missions the job matched with the caller, the first to start first, then the nearest. The
 * job may lag behind: whatever can no longer be answered is left out on read.
 */
export async function missionsForYou(
	db: Database,
	input: { userId: string; cursor: ForYouCursor | null; nowMs: number },
) {
	const { profile, standing } = await requireLocum(db, input.userId, todayInParis(input.nowMs));
	const after = input.cursor
		? sql`and (m.starts_on, mm.meters, m.id)
			> (${input.cursor.date}::date, ${input.cursor.meters}::int, ${input.cursor.id}::uuid)`
		: sql``;
	const rows = await db.execute<{
		id: string;
		title: string | null;
		listing_slug: string;
		town: string | null;
		postcode: string | null;
		meters: number;
		fitting_days: number | null;
		starts_on: string;
		ends_on: string;
		time_zone: string;
		days: number;
		first_part: DayPart;
		retrocession_percent: string | null;
		daily_minimum_cents: number | null;
		application: ApplicationStatus | null;
		asked: boolean;
	}>(sql`
		select m.id, m.title, m.listing_slug, coalesce(pl.name, s.commune_label) as town, s.postcode,
			mm.meters, mm.fitting_days, m.starts_on::text, m.ends_on::text, m.time_zone,
			(select count(*)::int from locum.mission_days d where d.mission_id = m.id) as days,
			(select d.part from locum.mission_days d
				where d.mission_id = m.id and d.date = m.starts_on) as first_part,
			m.retrocession_percent::text, m.daily_minimum_cents,
			(select a.status from locum.applications a
				where a.mission_id = m.id and a.profile_id = f.id
					and a.status in ('pending', 'accepted')) as application,
			exists (select 1 from locum.proposals q where q.mission_id = m.id and q.profile_id = f.id
				and q.status = 'pending' and q.expires_at > ${at(input.nowMs)}) as asked
		from locum.mission_matches mm
		join locum.profiles f on f.id = mm.profile_id
		join locum.missions m on ${currentMatch}
		join directory.practitioners p on p.id = m.practitioner_id
		join directory.sites s on s.id = m.site_id
		left join directory.places pl on pl.id = s.place_id
		where f.id = ${profile.id}::uuid and ${offered(input.nowMs)} and not ${engagedMeanwhile}
			${standing.licence ? sql`and m.accepts_students and m.ends_on <= ${standing.licence.expiresOn}::date` : sql``}
			${after}
		order by m.starts_on, mm.meters, m.id
		limit ${LOCUM_LIMITS.pageSize + 1}
	`);
	const page = [...rows].slice(0, LOCUM_LIMITS.pageSize);
	const items = page.map((row) => ({
		id: row.id,
		title: row.title,
		listingSlug: row.listing_slug,
		town: row.town,
		postcode: row.postcode,
		distanceKm: toKm(row.meters),
		startsOn: row.starts_on,
		endsOn: row.ends_on,
		days: row.days,
		/** Null: the person marked no day at all. */
		fittingDays: row.fitting_days,
		retrocessionPercent:
			row.retrocession_percent === null ? null : Number(row.retrocession_percent),
		dailyMinimumCents: row.daily_minimum_cents,
		urgent: isUrgent({ date: row.starts_on, part: row.first_part }, row.time_zone, input.nowMs),
		application: row.application,
		/** The practice asked them directly and waits for an answer. */
		asked: row.asked,
	}));
	const last = page.at(-1);
	return {
		items,
		nextCursor:
			rows.length > page.length && last
				? { date: last.starts_on, meters: last.meters, id: last.id }
				: null,
	};
}

/** Whole kilometres, never 0 for another town a few streets away. */
export function toKm(meters: number): number {
	return Math.max(1, Math.round(meters / 1000));
}

const refusalFor = (
	{ standing }: ActiveLocum,
	mission: {
		profession_code: string;
		listing_slug: string;
		organization_id: string;
		accepts_students: boolean;
		ends_on: string;
	},
) =>
	applicationRefusal(standing, {
		professionCode: mission.profession_code,
		listingSlug: mission.listing_slug,
		organizationId: mission.organization_id,
		acceptsStudents: mission.accepts_students,
		endsOn: mission.ends_on,
	});

/** Whether a mission may be applied to or accepted now (aliases resolved here). */
export async function isOffered(db: Executor, missionId: string, nowMs: number): Promise<boolean> {
	const [row] = await db.execute<{ ok: boolean }>(sql`
		select ${offered(nowMs)} as ok
		from locum.missions m join directory.practitioners p on p.id = m.practitioner_id
		where m.id = ${missionId}::uuid
	`);
	return row?.ok === true;
}

/** Distance in metres between a town and a mission, null when either has no position. */
async function missionDistance(
	db: Executor,
	missionId: string,
	placeId: number | null,
): Promise<number | null> {
	if (placeId === null) return null;
	const [row] = await db.execute<{ meters: number | null }>(sql`
		select round(st_distance(
			${missionPoint}, (select centroid from directory.places where id = ${placeId}::int)
		))::int as meters
		from locum.missions m
		join directory.sites s on s.id = m.site_id
		left join directory.places pl on pl.id = s.place_id
		where m.id = ${missionId}::uuid
	`);
	return row?.meters ?? null;
}

/**
 * One mission as a locum sees it: an open one, or one they applied to or were asked to take,
 * whatever became of it.
 * Anything else answers NOT_FOUND: a draft does not exist for anyone but its practice.
 */
export async function missionForLocum(
	db: Database,
	userId: string,
	missionId: string,
	nowMs: number,
) {
	const [mission] = await db.select().from(locumMissions).where(eq(locumMissions.id, missionId));
	const today = mission ? todayIn(mission.timeZone, nowMs) : todayInParis(nowMs);
	const locum = await requireLocum(db, userId, today);
	if (!mission) throw new LocumError("NOT_FOUND");
	const [application] = await db.execute<{
		id: string;
		status: ApplicationStatus;
		reason: string | null;
		message: string | null;
		terms_revision: number;
	}>(sql`
		select id, status, reason, message, terms_revision from locum.applications
		where mission_id = ${mission.id} and profile_id = ${locum.profile.id}
		order by (status in ('pending', 'accepted')) desc, created_at desc
		limit 1
	`);
	const [proposal] = await db.execute<{
		id: string;
		status: ProposalStatus;
		reason: string | null;
		expires_at: number;
	}>(sql`
		select id, status, reason, extract(epoch from expires_at)::float8 * 1000 as expires_at
		from locum.proposals
		where mission_id = ${mission.id} and profile_id = ${locum.profile.id}
		order by created_at desc
		limit 1
	`);
	const open = await isOffered(db, mission.id, nowMs);
	if (!open && ((!application && !proposal) || mission.status === "draft")) {
		throw new LocumError("NOT_FOUND");
	}
	const [replaced] = await db.execute<{ name: string; slug: string }>(sql`
		select first_name || ' ' || last_name as name, slug from directory.practitioners
		where id = ${mission.practitionerId} and status = 'active' and withheld_at is null
	`);
	const meters = await missionDistance(db, mission.id, locum.profile.basePlaceId);
	const days = await missionDays(db, mission.id);
	return {
		...missionFacts(mission, days, nowMs),
		/** Open to applications right now, whatever the stored status says. */
		open,
		site: await siteLabel(db, mission.siteId),
		replaced: replaced ? { name: replaced.name, slug: replaced.slug } : null,
		distanceKm: meters === null ? null : toKm(meters),
		refusal: applicationRefusal(locum.standing, mission),
		/** Last day of the caller's licence when they are a student: what a refusal names. */
		licenceUntil: locum.standing.licence?.expiresOn ?? null,
		application: application
			? {
					id: application.id,
					status: application.status,
					reason: application.reason,
					message: application.message,
					termsCurrent: application.terms_revision === mission.termsRevision,
				}
			: null,
		/** The practice asked this person directly: the latest time it did. */
		proposal: proposal
			? {
					id: proposal.id,
					status: proposalStatusAt(
						{ status: proposal.status, expiresAt: proposal.expires_at },
						nowMs,
					),
					/** Null also when its time is over and the job has not written it yet. */
					reason: proposal.reason,
					expiresAt: new Date(proposal.expires_at),
					timeZone: mission.timeZone,
				}
			: null,
		practice: {
			organizationId: mission.organizationId,
			favourite: await isFavourite(db, "locum", {
				organizationId: mission.organizationId,
				profileId: locum.profile.id,
			}),
		},
	};
}
export type LocumMission = Awaited<ReturnType<typeof missionForLocum>>;
