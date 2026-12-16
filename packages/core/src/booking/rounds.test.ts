import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
	planRound,
	proposeRound,
	type RoundProposalInput,
	type RoundStop,
	type TravelTable,
} from "./rounds";

const MINUTE = 60_000;
const at = (time: string) => Date.parse(`2026-01-05T${time}:00Z`);

/** Communes on a line: five minutes of travel for each unit between them. */
const line: TravelTable = (from, to) =>
	from === null || to === null ? null : Math.abs(Number(from) - Number(to)) * 5;

const stop = (id: string, place: string | null, time: string, floorMin = 5): RoundStop => ({
	id,
	place,
	startMs: at(time),
	beforeMin: 0,
	stayMin: 20,
	floorMin,
});

const input = (stops: RoundStop[], movable: string[]): RoundProposalInput => ({
	stops,
	movable: new Set(movable),
	base: "0",
	travel: line,
	earliestMs: at("00:00"),
});

/** The day once its moves are made, in time order. */
const applied = (stops: readonly RoundStop[], moves: readonly { id: string; startMs: number }[]) =>
	stops
		.map((item) => {
			const move = moves.find(({ id }) => id === item.id);
			return move ? { ...item, startMs: move.startMs } : item;
		})
		.sort((a, b) => a.startMs - b.startMs);

describe("planRound", () => {
	it("adds up the travel from and back to the practice", () => {
		const plan = planRound([stop("a", "2", "09:00"), stop("b", "5", "10:00")], "0", line);
		expect(plan).toEqual({
			legs: [
				{ travelMin: 10, known: true, lateMin: 0 },
				{ travelMin: 15, known: true, lateMin: 0 },
			],
			returnMin: 25,
			totalMin: 50,
		});
	});

	it("says by how much a visit cannot be reached in time", () => {
		const plan = planRound([stop("a", "0", "09:00"), stop("b", "6", "09:30")], "0", line);
		expect(plan.legs[1]).toEqual({ travelMin: 30, known: true, lateMin: 20 });
	});

	it("keeps the fixed time for an unknown commune, and nothing between two cares at the practice", () => {
		const plan = planRound(
			[stop("a", "0", "08:00", 0), stop("b", "0", "08:20", 0), stop("c", null, "09:00", 15)],
			"0",
			line,
		);
		expect(plan.legs).toEqual([
			{ travelMin: 0, known: true, lateMin: 0 },
			{ travelMin: 0, known: true, lateMin: 0 },
			{ travelMin: 15, known: false, lateMin: 0 },
		]);
	});

	it("is empty for an empty day", () => {
		expect(planRound([], "0", line)).toEqual({ legs: [], returnMin: 0, totalMin: 0 });
	});
});

describe("proposeRound", () => {
	const zigzag = [
		stop("a", "8", "09:00"),
		stop("b", "1", "10:30"),
		stop("c", "7", "12:00"),
		stop("d", "2", "13:30"),
	];

	it("never moves a visit that was not marked", () => {
		expect(proposeRound(input(zigzag, []))).toBeNull();
		const proposal = proposeRound(input(zigzag, ["b", "c"]));
		expect(proposal?.moves.every(({ id }) => id === "b" || id === "c")).toBe(true);
	});

	it("finds the shortest order and leaves alone the visits that need not move", () => {
		const proposal = proposeRound(input(zigzag, ["b", "c"]));
		// a(8) → c(7) → b(1) → d(2): the two in the middle trade places.
		expect(proposal).toMatchObject({ currentMin: 40 + 35 + 30 + 25 + 10, proposedMin: 90 });
		const order = applied(zigzag, proposal?.moves ?? []).map(({ id }) => id);
		expect(order).toEqual(["a", "c", "b", "d"]);
	});

	it("has nothing to propose for a day already in its best order", () => {
		const best = [stop("a", "1", "09:00"), stop("b", "2", "10:00"), stop("c", "3", "11:00")];
		expect(proposeRound(input(best, ["a", "b", "c"]))).toBeNull();
	});

	it("spreads out a day too tight, at the same travel", () => {
		const tight = [stop("a", "1", "09:00"), stop("b", "5", "09:25")];
		const proposal = proposeRound(input(tight, ["b"]));
		expect(proposal?.moves).toEqual([{ id: "b", startMs: at("09:40") }]);
	});

	it("does not move a visit before the earliest time allowed", () => {
		const proposal = proposeRound({ ...input(zigzag, ["b", "c", "d"]), earliestMs: at("10:07") });
		for (const move of proposal?.moves ?? []) {
			expect(move.startMs).toBeGreaterThanOrEqual(at("10:07"));
		}
	});

	const dayArb = (minLength: number, maxLength: number) =>
		fc.array(
			fc.record({
				place: fc.integer({ min: 0, max: 12 }),
				gap: fc.integer({ min: 0, max: 18 }),
				movable: fc.boolean(),
			}),
			{ minLength, maxLength },
		);
	const toInput = (day: { place: number; gap: number; movable: boolean }[]) => {
		let time = at("07:00");
		const stops = day.map(({ place, gap }, index) => {
			time += (25 + gap * 5) * MINUTE;
			return { ...stop(String(index), String(place), "00:00"), startMs: time };
		});
		return input(
			stops,
			day.flatMap(({ movable }, index) => (movable ? [String(index)] : [])),
		);
	};

	const check = (day: RoundProposalInput) => {
		const proposal = proposeRound(day);
		if (!proposal) {
			return;
		}
		const before = planRound(day.stops, day.base, day.travel);
		const after = planRound(applied(day.stops, proposal.moves), day.base, day.travel);
		expect(after.legs.every(({ lateMin }) => lateMin === 0)).toBe(true);
		expect(after.totalMin).toBe(proposal.proposedMin);
		expect(proposal.currentMin).toBe(before.totalMin);
		if (before.legs.every(({ lateMin }) => lateMin === 0)) {
			expect(after.totalMin).toBeLessThan(before.totalMin);
		}
		for (const move of proposal.moves) {
			expect(day.movable.has(move.id)).toBe(true);
		}
	};

	it("proposes days that fit, with less travel, up to nine stops", () => {
		fc.assert(
			fc.property(dayArb(1, 7), (day) => check(toInput(day))),
			{ numRuns: 150 },
		);
	}, 30_000);

	it("proposes days that fit, with less travel, past nine stops", () => {
		fc.assert(
			fc.property(dayArb(10, 18), (day) => check(toInput(day))),
			{ numRuns: 60 },
		);
	}, 30_000);

	const permutations = <T>(items: T[]): T[][] =>
		items.length < 2
			? [items]
			: items.flatMap((item, index) =>
					permutations(items.toSpliced(index, 1)).map((rest) => [item, ...rest]),
				);

	it("finds the best order around fixed visits, as trying them all does", () => {
		/** Whether an order fits when each movable stop starts as soon as it can. */
		const fits = (order: RoundStop[], day: RoundProposalInput, endMs: number) => {
			let readyMs = Number.NEGATIVE_INFINITY;
			let from: RoundStop | undefined;
			const firstMs = Math.min(...day.stops.map(({ startMs }) => startMs));
			for (const item of order) {
				const travelMin = from ? Math.max(5, line(from.place, item.place) ?? 0) : 0;
				const arrivalMs = readyMs + travelMin * MINUTE;
				const isMovable = day.movable.has(item.id);
				if (!isMovable && arrivalMs > item.startMs) return false;
				readyMs = (isMovable ? Math.max(firstMs, arrivalMs) : item.startMs) + 20 * MINUTE;
				if (isMovable && readyMs > endMs) return false;
				from = item;
			}
			return true;
		};
		fc.assert(
			fc.property(dayArb(2, 6), (shape) => {
				const day = toInput(shape);
				const plan = planRound(day.stops, day.base, line);
				// A day that does not fit may end later, by a rule of its own: checked above.
				fc.pre(plan.legs.every(({ lateMin }) => lateMin === 0));
				const endMs = Math.max(...day.stops.map(({ startMs }) => startMs + 20 * MINUTE));
				const best = Math.min(
					...permutations([...day.stops])
						.filter((order) => fits(order, day, endMs))
						.map((order) => planRound(order, day.base, line).totalMin),
				);
				expect(proposeRound(day)?.proposedMin ?? plan.totalMin).toBe(best);
			}),
			{ numRuns: 100 },
		);
	}, 30_000);

	it("finds the best order of a small day, as trying them all does", () => {
		fc.assert(
			fc.property(
				fc.array(fc.integer({ min: 0, max: 12 }), { minLength: 2, maxLength: 5 }),
				(places) => {
					// Wide gaps and every visit free to move: only the travel decides.
					const stops = places.map((place, index) => ({
						...stop(String(index), String(place), "08:00"),
						startMs: at("08:00") + index * 120 * MINUTE,
					}));
					const day = input(
						stops,
						stops.map(({ id }) => id),
					);
					const best = Math.min(
						...permutations(stops).map((order) => planRound(order, day.base, line).totalMin),
					);
					const proposal = proposeRound(day);
					expect(proposal?.proposedMin ?? planRound(stops, day.base, line).totalMin).toBe(best);
				},
			),
			{ numRuns: 80 },
		);
	}, 30_000);
});
