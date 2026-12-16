import "server-only";
import type { Database } from "@apercura/db";
import { locumFavouriteLocums, locumFavouritePractices } from "@apercura/db/schema";
import { and, eq, type SQL, sql } from "drizzle-orm";
import type { Executor, Transaction } from "~/server/db-executor";
import { LOCUM_LIMITS } from "./config";
import {
	locumPerson,
	locumStands,
	practiceMayOffer,
	type StudentColumns,
	type StudentNote,
	studentColumns,
	studentNote,
} from "./eligibility";
import { LocumError } from "./errors";
import { ownProfileId } from "./profile";

/*
 * The people each side keeps in mind. Private to that side: no query here, and no other, tells
 * someone that they are in a list. No note and no rating, only the fact.
 */

interface FavouritePair {
	organizationId: string | null;
	profileId: string | null;
}

/** Whether one side keeps the other in its list. */
export async function isFavourite(
	db: Executor,
	by: "practice" | "locum",
	{ organizationId, profileId }: FavouritePair,
): Promise<boolean> {
	const table = sql.raw(by === "practice" ? "locum.favourite_locums" : "locum.favourite_practices");
	const rows = await db.execute(sql`
		select 1 from ${table}
		where organization_id = ${organizationId} and profile_id = ${profileId}::uuid
	`);
	return rows.length > 0;
}

/** The two sides have met: an application, a proposal or a replacement between them. */
async function haveMet(db: Executor, organizationId: string, profileId: string): Promise<boolean> {
	const [row] = await db.execute<{ met: boolean }>(sql`
		select exists (
			select 1 from locum.engagements e
			where e.organization_id = ${organizationId} and e.profile_id = ${profileId}::uuid
		) or exists (
			select 1 from locum.applications a join locum.missions m on m.id = a.mission_id
			where m.organization_id = ${organizationId} and a.profile_id = ${profileId}::uuid
		) or exists (
			select 1 from locum.proposals q join locum.missions m on m.id = q.mission_id
			where m.organization_id = ${organizationId} and q.profile_id = ${profileId}::uuid
		) as met
	`);
	return row?.met === true;
}

async function checkRoom(tx: Transaction, rows: SQL) {
	const [row] = await tx.execute<{ count: number }>(
		sql`select count(*)::int as count from ${rows}`,
	);
	if ((row?.count ?? 0) >= LOCUM_LIMITS.favourites) throw new LocumError("FAVOURITES_FULL");
}

/**
 * The practice keeps a locum, or forgets them. Only someone it can already see: who chose to be
 * found, or who met it. An unknown id answers the same as a hidden person.
 */
export async function setFavouriteLocum(
	db: Database,
	input: { organizationId: string; profileId: string; keep: boolean },
) {
	const { organizationId, profileId } = input;
	await db.transaction(async (tx) => {
		if (!input.keep) {
			await tx
				.delete(locumFavouriteLocums)
				.where(
					and(
						eq(locumFavouriteLocums.organizationId, organizationId),
						eq(locumFavouriteLocums.profileId, profileId),
					),
				);
			return;
		}
		const [found] = await tx.execute(sql`
			select 1 from locum.profiles f cross join ${locumPerson}
			where f.id = ${profileId}::uuid and f.active and f.findable and ${locumStands}
		`);
		if (!found && !(await haveMet(tx, organizationId, profileId)))
			throw new LocumError("NOT_FOUND");
		await checkRoom(tx, sql`locum.favourite_locums where organization_id = ${organizationId}`);
		await tx
			.insert(locumFavouriteLocums)
			.values({ organizationId, profileId })
			.onConflictDoNothing();
	});
}

/** The locum keeps a practice, or forgets it: one that offers a mission, or that they met. */
export async function setFavouritePractice(
	db: Database,
	input: { userId: string; organizationId: string; keep: boolean },
) {
	const profileId = await ownProfileId(db, input.userId);
	const { organizationId } = input;
	await db.transaction(async (tx) => {
		if (!input.keep) {
			await tx
				.delete(locumFavouritePractices)
				.where(
					and(
						eq(locumFavouritePractices.profileId, profileId),
						eq(locumFavouritePractices.organizationId, organizationId),
					),
				);
			return;
		}
		const [offering] = await tx.execute(sql`
			select 1 from locum.missions m join directory.practitioners p on p.id = m.practitioner_id
			where m.organization_id = ${organizationId} and m.status = 'open' and ${practiceMayOffer}
			limit 1
		`);
		if (!offering && !(await haveMet(tx, organizationId, profileId))) {
			throw new LocumError("NOT_FOUND");
		}
		await checkRoom(tx, sql`locum.favourite_practices where profile_id = ${profileId}::uuid`);
		await tx
			.insert(locumFavouritePractices)
			.values({ profileId, organizationId })
			.onConflictDoNothing();
	});
}

/** A favourite, with the last replacement done together when there was one. */
interface Favourite {
	/** The locum's profile or the practice's organization. */
	id: string;
	name: string;
	/** Null: a student has no page. */
	slug: string | null;
	student: StudentNote | null;
	listingSlug: string | null;
	civilityCode: string | null;
	lastEngagement: { id: string; startsOn: string; endsOn: string } | null;
}

/** `people` selects the ids and who each one is; `pair` ties alias `x` (engagements) to alias `k`. */
async function favourites(
	db: Database,
	people: SQL,
	pair: SQL,
	nowMs: number,
): Promise<Favourite[]> {
	const rows = await db.execute<
		StudentColumns & {
			id: string;
			name: string;
			slug: string | null;
			listing_slug: string | null;
			civility_code: string | null;
			engagement_id: string | null;
			starts_on: string | null;
			ends_on: string | null;
		}
	>(sql`
		select k.*, k.first_name || ' ' || k.last_name as name, e.id as engagement_id,
			e.starts_on::text, e.ends_on::text
		from (${people}) k
		left join lateral (
			select x.id, coalesce(w.starts_on, x.starts_on) as starts_on,
				coalesce(w.ends_on, x.ends_on) as ends_on
			from locum.engagements x
			-- Cancelled after it began: it was done together on the days both sides agreed on.
			left join lateral (
				select min(d.date) as starts_on, max(d.date) as ends_on
				from locum.worked_day_lists l join locum.worked_days d on d.list_id = l.id
				where l.engagement_id = x.id and l.agreed_at is not null and x.status = 'cancelled'
			) w on true
			where ${pair} and (x.status <> 'cancelled' or w.starts_on is not null)
			order by 2 desc, x.id limit 1
		) e on true
		order by directory.text_norm(k.last_name), directory.text_norm(k.first_name), k.id
	`);
	return [...rows].map((row) => ({
		id: row.id,
		name: row.name,
		slug: row.slug,
		student: studentNote(row, nowMs),
		listingSlug: row.listing_slug,
		civilityCode: row.civility_code,
		lastEngagement:
			row.engagement_id && row.starts_on && row.ends_on
				? { id: row.engagement_id, startsOn: row.starts_on, endsOn: row.ends_on }
				: null,
	}));
}

/** Condition on a `directory.practitioners` alias: one withheld is not printed here either. */
const published = (p: SQL) => sql`(${p}.status = 'active' and ${p}.withheld_at is null)`;

export function favouriteLocums(
	db: Database,
	organizationId: string,
	nowMs: number,
): Promise<Favourite[]> {
	return favourites(
		db,
		sql`select f.id::text as id, lp.first_name, lp.last_name, lp.slug, lp.listing_slug,
				lp.civility_code, ${studentColumns}
			from locum.favourite_locums l
			join locum.profiles f on f.id = l.profile_id
			cross join ${locumPerson}
			where l.organization_id = ${organizationId} and (lp.licence_until is not null or exists (
				select 1 from directory.practitioners o
				where o.id = lp.practitioner_id and ${published(sql.raw("o"))}
			))`,
		sql`x.profile_id = k.id::uuid and x.organization_id = ${organizationId}`,
		nowMs,
	);
}

/** A practice is printed by the practitioner it replaces, as on its missions. */
export async function favouritePractices(
	db: Database,
	userId: string,
	nowMs: number,
): Promise<Favourite[]> {
	const profileId = await ownProfileId(db, userId);
	return favourites(
		db,
		sql`select l.organization_id as id, o.first_name, o.last_name, o.slug, o.listing_slug,
				o.civility_code, null as licence_until, false as licence_approved, null as licence_council
			from locum.favourite_practices l
			join directory.practitioners o on ${published(sql.raw("o"))} and o.id = (
				select min(p.id) from directory.practitioners p where p.owner_org_id = l.organization_id
			)
			where l.profile_id = ${profileId}::uuid`,
		sql`x.organization_id = k.id and x.profile_id = ${profileId}::uuid`,
		nowMs,
	);
}
