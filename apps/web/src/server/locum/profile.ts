import "server-only";
import type { LocalDate } from "@apercura/core/time";
import type { Database } from "@apercura/db";
import { locumProfiles, places } from "@apercura/db/schema";
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import { LOCUM_FIELDS, type LocumProfileData } from "~/lib/locum-schema";
import type { Executor, Transaction } from "~/server/db-executor";
import { todayInParis } from "./clock";
import { type LocumStanding, locumStanding } from "./eligibility";
import { LocumError } from "./errors";

/** Towns and the arrondissements of the three cities that have some. */
const TOWN_KINDS = ["commune", "arrondissement"];

/** A town to measure distances from. */
interface LocumTown {
	id: number;
	name: string;
	departmentCode: string | null;
	postcodes: string[];
}

const townColumns = {
	id: places.id,
	name: places.name,
	departmentCode: places.departmentCode,
	postcodes: places.postcodes,
};

/** French towns by name (accents and a small typo allowed) or postcode, for the place fields. */
export async function searchTowns(db: Executor, query: string, limit = 10): Promise<LocumTown[]> {
	const q = sql`directory.text_norm(${query})`;
	return db
		.select(townColumns)
		.from(places)
		.where(
			and(
				eq(places.country, "FR"),
				inArray(places.kind, TOWN_KINDS),
				isNull(places.removedAt),
				sql`(
					${q} <% directory.text_norm(${places.name})
					or (${q} ~ '^[0-9]{2,5}$' and exists (
						select 1 from unnest(${places.postcodes}) as pc where pc like ${q} || '%'))
				)`,
			),
		)
		.orderBy(
			sql`(directory.text_norm(${places.name}) like ${q} || '%') desc`,
			sql`word_similarity(${q}, directory.text_norm(${places.name})) desc`,
			sql`${places.population} desc nulls last`,
			asc(places.id),
		)
		.limit(limit);
}

/** A town the person may choose, or null. */
async function townById(db: Executor, id: number): Promise<LocumTown | null> {
	const [town] = await db
		.select(townColumns)
		.from(places)
		.where(
			and(
				eq(places.id, id),
				eq(places.country, "FR"),
				inArray(places.kind, TOWN_KINDS),
				isNull(places.removedAt),
			),
		);
	return town ?? null;
}

async function profileRow(db: Executor, userId: string) {
	const [row] = await db.select().from(locumProfiles).where(eq(locumProfiles.userId, userId));
	return row ?? null;
}

type LocumProfileRow = NonNullable<Awaited<ReturnType<typeof profileRow>>>;

/** A person who may act as a locum right now: their standing and their active profile. */
export interface ActiveLocum {
	standing: LocumStanding;
	profile: LocumProfileRow;
}

/**
 * The caller as a locum on a civil day, or a refusal: no eligible page nor licence
 * (`NOT_ELIGIBLE`), or no active profile (`PROFILE_REQUIRED`). Called by every procedure that
 * offers missions or sends an application.
 */
export async function requireLocum(
	db: Executor,
	userId: string,
	today: LocalDate,
): Promise<ActiveLocum> {
	const profile = await profileRow(db, userId);
	const standing = await locumStanding(db, userId, today, profile?.practitionerId);
	if (!standing) throw new LocumError("NOT_ELIGIBLE");
	if (!profile?.active) throw new LocumError("PROFILE_REQUIRED");
	return { standing, profile };
}

/**
 * The id of the caller's profile, active or not: enough to read and end what they already
 * agreed to, which must stay possible while their page is being checked.
 */
export async function ownProfileId(db: Executor, userId: string): Promise<string> {
	const profile = await profileRow(db, userId);
	if (!profile) throw new LocumError("PROFILE_REQUIRED");
	return profile.id;
}

/** Whether the person ever activated a locum profile, whatever it and their page are now. */
export async function hasLocumProfile(db: Executor, userId: string): Promise<boolean> {
	return (await profileRow(db, userId)) !== null;
}

/** What the profile form shows: the facts read from the page or licence, then the person's answers. */
export async function locumProfile(db: Database, userId: string, nowMs: number) {
	const row = await profileRow(db, userId);
	const standing = await locumStanding(db, userId, todayInParis(nowMs), row?.practitionerId);
	const town = row?.basePlaceId ? await townById(db, row.basePlaceId) : null;
	return {
		// Without it, the profile still leads to what the person agreed to before.
		standing: standing && {
			name: standing.name,
			slug: standing.slug,
			professionCode: standing.professionCode,
			listingSlug: standing.listingSlug,
			civilityCode: standing.civilityCode,
			licence: standing.licence,
		},
		profile: row
			? {
					town,
					travelRadiusKm: row.travelRadiusKm,
					software: row.software,
					phone: row.phone,
					presentation: row.presentation,
					active: row.active,
					findable: row.findable,
				}
			: null,
		defaultRadiusKm: LOCUM_FIELDS.radiusDefault,
	};
}

/**
 * Creates or updates the caller's profile. The page it stands on never changes afterwards; a
 * student's moves to their page once they have claimed one.
 */
export async function saveLocumProfile(
	db: Database,
	userId: string,
	data: LocumProfileData,
	nowMs: number,
) {
	await db.transaction(async (tx) => {
		const existing = await profileRow(tx, userId);
		const standing = await locumStanding(tx, userId, todayInParis(nowMs), existing?.practitionerId);
		if (!standing) throw new LocumError("NOT_ELIGIBLE");
		if (data.basePlaceId !== null && !(await townById(tx, data.basePlaceId))) {
			throw new LocumError("UNKNOWN_PLACE");
		}
		const { via, practitionerId } = standing;
		const [saved] = await tx
			.insert(locumProfiles)
			.values({ userId, via, practitionerId, ...data })
			.onConflictDoUpdate({
				target: locumProfiles.userId,
				// The revision makes the job match the profile again: the distance may have changed.
				set: {
					...data,
					via,
					practitionerId,
					revision: sql`${locumProfiles.revision} + 1`,
					updatedAt: new Date(),
				},
			})
			.returning({ id: locumProfiles.id });
		if (saved && existing?.via === "student_licence" && via === "claimed_page") {
			await moveBillingToPractice(tx, saved.id, practitionerId);
		}
	});
}

/**
 * A student who now has a page goes on with one single series of fee notes: their billing details
 * become those of their practice, unless it has its own already.
 */
async function moveBillingToPractice(tx: Transaction, profileId: string, practitionerId: number) {
	await tx.execute(sql`
		update locum.billing_details b
		set organization_id = p.owner_org_id, profile_id = null, updated_at = now()
		from directory.practitioners p
		where b.profile_id = ${profileId}::uuid and p.id = ${practitionerId}
			and not exists (
				select 1 from locum.billing_details x where x.organization_id = p.owner_org_id
			)
	`);
}
