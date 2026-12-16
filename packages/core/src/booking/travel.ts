import { MINUTE_MS } from "../time/local";
import { MAX_TRAVEL_MIN } from "./home-visit";
import { type TravelRange, travelConflict } from "./occupancy";

/**
 * Travel times from the distance between two communes, for a practice that chose them over the
 * fixed travel time of its home visits.
 *
 * The rule only ever asks for more room than the fixed one: the travel time of a type stays the
 * floor, held by {@link travelConflict} and the database's overlap constraint. So what the
 * distance accepts, the fixed rule accepts too, and turning it on can book nobody twice.
 */

/** A point in decimal degrees (WGS 84). */
export interface TravelPoint {
	latitude: number;
	longitude: number;
}

/** Where the practice drives most: it sets the average speed, stops and parking included. */
export const TRAVEL_PACES = ["town", "country"] as const;
export type TravelPace = (typeof TRAVEL_PACES)[number];

/** Average speed of each pace, in km/h. */
export const TRAVEL_SPEED_KMH: Readonly<Record<TravelPace, number>> = { town: 25, country: 50 };

/** A road is longer than the straight line by about a third. */
export const DETOUR_FACTOR = 1.3;

/** Travel times are rounded up to this many minutes. */
export const TRAVEL_STEP_MIN = 5;

const EARTH_RADIUS_KM = 6371;
const radians = (degrees: number) => (degrees * Math.PI) / 180;

/** Great-circle distance between two points, in kilometres (haversine). */
export function straightDistanceKm(a: TravelPoint, b: TravelPoint): number {
	const half =
		Math.sin(radians(b.latitude - a.latitude) / 2) ** 2 +
		Math.cos(radians(a.latitude)) *
			Math.cos(radians(b.latitude)) *
			Math.sin(radians(b.longitude - a.longitude) / 2) ** 2;
	return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(half)));
}

/** Rounded up to {@link TRAVEL_STEP_MIN}, between the floor and {@link MAX_TRAVEL_MIN}. */
function bounded(minutes: number, floorMin: number): number {
	const rounded = Math.ceil(minutes / TRAVEL_STEP_MIN) * TRAVEL_STEP_MIN;
	return Math.max(floorMin, Math.min(MAX_TRAVEL_MIN, rounded));
}

/**
 * Minutes to allow between two communes: the straight line times {@link DETOUR_FACTOR} at the
 * speed of `pace`. Zero distance (two visits in one commune) leaves the floor.
 *
 * @throws RangeError when a coordinate is not finite or the floor is not a non-negative integer.
 */
export function distanceTravelMin(
	from: TravelPoint,
	to: TravelPoint,
	pace: TravelPace,
	floorMin = 0,
): number {
	if (![from.latitude, from.longitude, to.latitude, to.longitude].every(Number.isFinite)) {
		throw new RangeError("coordinates must be finite numbers");
	}
	assertFloor(floorMin);
	const hours = (straightDistanceKm(from, to) * DETOUR_FACTOR) / TRAVEL_SPEED_KMH[pace];
	return bounded(hours * 60, floorMin);
}

/** The same bounds and rounding for a duration a routing server gave, in seconds. */
export function routeTravelMin(seconds: number, floorMin = 0): number {
	if (!Number.isFinite(seconds) || seconds < 0) {
		throw new RangeError("seconds must be a non-negative number");
	}
	assertFloor(floorMin);
	return bounded(seconds / 60, floorMin);
}

function assertFloor(floorMin: number): void {
	if (!Number.isInteger(floorMin) || floorMin < 0) {
		throw new RangeError("floorMin must be a non-negative integer");
	}
}

/** Travel minutes between two entries, in each direction (a one-way street counts). */
export interface TravelBetween {
	/** From the first entry to the second. */
	thereMin: number;
	/** From the second entry back to the first. */
	backMin: number;
}

/**
 * Whether two entries of one practitioner cannot both stand: the fixed rule
 * ({@link travelConflict}), then, when the travel between them is known, enough time from the end
 * of the first one's care and buffers to the start of the second one's.
 *
 * The slot engine and the booking writes (`server/booking/travel.ts`) must both use this rule.
 */
export function distanceConflict(a: TravelRange, b: TravelRange, travel?: TravelBetween): boolean {
	if (travelConflict(a, b)) {
		return true;
	}
	if (!travel) {
		return false;
	}
	const [first, second, minutes] =
		a.fromMs <= b.fromMs ? [a, b, travel.thereMin] : [b, a, travel.backMin];
	// The stored range holds the fixed travel after the visit: the distance replaces it.
	return first.untilMs + (minutes - first.travelMin) * MINUTE_MS > second.fromMs;
}
