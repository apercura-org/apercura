import { describe, expect, it } from "vitest";
import {
	messageThreadState,
	PATIENT_MESSAGE_MAX_LENGTH,
	PATIENT_MESSAGES_PER_THREAD,
	PATIENT_MESSAGES_WINDOW_MS,
	patientMessageText,
} from "./messages";

const END = Date.UTC(2027, 0, 12, 9, 30);

const state = (changes: Partial<Parameters<typeof messageThreadState>[0]> = {}) =>
	messageThreadState({
		side: "patient",
		status: "confirmed",
		endsAtMs: END,
		closed: false,
		patientsMayWrite: true,
		messages: 0,
		nowMs: END,
		...changes,
	});

describe("messageThreadState", () => {
	it("is open before the appointment and for 30 days after its end", () => {
		expect(state({ nowMs: END - 90 * 86_400_000 })).toBe("open");
		expect(state({ nowMs: END + PATIENT_MESSAGES_WINDOW_MS - 1 })).toBe("open");
		expect(state({ nowMs: END + PATIENT_MESSAGES_WINDOW_MS })).toBe("over");
		expect(state({ side: "practice", nowMs: END + PATIENT_MESSAGES_WINDOW_MS })).toBe("over");
	});

	it("follows the appointment: nothing to write about once it is cancelled", () => {
		for (const status of ["pending", "confirmed", "completed", "no_show"] as const) {
			expect(state({ status })).toBe("open");
		}
		for (const status of [
			"held",
			"declined",
			"expired",
			"cancelled_by_patient",
			"cancelled_by_practice",
		] as const) {
			expect(state({ status })).toBe("over");
			expect(state({ status, side: "practice" })).toBe("over");
		}
	});

	it("stops both sides once the practice closed the thread", () => {
		expect(state({ closed: true })).toBe("closed");
		expect(state({ closed: true, side: "practice" })).toBe("closed");
	});

	it("lets the practice write where patients may not", () => {
		expect(state({ patientsMayWrite: false })).toBe("off");
		expect(state({ patientsMayWrite: false, side: "practice" })).toBe("open");
	});

	it("stops at the most messages a thread may hold", () => {
		expect(state({ messages: PATIENT_MESSAGES_PER_THREAD - 1 })).toBe("open");
		expect(state({ messages: PATIENT_MESSAGES_PER_THREAD })).toBe("full");
		expect(state({ messages: PATIENT_MESSAGES_PER_THREAD, side: "practice" })).toBe("full");
	});
});

describe("patientMessageText", () => {
	it("keeps the lines and the signs people write with, as plain text", () => {
		expect(patientMessageText("  Bonjour,\r\n\r\n\r\nfièvre <38 & toux  ")).toBe(
			"Bonjour,\n\nfièvre <38 & toux",
		);
	});

	it("refuses an empty text and one over the limit", () => {
		expect(patientMessageText(" \n ")).toBeNull();
		expect(patientMessageText("a".repeat(PATIENT_MESSAGE_MAX_LENGTH))).toHaveLength(
			PATIENT_MESSAGE_MAX_LENGTH,
		);
		expect(patientMessageText("a".repeat(PATIENT_MESSAGE_MAX_LENGTH + 1))).toBeNull();
	});
});
