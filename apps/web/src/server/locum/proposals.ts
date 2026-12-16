import "server-only";
import {
	type DayPart,
	type LocumDay,
	overlappingDates,
	type ProposalDelay,
	type ProposalStatus,
	proposalExpiresAt,
	proposalStatusAt,
} from "@apercura/core/locum";
import type { Database } from "@apercura/db";
import { locumMissions, locumProposals } from "@apercura/db/schema";
import { and, eq, sql } from "drizzle-orm";
import { at } from "~/server/booking/sql-time";
import type { Transaction } from "~/server/db-executor";
import { engagedDays } from "./applications";
import { missionLocums } from "./candidates";
import { closeProposals } from "./closing";
import { LOCUM_LIMITS } from "./config";
import { locumPerson, type StudentColumns, studentColumns, studentNote } from "./eligibility";
import { LocumError } from "./errors";
import { lockMission, missionDays } from "./missions";
import { missionPath, notice, tellLocums, tellPractice } from "./notices";
import { ownProfileId } from "./profile";
import { isOffered, toKm } from "./search";

/*
 * Direct proposals: a practice asks one or several locums to take a mission it published. The
 * practice has agreed by asking, so the first locum who accepts has it (`acceptProposal` in
 * engagements.ts, the same transaction as an application). Locks are taken in the module's
 * order: the mission, the profile, the proposal.
 */

/** Epoch milliseconds of a column, for the statuses derived on read. */
const ms = (column: string) => sql`extract(epoch from ${sql.raw(column)})::float8 * 1000`;

/**
 * Proposes a mission to some of the locums `missionLocums` shows. Those who no longer suit it, or
 * were asked already, are left out and counted, never an error: the list moved meanwhile.
 */
export async function sendProposals(
	db: Database,
	input: {
		organizationId: string;
		missionId: string;
		revision: number;
		profileIds: readonly string[];
		delayHours: ProposalDelay;
		nowMs: number;
	},
) {
	const asked = [...new Set(input.profileIds)];
	return db.transaction(async (tx) => {
		const mission = await lockMission(tx, input);
		if (!(await isOffered(tx, mission.id, input.nowMs))) throw new LocumError("MISSION_NOT_OPEN");
		const { items } = await missionLocums(tx, { ...input, cursor: null, only: asked });
		const to = items.filter((locum) => locum.refusal === null).map((locum) => locum.profileId);
		if (to.length === 0) {
			await refuseEndedLicence(tx, mission, asked);
			return { sent: 0, skipped: asked.length };
		}

		// Counted on the rows, under a lock of the practice's own: one request may hold several.
		await tx.execute(sql`
			select pg_advisory_xact_lock(hashtextextended(${`locum-proposals:${input.organizationId}`}, 0))
		`);
		const { max, windowSeconds } = LOCUM_LIMITS.proposalsPerOrganization;
		const [sent] = await tx.execute<{ count: number }>(sql`
			select count(*)::int as count from locum.proposals q
			join locum.missions m on m.id = q.mission_id
			where m.organization_id = ${input.organizationId}
				and q.created_at > ${at(input.nowMs - windowSeconds * 1000)}
		`);
		if ((sent?.count ?? 0) + to.length > max) throw new LocumError("PROPOSAL_LIMIT");

		const [firstDay] = await missionDays(tx, mission.id);
		if (!firstDay) throw new Error("Mission without a day");
		await closeProposals(tx, [mission.id], "expired", input.nowMs, "lapsed");
		const createdAt = new Date(input.nowMs);
		const [first] = await tx
			.insert(locumProposals)
			.values(
				to.map((profileId) => ({
					missionId: mission.id,
					profileId,
					expiresAt: new Date(
						proposalExpiresAt(firstDay, mission.timeZone, input.delayHours, input.nowMs),
					),
					createdAt,
				})),
			)
			.returning({ id: locumProposals.id });
		await tellLocums(
			tx,
			to,
			notice(
				"locum_proposal_received",
				mission,
				{ path: missionPath(mission.id), dedupeKey: `locum-proposal:${first?.id}:received` },
				input.nowMs,
			),
		);
		return { sent: to.length, skipped: asked.length - to.length };
	});
}

/**
 * Nobody could be asked: when the reason is a student's licence that ends before the mission does,
 * the practice is told so, with the day.
 */
async function refuseEndedLicence(
	tx: Transaction,
	mission: { id: string },
	profileIds: readonly string[],
) {
	const [short] = await tx.execute<{ until: string }>(sql`
		select lp.licence_until::text as until
		from locum.profiles f cross join ${locumPerson}
		join locum.missions m on m.id = ${mission.id}::uuid
		where f.id in (${sql.join(
			profileIds.map((id) => sql`${id}::uuid`),
			sql`, `,
		)}) and lp.licence_until < m.ends_on
		order by lp.licence_until desc limit 1
	`);
	if (short) throw new LocumError("LICENCE_ENDS", short.until);
}

/** The locum says no: the practice reads it, and never asks them again for this mission. */
export async function declineProposal(
	db: Database,
	input: { userId: string; proposalId: string; nowMs: number },
) {
	const profileId = await ownProfileId(db, input.userId);
	await db.transaction(async (tx) => {
		const [declined] = await tx
			.update(locumProposals)
			.set({ status: "declined", decidedAt: new Date(input.nowMs) })
			.where(
				and(
					eq(locumProposals.id, input.proposalId),
					eq(locumProposals.profileId, profileId),
					eq(locumProposals.status, "pending"),
					sql`${locumProposals.expiresAt} > ${at(input.nowMs)}`,
				),
			)
			.returning({ id: locumProposals.id, missionId: locumProposals.missionId });
		if (!declined) throw new LocumError("PROPOSAL_CLOSED");
		const [mission] = await tx
			.select()
			.from(locumMissions)
			.where(eq(locumMissions.id, declined.missionId));
		if (!mission) throw new LocumError("NOT_FOUND");
		await tellPractice(
			tx,
			mission.organizationId,
			notice(
				"locum_proposal_declined",
				mission,
				{ path: missionPath(mission.id), dedupeKey: `locum-proposal:${declined.id}:declined` },
				input.nowMs,
			),
		);
	});
}

/** What a practice proposed for one of its missions, latest first: who, until when, the answer. */
export async function missionProposals(
	db: Database,
	input: { organizationId: string; missionId: string; nowMs: number },
) {
	const rows = await db.execute<
		StudentColumns & {
			id: string;
			status: ProposalStatus;
			reason: string | null;
			expires_at: number;
			time_zone: string;
			name: string;
			slug: string | null;
			listing_slug: string | null;
			civility_code: string | null;
			town: string | null;
			meters: number | null;
		}
	>(sql`
		select q.id, q.status, q.reason, ${ms("q.expires_at")} as expires_at, m.time_zone,
			${studentColumns}, lp.first_name || ' ' || lp.last_name as name, lp.slug,
			lp.listing_slug, lp.civility_code, base.name as town,
			round(st_distance(coalesce(s.location, pl.centroid), base.centroid))::int as meters
		from locum.proposals q
		join locum.missions m on m.id = q.mission_id
		join locum.profiles f on f.id = q.profile_id
		cross join ${locumPerson}
		left join directory.places base on base.id = f.base_place_id
		left join directory.sites s on s.id = m.site_id
		left join directory.places pl on pl.id = s.place_id
		where q.mission_id = ${input.missionId}::uuid and m.organization_id = ${input.organizationId}
		order by (q.status = 'accepted') desc, q.created_at desc, q.id
	`);
	return [...rows].map((row) => {
		const status = proposalStatusAt({ status: row.status, expiresAt: row.expires_at }, input.nowMs);
		return {
			id: row.id,
			status,
			reason: status === "closed" ? (row.reason ?? "expired") : null,
			expiresAt: new Date(row.expires_at),
			timeZone: row.time_zone,
			name: row.name,
			slug: row.slug,
			student: studentNote(row, input.nowMs),
			listingSlug: row.listing_slug,
			civilityCode: row.civility_code,
			town: row.town,
			distanceKm: row.meters === null ? null : toKm(row.meters),
		};
	});
}

/** The missions proposed to the caller, latest first, with the dates they have given since. */
export async function myProposals(
	db: Database,
	input: { userId: string; cursor: { at: string; id: string } | null; nowMs: number },
) {
	const profileId = await ownProfileId(db, input.userId);
	const rows = await db.execute<{
		id: string;
		status: ProposalStatus;
		reason: string | null;
		expires_at: number;
		created_at: string;
		mission_id: string;
		title: string | null;
		listing_slug: string;
		town: string | null;
		starts_on: string;
		ends_on: string;
		time_zone: string;
		days: { date: string; part: DayPart }[] | null;
	}>(sql`
		select q.id, q.status, q.reason, ${ms("q.expires_at")} as expires_at, q.created_at::text,
			m.id as mission_id, m.title, m.listing_slug, coalesce(pl.name, s.commune_label) as town,
			m.starts_on::text, m.ends_on::text, m.time_zone,
			(select json_agg(json_build_object('date', d.date, 'part', d.part) order by d.date)
				from locum.mission_days d where d.mission_id = m.id) as days
		from locum.proposals q
		join locum.missions m on m.id = q.mission_id
		left join directory.sites s on s.id = m.site_id
		left join directory.places pl on pl.id = s.place_id
		where q.profile_id = ${profileId}::uuid
			${input.cursor ? sql`and (q.created_at, q.id) < (${input.cursor.at}::timestamptz, ${input.cursor.id}::uuid)` : sql``}
		order by q.created_at desc, q.id desc
		limit ${LOCUM_LIMITS.pageSize + 1}
	`);
	const given: LocumDay[] = await engagedDays(db, profileId);
	const page = [...rows].slice(0, LOCUM_LIMITS.pageSize);
	const items = page.map((row) => {
		const status = proposalStatusAt({ status: row.status, expiresAt: row.expires_at }, input.nowMs);
		return {
			id: row.id,
			missionId: row.mission_id,
			status,
			reason: status === "closed" ? (row.reason ?? "expired") : null,
			expiresAt: new Date(row.expires_at),
			timeZone: row.time_zone,
			title: row.title,
			listingSlug: row.listing_slug,
			town: row.town,
			startsOn: row.starts_on,
			endsOn: row.ends_on,
			days: row.days?.length ?? 0,
			/** Dates the person has given to another practice: accepting would be refused. */
			conflicts: status === "pending" ? overlappingDates(row.days ?? [], given) : [],
		};
	});
	const last = page.at(-1);
	return {
		items,
		nextCursor: rows.length > page.length && last ? { at: last.created_at, id: last.id } : null,
	};
}
