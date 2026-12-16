import "server-only";
import {
	applicationRefusal,
	contactsVisible,
	type EngagementStatus,
	engagementStatusOn,
	type LocumDay,
	missionStatusOn,
	type ProposalStatus,
	proposalStatusAt,
} from "@apercura/core/locum";
import type { Database } from "@apercura/db";
import {
	locumApplications,
	locumEngagementDays,
	locumEngagements,
	locumMissions,
	locumProposals,
} from "@apercura/db/schema";
import { and, asc, eq, type SQL, sql } from "drizzle-orm";
import { isExclusionViolation } from "~/server/booking/errors";
import type { Executor, Transaction } from "~/server/db-executor";
import { lockProfile, matchAgain, refusalError } from "./applications";
import { todayIn, todayInParis } from "./clock";
import { closeProposals } from "./closing";
import { LOCUM_LIMITS } from "./config";
import {
	departmentName,
	locumPerson,
	locumStanding,
	missionSites,
	requireReplacedPractitioner,
	type StudentColumns,
	type StudentNote,
	studentColumns,
	studentNote,
} from "./eligibility";
import { LocumError } from "./errors";
import { isFavourite } from "./favourites";
import { endHandover } from "./handover/ending";
import { cursorAfter, type DateCursor, missionDays } from "./missions";
import {
	engagementPath,
	missionPath,
	notice,
	tellLocums,
	tellOtherSide,
	tellPractice,
} from "./notices";
import { ownProfileId, requireLocum } from "./profile";

/*
 * Engagements: the two sides agreed. Whoever says yes last, the practice to an application or the
 * locum to a proposal, the same transaction runs under the mission's and the locum's locks; the
 * database refuses a half-day given twice (`engagement_days_no_overlap`) whatever happens here.
 */

type AcceptResult =
	| { status: "confirmed"; engagementId: string }
	/** The locum is already engaged on these dates, elsewhere: nothing more is said about it. */
	| { status: "unavailable"; dates: string[] };

/** The mission and the locum an acceptance is about. */
interface Pair {
	missionId: string;
	profileId: string;
}

/**
 * The practice accepts an application. The mission must be open at the revision the practice saw,
 * the application must agree to its present terms, and both sides must still be eligible.
 */
export async function acceptApplication(
	db: Database,
	input: { organizationId: string; applicationId: string; revision: number; nowMs: number },
): Promise<AcceptResult> {
	const [target] = await db
		.select({ missionId: locumApplications.missionId, profileId: locumApplications.profileId })
		.from(locumApplications)
		.innerJoin(locumMissions, eq(locumMissions.id, locumApplications.missionId))
		.where(
			and(
				eq(locumApplications.id, input.applicationId),
				eq(locumMissions.organizationId, input.organizationId),
			),
		);
	if (!target) throw new LocumError("NOT_FOUND");
	return engage(db, {
		...target,
		side: "practice",
		nowMs: input.nowMs,
		async checkOffer(tx, mission) {
			if (mission.revision !== input.revision) throw new LocumError("STALE_REVISION");
			const [application] = await tx
				.select()
				.from(locumApplications)
				.where(eq(locumApplications.id, input.applicationId))
				.for("update");
			if (application?.status !== "pending") throw new LocumError("APPLICATION_CLOSED");
			if (application.termsRevision !== mission.termsRevision) {
				throw new LocumError("TERMS_CHANGED");
			}
		},
	});
}

/**
 * The locum accepts a proposal: the practice agreed by sending it. The first to accept has the
 * mission, at the terms they were shown.
 */
export async function acceptProposal(
	db: Database,
	input: { userId: string; proposalId: string; revision: number; nowMs: number },
): Promise<AcceptResult> {
	const [target] = await db
		.select({
			missionId: locumProposals.missionId,
			profileId: locumProposals.profileId,
			timeZone: locumMissions.timeZone,
		})
		.from(locumProposals)
		.innerJoin(locumMissions, eq(locumMissions.id, locumProposals.missionId))
		.where(eq(locumProposals.id, input.proposalId));
	const today = target ? todayIn(target.timeZone, input.nowMs) : todayInParis(input.nowMs);
	const { profile } = await requireLocum(db, input.userId, today);
	if (target?.profileId !== profile.id) throw new LocumError("NOT_FOUND");
	return engage(db, {
		missionId: target.missionId,
		profileId: target.profileId,
		side: "locum",
		nowMs: input.nowMs,
		async checkOffer(tx, mission) {
			const [proposal] = await tx
				.select()
				.from(locumProposals)
				.where(eq(locumProposals.id, input.proposalId))
				.for("update");
			const status = proposal
				? proposalStatusAt(
						{
							status: proposal.status as ProposalStatus,
							expiresAt: proposal.expiresAt.getTime(),
						},
						input.nowMs,
					)
				: "closed";
			if (status !== "pending") throw new LocumError("PROPOSAL_CLOSED");
			if (input.revision < mission.termsRevision) throw new LocumError("STALE_REVISION");
		},
	});
}

interface Acceptance extends Pair {
	/** Who says yes: the other side is the one to tell. */
	side: "practice" | "locum";
	nowMs: number;
	/** Under the locks, whether what is accepted still stands; throws when it does not. */
	checkOffer: (tx: Transaction, mission: typeof locumMissions.$inferSelect) => Promise<void>;
}

async function engage(db: Database, input: Acceptance): Promise<AcceptResult> {
	try {
		return await db.transaction((tx) => accept(tx, input));
	} catch (error) {
		if (!isExclusionViolation(error)) throw error;
		return { status: "unavailable", dates: await takenDates(db, input) };
	}
}

async function accept(tx: Transaction, input: Acceptance): Promise<AcceptResult> {
	const [mission] = await tx
		.select()
		.from(locumMissions)
		.where(eq(locumMissions.id, input.missionId))
		.for("update");
	if (!mission) throw new LocumError("NOT_FOUND");
	const today = todayIn(mission.timeZone, input.nowMs);
	const status = missionStatusOn(
		{ status: mission.status as "open", startsOn: mission.startsOn },
		today,
	);
	if (status === "expired") throw new LocumError("MISSION_EXPIRED");
	if (status !== "open") throw new LocumError("MISSION_NOT_OPEN");

	const profile = await lockProfile(tx, input.profileId);
	await input.checkOffer(tx, mission);

	const practitioner = await requireReplacedPractitioner(tx, mission.organizationId);
	if (practitioner.id !== mission.practitionerId) throw new LocumError("PRACTICE_NOT_ELIGIBLE");
	const site = (await missionSites(tx, practitioner.id)).find((row) => row.id === mission.siteId);
	if (!site) throw new LocumError("UNKNOWN_SITE");
	const locum = profile?.active
		? await locumStanding(tx, profile.userId, today, profile.practitionerId)
		: null;
	if (!profile || !locum) throw new LocumError("LOCUM_NOT_ELIGIBLE");
	const refusal = applicationRefusal(locum, mission);
	if (refusal === "students" || refusal === "licence") throw refusalError(refusal, locum);
	if (refusal) throw new LocumError("LOCUM_NOT_ELIGIBLE");

	const [engagement] = await tx
		.insert(locumEngagements)
		.values({
			missionId: mission.id,
			organizationId: mission.organizationId,
			profileId: profile.id,
			locumName: locum.name,
			studentCouncilCode: locum.licence?.councilCode ?? null,
			studentLicenceUntil: locum.licence?.expiresOn ?? null,
			replacedName: practitioner.name,
			organizationName: practitioner.organizationName,
			siteName: site.name,
			addressLine: site.addressLine,
			postcode: site.postcode,
			town: site.town,
			professionCode: mission.professionCode,
			listingSlug: mission.listingSlug,
			title: mission.title,
			description: mission.description,
			retrocessionPercent: mission.retrocessionPercent,
			dailyMinimumCents: mission.dailyMinimumCents,
			software: mission.software,
			patientsPerDay: mission.patientsPerDay,
			homeVisits: mission.homeVisits,
			secretariat: mission.secretariat,
			housing: mission.housing,
			onCall: mission.onCall,
			startsOn: mission.startsOn,
			endsOn: mission.endsOn,
			timeZone: mission.timeZone,
		})
		.returning({ id: locumEngagements.id });
	if (!engagement) throw new Error("Engagement not inserted");
	const days = await missionDays(tx, mission.id);
	await tx
		.insert(locumEngagementDays)
		.values(days.map((day) => ({ engagementId: engagement.id, profileId: profile.id, ...day })));

	const applicants = await closeAnswers(tx, mission, profile.id, input.nowMs);
	await tx
		.update(locumMissions)
		.set({ status: "filled", revision: mission.revision + 1 })
		.where(eq(locumMissions.id, mission.id));
	await matchAgain(tx, profile.id);

	const path = engagementPath(engagement.id);
	if (input.side === "practice") {
		await tellLocums(
			tx,
			[profile.id],
			notice(
				"locum_application_accepted",
				mission,
				{ path, dedupeKey: `locum-engagement:${engagement.id}:confirmed` },
				input.nowMs,
			),
		);
	} else {
		await tellPractice(
			tx,
			mission.organizationId,
			notice(
				"locum_proposal_accepted",
				mission,
				{ path, dedupeKey: `locum-engagement:${engagement.id}:confirmed` },
				input.nowMs,
			),
		);
	}
	await tellLocums(
		tx,
		applicants,
		notice(
			"locum_mission_filled",
			mission,
			{
				path: missionPath(mission.id),
				dedupeKey: `locum-mission:${mission.id}:${mission.revision}:filled`,
			},
			input.nowMs,
		),
	);
	return { status: "confirmed", engagementId: engagement.id };
}

/**
 * Settles what was waiting for an answer on a mission that found its locum: their application and
 * their proposal are both accepted, the others' are closed. Returns the profiles of the others.
 */
async function closeAnswers(
	tx: Transaction,
	mission: { id: string; termsRevision: number },
	profileId: string,
	nowMs: number,
): Promise<string[]> {
	const decidedAt = new Date(nowMs);
	const pendingApplication = and(
		eq(locumApplications.missionId, mission.id),
		eq(locumApplications.status, "pending"),
	);
	await tx
		.update(locumApplications)
		.set({ status: "accepted", decidedAt, termsRevision: mission.termsRevision })
		.where(and(pendingApplication, eq(locumApplications.profileId, profileId)));
	await tx
		.update(locumProposals)
		.set({ status: "accepted", decidedAt })
		.where(
			and(
				eq(locumProposals.missionId, mission.id),
				eq(locumProposals.status, "pending"),
				eq(locumProposals.profileId, profileId),
			),
		);
	const applicants = await tx
		.update(locumApplications)
		.set({ status: "rejected", reason: "filled", decidedAt })
		.where(pendingApplication)
		.returning({ profileId: locumApplications.profileId });
	const asked = await closeProposals(tx, [mission.id], "filled", nowMs);
	return [...applicants.map((row) => row.profileId), ...asked];
}

/** The mission's dates on which the locum is already engaged. */
async function takenDates(db: Executor, { missionId, profileId }: Pair): Promise<string[]> {
	const rows = await db.execute<{ date: string }>(sql`
		select distinct d.date::text as date
		from locum.mission_days d
		join locum.engagement_days g on g.profile_id = ${profileId}::uuid and g.live
			and g.date = d.date and (g.part = d.part or 'full' in (g.part, d.part))
		where d.mission_id = ${missionId}::uuid
		order by 1
	`);
	return [...rows].map((row) => row.date);
}

/** Which side of an engagement the caller is, as the procedure established it. */
export type EngagementParty =
	| { side: "practice"; organizationId: string }
	| { side: "locum"; userId: string };

export async function partyCondition(db: Executor, party: EngagementParty): Promise<SQL> {
	return party.side === "practice"
		? eq(locumEngagements.organizationId, party.organizationId)
		: eq(locumEngagements.profileId, await ownProfileId(db, party.userId));
}

/**
 * Either side ends a replacement that is not over, with a reason the other reads. The half-days
 * are free again at once, and the practice may reopen the mission at its new revision. What was
 * handed over is taken back: the caller expires the pages returned.
 */
export async function cancelEngagement(
	db: Database,
	input: { party: EngagementParty; engagementId: string; reason: string; nowMs: number },
) {
	return db.transaction(async (tx) => {
		const mine = and(
			eq(locumEngagements.id, input.engagementId),
			await partyCondition(tx, input.party),
		);
		const [found] = await tx
			.select({
				missionId: locumEngagements.missionId,
				profileId: locumEngagements.profileId,
			})
			.from(locumEngagements)
			.where(mine);
		if (!found) throw new LocumError("NOT_FOUND");
		if (found.missionId) {
			await tx
				.select({ id: locumMissions.id })
				.from(locumMissions)
				.where(eq(locumMissions.id, found.missionId))
				.for("update");
		}
		// The days it frees may suit other missions.
		if (found.profileId) await matchAgain(tx, found.profileId);
		const [engagement] = await tx.select().from(locumEngagements).where(mine).for("update");
		if (!engagement) throw new LocumError("NOT_FOUND");
		const status = engagementStatusOn(
			{ status: engagement.status as EngagementStatus, endsOn: engagement.endsOn },
			todayIn(engagement.timeZone, input.nowMs),
		);
		if (status !== "confirmed") throw new LocumError("TRANSITION_REFUSED");
		const now = new Date(input.nowMs);
		await tx
			.update(locumEngagements)
			.set({
				status: "cancelled",
				cancelledAt: now,
				cancelledBy: input.party.side,
				cancelCause: "requested",
				cancelReason: input.reason,
			})
			.where(eq(locumEngagements.id, engagement.id));
		await tx
			.update(locumEngagementDays)
			.set({ live: false })
			.where(eq(locumEngagementDays.engagementId, engagement.id));
		await tellOtherSide(tx, engagement, input.party.side, input.nowMs);
		const handedOver = await endHandover(tx, { engagementId: engagement.id }, "cancelled");
		if (!engagement.missionId) return handedOver;
		await tx
			.update(locumApplications)
			.set(
				input.party.side === "locum"
					? { status: "withdrawn", decidedAt: now }
					: { status: "rejected", reason: "engagement_cancelled", decidedAt: now },
			)
			.where(
				and(
					eq(locumApplications.missionId, engagement.missionId),
					eq(locumApplications.status, "accepted"),
				),
			);
		await tx
			.update(locumProposals)
			.set({ status: "closed", reason: "engagement_cancelled", decidedAt: now })
			.where(
				and(
					eq(locumProposals.missionId, engagement.missionId),
					eq(locumProposals.status, "accepted"),
				),
			);
		await tx
			.update(locumMissions)
			.set({ revision: sql`${locumMissions.revision} + 1` })
			.where(eq(locumMissions.id, engagement.missionId));
		return handedOver;
	});
}

/** The terms, the days and, while they may be read, the other side's contact details. */
export async function engagement(
	db: Database,
	input: { party: EngagementParty; engagementId: string; nowMs: number },
) {
	const [row] = await db
		.select()
		.from(locumEngagements)
		.where(and(eq(locumEngagements.id, input.engagementId), await partyCondition(db, input.party)));
	if (!row) throw new LocumError("NOT_FOUND");
	const days = await db
		.select({ date: locumEngagementDays.date, part: locumEngagementDays.part })
		.from(locumEngagementDays)
		.where(eq(locumEngagementDays.engagementId, row.id))
		.orderBy(asc(locumEngagementDays.date));
	const dates = { status: row.status as EngagementStatus, endsOn: row.endsOn };
	const today = todayIn(row.timeZone, input.nowMs);
	const visible = contactsVisible(dates, today);
	const other = input.party.side === "practice" ? row.profileId : row.organizationId;
	return {
		id: row.id,
		side: input.party.side,
		status: engagementStatusOn(dates, today),
		missionId: row.missionId,
		/** The other side, for the caller's favourites; null once it left. */
		other: other
			? {
					id: other,
					favourite: await isFavourite(db, input.party.side, {
						organizationId: row.organizationId,
						profileId: row.profileId,
					}),
				}
			: null,
		locumName: row.locumName,
		student: await engagedStudent(db, row, input.nowMs),
		replacedName: row.replacedName,
		organizationName: row.organizationName,
		site: {
			name: row.siteName,
			addressLine: row.addressLine,
			postcode: row.postcode,
			town: row.town,
		},
		title: row.title,
		description: row.description,
		professionCode: row.professionCode,
		listingSlug: row.listingSlug,
		retrocessionPercent: row.retrocessionPercent,
		dailyMinimumCents: row.dailyMinimumCents,
		software: row.software,
		patientsPerDay: row.patientsPerDay,
		homeVisits: row.homeVisits,
		secretariat: row.secretariat,
		housing: row.housing,
		onCall: row.onCall,
		startsOn: row.startsOn,
		endsOn: row.endsOn,
		days: days as LocumDay[],
		cancelled: row.cancelledAt
			? {
					at: row.cancelledAt,
					by: row.cancelledBy,
					cause: row.cancelCause,
					reason: row.cancelReason,
				}
			: null,
		/** Null once the replacement is cancelled or 30 days after its end, or the account is gone. */
		contacts: visible
			? input.party.side === "practice"
				? await locumContacts(db, row.profileId)
				: await practiceContacts(db, row.organizationId)
			: null,
	};
}

/**
 * What both sides read of a student's licence: as it was that day, then as it is now while the
 * replacement is not over (renewed, or ended before the last day).
 */
async function engagedStudent(
	db: Executor,
	row: typeof locumEngagements.$inferSelect,
	nowMs: number,
): Promise<StudentNote | null> {
	if (!row.studentLicenceUntil || !row.studentCouncilCode) return null;
	const [then] = await db.execute<{ council: string }>(
		sql`select ${departmentName(sql`${row.studentCouncilCode}::text`)} as council`,
	);
	const past = {
		until: row.studentLicenceUntil,
		council: then?.council ?? row.studentCouncilCode,
		ended: false,
	};
	const [person] = await db.execute<StudentColumns>(sql`
		select ${studentColumns} from locum.profiles f cross join ${locumPerson}
		where f.id = ${row.profileId}::uuid
	`);
	const now = person ? studentNote(person, nowMs) : null;
	const over = row.status !== "confirmed" || row.endsOn < todayIn(row.timeZone, nowMs);
	return now && !over ? { ...now, ended: now.ended || now.until < row.endsOn } : past;
}

export type Engagement = Awaited<ReturnType<typeof engagement>>;

export interface Contacts {
	email: string;
	phone: string | null;
}

async function locumContacts(db: Executor, profileId: string | null): Promise<Contacts | null> {
	if (!profileId) return null;
	const [row] = await db.execute<{ email: string; phone: string | null }>(sql`
		select u.email, f.phone from locum.profiles f join directory."user" u on u.id = f.user_id
		where f.id = ${profileId}::uuid
	`);
	return row ? { email: row.email, phone: row.phone } : null;
}

/** The practice's owner: the account that answers for it. */
export async function practiceContacts(
	db: Executor,
	organizationId: string | null,
): Promise<Contacts | null> {
	if (!organizationId) return null;
	const [row] = await db.execute<{ email: string }>(sql`
		select u.email from directory.member m join directory."user" u on u.id = m.user_id
		where m.organization_id = ${organizationId}
			and 'owner' = any (regexp_split_to_array(m.role, '\\s*,\\s*'))
		order by m.created_at, m.id
		limit 1
	`);
	return row ? { email: row.email, phone: null } : null;
}

/** The caller's own replacements, latest start first. */
export async function myEngagements(
	db: Database,
	input: { userId: string; cursor: DateCursor | null; nowMs: number },
) {
	const profileId = await ownProfileId(db, input.userId);
	const rows = await db.execute<{
		id: string;
		status: EngagementStatus;
		title: string | null;
		listing_slug: string;
		replaced_name: string;
		town: string | null;
		starts_on: string;
		ends_on: string;
		time_zone: string;
		days: number;
	}>(sql`
		select e.id, e.status, e.title, e.listing_slug, e.replaced_name, e.town, e.starts_on::text,
			e.ends_on::text, e.time_zone,
			(select count(*)::int from locum.engagement_days d where d.engagement_id = e.id) as days
		from locum.engagements e
		where e.profile_id = ${profileId}::uuid
			${input.cursor ? sql`and (e.starts_on, e.id) < (${input.cursor.date}::date, ${input.cursor.id}::uuid)` : sql``}
		order by e.starts_on desc, e.id desc
		limit ${LOCUM_LIMITS.pageSize + 1}
	`);
	const items = [...rows].slice(0, LOCUM_LIMITS.pageSize).map((row) => ({
		id: row.id,
		status: engagementStatusOn(
			{ status: row.status, endsOn: row.ends_on },
			todayIn(row.time_zone, input.nowMs),
		),
		title: row.title,
		listingSlug: row.listing_slug,
		replacedName: row.replaced_name,
		town: row.town,
		startsOn: row.starts_on,
		endsOn: row.ends_on,
		days: row.days,
	}));
	return { items, nextCursor: cursorAfter(rows.length, items) };
}
