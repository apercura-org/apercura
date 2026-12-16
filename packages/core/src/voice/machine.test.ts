import { describe, expect, it } from "vitest";
import {
	advance,
	type CallEvent,
	type CallState,
	isTalking,
	mayBook,
	newCall,
	outcomeOf,
} from "./machine";

const held = (turn: number) => ({
	type: "held" as const,
	held: {
		appointmentId: "a",
		calendarId: "c",
		typeId: "t",
		startsAt: "2026-12-18T08:30:00.000Z",
		turn,
	},
});

/** The call after these events, each of which must be allowed. */
function callAfter(...events: CallEvent[]): CallState {
	return events.reduce((state, event) => {
		const next = advance(state, event);
		if (!next) throw new Error(`${event.type} refused at ${state.step}`);
		return next;
	}, newCall());
}

const opened = { type: "opened" } as const;
const heard = { type: "heard" } as const;
const slots = { type: "slots_given" } as const;
const booked = { type: "booked", pending: false } as const;

describe("the call", () => {
	it("goes from the greeting to a booking", () => {
		const state = callAfter(opened, heard, slots, heard, held(2), heard, booked);
		expect(state).toMatchObject({ step: "need", actions: ["booked"], held: null, turns: 3 });
		expect(outcomeOf(state)).toBe("booked");
	});

	it("holds nothing before times were given", () => {
		expect(advance(callAfter(opened, heard), held(1))).toBeNull();
	});

	it("never books in the turn that read the time back", () => {
		const state = callAfter(opened, heard, slots, held(1));
		expect(mayBook(state)).toBe(false);
		expect(advance(state, booked)).toBeNull();
		expect(mayBook(callAfter(opened, heard, slots, held(1), heard))).toBe(true);
	});

	it("forgets a time given back", () => {
		const state = callAfter(opened, heard, slots, held(1), { type: "released" });
		expect(state).toMatchObject({ step: "slots", held: null });
	});

	it("keeps the time held while other times or a message are asked for", () => {
		const state = callAfter(opened, heard, slots, held(1), heard, slots, {
			type: "message_taken",
			homeVisit: false,
		});
		expect(state).toMatchObject({ step: "confirmation", actions: ["message"] });
		expect(state.held).not.toBeNull();
	});

	it("says nothing more once an emergency, a transfer or an end came", () => {
		for (const last of [
			{ type: "emergency" },
			{ type: "transferred" },
			{ type: "cut", reason: "limit" },
			{ type: "ended" },
		] as const) {
			const state = callAfter(opened, heard, last);
			expect(isTalking(state), last.type).toBe(false);
			expect(advance(state, heard), last.type).toBeNull();
		}
	});

	it("never changes the state it is given", () => {
		const state = callAfter(opened, heard);
		const copy = structuredClone(state);
		advance(state, { type: "message_taken", homeVisit: true });
		expect(state).toEqual(copy);
	});
});

describe("the outcome", () => {
	it("puts an emergency before everything", () => {
		const state = callAfter(opened, heard, { type: "cancelled" }, heard, { type: "emergency" });
		expect(outcomeOf(state)).toBe("emergency");
	});

	it("is the last thing done, else how the call ended", () => {
		expect(outcomeOf(callAfter(opened))).toBe("abandoned");
		expect(outcomeOf(callAfter(opened, heard))).toBe("answered");
		expect(outcomeOf(callAfter(opened, heard, { type: "cut", reason: "failed" }))).toBe("failed");
		expect(
			outcomeOf(
				callAfter(
					opened,
					heard,
					{ type: "cancelled" },
					{ type: "message_taken", homeVisit: true },
					{ type: "ended" },
				),
			),
		).toBe("home_visit");
	});
});
