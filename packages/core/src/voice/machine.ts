/*
 * Where a call stands and what may happen next. Pure: the server stores the state between two
 * turns, and every change goes through `advance`, so that an appointment can only be booked after
 * a time was held and read back, and nothing follows an emergency.
 */

export const CALL_STEPS = [
	"greeting",
	/** The assistant listens for what the caller wants; every request starts here. */
	"need",
	/** Free times were given. */
	"slots",
	/** One time is held and was read back: the caller says yes or no. */
	"confirmation",
	/** A message for the practice was taken; the caller may still ask for something else. */
	"message",
	/** The model is too slow: what the caller says next is the message, word for word. */
	"dictation",
	/** The call leaves the assistant for the practice's own phone. */
	"transfer",
	"ended",
] as const;
export type CallStep = (typeof CALL_STEPS)[number];

/** What was done during a call, in order. */
export const CALL_ACTIONS = ["booked", "requested", "cancelled", "message", "home_visit"] as const;
export type CallAction = (typeof CALL_ACTIONS)[number];

/** What a call came to, as the practice reads it. */
export const CALL_OUTCOMES = [
	"emergency",
	"transferred",
	...CALL_ACTIONS,
	/** Nothing was done but answering. */
	"answered",
	/** The caller said nothing. */
	"abandoned",
	/** A hard limit ended it. */
	"limit",
	/** The model or the server failed. */
	"failed",
] as const;
export type CallOutcome = (typeof CALL_OUTCOMES)[number];

/** A time held for the caller, waiting for their yes. Ids and an instant: nothing about them. */
export interface HeldTime {
	appointmentId: string;
	calendarId: string;
	typeId: string;
	startsAt: string;
	/** The turn it was read back in: a yes can only come in a later one. */
	turn: number;
}

export interface CallState {
	step: CallStep;
	actions: CallAction[];
	held: HeldTime | null;
	emergency: boolean;
	transferred: boolean;
	/** Set when the call ended for a reason that is not the caller's. */
	cut: "limit" | "failed" | null;
	turns: number;
	tokens: number;
	/** Turns the model did not answer in time. */
	late: number;
}

export type CallEvent =
	| { type: "opened" }
	| { type: "heard" }
	| { type: "slots_given" }
	| { type: "held"; held: HeldTime }
	| { type: "released" }
	| { type: "booked"; pending: boolean }
	| { type: "cancelled" }
	| { type: "message_taken"; homeVisit: boolean }
	| { type: "late"; dictate: boolean }
	| { type: "transferred" }
	| { type: "emergency" }
	| { type: "cut"; reason: "limit" | "failed" }
	| { type: "ended" };

export function newCall(): CallState {
	return {
		step: "greeting",
		actions: [],
		held: null,
		emergency: false,
		transferred: false,
		cut: null,
		turns: 0,
		tokens: 0,
		late: 0,
	};
}

/** The steps in which the caller and the assistant still talk. */
const TALKING: readonly CallStep[] = ["need", "slots", "confirmation", "message", "dictation"];

const ALLOWED: Record<CallEvent["type"], readonly CallStep[]> = {
	opened: ["greeting"],
	heard: TALKING,
	slots_given: TALKING,
	held: ["slots", "confirmation"],
	released: ["confirmation"],
	booked: ["confirmation"],
	cancelled: TALKING,
	message_taken: TALKING,
	late: TALKING,
	transferred: TALKING,
	// Nothing comes before an emergency, not even the opening sentence.
	emergency: ["greeting", ...TALKING],
	cut: ["greeting", ...TALKING],
	ended: ["greeting", ...TALKING, "transfer"],
};

export function canAdvance(state: CallState, event: CallEvent["type"]): boolean {
	return ALLOWED[event].includes(state.step);
}

/**
 * Whether the held time may be booked: the caller's yes answers what was read back, so it comes
 * in a later turn.
 */
export function mayBook(state: CallState): state is CallState & { held: HeldTime } {
	return canAdvance(state, "booked") && state.held !== null && state.held.turn < state.turns;
}

/** The call after `event`, or null when it may not happen now. Never changes `state`. */
export function advance(state: CallState, event: CallEvent): CallState | null {
	if (!canAdvance(state, event.type)) return null;
	const did = (action: CallAction) => [...state.actions, action];
	switch (event.type) {
		case "opened":
			return { ...state, step: "need" };
		case "heard":
			return { ...state, turns: state.turns + 1 };
		case "slots_given":
			return { ...state, step: state.held ? "confirmation" : "slots" };
		case "held":
			return { ...state, step: "confirmation", held: event.held };
		case "released":
			return { ...state, step: "slots", held: null };
		case "booked":
			if (!mayBook(state)) return null;
			return {
				...state,
				step: "need",
				held: null,
				actions: did(event.pending ? "requested" : "booked"),
			};
		case "cancelled":
			return { ...state, actions: did("cancelled") };
		case "message_taken":
			return {
				...state,
				step: state.held ? state.step : "message",
				actions: did(event.homeVisit ? "home_visit" : "message"),
			};
		case "late":
			return {
				...state,
				step: event.dictate ? "dictation" : state.step,
				late: state.late + 1,
			};
		case "transferred":
			return { ...state, step: "transfer", transferred: true };
		case "emergency":
			return { ...state, step: "ended", emergency: true };
		case "cut":
			return { ...state, step: "ended", cut: event.reason };
		case "ended":
			return { ...state, step: "ended" };
	}
}

/** Whether the caller can still be heard by the assistant. */
export function isTalking(state: CallState): boolean {
	return TALKING.includes(state.step);
}

/**
 * What the call came to, the most important first: an emergency, a transfer, the last thing that
 * was done for the caller, then how it ended without anything done.
 */
export function outcomeOf(state: CallState): CallOutcome {
	if (state.emergency) return "emergency";
	if (state.transferred) return "transferred";
	const last = state.actions.at(-1);
	if (last) return last;
	if (state.cut) return state.cut;
	return state.turns > 0 ? "answered" : "abandoned";
}
