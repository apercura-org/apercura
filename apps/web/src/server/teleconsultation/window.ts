import { CALL_LIMITS } from "./config";

/** Statuses whose call may be held: `completed` comes a day after the end, never during it. */
export const CALL_STATUS = "confirmed";

/** When the link of an appointment works: from 10 minutes before it to 30 minutes after it. */
export function callWindow({ startsAt, endsAt }: { startsAt: Date; endsAt: Date }) {
	return {
		opensAt: new Date(startsAt.getTime() - CALL_LIMITS.opensBeforeMs),
		closesAt: new Date(endsAt.getTime() + CALL_LIMITS.closesAfterMs),
	};
}

/** `early` before the link opens, `closed` from the instant it closes. */
export function windowState(
	appointment: { startsAt: Date; endsAt: Date },
	nowMs: number,
): "early" | "open" | "closed" {
	const { opensAt, closesAt } = callWindow(appointment);
	if (nowMs < opensAt.getTime()) return "early";
	return nowMs < closesAt.getTime() ? "open" : "closed";
}

interface CallNow {
	status: string;
	startsAt: Date;
	endsAt: Date;
	admittedAt: Date | null;
	endedAt: Date | null;
}

/**
 * Whether the call may be entered. The link's hours decide who may begin one; a call under way (the
 * patient was let in and nobody ended it) decides for itself, so that a connection lost after the
 * link closed can be taken up again, up to a hard limit.
 */
export function callState(call: CallNow, nowMs: number): "early" | "open" | "closed" {
	if (call.status !== CALL_STATUS) return "closed";
	const underWay = call.admittedAt !== null && call.endedAt === null;
	if (underWay && nowMs < call.endsAt.getTime() + CALL_LIMITS.runsAfterMs) return "open";
	return windowState(call, nowMs);
}

/** Whether a patient is in the waiting room: their page gave a sign of life just now. */
export const isWaiting = (patientWaitingAt: Date | null, nowMs: number) =>
	patientWaitingAt !== null && nowMs - patientWaitingAt.getTime() < CALL_LIMITS.waitingMs;
