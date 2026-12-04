/**
 * Where a REGCESS centre's site is located, best source first:
 * 1. the point of a regional open list joined on the centre's code (`./points.ts`; a Catalan care
 *    home, which has none, on its municipality and name), at address precision, unless it is
 *    suspect (below); the list's phone completes a centre whose register gives none;
 * 2. else its address's entrance found by CartoCiudad (`./cartociudad.ts`), at address precision
 *    (its own number) or street precision (the nearest number on the same side), always in the
 *    register's municipality;
 * 3. else its municipality's point (the IGN's main population centre), at city precision, as
 *    before.
 * The site's municipality is always the register's (its INE code): a point never moves a page.
 *
 * A regional point is suspect, and not used, when:
 * - the list puts the centre in another municipality than the register (its INE code or its
 *   name): `municipality`;
 * - it lies more than `FAR_KM` from the register's municipality's point and nearer another
 *   municipality's point, and CartoCiudad's entrance nearest it is in another municipality (or
 *   there is none): `far` (a point in the wrong town, or a register's slip). Large
 *   municipalities (Madrid's outskirts, León's villages) pass: their entrance is theirs;
 * - more than `MAX_STACK` centres of the list share it: a town's point, not an address (109
 *   centres sit at one Valladolid point): `stack`.
 * Suspect points are counted, with a few centre codes, in the run's stats.
 *
 * A centre a list would place, whose list was left out of the run (it could not be fetched or
 * read), keeps the point it has (`keep`), as does a centre whose address CartoCiudad has not been
 * asked for yet (`--geocode-limit`, the service down): a page never falls back to its
 * municipality's point because a source was missing for one run.
 */
import {
	type EsAddress,
	type EsLookupResult,
	esAddressKey,
	fold as foldName,
	geocodable,
} from "./cartociudad";
import { esTownName } from "./names";
import { ES_POINT_LISTS, type EsPoint, type EsPointListId, esNameKey } from "./points";
import type { EsCentre } from "./types";

/** The geocoder's id among the sites' `geo_source` and the Spanish registries. */
export const CARTOCIUDAD_SOURCE_ID = "es-cartociudad";

/**
 * Farther than this from its municipality's point and nearer another's, a list's point is
 * checked against the municipality of its nearest entrance.
 */
export const FAR_KM = 10;
/** A point shared by more centres of a list than this is not an address. */
export const MAX_STACK = 20;

/** Where a site is located. */
export type EsPlacement =
	| {
			kind: "point";
			longitude: number;
			latitude: number;
			precision: "address" | "street";
			/** A point list's id, or `es-cartociudad`. */
			source: EsPointListId | typeof CARTOCIUDAD_SOURCE_ID;
			/** The phone the list gives the centre, for one whose register gives none. */
			phone?: string | null;
	  }
	/** Its municipality's point. */
	| { kind: "municipality" }
	/** The point it has (a source was missing for this run). */
	| { kind: "keep" };

export type SuspectReason = "municipality" | "far" | "stack";

export type EsLocateStats = {
	/**
	 * Per list: rows read, centres it places, the phones it gives centres whose register has none,
	 * and its suspect points by reason.
	 */
	lists: Record<
		string,
		{
			points: number;
			joined: number;
			used: number;
			phones: number;
			suspect: Partial<Record<SuspectReason, number>>;
		}
	>;
	/** A few centre codes per reason, to check by hand. */
	suspectSamples: Partial<Record<SuspectReason, string[]>>;
};

export type Centroid = { longitude: number; latitude: number };

/** Great-circle distance in kilometres. */
export function distanceKm(a: Centroid, b: Centroid): number {
	const rad = Math.PI / 180;
	const dLat = (b.latitude - a.latitude) * rad;
	const dLon = (b.longitude - a.longitude) * rad;
	const h =
		Math.sin(dLat / 2) ** 2 +
		Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) * Math.sin(dLon / 2) ** 2;
	return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** A municipality's name as compared: no article, accent or punctuation (`Rozas de Madrid, Las`). */
export function municipalityKey(name: string): string {
	return foldName(esTownName(name))
		.split(" ")
		.filter(
			(word) => !["EL", "LA", "LOS", "LAS", "L", "ELS", "LES", "O", "A", "OS", "AS"].includes(word),
		)
		.join(" ");
}

/** Whether a list's municipality name is the register's (`Madrid` and `Madrid`; one of a bilingual pair). */
function sameMunicipality(listName: string, registerName: string): boolean {
	const listKey = municipalityKey(listName);
	const halves = registerName.split("/").map(municipalityKey);
	return [municipalityKey(registerName), ...halves].includes(listKey);
}

/** The list key a centre's row is found by in a list. */
function rowKey(row: EsCentre, list: EsPointListId): string | null {
	const meta = ES_POINT_LISTS[list];
	if (row.communityCode !== meta.community || !meta.extracts.includes(row.source)) return null;
	if (meta.join === "name") return esNameKey(row.municipalityCode, row.name);
	return meta.join === "ccn" ? row.nationalId : row.regionalCode;
}

/** The lists that could place a centre's row. */
export function listsFor(row: EsCentre, lists: readonly EsPointListId[]): EsPointListId[] {
	return lists.filter((list) => rowKey(row, list) !== null);
}

/** A centre's address as CartoCiudad is asked for it, or null without a street. */
export function addressOf(row: EsCentre): EsAddress | null {
	if (!row.way) return null;
	return {
		municipality: row.municipalityCode,
		city: row.city,
		postcode: row.postcode,
		wayType: row.way.type,
		wayName: row.way.name,
		number: row.way.number,
	};
}

/**
 * The regional point of every centre a list places (`points`), by centre code, with the stats.
 * `missing`: the lists left out of the run, whose centres keep their point. `municipalitiesOf`
 * gives the municipality of the entrance nearest each far point (by `pointKey`; absent when it
 * could not be asked, and the centre keeps its point).
 */
export async function regionalPoints(
	rows: readonly EsCentre[],
	points: readonly EsPoint[],
	read: readonly EsPointListId[],
	missing: readonly EsPointListId[],
	centroids: ReadonlyMap<string, Centroid>,
	municipalitiesOf: (
		points: readonly Centroid[],
	) => Promise<ReadonlyMap<string, string | null>> = async () => new Map(),
): Promise<{ placements: Map<string, EsPlacement>; stats: EsLocateStats }> {
	const stats: EsLocateStats = { lists: {}, suspectSamples: {} };
	for (const list of read) {
		stats.lists[list] = { points: 0, joined: 0, used: 0, phones: 0, suspect: {} };
	}
	// A list's first point per code (a code listed twice keeps its first row).
	const byList = new Map<EsPointListId, Map<string, EsPoint>>();
	for (const point of points) {
		const entry = stats.lists[point.list];
		if (entry) entry.points++;
		let codes = byList.get(point.list);
		if (!codes) {
			codes = new Map();
			byList.set(point.list, codes);
		}
		if (!codes.has(point.code)) codes.set(point.code, point);
	}
	const placements = new Map<string, EsPlacement>();
	const joined: { row: EsCentre; point: EsPoint }[] = [];
	for (const row of rows) {
		if (listsFor(row, missing).length > 0) {
			placements.set(row.nationalId, { kind: "keep" });
			continue;
		}
		for (const list of listsFor(row, read)) {
			const key = rowKey(row, list);
			const point = key ? byList.get(list)?.get(key) : undefined;
			if (!point) continue;
			joined.push({ row, point });
			break;
		}
	}
	// Points shared by more than `MAX_STACK` centres of one list.
	const stack = new Map<string, number>();
	const stackKey = (point: EsPoint) =>
		`${point.list}|${point.longitude.toFixed(6)}|${point.latitude.toFixed(6)}`;
	for (const { point } of joined) stack.set(stackKey(point), (stack.get(stackKey(point)) ?? 0) + 1);
	const allCentroids = [...centroids];
	const suspect = (row: EsCentre, list: EsPointListId, reason: SuspectReason) => {
		const entry = stats.lists[list];
		if (entry) entry.suspect[reason] = (entry.suspect[reason] ?? 0) + 1;
		const samples = stats.suspectSamples[reason] ?? [];
		if (samples.length < 20) samples.push(row.nationalId);
		stats.suspectSamples[reason] = samples;
	};
	const place = (row: EsCentre, point: EsPoint) => {
		const entry = stats.lists[point.list];
		if (entry) entry.used++;
		// The list's phone completes a centre whose register gives none (never replaces one).
		const phone = row.phone ? null : (point.phone ?? null);
		if (entry && phone) entry.phones++;
		placements.set(row.nationalId, {
			kind: "point",
			longitude: point.longitude,
			latitude: point.latitude,
			precision: "address",
			source: point.list,
			...(phone ? { phone } : {}),
		});
	};
	const far: { row: EsCentre; point: EsPoint }[] = [];
	for (const { row, point } of joined) {
		const entry = stats.lists[point.list];
		if (entry) entry.joined++;
		if (
			(point.municipalityCode !== null && point.municipalityCode !== row.municipalityCode) ||
			(point.municipalityName !== null && !sameMunicipality(point.municipalityName, row.city))
		) {
			suspect(row, point.list, "municipality");
			continue;
		}
		if ((stack.get(stackKey(point)) ?? 0) > MAX_STACK) {
			suspect(row, point.list, "stack");
			continue;
		}
		const own = centroids.get(row.municipalityCode);
		if (own && distanceKm(own, point) > FAR_KM) {
			const ownKm = distanceKm(own, point);
			const nearer = allCentroids.some(
				([code, centroid]) => code !== row.municipalityCode && distanceKm(centroid, point) < ownKm,
			);
			if (nearer) {
				far.push({ row, point });
				continue;
			}
		}
		place(row, point);
	}
	if (far.length > 0) {
		const municipalities = await municipalitiesOf(far.map(({ point }) => point));
		for (const { row, point } of far) {
			const key = pointKey(point);
			if (!municipalities.has(key)) {
				placements.set(row.nationalId, { kind: "keep" });
			} else if (municipalities.get(key) === row.municipalityCode) {
				place(row, point);
			} else {
				suspect(row, point.list, "far");
			}
		}
	}
	return { placements, stats };
}

/** A point's key among the reverse lookups (`-3.610700,40.470600`). */
export const pointKey = (point: Centroid) =>
	`${point.longitude.toFixed(6)},${point.latitude.toFixed(6)}`;

/** The addresses CartoCiudad is asked for: of the centres no regional list places. */
export function addressesToGeocode(
	rows: readonly EsCentre[],
	regional: ReadonlyMap<string, EsPlacement>,
): EsAddress[] {
	const addresses: EsAddress[] = [];
	for (const row of rows) {
		if (regional.has(row.nationalId)) continue;
		const address = addressOf(row);
		if (address && geocodable(address)) addresses.push(address);
	}
	return addresses;
}

/**
 * Every centre's placement: its regional point, else its address's (from `geocoded`, by address
 * key), else its municipality's; `keep` where a source is missing for this run.
 */
export function placeEsCentres(
	rows: readonly EsCentre[],
	regional: ReadonlyMap<string, EsPlacement>,
	geocoded: ReadonlyMap<string, EsLookupResult>,
): Map<string, EsPlacement> {
	const placements = new Map<string, EsPlacement>();
	for (const row of rows) {
		const own = regional.get(row.nationalId);
		if (own) {
			placements.set(row.nationalId, own);
			continue;
		}
		const address = addressOf(row);
		if (!address || !geocodable(address)) {
			placements.set(row.nationalId, { kind: "municipality" });
			continue;
		}
		const answer = geocoded.get(esAddressKey(address));
		if (!answer) {
			// Not asked yet (the limit, the service down): the point it has.
			placements.set(row.nationalId, { kind: "keep" });
			continue;
		}
		placements.set(
			row.nationalId,
			answer.location
				? {
						kind: "point",
						longitude: answer.location.longitude,
						latitude: answer.location.latitude,
						precision: answer.location.precision,
						source: CARTOCIUDAD_SOURCE_ID,
					}
				: { kind: "municipality" },
		);
	}
	return placements;
}
