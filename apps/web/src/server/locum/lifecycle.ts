import "server-only";
import type { Database } from "@apercura/db";
import { locumApplications, locumMissions, locumProfiles } from "@apercura/db/schema";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { at } from "~/server/booking/sql-time";
import type { Executor, Transaction } from "~/server/db-executor";
import { LOCUM_RETENTION, retentionMonths } from "~/server/retention-config";
import { todaySql } from "./clock";
import { closeProposals } from "./closing";
import { locumEnabled } from "./config";
import { contractKept, endContracts, exportContracts, remindCouncils } from "./contract-lifecycle";
import { expireAgendaAccess } from "./handover/access";
import { endHandover } from "./handover/ending";
import {
	expireLicences,
	exportLicences,
	profilesWithoutLicence,
	purgeLicences,
	remindLicences,
} from "./licence-lifecycle";
import { alertLocums, matchLocums } from "./matching";
import {
	exportMessages,
	leaveAsLocum,
	leaveAsPractice,
	purgeConversations,
} from "./message-lifecycle";
import { tellOtherSide } from "./notices";
import { endStatements, exportStatements } from "./statement-lifecycle";

/*
 * What happens to replacements when a person or a practice leaves, and with time. None of it
 * reads FEATURE_LOCUM: switching the feature off never leaves personal data behind.
 */

/** Ends the confirmed engagements that are not over and frees their days, on one side's account. */
async function cancelLiveEngagements(
	tx: Transaction,
	scope: ReturnType<typeof sql>,
	by: {
		side: "practice" | "locum";
		cause: "account_closed" | "practice_closed" | "page_transferred";
	},
	nowMs: number,
) {
	// Their days are free again: the profiles first, which keeps the module's lock order.
	await tx.execute(sql`
		update locum.profiles set revision = revision + 1
		where id in (
			select e.profile_id from locum.engagements e
			where ${scope} and e.status = 'confirmed'
				and e.ends_on >= ${todaySql(sql.raw("e.time_zone"), nowMs)}
		)
	`);
	const cancelled = await tx.execute<{
		id: string;
		organization_id: string | null;
		profile_id: string | null;
		starts_on: string;
		time_zone: string;
	}>(sql`
		update locum.engagements e
		set status = 'cancelled', cancelled_at = ${at(nowMs)}, cancelled_by = ${by.side},
			cancel_cause = ${by.cause}, updated_at = now()
		where ${scope} and e.status = 'confirmed'
			and e.ends_on >= ${todaySql(sql.raw("e.time_zone"), nowMs)}
		returning e.id, e.organization_id, e.profile_id, e.starts_on::text, e.time_zone
	`);
	const ids = [...cancelled].map((row) => row.id);
	if (ids.length > 0) {
		await tx.execute(sql`
			update locum.engagement_days set live = false
			where engagement_id in (${sql.join(
				ids.map((id) => sql`${id}::uuid`),
				sql`, `,
			)})
		`);
	}
	for (const row of cancelled) {
		await tellOtherSide(
			tx,
			{
				id: row.id,
				organizationId: row.organization_id,
				profileId: row.profile_id,
				startsOn: row.starts_on,
				timeZone: row.time_zone,
			},
			by.side,
			nowMs,
		);
	}
	return ids.length;
}

/**
 * A practice closes: its missions are withdrawn, the applications it received and the proposals it
 * sent are closed, and its confirmed engagements that are not over are cancelled. Neither side
 * keeps the other in mind any more, and what the practice wrote to locums is erased. The
 * organization's own deletion then removes the missions; past engagements keep the names they
 * copied until their retention, with their concluded contracts and accepted statements.
 */
export async function closeLocumPractice(
	tx: Transaction,
	{ organizationId, nowMs }: { organizationId: string; nowMs: number },
) {
	const missions = await tx
		.select({ id: locumMissions.id })
		.from(locumMissions)
		.where(
			and(
				eq(locumMissions.organizationId, organizationId),
				inArray(locumMissions.status, ["draft", "open", "filled"]),
			),
		)
		.orderBy(asc(locumMissions.id))
		.for("update");
	const engagements = await cancelLiveEngagements(
		tx,
		sql`e.organization_id = ${organizationId}`,
		{ side: "practice", cause: "practice_closed" },
		nowMs,
	);
	await endHandover(tx, { organizationId }, "closed");
	await tx.execute(sql`
		delete from locum.favourite_locums where organization_id = ${organizationId}
	`);
	await tx.execute(sql`
		delete from locum.favourite_practices where organization_id = ${organizationId}
	`);
	await endStatements(tx, {
		engagements: sql`e.organization_id = ${organizationId}`,
		billedOrganizations: sql`(${organizationId})`,
	});
	await endContracts(tx, sql`e.organization_id = ${organizationId}`, "practice");
	await leaveAsPractice(tx, organizationId);
	if (missions.length === 0) return { missions: 0, engagements };
	const ids = missions.map((mission) => mission.id);
	const decidedAt = new Date(nowMs);
	await tx
		.update(locumApplications)
		.set({ status: "rejected", reason: "mission_cancelled", decidedAt })
		.where(and(inArray(locumApplications.missionId, ids), eq(locumApplications.status, "pending")));
	await closeProposals(tx, ids, "mission_cancelled", nowMs);
	const withdrawn = await tx.execute(sql`
		update locum.missions m
		set status = 'cancelled', revision = m.revision + 1, updated_at = now()
		where m.organization_id = ${organizationId} and m.status in ('draft', 'open', 'filled')
			and not exists (
				select 1 from locum.engagements e where e.mission_id = m.id and e.status <> 'cancelled'
			)
	`);
	await tx.execute(sql`
		update locum.applications a
		set status = 'rejected', reason = 'engagement_cancelled', decided_at = ${at(nowMs)},
			updated_at = now()
		from locum.missions m
		where m.id = a.mission_id and m.organization_id = ${organizationId}
			and m.status = 'cancelled' and a.status = 'accepted'
	`);
	await tx.execute(sql`
		update locum.proposals q
		set status = 'closed', reason = 'engagement_cancelled', decided_at = ${at(nowMs)},
			updated_at = now()
		from locum.missions m
		where m.id = q.mission_id and m.organization_id = ${organizationId}
			and m.status = 'cancelled' and q.status = 'accepted'
	`);
	return { missions: withdrawn.count ?? 0, engagements };
}

/**
 * A person leaves, or loses their page to its rightful owner: their confirmed engagements that
 * are not over are cancelled, then their profile is erased with their applications, the days they
 * marked, the proposals they received, the messages they wrote, the favourites on both sides and
 * the billing details of the practices they own, or their own as a student. The other side keeps the
 * concluded contracts and the accepted statements. Their licences go with the account
 * (`takeLicenceDocuments`). Returns the practitioners whose page named them, for the caller to
 * expire.
 */
export async function eraseLocumProfile(
	tx: Transaction,
	input: { userId: string; cause: "account_closed" | "page_transferred"; nowMs: number },
) {
	const [profile] = await tx
		.select({ id: locumProfiles.id })
		.from(locumProfiles)
		.where(eq(locumProfiles.userId, input.userId))
		.for("update");
	await endStatements(tx, {
		engagements: profile ? sql`e.profile_id = ${profile.id}::uuid` : sql`false`,
		billedOrganizations: sql`(
			select m.organization_id from directory.member m where m.user_id = ${input.userId}
				and 'owner' = any (regexp_split_to_array(m.role, '\\s*,\\s*'))
		)`,
	});
	if (!profile) return { engagements: 0, practitionerIds: [] };
	const engagements = await cancelLiveEngagements(
		tx,
		sql`e.profile_id = ${profile.id}::uuid`,
		{ side: "locum", cause: input.cause },
		input.nowMs,
	);
	await endContracts(tx, sql`e.profile_id = ${profile.id}::uuid`, "locum");
	await leaveAsLocum(tx, profile.id);
	const { practitionerIds } = await endHandover(tx, { profileId: profile.id }, "closed");
	await tx.delete(locumProfiles).where(eq(locumProfiles.id, profile.id));
	return { engagements, practitionerIds };
}

/**
 * The `locum` job: writes down what reads already derive (expired missions and proposals,
 * completed engagements, temporary accesses that are over), then deletes what is older than
 * LOCUM_RETENTION_MONTHS after its last day, and at once what no longer serves: the days gone by,
 * the matches of missions that are not open, the memory of alerts about missions that are over. The
 * applications and the proposals go with their mission; the days, the contracts, the statements and
 * the fee notes with their engagement, all of it kept while a side asks for that (`contractKept`).
 * A conversation goes as long after its last message, a student's licence as long after its end,
 * with the profile nothing names any more. With the feature on, it then reminds the students whose
 * licence ends soon, matches what changed and tells the people concerned (matching.ts), and reminds
 * both sides to send a concluded contract to their council.
 */
export async function runLocumJob(db: Database, nowMs: number) {
	const expired = await db.transaction(async (tx) => {
		const missions = await tx.execute<{ id: string }>(sql`
			update locum.missions m
			set status = 'expired', revision = m.revision + 1, updated_at = now()
			where m.status = 'open' and m.starts_on < ${todaySql(sql.raw("m.time_zone"), nowMs)}
			returning m.id
		`);
		if (missions.length > 0) {
			await tx
				.update(locumApplications)
				.set({ status: "rejected", reason: "mission_expired", decidedAt: new Date(nowMs) })
				.where(
					and(
						inArray(
							locumApplications.missionId,
							[...missions].map((row) => row.id),
						),
						eq(locumApplications.status, "pending"),
					),
				);
		}
		return missions.length;
	});
	const completed = await db.execute(sql`
		update locum.engagements e set status = 'completed', updated_at = now()
		where e.status = 'confirmed' and e.ends_on < ${todaySql(sql.raw("e.time_zone"), nowMs)}
	`);
	const lapsed = await db.execute(sql`
		update locum.proposals
		set status = 'closed', reason = 'expired', decided_at = expires_at, updated_at = now()
		where status = 'pending' and expires_at <= ${at(nowMs)}
	`);
	const accesses = await expireAgendaAccess(db, nowMs);
	// The earliest civil day anywhere: a day marked in Martinique is kept until it is over there.
	await db.execute(sql`
		delete from locum.availability where date < (${at(nowMs)} at time zone 'UTC')::date - 1
	`);
	await db.execute(sql`
		delete from locum.mission_matches where mission_id in (
			select id from locum.missions where status <> 'open'
		)
	`);
	await db.execute(sql`
		delete from locum.mission_alerts where mission_id in (
			select id from locum.missions
			where status in ('cancelled', 'expired')
				or starts_on < (${at(nowMs)} at time zone 'UTC')::date - 1
		)
	`);
	const limit = sql`(${at(nowMs)} - make_interval(months => ${retentionMonths(LOCUM_RETENTION)}))::date`;
	const engagements = await db.execute(sql`
		delete from locum.engagements e where e.ends_on < ${limit} and not ${contractKept}
	`);
	const missions = await db.execute(sql`delete from locum.missions where ends_on < ${limit}`);
	const conversations = await purgeConversations(db, limit);
	const licences = {
		expired: await expireLicences(db, nowMs),
		purged: await purgeLicences(db, limit),
	};
	for (const userId of await profilesWithoutLicence(db)) {
		await db.transaction((tx) => eraseLocumProfile(tx, { userId, cause: "account_closed", nowMs }));
	}
	return {
		expired,
		completed: completed.count ?? 0,
		lapsed: lapsed.count ?? 0,
		accesses,
		engagements: engagements.count ?? 0,
		missions: missions.count ?? 0,
		conversations,
		licences,
		...(locumEnabled()
			? {
					reminded: await remindLicences(db, nowMs),
					matched: await matchLocums(db, nowMs),
					alerted: await alertLocums(db, nowMs),
				}
			: {}),
		reminded: await remindCouncils(db, nowMs),
	};
}

/**
 * The account's replacements for its data export (GDPR art. 15 and 20), on both sides: the
 * person's profile and student licences, the days they marked, their matches, applications,
 * proposals, favourites, engagements and the messages they wrote, then the missions and engagements
 * of the practices they own. The people who applied to those, were asked or are kept in mind are
 * other people: they are only counted.
 */
export async function exportLocum(
	db: Executor,
	input: { userId: string; ownedOrganizationIds: readonly string[] },
) {
	const days = (table: "mission" | "engagement") => sql`(
		select json_agg(json_build_object('date', d.date, 'part', d.part) order by d.date)
		from ${sql.raw(`locum.${table}_days`)} d where d.${sql.raw(`${table}_id`)} = x.id
	)`;
	const [profile] = await db.execute<Record<string, unknown>>(sql`
		select p.name as "baseTown", x.travel_radius_km as "travelRadiusKm", x.software, x.phone,
			x.presentation, x.active, x.findable, x.via as "standsOn", x.created_at as "createdAt", x.updated_at as "updatedAt"
		from locum.profiles x left join directory.places p on p.id = x.base_place_id
		where x.user_id = ${input.userId}
	`);
	const applications = await db.execute<Record<string, unknown>>(sql`
		select x.mission_id as "missionId", x.message, x.status, x.reason,
			x.created_at as "createdAt", x.decided_at as "decidedAt"
		from locum.applications x join locum.profiles f on f.id = x.profile_id
		where f.user_id = ${input.userId} order by x.created_at
	`);
	const availability = await db.execute<Record<string, unknown>>(sql`
		select x.date, x.part from locum.availability x join locum.profiles f on f.id = x.profile_id
		where f.user_id = ${input.userId} order by x.date
	`);
	const matches = await db.execute<Record<string, unknown>>(sql`
		select x.mission_id as "missionId", x.meters as "distanceMeters",
			x.fitting_days as "fittingDays", x.created_at as "createdAt",
			(select t.alerted_at from locum.mission_alerts t
				where t.mission_id = x.mission_id and t.profile_id = x.profile_id) as "toldAt"
		from locum.mission_matches x join locum.profiles f on f.id = x.profile_id
		where f.user_id = ${input.userId} order by x.created_at, x.mission_id
	`);
	const proposals = await db.execute<Record<string, unknown>>(sql`
		select x.mission_id as "missionId", x.status, x.reason, x.expires_at as "expiresAt",
			x.created_at as "createdAt", x.decided_at as "decidedAt"
		from locum.proposals x join locum.profiles f on f.id = x.profile_id
		where f.user_id = ${input.userId} order by x.created_at
	`);
	const favourites = await db.execute<Record<string, unknown>>(sql`
		select o.name as "practice", x.created_at as "createdAt"
		from locum.favourite_practices x join locum.profiles f on f.id = x.profile_id
		join directory.organization o on o.id = x.organization_id
		where f.user_id = ${input.userId} order by x.created_at
	`);
	const owned = sql`x.organization_id = any (array[${sql.join(
		input.ownedOrganizationIds.map((id) => sql`${id}`),
		sql`, `,
	)}]::text[])`;
	const engagementColumns = sql`x.id, x.locum_name as "locum", x.replaced_name as "replaced",
		x.organization_name as "practice", x.site_name as "site", x.address_line as "addressLine",
		x.postcode, x.town, x.title, x.description, x.retrocession_percent as "retrocessionPercent",
		x.daily_minimum_cents as "dailyMinimumCents", x.software,
		x.patients_per_day as "patientsPerDay", x.home_visits as "homeVisits", x.secretariat,
		x.housing, x.on_call as "onCall", ${days("engagement")} as days, x.status,
		x.student_council_code as "studentLicenceCouncil", x.student_licence_until as "studentLicenceUntil",
		x.cancelled_at as "cancelledAt", x.cancelled_by as "cancelledBy",
		x.cancel_reason as "cancelReason", x.name_consent_at as "nameConsentAt",
		(select json_build_object('from', a.starts_at, 'until', a.expires_at)
			from locum.agenda_access a where a.engagement_id = x.id) as "agendaAccess",
		(select json_agg(json_build_object('proposedBy', l.proposed_by, 'proposedAt', l.proposed_at,
				'agreedAt', l.agreed_at, 'days', (
					select json_agg(json_build_object('date', w.date, 'part', w.part) order by w.date)
					from locum.worked_days w where w.list_id = l.id
				)) order by l.proposed_at)
			from locum.worked_day_lists l where l.engagement_id = x.id) as "workedDays",
		x.created_at as "createdAt"`;
	const asLocum = await db.execute<Record<string, unknown>>(sql`
		select ${engagementColumns} from locum.engagements x
		join locum.profiles f on f.id = x.profile_id
		where f.user_id = ${input.userId} order by x.starts_on, x.id
	`);
	const asPractice = await db.execute<Record<string, unknown>>(sql`
		select ${engagementColumns},
			(select to_json(s) from (
				select software, access, opening, alarm, contacts, waste, laundry,
					on_call as "onCall", updated_at as "updatedAt"
				from locum.handover_sheets where engagement_id = x.id
			) s) as "handoverSheet"
		from locum.engagements x where ${owned} order by x.starts_on, x.id
	`);
	const missions = await db.execute<Record<string, unknown>>(sql`
		select x.id, x.title, x.description, x.retrocession_percent as "retrocessionPercent",
			x.daily_minimum_cents as "dailyMinimumCents", x.software,
			x.patients_per_day as "patientsPerDay", x.home_visits as "homeVisits", x.secretariat,
			x.housing, x.on_call as "onCall", x.accepts_students as "acceptsStudents",
			${days("mission")} as days, x.status,
			x.published_at as "publishedAt", x.created_at as "createdAt",
			(select count(*)::int from locum.applications a where a.mission_id = x.id)
				as "applicationsReceived",
			(select count(*)::int from locum.proposals q where q.mission_id = x.id)
				as "proposalsSent"
		from locum.missions x where ${owned} order by x.starts_on, x.id
	`);
	const [kept] = await db.execute<{ count: number }>(sql`
		select count(*)::int as count from locum.favourite_locums x where ${owned}
	`);
	return {
		profile: profile ?? null,
		licences: await exportLicences(db, input.userId),
		availability: [...availability],
		matches: [...matches],
		applications: [...applications],
		proposals: [...proposals],
		favourites: [...favourites],
		engagements: [...asLocum],
		messages: await exportMessages(db, input.userId),
		practices: {
			missions: [...missions],
			engagements: [...asPractice],
			favouriteLocums: kept?.count ?? 0,
		},
		...(await exportStatements(db, input)),
		...(await exportContracts(db, input)),
	};
}
