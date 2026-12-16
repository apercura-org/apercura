import "server-only";
import type { Database } from "@apercura/db";
import { locumApplications, locumMissions, locumProfiles } from "@apercura/db/schema";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { at } from "~/server/booking/sql-time";
import type { Executor, Transaction } from "~/server/db-executor";
import { LOCUM_RETENTION, retentionMonths } from "~/server/retention-config";
import { todaySql } from "./clock";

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
	const cancelled = await tx.execute<{ id: string }>(sql`
		update locum.engagements e
		set status = 'cancelled', cancelled_at = ${at(nowMs)}, cancelled_by = ${by.side},
			cancel_cause = ${by.cause}, updated_at = now()
		where ${scope} and e.status = 'confirmed'
			and e.ends_on >= ${todaySql(sql.raw("e.time_zone"), nowMs)}
		returning e.id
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
	return ids.length;
}

/**
 * A practice closes: its missions are withdrawn, the applications it received are closed and its
 * confirmed engagements that are not over are cancelled. The organization's own deletion then
 * removes the missions; past engagements keep the names they copied until their retention.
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
	if (missions.length === 0) return { missions: 0, engagements };
	const ids = missions.map((mission) => mission.id);
	const decidedAt = new Date(nowMs);
	await tx
		.update(locumApplications)
		.set({ status: "rejected", reason: "mission_cancelled", decidedAt })
		.where(and(inArray(locumApplications.missionId, ids), eq(locumApplications.status, "pending")));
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
	return { missions: withdrawn.count ?? 0, engagements };
}

/**
 * A person leaves, or loses their page to its rightful owner: their confirmed engagements that
 * are not over are cancelled, then their profile is erased with their applications.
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
	if (!profile) return { engagements: 0 };
	const engagements = await cancelLiveEngagements(
		tx,
		sql`e.profile_id = ${profile.id}::uuid`,
		{ side: "locum", cause: input.cause },
		input.nowMs,
	);
	await tx.delete(locumProfiles).where(eq(locumProfiles.id, profile.id));
	return { engagements };
}

/**
 * The `locum` job: writes down what reads already derive (expired missions, completed
 * engagements), then deletes what is older than LOCUM_RETENTION_MONTHS after its last day. The
 * applications go with their mission, the days with their engagement.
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
	const limit = sql`(${at(nowMs)} - make_interval(months => ${retentionMonths(LOCUM_RETENTION)}))::date`;
	const engagements = await db.execute(sql`delete from locum.engagements where ends_on < ${limit}`);
	const missions = await db.execute(sql`delete from locum.missions where ends_on < ${limit}`);
	return {
		expired,
		completed: completed.count ?? 0,
		engagements: engagements.count ?? 0,
		missions: missions.count ?? 0,
	};
}

/**
 * The account's replacements for its data export (GDPR art. 15 and 20), on both sides: the
 * person's profile, applications and engagements, then the missions and engagements of the
 * practices they own. The people who applied to those are other people: they are only counted.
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
			x.presentation, x.active, x.created_at as "createdAt", x.updated_at as "updatedAt"
		from locum.profiles x left join directory.places p on p.id = x.base_place_id
		where x.user_id = ${input.userId}
	`);
	const applications = await db.execute<Record<string, unknown>>(sql`
		select x.mission_id as "missionId", x.message, x.status, x.reason,
			x.created_at as "createdAt", x.decided_at as "decidedAt"
		from locum.applications x join locum.profiles f on f.id = x.profile_id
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
		x.cancelled_at as "cancelledAt", x.cancelled_by as "cancelledBy",
		x.cancel_reason as "cancelReason", x.created_at as "createdAt"`;
	const asLocum = await db.execute<Record<string, unknown>>(sql`
		select ${engagementColumns} from locum.engagements x
		join locum.profiles f on f.id = x.profile_id
		where f.user_id = ${input.userId} order by x.starts_on, x.id
	`);
	const asPractice = await db.execute<Record<string, unknown>>(sql`
		select ${engagementColumns} from locum.engagements x where ${owned} order by x.starts_on, x.id
	`);
	const missions = await db.execute<Record<string, unknown>>(sql`
		select x.id, x.title, x.description, x.retrocession_percent as "retrocessionPercent",
			x.daily_minimum_cents as "dailyMinimumCents", x.software,
			x.patients_per_day as "patientsPerDay", x.home_visits as "homeVisits", x.secretariat,
			x.housing, x.on_call as "onCall", ${days("mission")} as days, x.status,
			x.published_at as "publishedAt", x.created_at as "createdAt",
			(select count(*)::int from locum.applications a where a.mission_id = x.id)
				as "applicationsReceived"
		from locum.missions x where ${owned} order by x.starts_on, x.id
	`);
	return {
		profile: profile ?? null,
		applications: [...applications],
		engagements: [...asLocum],
		practices: { missions: [...missions], engagements: [...asPractice] },
	};
}
