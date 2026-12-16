import "server-only";
import { type DayPart, isUrgent } from "@apercura/core/locum";
import type { Database } from "@apercura/db";
import { type SQL, sql } from "drizzle-orm";
import { at } from "~/server/booking/sql-time";
import type { Transaction } from "~/server/db-executor";
import { notify } from "~/server/notifications/notify";
import { activeLocum, missionsAndLocums, suits } from "./candidates";
import { todaySql } from "./clock";
import { LOCUM_LIMITS } from "./config";
import { locumPerson } from "./eligibility";
import { missionPath, notice } from "./notices";
import { currentMatch, engagedMeanwhile, offered } from "./search";

/*
 * Matching, run by the `locum` job and never by a request. Two directions, one definition of
 * "suits" (candidates.ts): a mission published or changed is compared with every profile, a
 * profile or availability changed with every open mission.
 *
 * Each item is one transaction that takes its own row and skips what others hold, on both
 * sides: the job waits for nobody, two runs share the work, and a run that stops half-way
 * leaves the rest due. A mission skipped because someone is changing it becomes due again by
 * that change.
 */

const HOUR_MS = 3_600_000;

/**
 * Open missions are matched again once a day, for what changes without touching them: a page
 * withheld or restored, an account frozen, a town moved, the days gone by.
 */
const REFRESH_MS = 24 * HOUR_MS;

/** Writes the pairs of a scope that suit each other. */
async function writeMatches(tx: Transaction, scope: SQL, others: "m" | "f", nowMs: number) {
	const written = await tx.execute(sql`
		insert into locum.mission_matches
			(mission_id, revision, profile_id, meters, fitting_days, created_at)
		select m.id, m.revision, f.id, c.meters, c.days, ${at(nowMs)}
		from ${missionsAndLocums(nowMs)}
		where ${scope} and ${suits} and (c.days is null or c.days > 0)
		order by m.id, f.id
		for key share of ${sql.raw(others)} skip locked
		on conflict (mission_id, profile_id) do update
			set revision = excluded.revision, meters = excluded.meters,
				fitting_days = excluded.fitting_days, created_at = excluded.created_at
	`);
	return written.count ?? 0;
}

/** Matches the next due mission; false when none is due. */
function matchNextMission(db: Database, nowMs: number): Promise<boolean> {
	return db.transaction(async (tx) => {
		const [mission] = await tx.execute<{ id: string }>(sql`
			select id from locum.missions
			where status = 'open' and (matched_at is null or matched_at <= ${at(nowMs - REFRESH_MS)})
			order by matched_at nulls first
			limit 1
			for no key update skip locked
		`);
		if (!mission) return false;
		const scope = sql`m.id = ${mission.id}::uuid`;
		await tx.execute(sql`
			delete from locum.mission_matches where mission_id = ${mission.id}::uuid
		`);
		await writeMatches(tx, scope, "f", nowMs);
		await tx.execute(sql`
			update locum.missions set matched_at = ${at(nowMs)} where id = ${mission.id}::uuid
		`);
		return true;
	});
}

/** Matches the next profile that changed; false when none is due. */
function matchNextProfile(db: Database, nowMs: number): Promise<boolean> {
	return db.transaction(async (tx) => {
		const [profile] = await tx.execute<{ id: string }>(sql`
			select id from locum.profiles where matched_revision is distinct from revision
			order by id
			limit 1
			for no key update skip locked
		`);
		if (!profile) return false;
		await tx.execute(sql`
			delete from locum.mission_matches where profile_id = ${profile.id}::uuid
		`);
		await writeMatches(tx, sql`f.id = ${profile.id}::uuid`, "m", nowMs);
		await tx.execute(sql`
			update locum.profiles set matched_revision = revision where id = ${profile.id}::uuid
		`);
		return true;
	});
}

/** Runs `step` until nothing is due or the batch is full. */
async function upTo(batch: number, step: () => Promise<boolean>): Promise<number> {
	let done = 0;
	while (done < batch && (await step())) done += 1;
	return done;
}

/** Brings the matches up to date with the missions and the profiles that changed. */
export async function matchLocums(db: Database, nowMs: number) {
	const missions = await upTo(LOCUM_LIMITS.matchBatch, () => matchNextMission(db, nowMs));
	const profiles = await upTo(LOCUM_LIMITS.matchBatch, () => matchNextProfile(db, nowMs));
	return { missions, profiles };
}

/**
 * The matches nobody was told of yet: still open, still suitable, not answered, and whose days,
 * rate or place are not those the person already heard of.
 */
const untold = (nowMs: number) => sql`
	locum.mission_matches mm
	join locum.missions m on ${currentMatch}
	join directory.practitioners p on p.id = m.practitioner_id
	join locum.profiles f on f.id = mm.profile_id
	cross join ${locumPerson}
	where ${offered(nowMs)} and ${activeLocum} and not ${engagedMeanwhile}
		and not exists (select 1 from locum.applications a
			where a.mission_id = m.id and a.profile_id = f.id)
		and not exists (select 1 from locum.proposals q
			where q.mission_id = m.id and q.profile_id = f.id)
		and not exists (select 1 from locum.mission_alerts t
			where t.mission_id = m.id and t.profile_id = f.id and t.terms_revision >= m.terms_revision)
`;

/**
 * Records what a scope is about to be told and returns whom. Written whatever the notifications'
 * settings are: someone who turns them on later is not told of everything at once.
 */
async function recordAlerts(tx: Transaction, scope: SQL, nowMs: number): Promise<string[]> {
	const rows = await tx.execute<{ user_id: string }>(sql`
		with told as (
			insert into locum.mission_alerts as t (mission_id, profile_id, terms_revision, alerted_at)
			select m.id, f.id, m.terms_revision, ${at(nowMs)}
			from ${untold(nowMs)} and ${scope}
			order by m.id, f.id
			for key share of m, f skip locked
			on conflict (mission_id, profile_id) do update
				set terms_revision = excluded.terms_revision, alerted_at = excluded.alerted_at
				where t.terms_revision < excluded.terms_revision
			returning profile_id
		)
		select f.user_id from told join locum.profiles f on f.id = told.profile_id
	`);
	return [...rows].map((row) => row.user_id);
}

/** A mission that starts within 48 hours is told at once, each on its own. */
async function alertUrgent(db: Database, nowMs: number): Promise<number> {
	const missions = await db.execute<{
		id: string;
		starts_on: string;
		time_zone: string;
		terms_revision: number;
		part: DayPart;
	}>(sql`
		select distinct m.id, m.starts_on::text, m.time_zone, m.terms_revision,
			(select d.part from locum.mission_days d
				where d.mission_id = m.id and d.date = m.starts_on) as part
		from ${untold(nowMs)}
			and m.starts_on <= ${todaySql(sql.raw("m.time_zone"), nowMs)} + 3
		limit ${LOCUM_LIMITS.alertBatch}
	`);
	let people = 0;
	for (const mission of missions) {
		if (!isUrgent({ date: mission.starts_on, part: mission.part }, mission.time_zone, nowMs)) {
			continue;
		}
		people += await db.transaction(async (tx) => {
			const to = await recordAlerts(tx, sql`m.id = ${mission.id}::uuid`, nowMs);
			await notify(tx, {
				...notice(
					"locum_mission_urgent",
					{ startsOn: mission.starts_on, timeZone: mission.time_zone },
					{
						path: missionPath(mission.id),
						dedupeKey: `locum-mission:${mission.id}:${mission.terms_revision}:urgent`,
					},
					nowMs,
				),
				to,
			});
			return to.length;
		});
	}
	return people;
}

/** The other new missions: one notification per person, once an hour at most. */
async function sendDigests(db: Database, nowMs: number): Promise<number> {
	const quiet = sql`(f.digested_at is null or f.digested_at <= ${at(nowMs - HOUR_MS)})`;
	const due = await db.execute<{ id: string }>(sql`
		select distinct f.id from ${untold(nowMs)} and ${quiet} limit ${LOCUM_LIMITS.alertBatch}
	`);
	let people = 0;
	for (const { id } of due) {
		people += await db.transaction(async (tx) => {
			const [free] = await tx.execute(sql`
				select 1 from locum.profiles f where f.id = ${id}::uuid and ${quiet}
				for no key update skip locked
			`);
			if (!free) return 0;
			const told = await recordAlerts(tx, sql`f.id = ${id}::uuid`, nowMs);
			const [userId] = told;
			if (!userId) return 0;
			await tx.execute(sql`
				update locum.profiles set digested_at = ${at(nowMs)} where id = ${id}::uuid
			`);
			await notify(tx, {
				to: [userId],
				kind: "locum_missions",
				params: { count: told.length },
				path: FOR_YOU_PATH,
				dedupeKey: `locum-digest:${id}:${nowMs}`,
			});
			return 1;
		});
	}
	return people;
}

/** The missions that suit the person, the first tab of the replacements. */
const FOR_YOU_PATH = "/pro/remplacements?cote=remplacant";

/** Tells the locums of the missions matched since the last time. */
export async function alertLocums(db: Database, nowMs: number) {
	return { urgent: await alertUrgent(db, nowMs), digests: await sendDigests(db, nowMs) };
}
