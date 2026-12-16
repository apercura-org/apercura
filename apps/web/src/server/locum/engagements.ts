import "server-only";
import {
	contactsVisible,
	type EngagementStatus,
	engagementStatusOn,
	type LocumDay,
	missionStatusOn,
} from "@apercura/core/locum";
import type { Database } from "@apercura/db";
import {
	locumApplications,
	locumEngagementDays,
	locumEngagements,
	locumMissions,
} from "@apercura/db/schema";
import { and, asc, eq, type SQL, sql } from "drizzle-orm";
import { isExclusionViolation } from "~/server/booking/errors";
import type { Executor, Transaction } from "~/server/db-executor";
import { lockProfile } from "./applications";
import { todayIn } from "./clock";
import { LOCUM_LIMITS } from "./config";
import { locumStanding, missionSites, requireReplacedPractitioner } from "./eligibility";
import { LocumError } from "./errors";
import { cursorAfter, type DateCursor, missionDays } from "./missions";
import { ownProfileId } from "./profile";

/*
 * Engagements: the two sides agreed. Accepting is one transaction under the mission's and the
 * locum's locks; the database refuses a half-day given twice (`engagement_days_no_overlap`)
 * whatever happens here.
 */

type AcceptResult =
	| { status: "confirmed"; engagementId: string }
	/** The locum is already engaged on these dates, elsewhere: nothing more is said about it. */
	| { status: "unavailable"; dates: string[] };

/**
 * The practice accepts an application. The mission must be open at the revision the practice saw,
 * the application must agree to its present terms, and both sides must still be eligible.
 */
export async function acceptApplication(
	db: Database,
	input: { organizationId: string; applicationId: string; revision: number; nowMs: number },
): Promise<AcceptResult> {
	try {
		return await db.transaction((tx) => accept(tx, input));
	} catch (error) {
		if (!isExclusionViolation(error)) throw error;
		return { status: "unavailable", dates: await takenDates(db, input.applicationId) };
	}
}

async function accept(
	tx: Transaction,
	input: { organizationId: string; applicationId: string; revision: number; nowMs: number },
): Promise<AcceptResult> {
	const [target] = await tx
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

	const [mission] = await tx
		.select()
		.from(locumMissions)
		.where(eq(locumMissions.id, target.missionId))
		.for("update");
	if (!mission) throw new LocumError("NOT_FOUND");
	const status = missionStatusOn(
		{ status: mission.status as "open", startsOn: mission.startsOn },
		todayIn(mission.timeZone, input.nowMs),
	);
	if (status === "expired") throw new LocumError("MISSION_EXPIRED");
	if (status !== "open") throw new LocumError("MISSION_NOT_OPEN");
	if (mission.revision !== input.revision) throw new LocumError("STALE_REVISION");

	const profile = await lockProfile(tx, target.profileId);
	const [application] = await tx
		.select()
		.from(locumApplications)
		.where(eq(locumApplications.id, input.applicationId))
		.for("update");
	if (application?.status !== "pending") throw new LocumError("APPLICATION_CLOSED");
	if (application.termsRevision !== mission.termsRevision) throw new LocumError("TERMS_CHANGED");

	const practitioner = await requireReplacedPractitioner(tx, input.organizationId);
	if (practitioner.id !== mission.practitionerId) throw new LocumError("PRACTICE_NOT_ELIGIBLE");
	const site = (await missionSites(tx, practitioner.id)).find((row) => row.id === mission.siteId);
	if (!site) throw new LocumError("UNKNOWN_SITE");
	const locum = profile?.active
		? await locumStanding(tx, profile.userId, profile.practitionerId)
		: null;
	if (!profile || !locum || locum.professionCode !== mission.professionCode) {
		throw new LocumError("LOCUM_NOT_ELIGIBLE");
	}

	const [engagement] = await tx
		.insert(locumEngagements)
		.values({
			missionId: mission.id,
			organizationId: input.organizationId,
			profileId: profile.id,
			locumName: locum.name,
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

	const decidedAt = new Date(input.nowMs);
	await tx
		.update(locumApplications)
		.set({ status: "accepted", decidedAt })
		.where(eq(locumApplications.id, application.id));
	await tx
		.update(locumApplications)
		.set({ status: "rejected", reason: "filled", decidedAt })
		.where(
			and(eq(locumApplications.missionId, mission.id), eq(locumApplications.status, "pending")),
		);
	await tx
		.update(locumMissions)
		.set({ status: "filled", revision: mission.revision + 1 })
		.where(eq(locumMissions.id, mission.id));
	return { status: "confirmed", engagementId: engagement.id };
}

/** The mission's dates on which the applicant is already engaged. */
async function takenDates(db: Executor, applicationId: string): Promise<string[]> {
	const rows = await db.execute<{ date: string }>(sql`
		select distinct d.date::text as date
		from locum.applications a
		join locum.mission_days d on d.mission_id = a.mission_id
		join locum.engagement_days g on g.profile_id = a.profile_id and g.live and g.date = d.date
			and (g.part = d.part or 'full' in (g.part, d.part))
		where a.id = ${applicationId}::uuid
		order by 1
	`);
	return [...rows].map((row) => row.date);
}

/** Which side of an engagement the caller is, as the procedure established it. */
type EngagementParty =
	| { side: "practice"; organizationId: string }
	| { side: "locum"; userId: string };

async function partyCondition(db: Executor, party: EngagementParty): Promise<SQL> {
	return party.side === "practice"
		? eq(locumEngagements.organizationId, party.organizationId)
		: eq(locumEngagements.profileId, await ownProfileId(db, party.userId));
}

/**
 * Either side ends a replacement that is not over, with a reason the other reads. The half-days
 * are free again at once, and the practice may reopen the mission at its new revision.
 */
export async function cancelEngagement(
	db: Database,
	input: { party: EngagementParty; engagementId: string; reason: string; nowMs: number },
) {
	await db.transaction(async (tx) => {
		const mine = and(
			eq(locumEngagements.id, input.engagementId),
			await partyCondition(tx, input.party),
		);
		const [found] = await tx
			.select({ missionId: locumEngagements.missionId })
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
		if (!engagement.missionId) return;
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
			.update(locumMissions)
			.set({ revision: sql`${locumMissions.revision} + 1` })
			.where(eq(locumMissions.id, engagement.missionId));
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
	return {
		id: row.id,
		side: input.party.side,
		status: engagementStatusOn(dates, today),
		missionId: row.missionId,
		locumName: row.locumName,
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
async function practiceContacts(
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
