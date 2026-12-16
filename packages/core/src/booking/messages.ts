import { normalizePlainText } from "../profile";
import type { AppointmentStatus } from "./lifecycle";

/*
 * Messages between a practice and the patient of one appointment (docs/patient-messages.md).
 * There is one thread per appointment, and it ends with it: never an open channel to a doctor.
 */

/** Longest message, in characters. */
export const PATIENT_MESSAGE_MAX_LENGTH = 1_000;

/** Both sides may write until this long after the end of the appointment. */
export const PATIENT_MESSAGES_WINDOW_MS = 30 * 86_400_000;

/** Messages one thread may hold: it is read whole, and it is not a medical file. */
export const PATIENT_MESSAGES_PER_THREAD = 200;

/** An appointment nobody expects any more, or that was never made, has nothing to write about. */
const WRITABLE_STATUSES: ReadonlySet<AppointmentStatus> = new Set([
	"pending",
	"confirmed",
	"completed",
	"no_show",
]);

/**
 * Whether a side may write, or why it may not:
 * - `over`: the appointment was cancelled, or ended more than 30 days ago;
 * - `closed`: the practice closed the thread;
 * - `off`: the practice does not take its patients' messages (it may still write to them);
 * - `full`: the thread holds as many messages as it may.
 */
export type MessageThreadState = "open" | "over" | "closed" | "off" | "full";

export function messageThreadState(input: {
	side: "patient" | "practice";
	status: AppointmentStatus;
	endsAtMs: number;
	closed: boolean;
	/** The setting of the agenda: patients may write. */
	patientsMayWrite: boolean;
	/** Messages already in the thread. */
	messages: number;
	nowMs: number;
}): MessageThreadState {
	if (
		!WRITABLE_STATUSES.has(input.status) ||
		input.nowMs >= input.endsAtMs + PATIENT_MESSAGES_WINDOW_MS
	) {
		return "over";
	}
	if (input.closed) return "closed";
	if (input.side === "patient" && !input.patientsMayWrite) return "off";
	return input.messages >= PATIENT_MESSAGES_PER_THREAD ? "full" : "open";
}

/** The text as it is kept (plain, trimmed), or null when it is empty or too long. */
export function patientMessageText(value: string): string | null {
	const text = normalizePlainText(value, { multiline: true });
	return text.length > 0 && text.length <= PATIENT_MESSAGE_MAX_LENGTH ? text : null;
}
