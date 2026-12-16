import "server-only";
import {
	daysProblem,
	daysSpan,
	isUrgent,
	type LocumDay,
	type MissionEvent,
	type MissionStatus,
	missionAfter,
	missionStatusOn,
	proposalDeadline,
	sortDays,
} from "@apercura/core/locum";
import { timeZoneForDepartment } from "@apercura/core/time";
import type { Database } from "@apercura/db";
import {
	locumApplications,
	locumEngagements,
	locumMissionDays,
	locumMissions,
	locumProposals,
} from "@apercura/db/schema";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import type { MissionData } from "~/lib/locum-schema";
import { at } from "~/server/booking/sql-time";
import type { Executor, Transaction } from "~/server/db-executor";
import { todayIn } from "./clock";
import { closeProposals } from "./closing";
import { LOCUM_LIMITS } from "./config";
import { type MissionSite, missionSites, requireReplacedPractitioner } from "./eligibility";
import { LocumError } from "./errors";
import { missionPath, notice, tellLocums } from "./notices";

/*
 * A practice's missions. Every function takes the organization the membership middleware checked
 * and reaches only its rows. A change names the revision it was decided on and takes the mission's
 * row lock, so two people never overwrite each other.
 */

type MissionRow = typeof locumMissions.$inferSelect;

const statusOf = (mission: MissionRow) => mission.status as MissionStatus;

export async function missionDays(db: Executor, missionId: string): Promise<LocumDay[]> {
	const rows = await db
		.select({ date: locumMissionDays.date, part: locumMissionDays.part })
		.from(locumMissionDays)
		.where(eq(locumMissionDays.missionId, missionId))
		.orderBy(asc(locumMissionDays.date));
	return rows as LocumDay[];
}

/** The organization's mission under its row lock, at the revision the caller saw. */
export async function lockMission(
	tx: Transaction,
	input: { organizationId: string; missionId: string; revision: number },
): Promise<MissionRow> {
	const [mission] = await tx
		.select()
		.from(locumMissions)
		.where(
			and(
				eq(locumMissions.id, input.missionId),
				eq(locumMissions.organizationId, input.organizationId),
			),
		)
		.for("update");
	if (!mission) throw new LocumError("NOT_FOUND");
	if (mission.revision !== input.revision) throw new LocumError("STALE_REVISION");
	return mission;
}

/** The next status, an open mission past its first day counting as expired. */
function next(mission: MissionRow, event: MissionEvent, nowMs: number): MissionStatus {
	const status = missionStatusOn(
		{ status: statusOf(mission), startsOn: mission.startsOn },
		todayIn(mission.timeZone, nowMs),
	);
	if (status === "expired") throw new LocumError("MISSION_EXPIRED");
	const after = missionAfter(status, event);
	if (!after) throw new LocumError("TRANSITION_REFUSED");
	return after;
}

function siteTimeZone(site: MissionSite): string {
	try {
		return timeZoneForDepartment(site.departmentCode ?? "");
	} catch {
		throw new LocumError("SITE_NOT_LOCATED");
	}
}

/** Checks the form against the practice's own page and places: what the row will hold. */
async function checkedMission(
	tx: Transaction,
	organizationId: string,
	data: MissionData,
	nowMs: number,
) {
	const practitioner = await requireReplacedPractitioner(tx, organizationId);
	const site = (await missionSites(tx, practitioner.id)).find((row) => row.id === data.siteId);
	if (!site) throw new LocumError("UNKNOWN_SITE");
	const timeZone = siteTimeZone(site);
	const days = sortDays(data.days);
	const problem = daysProblem(days, todayIn(timeZone, nowMs));
	if (problem) throw new LocumError(problem === "past" ? "PAST_DAYS" : "INVALID_DAYS");
	const { days: _days, ...terms } = data;
	return {
		days,
		values: {
			...terms,
			...daysSpan(days),
			practitionerId: practitioner.id,
			professionCode: practitioner.professionCode,
			listingSlug: practitioner.listingSlug,
			timeZone,
		},
	};
}

async function writeDays(tx: Transaction, missionId: string, days: readonly LocumDay[]) {
	await tx.delete(locumMissionDays).where(eq(locumMissionDays.missionId, missionId));
	await tx.insert(locumMissionDays).values(days.map((day) => ({ missionId, ...day })));
}

/** A new draft: nobody outside the practice sees it. */
export async function createMission(
	db: Database,
	input: { organizationId: string; data: MissionData; nowMs: number },
) {
	return db.transaction(async (tx) => {
		const { days, values } = await checkedMission(
			tx,
			input.organizationId,
			input.data,
			input.nowMs,
		);
		const [created] = await tx
			.insert(locumMissions)
			.values({ ...values, organizationId: input.organizationId })
			.returning({ id: locumMissions.id, revision: locumMissions.revision });
		if (!created) throw new Error("Mission not inserted");
		await writeDays(tx, created.id, days);
		return created;
	});
}

const dayKeys = (days: readonly LocumDay[]) => days.map((day) => `${day.date}:${day.part}`).join();

/**
 * Edits a draft or an open mission. When the days, the rate or the place change, the applications
 * already received were sent for something else: `termsRevision` moves, and each locum confirms
 * before the practice can accept them.
 */
export async function updateMission(
	db: Database,
	input: {
		organizationId: string;
		missionId: string;
		revision: number;
		data: MissionData;
		nowMs: number;
	},
) {
	return db.transaction(async (tx) => {
		const mission = await lockMission(tx, input);
		next(mission, "edit", input.nowMs);
		const { days, values } = await checkedMission(
			tx,
			input.organizationId,
			input.data,
			input.nowMs,
		);
		const revision = mission.revision + 1;
		const termsChanged =
			mission.siteId !== values.siteId ||
			mission.retrocessionPercent !== values.retrocessionPercent ||
			mission.dailyMinimumCents !== values.dailyMinimumCents ||
			dayKeys(await missionDays(tx, mission.id)) !== dayKeys(days);
		await tx
			.update(locumMissions)
			.set({
				...values,
				revision,
				matchedAt: null,
				...(termsChanged ? { termsRevision: revision } : {}),
			})
			.where(eq(locumMissions.id, mission.id));
		if (termsChanged) {
			await writeDays(tx, mission.id, days);
			await shortenProposals(tx, { id: mission.id, timeZone: values.timeZone }, days, input.nowMs);
		}
		return { id: mission.id, revision };
	});
}

/** A proposal never outlives the start of the first day, also when that day comes forward. */
async function shortenProposals(
	tx: Transaction,
	mission: { id: string; timeZone: string },
	[firstDay]: readonly LocumDay[],
	nowMs: number,
) {
	if (!firstDay) return;
	const deadline = proposalDeadline(firstDay, mission.timeZone, nowMs);
	await tx
		.update(locumProposals)
		.set({ expiresAt: sql`least(${locumProposals.expiresAt}, ${at(deadline)})` })
		.where(and(eq(locumProposals.missionId, mission.id), eq(locumProposals.status, "pending")));
}

/** Opens a draft, or a filled mission whose engagement was cancelled, to applications. */
export async function openMission(
	db: Database,
	input: {
		organizationId: string;
		missionId: string;
		revision: number;
		event: "publish" | "reopen";
		nowMs: number;
	},
) {
	return db.transaction(async (tx) => {
		const mission = await lockMission(tx, input);
		const status = next(mission, input.event, input.nowMs);
		const practitioner = await requireReplacedPractitioner(tx, input.organizationId);
		if (practitioner.id !== mission.practitionerId) throw new LocumError("PRACTICE_NOT_ELIGIBLE");
		const sites = await missionSites(tx, practitioner.id);
		if (!sites.some((site) => site.id === mission.siteId)) throw new LocumError("UNKNOWN_SITE");
		if (mission.startsOn < todayIn(mission.timeZone, input.nowMs))
			throw new LocumError("PAST_DAYS");
		if (input.event === "reopen" && (await liveEngagementOf(tx, mission.id))) {
			throw new LocumError("TRANSITION_REFUSED");
		}
		const revision = mission.revision + 1;
		await tx
			.update(locumMissions)
			.set({ status, revision, publishedAt: new Date(input.nowMs), matchedAt: null })
			.where(eq(locumMissions.id, mission.id));
		return { id: mission.id, revision };
	});
}

/** Withdraws a mission; its pending applications and proposals are closed, and their people told. */
export async function cancelMission(
	db: Database,
	input: { organizationId: string; missionId: string; revision: number; nowMs: number },
) {
	return db.transaction(async (tx) => {
		const mission = await lockMission(tx, input);
		const status = next(mission, "cancel", input.nowMs);
		// A confirmed replacement is an agreement with someone: it is ended as such, never by this.
		if (await liveEngagementOf(tx, mission.id)) throw new LocumError("TRANSITION_REFUSED");
		const revision = mission.revision + 1;
		await tx
			.update(locumMissions)
			.set({ status, revision })
			.where(eq(locumMissions.id, mission.id));
		const applicants = await tx
			.update(locumApplications)
			.set({
				status: "rejected",
				reason: "mission_cancelled",
				decidedAt: new Date(input.nowMs),
			})
			.where(
				and(eq(locumApplications.missionId, mission.id), eq(locumApplications.status, "pending")),
			)
			.returning({ profileId: locumApplications.profileId });
		const asked = await closeProposals(tx, [mission.id], "mission_cancelled", input.nowMs);
		await tellLocums(
			tx,
			[...applicants.map((row) => row.profileId), ...asked],
			notice(
				"locum_mission_withdrawn",
				mission,
				{
					path: missionPath(mission.id),
					dedupeKey: `locum-mission:${mission.id}:${revision}:withdrawn`,
				},
				input.nowMs,
			),
		);
		return { id: mission.id, revision };
	});
}

async function liveEngagementOf(db: Executor, missionId: string) {
	const [row] = await db
		.select({ id: locumEngagements.id })
		.from(locumEngagements)
		.where(
			and(
				eq(locumEngagements.missionId, missionId),
				sql`${locumEngagements.status} <> 'cancelled'`,
			),
		);
	return row ?? null;
}

/** What the form needs before anything is typed: whom it is for and where. */
export async function missionFormData(db: Database, organizationId: string) {
	const practitioner = await requireReplacedPractitioner(db, organizationId);
	const sites = await missionSites(db, practitioner.id);
	return {
		practitioner: {
			name: practitioner.name,
			professionCode: practitioner.professionCode,
			listingSlug: practitioner.listingSlug,
			civilityCode: practitioner.civilityCode,
		},
		sites: sites.map(({ departmentCode: _department, ...site }) => site),
	};
}

/** The facts of a mission every screen prints. */
export function missionFacts(mission: MissionRow, days: readonly LocumDay[], nowMs: number) {
	const status = missionStatusOn(
		{ status: statusOf(mission), startsOn: mission.startsOn },
		todayIn(mission.timeZone, nowMs),
	);
	const first = days[0];
	return {
		id: mission.id,
		status,
		revision: mission.revision,
		title: mission.title,
		description: mission.description,
		professionCode: mission.professionCode,
		listingSlug: mission.listingSlug,
		retrocessionPercent: mission.retrocessionPercent,
		dailyMinimumCents: mission.dailyMinimumCents,
		software: mission.software,
		patientsPerDay: mission.patientsPerDay,
		homeVisits: mission.homeVisits,
		secretariat: mission.secretariat,
		housing: mission.housing,
		onCall: mission.onCall,
		acceptsStudents: mission.acceptsStudents,
		startsOn: mission.startsOn,
		endsOn: mission.endsOn,
		days: [...days],
		urgent: status === "open" && first !== undefined && isUrgent(first, mission.timeZone, nowMs),
	};
}

interface MissionSiteLabel {
	name: string | null;
	addressLine: string | null;
	postcode: string | null;
	town: string | null;
}

/** The place as printed, also once it is hidden or gone from the registry. */
export async function siteLabel(
	db: Executor,
	siteId: number | null,
): Promise<MissionSiteLabel | null> {
	if (siteId === null) return null;
	const [row] = await db.execute<{
		name: string | null;
		address_line: string | null;
		postcode: string | null;
		town: string | null;
	}>(sql`
		select coalesce(s.name, s.finess_name) as name,
			coalesce(s.geo_address_line, s.address_line) as address_line, s.postcode,
			coalesce(pl.name, s.commune_label) as town
		from directory.sites s left join directory.places pl on pl.id = s.place_id
		where s.id = ${siteId}
	`);
	return row
		? { name: row.name, addressLine: row.address_line, postcode: row.postcode, town: row.town }
		: null;
}

/** One of the practice's missions, with the replacement it led to. Null when it is not theirs. */
export async function practiceMission(
	db: Database,
	input: { organizationId: string; missionId: string; nowMs: number },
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
	const [engagement] = await db
		.select({
			id: locumEngagements.id,
			status: locumEngagements.status,
			locumName: locumEngagements.locumName,
		})
		.from(locumEngagements)
		.where(eq(locumEngagements.missionId, mission.id))
		.orderBy(sql`(${locumEngagements.status} = 'cancelled')`, desc(locumEngagements.createdAt))
		.limit(1);
	const days = await missionDays(db, mission.id);
	return {
		...missionFacts(mission, days, input.nowMs),
		siteId: mission.siteId,
		site: await siteLabel(db, mission.siteId),
		engagement: engagement
			? {
					id: engagement.id,
					locumName: engagement.locumName,
					cancelled: engagement.status === "cancelled",
				}
			: null,
	};
}
export type PracticeMission = Awaited<ReturnType<typeof practiceMission>>;

/** Where a list stopped: the last row's date and id. */
export interface DateCursor {
	date: string;
	id: string;
}

/** The practice's missions, latest start first, with the applications waiting for an answer. */
export async function practiceMissions(
	db: Database,
	input: { organizationId: string; cursor: DateCursor | null; nowMs: number },
) {
	const rows = await db.execute<{
		id: string;
		status: MissionStatus;
		title: string | null;
		listing_slug: string;
		starts_on: string;
		ends_on: string;
		time_zone: string;
		town: string | null;
		days: number;
		pending: number;
		reopenable: boolean;
	}>(sql`
		select m.id, m.status, m.title, m.listing_slug, m.starts_on::text, m.ends_on::text,
			m.time_zone, coalesce(pl.name, s.commune_label) as town,
			(select count(*)::int from locum.mission_days d where d.mission_id = m.id) as days,
			(select count(*)::int from locum.applications a
				where a.mission_id = m.id and a.status = 'pending') as pending,
			(m.status = 'filled' and not exists (
				select 1 from locum.engagements e where e.mission_id = m.id and e.status <> 'cancelled'
			)) as reopenable
		from locum.missions m
		left join directory.sites s on s.id = m.site_id
		left join directory.places pl on pl.id = s.place_id
		where m.organization_id = ${input.organizationId}
			${input.cursor ? sql`and (m.starts_on, m.id) < (${input.cursor.date}::date, ${input.cursor.id}::uuid)` : sql``}
		order by m.starts_on desc, m.id desc
		limit ${LOCUM_LIMITS.pageSize + 1}
	`);
	const items = [...rows].slice(0, LOCUM_LIMITS.pageSize).map((row) => ({
		id: row.id,
		status: missionStatusOn(
			{ status: row.status, startsOn: row.starts_on },
			todayIn(row.time_zone, input.nowMs),
		),
		title: row.title,
		listingSlug: row.listing_slug,
		startsOn: row.starts_on,
		endsOn: row.ends_on,
		town: row.town,
		days: row.days,
		pending: row.pending,
		/** The replacement was cancelled: the mission waits to be reopened or withdrawn. */
		reopenable: row.reopenable,
	}));
	return { items, nextCursor: cursorAfter(rows.length, items) };
}

/** The cursor of the next page of a list sorted by start, or null on the last one. */
export function cursorAfter(
	found: number,
	items: readonly { id: string; startsOn: string }[],
): DateCursor | null {
	const last = items.at(-1);
	return found > items.length && last ? { date: last.startsOn, id: last.id } : null;
}
