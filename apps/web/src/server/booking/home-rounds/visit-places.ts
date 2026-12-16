import {
	MAX_TRAVEL_MIN,
	type TravelBetween,
	type TravelPace,
	type TravelRange,
} from "@apercura/core/booking";
import { appointmentTypes, homeRoundSettings, homeVisits } from "@apercura/db/schema";
import { and, eq, sql } from "drizzle-orm";
import type { Executor } from "~/server/db-executor";
import { communeIndex } from "~/server/phi";
import { homeRoundsEnabled } from "../config";
import { at } from "../sql-time";
import { loadTravelTable } from "./travel-times";

/** Where an appointment being looked for, taken or moved happens. */
export interface VisitPlace {
	calendarId: string;
	/** `home`, or `site` for care at the practice. */
	location: string;
	/** Home visit: the patient's commune, when it is known. */
	commune?: string | null | undefined;
	/** Home visit already booked: its commune is read from what was kept of it. */
	appointmentId?: string | undefined;
	/**
	 * Home visit whose commune nobody knows yet (a patient choosing a time before typing an
	 * address): the farthest commune of the area counts, so no time offered is refused later.
	 */
	area?: readonly string[] | undefined;
}

/** An entry of the practitioner near the one looked for, and the travel between both. */
export interface NeighbourTravel extends TravelRange {
	/** `thereMin` from the appointment looked for to this entry, `backMin` from it. */
	travel: TravelBetween;
}

/**
 * Keeps what a round needs of a home visit, in the transaction that writes the appointment:
 * whatever the practice's travel rule, so that it can change it later.
 */
export async function recordVisitPlace(
	tx: Executor,
	visit: { appointmentId: string; organizationId: string; commune: string | null },
): Promise<void> {
	if (!homeRoundsEnabled()) {
		return;
	}
	const communeBidx = visit.commune ? communeIndex(visit.organizationId, visit.commune) : null;
	await tx
		.insert(homeVisits)
		.values({
			appointmentId: visit.appointmentId,
			organizationId: visit.organizationId,
			communeBidx,
		})
		.onConflictDoUpdate({ target: homeVisits.appointmentId, set: { communeBidx } });
}

/** The practice's own commune, where the directory has placed its site. */
async function siteCommune(db: Executor, calendarId: string): Promise<string | null> {
	const [row] = await db.execute<{ code: string }>(sql`
		select p.code
		from care.calendars c
		join directory.sites s on s.id = c.site_id
		join directory.places p on p.id = s.place_id and p.kind in ('commune', 'arrondissement')
		where c.id = ${calendarId}
	`);
	return row?.code ?? null;
}

/**
 * Reads communes back from their keyed hash, among those of the practitioner's service areas. A
 * commune taken out of every area since is not found: the fixed travel time then applies.
 */
async function communeReader(db: Executor, practitionerId: number) {
	const rows = await db
		.select({
			organizationId: appointmentTypes.organizationId,
			codes: appointmentTypes.serviceAreaCodes,
		})
		.from(appointmentTypes)
		.where(
			and(
				eq(appointmentTypes.location, "home"),
				sql`${appointmentTypes.calendarId} in (select id from care.calendars where practitioner_id = ${practitionerId})`,
			),
		);
	const byIndex = new Map<string, string>();
	for (const { organizationId, codes } of rows) {
		for (const code of codes) {
			byIndex.set(communeIndex(organizationId, code), code);
		}
	}
	return (index: string | null) => (index ? (byIndex.get(index) ?? null) : null);
}

/**
 * The entries of the practitioner between two instants that the appointment looked for must leave
 * travel to or from, by id. Empty unless its calendar counts travel from the distance: the fixed
 * rule is then the only one. Care at the practice next to care at the practice has no travel, nor
 * has a block, whose place nobody knows.
 */
export async function neighbourTravel(
	db: Executor,
	options: {
		place: VisitPlace;
		practitionerId: number;
		fromMs: number;
		untilMs: number;
		nowMs: number;
		excludeId?: string | undefined;
	},
): Promise<Map<string, NeighbourTravel>> {
	const result = new Map<string, NeighbourTravel>();
	if (!homeRoundsEnabled()) {
		return result;
	}
	const { place, practitionerId, nowMs } = options;
	const [settings] = await db
		.select({ pace: homeRoundSettings.pace })
		.from(homeRoundSettings)
		.where(
			and(
				eq(homeRoundSettings.calendarId, place.calendarId),
				eq(homeRoundSettings.travelMode, "distance"),
			),
		)
		.limit(1);
	if (!settings) {
		return result;
	}
	const reach = MAX_TRAVEL_MIN * 60_000;
	// Care at the practice only travels from or to a home visit.
	const atPractice = place.location === "home" ? sql`` : sql`and a.location = 'home'`;
	const exclude = options.excludeId ? sql`and a.id <> ${options.excludeId}` : sql``;
	const entries = [
		...(await db.execute<{
			id: string;
			location: string;
			from_ms: number;
			until_ms: number;
			travel_min: number;
			commune_bidx: string | null;
			site_code: string | null;
		}>(sql`
			select a.id, a.location, a.travel_min, v.commune_bidx, p.code as site_code,
				(extract(epoch from a.occupied_from) * 1000)::float8 as from_ms,
				(extract(epoch from a.occupied_until) * 1000)::float8 as until_ms
			from care.appointments a
			join care.calendars c on c.id = a.calendar_id
			join directory.sites s on s.id = c.site_id
			left join directory.places p on p.id = s.place_id and p.kind in ('commune', 'arrondissement')
			left join care.home_visits v on v.appointment_id = a.id
			where a.practitioner_id = ${practitionerId} and a.kind = 'appointment'
				and (a.status = 'confirmed' or (a.status in ('held', 'pending') and a.expires_at > ${at(nowMs)}))
				and a.occupied_until > ${at(options.fromMs - reach)}
				and a.occupied_from < ${at(options.untilMs + reach)}
				${atPractice}
				${exclude}
		`)),
	];
	if (entries.length === 0) {
		return result;
	}
	const communeOf = await communeReader(db, practitionerId);
	const here = await candidateCommunes(db, place, communeOf);
	const placed = entries.flatMap((entry) => {
		const code = entry.location === "home" ? communeOf(entry.commune_bidx) : entry.site_code;
		return code ? [{ ...entry, code }] : [];
	});
	const table = await loadTravelTable(
		db,
		here,
		placed.map((entry) => entry.code),
		settings.pace as TravelPace,
	);
	const between = new Map<string, TravelBetween | null>();
	for (const entry of placed) {
		let travel = between.get(entry.code);
		if (travel === undefined) {
			const known = here.flatMap((code) => {
				const [there, back] = [table(code, entry.code), table(entry.code, code)];
				return there === null || back === null ? [] : [{ there, back }];
			});
			travel =
				known.length > 0
					? {
							thereMin: Math.max(...known.map(({ there }) => there)),
							backMin: Math.max(...known.map(({ back }) => back)),
						}
					: null;
			between.set(entry.code, travel);
		}
		if (travel) {
			result.set(entry.id, {
				fromMs: Number(entry.from_ms),
				untilMs: Number(entry.until_ms),
				travelMin: entry.travel_min,
				travel,
			});
		}
	}
	return result;
}

/** The communes the appointment looked for may be in: one when it is known. */
async function candidateCommunes(
	db: Executor,
	place: VisitPlace,
	communeOf: (index: string | null) => string | null,
): Promise<readonly string[]> {
	if (place.location !== "home") {
		const code = await siteCommune(db, place.calendarId);
		return code ? [code] : [];
	}
	if (place.commune) {
		return [place.commune];
	}
	if (place.appointmentId) {
		const [visit] = await db
			.select({ communeBidx: homeVisits.communeBidx })
			.from(homeVisits)
			.where(eq(homeVisits.appointmentId, place.appointmentId))
			.limit(1);
		const code = communeOf(visit?.communeBidx ?? null);
		return code ? [code] : [];
	}
	return place.area ?? [];
}
