import "server-only";
import {
	type ApplicationRefusal,
	type ApplicationStatus,
	applicationRefusal,
	type LocumDay,
	missionStatusOn,
	namesSoftware,
	overlappingDates,
} from "@apercura/core/locum";
import type { Database } from "@apercura/db";
import { locumApplications, locumMissions, locumProfiles } from "@apercura/db/schema";
import { and, eq, sql } from "drizzle-orm";
import { isUniqueViolation } from "~/server/booking/errors";
import type { Executor, Transaction } from "~/server/db-executor";
import { todayIn } from "./clock";
import { LOCUM_LIMITS } from "./config";
import {
	type LocumStanding,
	locumPerson,
	type StudentColumns,
	studentColumns,
	studentNote,
} from "./eligibility";
import { LocumError, type LocumErrorCode } from "./errors";
import { missionPath, notice, tellLocums, tellPractice } from "./notices";
import { ownProfileId, requireLocum } from "./profile";
import { isOffered, toKm } from "./search";

/*
 * Applications. Locks are always taken in the same order (the mission, the profile, the
 * application), here and in `engagements.ts` and `lifecycle.ts`: two decisions never wait for
 * each other.
 */

const REFUSALS: Record<ApplicationRefusal, LocumErrorCode> = {
	own_practice: "OWN_PRACTICE",
	profession: "WRONG_PROFESSION",
	specialty: "WRONG_SPECIALTY",
	students: "STUDENTS_REFUSED",
	licence: "LICENCE_ENDS",
};

/** The refusal as an error; a licence that ends too early is named by its last day. */
export function refusalError(refusal: ApplicationRefusal, { licence }: LocumStanding): LocumError {
	return new LocumError(REFUSALS[refusal], refusal === "licence" ? licence?.expiresOn : undefined);
}

/** Serialises what one locum commits to; the row itself is not changed. */
export async function lockProfile(tx: Transaction, profileId: string) {
	const [profile] = await tx
		.select()
		.from(locumProfiles)
		.where(eq(locumProfiles.id, profileId))
		.for("no key update");
	return profile ?? null;
}

/**
 * Makes the job compare the profile with the open missions again: the days it can give changed.
 * Takes the profile's lock, like `lockProfile`.
 */
export async function matchAgain(tx: Transaction, profileId: string) {
	await tx
		.update(locumProfiles)
		.set({ revision: sql`${locumProfiles.revision} + 1` })
		.where(eq(locumProfiles.id, profileId));
}

/** Answers an open mission, once. The terms the person read are named by their revision. */
export async function applyToMission(
	db: Database,
	input: {
		userId: string;
		missionId: string;
		/** Revision of the mission the person saw. */
		revision: number;
		message: string | null;
		nowMs: number;
	},
) {
	try {
		return await db.transaction(async (tx) => {
			// Shared: a practice closing or filling the mission waits, other applicants do not.
			const [mission] = await tx
				.select()
				.from(locumMissions)
				.where(eq(locumMissions.id, input.missionId))
				.for("share");
			if (!mission || mission.status === "draft") throw new LocumError("NOT_FOUND");
			const locum = await requireLocum(tx, input.userId, todayIn(mission.timeZone, input.nowMs));
			const refusal = applicationRefusal(locum.standing, mission);
			if (refusal) throw refusalError(refusal, locum.standing);
			if (
				missionStatusOn(
					{ status: mission.status as "open", startsOn: mission.startsOn },
					todayIn(mission.timeZone, input.nowMs),
				) === "expired"
			) {
				throw new LocumError("MISSION_EXPIRED");
			}
			if (!(await isOffered(tx, mission.id, input.nowMs))) throw new LocumError("MISSION_NOT_OPEN");
			if (input.revision < mission.termsRevision) throw new LocumError("STALE_REVISION");
			const [declined] = await tx
				.select({ id: locumApplications.id })
				.from(locumApplications)
				.where(
					and(
						eq(locumApplications.missionId, mission.id),
						eq(locumApplications.profileId, locum.profile.id),
						eq(locumApplications.reason, "declined"),
					),
				)
				.limit(1);
			if (declined) throw new LocumError("DECLINED");
			const [created] = await tx
				.insert(locumApplications)
				.values({
					missionId: mission.id,
					profileId: locum.profile.id,
					termsRevision: mission.termsRevision,
					message: input.message,
				})
				.returning({ id: locumApplications.id });
			if (!created) throw new Error("Application not inserted");
			await tellPractice(
				tx,
				mission.organizationId,
				notice(
					"locum_application_received",
					mission,
					{
						path: missionPath(mission.id),
						dedupeKey: `locum-application:${created.id}:received`,
					},
					input.nowMs,
				),
			);
			return created;
		});
	} catch (error) {
		if (isUniqueViolation(error, "applications_one_live_uq")) {
			throw new LocumError("ALREADY_APPLIED");
		}
		throw error;
	}
}

/** Takes back an application the practice has not answered. */
export async function withdrawApplication(
	db: Database,
	input: { userId: string; applicationId: string; nowMs: number },
) {
	const profileId = await ownProfileId(db, input.userId);
	const updated = await db
		.update(locumApplications)
		.set({ status: "withdrawn", decidedAt: new Date(input.nowMs) })
		.where(
			and(
				eq(locumApplications.id, input.applicationId),
				eq(locumApplications.profileId, profileId),
				eq(locumApplications.status, "pending"),
			),
		)
		.returning({ id: locumApplications.id });
	if (updated.length === 0) throw new LocumError("APPLICATION_CLOSED");
}

/** The locum agrees to the mission as it now stands, after the practice changed its terms. */
export async function confirmTerms(
	db: Database,
	input: { userId: string; applicationId: string; revision: number; nowMs: number },
) {
	const profileId = await ownProfileId(db, input.userId);
	await db.transaction(async (tx) => {
		const [found] = await tx
			.select({ missionId: locumApplications.missionId })
			.from(locumApplications)
			.where(
				and(
					eq(locumApplications.id, input.applicationId),
					eq(locumApplications.profileId, profileId),
				),
			);
		if (!found) throw new LocumError("NOT_FOUND");
		const [mission] = await tx
			.select()
			.from(locumMissions)
			.where(eq(locumMissions.id, found.missionId))
			.for("share");
		if (!mission) throw new LocumError("NOT_FOUND");
		if (input.revision < mission.termsRevision) throw new LocumError("STALE_REVISION");
		// The new days may come after the licence the person applied with.
		const today = todayIn(mission.timeZone, input.nowMs);
		const { standing } = await requireLocum(tx, input.userId, today);
		const refusal = applicationRefusal(standing, mission);
		if (refusal) throw refusalError(refusal, standing);
		const updated = await tx
			.update(locumApplications)
			.set({ termsRevision: mission.termsRevision })
			.where(
				and(eq(locumApplications.id, input.applicationId), eq(locumApplications.status, "pending")),
			)
			.returning({ id: locumApplications.id });
		if (updated.length === 0) throw new LocumError("APPLICATION_CLOSED");
	});
}

/** The practice declines one application. */
export async function declineApplication(
	db: Database,
	input: { organizationId: string; applicationId: string; nowMs: number },
) {
	await db.transaction(async (tx) => {
		const [declined] = await tx.execute<{
			profile_id: string;
			mission_id: string;
			starts_on: string;
			time_zone: string;
		}>(sql`
			update locum.applications a
			set status = 'rejected', reason = 'declined', decided_at = now(), updated_at = now()
			from locum.missions m
			where a.id = ${input.applicationId}::uuid and a.status = 'pending'
				and m.id = a.mission_id and m.organization_id = ${input.organizationId}
			returning a.profile_id, m.id as mission_id, m.starts_on::text, m.time_zone
		`);
		if (!declined) throw new LocumError("APPLICATION_CLOSED");
		await tellLocums(
			tx,
			[declined.profile_id],
			notice(
				"locum_application_declined",
				{ startsOn: declined.starts_on, timeZone: declined.time_zone },
				{
					path: missionPath(declined.mission_id),
					dedupeKey: `locum-application:${input.applicationId}:declined`,
				},
				input.nowMs,
			),
		);
	});
}

/**
 * The applications to one of the practice's missions, closed ones included: the person's name,
 * page, town, distance and message, with the software and presentation of their profile, which no
 * other query gives to a practice. Their e-mail and phone are not here: they follow a confirmed
 * engagement.
 */
export async function missionApplications(
	db: Database,
	input: { organizationId: string; missionId: string; nowMs: number },
) {
	const rows = await db.execute<
		StudentColumns & {
			id: string;
			profile_id: string;
			favourite: boolean;
			status: ApplicationStatus;
			reason: string | null;
			message: string | null;
			name: string;
			slug: string | null;
			listing_slug: string | null;
			civility_code: string | null;
			town: string | null;
			meters: number | null;
			software: string[];
			mission_software: string | null;
			presentation: string | null;
			terms_current: boolean;
			created_at: string;
		}
	>(sql`
		select a.id, f.id as profile_id, ${studentColumns},
			exists (
				select 1 from locum.favourite_locums k
				where k.organization_id = m.organization_id and k.profile_id = f.id
			) as favourite,
			a.status, a.reason, a.message, lp.first_name || ' ' || lp.last_name as name,
			lp.slug, lp.listing_slug, lp.civility_code, base.name as town,
			round(st_distance(coalesce(s.location, pl.centroid), base.centroid))::int as meters,
			f.software, m.software as mission_software, f.presentation,
			a.terms_revision = m.terms_revision as terms_current,
			to_char(a.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as created_at
		from locum.applications a
		join locum.missions m on m.id = a.mission_id
		join locum.profiles f on f.id = a.profile_id
		cross join ${locumPerson}
		left join directory.places base on base.id = f.base_place_id
		left join directory.sites s on s.id = m.site_id
		left join directory.places pl on pl.id = s.place_id
		where a.mission_id = ${input.missionId}::uuid and m.organization_id = ${input.organizationId}
		order by (a.status = 'accepted') desc, (a.status = 'pending') desc, a.created_at, a.id
	`);
	return [...rows].map((row) => ({
		id: row.id,
		/** For the practice's own list of favourites. */
		profileId: row.profile_id,
		favourite: row.favourite,
		status: row.status,
		reason: row.reason,
		message: row.message,
		name: row.name,
		slug: row.slug,
		student: studentNote(row, input.nowMs),
		listingSlug: row.listing_slug,
		civilityCode: row.civility_code,
		town: row.town,
		distanceKm: row.meters === null ? null : toKm(row.meters),
		software: row.software.map((name) => ({
			name,
			usedByMission: namesSoftware(row.mission_software, name),
		})),
		presentation: row.presentation,
		/** False: the terms changed since, the locum has not confirmed them yet. */
		termsCurrent: row.terms_current,
		createdAt: new Date(row.created_at),
	}));
}

/** The half-days the profile has given, its replacements not being cancelled. */
export async function engagedDays(db: Executor, profileId: string): Promise<LocumDay[]> {
	const rows = await db.execute<{ date: string; part: LocumDay["part"] }>(sql`
		select date::text, part from locum.engagement_days
		where profile_id = ${profileId}::uuid and live
	`);
	return [...rows];
}

/** The caller's applications, latest first, saying which pending ones now clash with a replacement. */
export async function myApplications(
	db: Database,
	input: { userId: string; cursor: { at: string; id: string } | null; nowMs: number },
) {
	const profileId = await ownProfileId(db, input.userId);
	const rows = await db.execute<{
		id: string;
		status: ApplicationStatus;
		reason: string | null;
		created_at: string;
		mission_id: string;
		mission_status: "open";
		title: string | null;
		listing_slug: string;
		town: string | null;
		starts_on: string;
		ends_on: string;
		time_zone: string;
		terms_current: boolean;
		days: LocumDay[] | null;
	}>(sql`
		select a.id, a.status, a.reason, a.created_at::text, m.id as mission_id,
			m.status as mission_status, m.title, m.listing_slug,
			coalesce(pl.name, s.commune_label) as town, m.starts_on::text, m.ends_on::text, m.time_zone,
			a.terms_revision = m.terms_revision as terms_current,
			(select json_agg(json_build_object('date', d.date, 'part', d.part) order by d.date)
				from locum.mission_days d where d.mission_id = m.id) as days
		from locum.applications a
		join locum.missions m on m.id = a.mission_id
		left join directory.sites s on s.id = m.site_id
		left join directory.places pl on pl.id = s.place_id
		where a.profile_id = ${profileId}::uuid
			${input.cursor ? sql`and (a.created_at, a.id) < (${input.cursor.at}::timestamptz, ${input.cursor.id}::uuid)` : sql``}
		order by a.created_at desc, a.id desc
		limit ${LOCUM_LIMITS.pageSize + 1}
	`);
	const given = await engagedDays(db, profileId);
	const page = [...rows].slice(0, LOCUM_LIMITS.pageSize);
	const items = page.map((row) => {
		const expired =
			row.status === "pending" &&
			missionStatusOn(
				{ status: row.mission_status, startsOn: row.starts_on },
				todayIn(row.time_zone, input.nowMs),
			) === "expired";
		const status: ApplicationStatus = expired ? "rejected" : row.status;
		return {
			id: row.id,
			missionId: row.mission_id,
			status,
			reason: expired ? "mission_expired" : row.reason,
			title: row.title,
			listingSlug: row.listing_slug,
			town: row.town,
			startsOn: row.starts_on,
			endsOn: row.ends_on,
			termsCurrent: row.terms_current,
			/** Dates the person has given to another practice since they applied. */
			conflicts: status === "pending" ? overlappingDates(row.days ?? [], given) : [],
		};
	});
	const last = page.at(-1);
	return {
		items,
		nextCursor: rows.length > page.length && last ? { at: last.created_at, id: last.id } : null,
	};
}
