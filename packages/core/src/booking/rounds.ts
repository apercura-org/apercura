import { MINUTE_MS } from "../time/local";

/**
 * The round of a day: stops in time order, the travel between them, and an order that shortens
 * it among the visits whose time may move. Pure: travel times come from the caller.
 */

export interface RoundStop {
	id: string;
	/** Commune of the stop; null when unknown. */
	place: string | null;
	/** Start of the care, as told to the patient. */
	startMs: number;
	/** Minutes occupied before the start (the type's buffer). */
	beforeMin: number;
	/** Minutes from the start until the practitioner can leave: the care and the buffer after it. */
	stayMin: number;
	/** The fixed travel time kept around the stop (0 at the practice): the least between stops. */
	floorMin: number;
}

/** Minutes from one commune to another, or null when one of them is unknown. */
export type TravelTable = (from: string | null, to: string | null) => number | null;

export interface RoundLeg {
	/** Travel to the stop from the one before it (from `base` for the first). */
	travelMin: number;
	/** Whether the travel was computed, rather than the fixed time of the visit. */
	known: boolean;
	/** Minutes between the arrival and the planned start, when the arrival comes after it. */
	lateMin: number;
}

export interface RoundPlan {
	/** One leg per stop, in the order of `stops`. */
	legs: RoundLeg[];
	/** Travel from the last stop back to `base`. */
	returnMin: number;
	totalMin: number;
}

const startOf = (stop: RoundStop) => stop.startMs - stop.beforeMin * MINUTE_MS;
const endOf = (stop: RoundStop) => stop.startMs + stop.stayMin * MINUTE_MS;

function legMinutes(
	from: Pick<RoundStop, "place" | "floorMin">,
	to: Pick<RoundStop, "place" | "floorMin">,
	travel: TravelTable,
): { minutes: number; known: boolean } {
	const floor = Math.max(from.floorMin, to.floorMin);
	// Two entries at the practice (no travel of their own, same commune): nobody moves.
	if (floor === 0 && from.place !== null && from.place === to.place) {
		return { minutes: 0, known: true };
	}
	const minutes = travel(from.place, to.place);
	return minutes === null
		? { minutes: floor, known: false }
		: { minutes: Math.max(floor, minutes), known: true };
}

const baseStop = (base: string | null) => ({ place: base, floorMin: 0 });

/** The travel of a day whose stops keep their times. `stops` must be in time order. */
export function planRound(
	stops: readonly RoundStop[],
	base: string | null,
	travel: TravelTable,
): RoundPlan {
	const legs: RoundLeg[] = [];
	let totalMin = 0;
	for (const [index, stop] of stops.entries()) {
		const previous = stops[index - 1];
		const { minutes, known } = legMinutes(previous ?? baseStop(base), stop, travel);
		const late = previous ? (endOf(previous) + minutes * MINUTE_MS - startOf(stop)) / MINUTE_MS : 0;
		legs.push({ travelMin: minutes, known, lateMin: Math.max(0, Math.ceil(late)) });
		totalMin += minutes;
	}
	const last = stops[stops.length - 1];
	const returnMin = last ? legMinutes(last, baseStop(base), travel).minutes : 0;
	return { legs, returnMin, totalMin: totalMin + returnMin };
}

/** Most stops whose orders are all compared; past it, nearest neighbour then 2-opt. */
export const EXACT_ROUND_STOPS = 9;

/** Proposed starts fall on this grid, in minutes. */
const START_STEP_MS = 5 * MINUTE_MS;

export interface RoundProposalInput {
	stops: readonly RoundStop[];
	/** Ids of the stops whose time may move; every other one keeps its time. */
	movable: ReadonlySet<string>;
	base: string | null;
	travel: TravelTable;
	/** No stop is moved to start its care before this instant. */
	earliestMs: number;
}

export interface RoundProposal {
	/** Stops whose time changes, in the new order. */
	moves: { id: string; startMs: number }[];
	/** Travel of the day before and after. */
	currentMin: number;
	proposedMin: number;
}

interface Timed {
	stop: RoundStop;
	startMs: number;
}

/**
 * The order with the least travel in which every stop is reached in time, fixed ones at their
 * time, moved ones done by the end of today's day and kept at their own time where the new order
 * allows it. Null when the order of today already is the best one, or when no order fits.
 */
export function proposeRound(input: RoundProposalInput): RoundProposal | null {
	const { base, travel, movable } = input;
	const stops = [...input.stops].sort((a, b) => a.startMs - b.startMs);
	if (!stops.some((stop) => movable.has(stop.id))) {
		return null;
	}
	const current = planRound(stops, base, travel);
	const isCurrentFeasible = current.legs.every((leg) => leg.lateMin === 0);
	const earliestMs = Math.max(
		Math.ceil(input.earliestMs / START_STEP_MS) * START_STEP_MS,
		Math.min(...stops.map((stop) => stop.startMs)),
	);
	const latestMs = latestEnd(stops, movable, base, travel, earliestMs);

	/** The times of an order, or null when a stop would be reached too late. */
	const simulate = (order: readonly RoundStop[]): Timed[] | null => {
		const timed: Timed[] = [];
		let previous: Timed | null = null;
		for (const stop of order) {
			const next = place(previous, stop);
			if (!next) {
				return null;
			}
			timed.push(next);
			previous = next;
		}
		return timed;
	};
	const place = (previous: Timed | null, stop: RoundStop): Timed | null => {
		const arrival = previous
			? endOf({ ...previous.stop, startMs: previous.startMs }) +
				legMinutes(previous.stop, stop, travel).minutes * MINUTE_MS
			: Number.NEGATIVE_INFINITY;
		if (!movable.has(stop.id)) {
			return arrival <= startOf(stop) ? { stop, startMs: stop.startMs } : null;
		}
		const earliest = Math.max(earliestMs, arrival + stop.beforeMin * MINUTE_MS);
		const startMs = Math.ceil(earliest / START_STEP_MS) * START_STEP_MS;
		return endOf({ ...stop, startMs }) <= latestMs ? { stop, startMs } : null;
	};
	const cost = (order: readonly RoundStop[]) => planTravel(order, base, travel);

	let bestCost = isCurrentFeasible ? current.totalMin : Number.POSITIVE_INFINITY;
	let best: Timed[] | null = null;
	const consider = (order: readonly RoundStop[]) => {
		const total = cost(order);
		if (total >= bestCost) {
			return false;
		}
		const timed = simulate(order);
		if (!timed) {
			return false;
		}
		bestCost = total;
		best = timed;
		return true;
	};

	// Today's order first, moved as little as it needs to fit.
	consider(stops);
	const seed = nearestNeighbour(stops, movable, base, travel, place);
	if (seed) {
		consider(seed);
	}
	improve((best as Timed[] | null)?.map(({ stop }) => stop) ?? stops, consider);
	// A good order is known by now, which cuts most of the others short.
	if (stops.length <= EXACT_ROUND_STOPS) {
		const least = leastTravel(stops, base, travel);
		/** No order that starts like this one can be shorter, or can fit. */
		const isHopeless = (
			last: Timed | null,
			left: readonly RoundStop[],
			nextFixed: RoundStop | undefined,
			spent: number,
		): boolean => {
			let [travelMin, busyMin] = [0, 0];
			for (const stop of left) {
				const minutes = least.to.get(stop) ?? 0;
				travelMin += minutes;
				busyMin += minutes + stop.beforeMin + stop.stayMin;
			}
			if (spent + travelMin + least.back >= bestCost) {
				return true;
			}
			if (!last) {
				return false;
			}
			const readyMs = endOf({ ...last.stop, startMs: last.startMs });
			return (
				readyMs + busyMin * MINUTE_MS > latestMs ||
				(nextFixed !== undefined &&
					readyMs + (least.to.get(nextFixed) ?? 0) * MINUTE_MS > startOf(nextFixed))
			);
		};
		const visit = (
			order: RoundStop[],
			last: Timed | null,
			left: RoundStop[],
			spent: number,
		): void => {
			const nextFixed = left.find((stop) => !movable.has(stop.id));
			if (isHopeless(last, left, nextFixed, spent)) {
				return;
			}
			if (left.length === 0) {
				consider(order);
				return;
			}
			for (const stop of left) {
				// Fixed stops keep their order in time.
				if (!movable.has(stop.id) && stop !== nextFixed) {
					continue;
				}
				const timed = place(last, stop);
				if (timed) {
					visit(
						[...order, stop],
						timed,
						left.filter((other) => other !== stop),
						spent + legMinutes(last?.stop ?? baseStop(base), stop, travel).minutes,
					);
				}
			}
		};
		visit([], null, stops, 0);
	}

	const proposed = best as Timed[] | null;
	if (!proposed) {
		return null;
	}
	const moves = settle(proposed, { movable, travel, earliestMs, latestMs })
		.filter(({ stop, startMs }) => stop.startMs !== startMs)
		.map(({ stop, startMs }) => ({ id: stop.id, startMs }));
	return moves.length > 0 ? { moves, currentMin: current.totalMin, proposedMin: bestCost } : null;
}

/**
 * An order that fits, its movable stops brought back as close to their own time as their
 * neighbours allow: nobody is moved for nothing.
 */
function settle(
	timed: readonly Timed[],
	limits: {
		movable: ReadonlySet<string>;
		travel: TravelTable;
		earliestMs: number;
		latestMs: number;
	},
): Timed[] {
	// Latest start of each stop that still lets the ones after it start in time.
	const latest: number[] = [];
	for (let index = timed.length - 1; index >= 0; index -= 1) {
		const { stop } = timed[index] as Timed;
		const next = timed[index + 1];
		const leaveBy = next
			? (latest[index + 1] as number) -
				(next.stop.beforeMin + legMinutes(stop, next.stop, limits.travel).minutes) * MINUTE_MS
			: limits.latestMs;
		latest[index] = limits.movable.has(stop.id) ? leaveBy - stop.stayMin * MINUTE_MS : stop.startMs;
	}
	const settled: Timed[] = [];
	for (const [index, { stop }] of timed.entries()) {
		const previous = settled[index - 1];
		if (!limits.movable.has(stop.id)) {
			settled.push({ stop, startMs: stop.startMs });
			continue;
		}
		const arrival = previous
			? endOf({ ...previous.stop, startMs: previous.startMs }) +
				(legMinutes(previous.stop, stop, limits.travel).minutes + stop.beforeMin) * MINUTE_MS
			: Number.NEGATIVE_INFINITY;
		const soonest = Math.max(limits.earliestMs, arrival);
		const upper = latest[index] as number;
		settled.push({ stop, startMs: closestStart(stop.startMs, soonest, upper) });
	}
	return settled;
}

/**
 * The start in `[soonest, upper]` closest to the stop's own one, on the grid of proposed starts
 * unless the range is too narrow to hold a step of it.
 */
function closestStart(ownMs: number, soonest: number, upper: number): number {
	if (ownMs >= soonest && ownMs <= upper) {
		return ownMs;
	}
	if (ownMs > upper) {
		return Math.max(soonest, Math.floor(upper / START_STEP_MS) * START_STEP_MS);
	}
	const next = Math.ceil(soonest / START_STEP_MS) * START_STEP_MS;
	return next <= upper ? next : soonest;
}

/** Travel of an order, whatever its times. */
function planTravel(order: readonly RoundStop[], base: string | null, travel: TravelTable): number {
	let total = 0;
	let previous: Pick<RoundStop, "place" | "floorMin"> = baseStop(base);
	for (const stop of order) {
		total += legMinutes(previous, stop, travel).minutes;
		previous = stop;
	}
	return order.length > 0 ? total + legMinutes(previous, baseStop(base), travel).minutes : 0;
}

/** The shortest way to each stop, from wherever it may be reached, and the shortest way back. */
function leastTravel(stops: readonly RoundStop[], base: string | null, travel: TravelTable) {
	const origins = [baseStop(base), ...stops];
	const to = new Map(
		stops.map((stop) => {
			const ways = origins
				.filter((origin) => origin !== stop)
				.map((origin) => legMinutes(origin, stop, travel).minutes);
			return [stop, Math.min(...ways)] as const;
		}),
	);
	const back = Math.min(...stops.map((stop) => legMinutes(stop, baseStop(base), travel).minutes));
	return { to, back };
}

/**
 * When the day may end: as today, or later when today's own order does not fit its travel, so
 * that a day too tight can still be spread out.
 */
function latestEnd(
	stops: readonly RoundStop[],
	movable: ReadonlySet<string>,
	base: string | null,
	travel: TravelTable,
	earliestMs: number,
): number {
	let readyMs = Number.NEGATIVE_INFINITY;
	let latest = Math.max(...stops.map(endOf));
	let previous: Pick<RoundStop, "place" | "floorMin"> = baseStop(base);
	for (const stop of stops) {
		const arrival = readyMs + legMinutes(previous, stop, travel).minutes * MINUTE_MS;
		const startMs = movable.has(stop.id)
			? Math.ceil(
					Math.max(stop.startMs, earliestMs, arrival + stop.beforeMin * MINUTE_MS) / START_STEP_MS,
				) * START_STEP_MS
			: stop.startMs;
		readyMs = endOf({ ...stop, startMs });
		latest = Math.max(latest, readyMs);
		previous = stop;
	}
	return latest;
}

/**
 * At each step the nearest stop after which the next fixed one is still reached in time; that
 * fixed one when no other fits before it. Null when a stop is left out.
 */
function nearestNeighbour(
	stops: readonly RoundStop[],
	movable: ReadonlySet<string>,
	base: string | null,
	travel: TravelTable,
	place: (previous: Timed | null, stop: RoundStop) => Timed | null,
): RoundStop[] | null {
	const left = [...stops];
	const order: RoundStop[] = [];
	let last: Timed | null = null;
	while (left.length > 0) {
		const fixed = left.find((stop) => !movable.has(stop.id));
		const from: Pick<RoundStop, "place" | "floorMin"> = last?.stop ?? baseStop(base);
		const candidates = left
			.filter((stop) => movable.has(stop.id) || stop === fixed)
			.map((stop) => ({
				timed: place(last, stop),
				minutes: legMinutes(from, stop, travel).minutes,
			}))
			.filter(
				(candidate): candidate is { timed: Timed; minutes: number } =>
					candidate.timed !== null &&
					(fixed === undefined ||
						candidate.timed.stop === fixed ||
						place(candidate.timed, fixed) !== null),
			)
			.sort((a, b) => a.minutes - b.minutes || a.timed.startMs - b.timed.startMs);
		const next = candidates[0]?.timed;
		if (!next) {
			return null;
		}
		order.push(next.stop);
		left.splice(left.indexOf(next.stop), 1);
		last = next;
	}
	return order;
}

/** 2-opt: reverses any stretch of the order while that shortens the travel and still fits. */
function improve(
	start: readonly RoundStop[],
	consider: (order: readonly RoundStop[]) => boolean,
): void {
	let order = [...start];
	for (let improved = true; improved; ) {
		improved = false;
		for (let from = 0; from < order.length - 1; from += 1) {
			for (let to = from + 1; to < order.length; to += 1) {
				const candidate = [
					...order.slice(0, from),
					...order.slice(from, to + 1).reverse(),
					...order.slice(to + 1),
				];
				if (consider(candidate)) {
					order = candidate;
					improved = true;
				}
			}
		}
	}
}
