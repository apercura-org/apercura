import { HOUR_MS, type LocalDate, localToInstant, parseLocalDate } from "../time";
import { addDays, type LocumDay } from "./days";

/*
 * Life of a mission, an application and an engagement. Dates are civil dates at the practice:
 * `today` is always the day it is there.
 */

export const MISSION_STATUSES = ["draft", "open", "filled", "cancelled", "expired"] as const;
export type MissionStatus = (typeof MISSION_STATUSES)[number];

export type ApplicationStatus = "pending" | "accepted" | "rejected" | "withdrawn";

export type EngagementStatus = "confirmed" | "completed" | "cancelled";

/** `fill` is the acceptance of an application; `reopen` follows a cancelled engagement. */
export type MissionEvent = "edit" | "publish" | "fill" | "reopen" | "cancel";

const MISSION_TRANSITIONS: Record<
	MissionEvent,
	{ from: readonly MissionStatus[]; to: MissionStatus | null }
> = {
	edit: { from: ["draft", "open"], to: null },
	publish: { from: ["draft"], to: "open" },
	fill: { from: ["open"], to: "filled" },
	reopen: { from: ["filled"], to: "open" },
	cancel: { from: ["draft", "open", "filled"], to: "cancelled" },
};

/** The status an event leads to, or null when the mission does not allow it. */
export function missionAfter(status: MissionStatus, event: MissionEvent): MissionStatus | null {
	const transition = MISSION_TRANSITIONS[event];
	if (!transition.from.includes(status)) return null;
	return transition.to ?? status;
}

/**
 * The status to act on: an open mission whose first day has passed is expired, whether or not the
 * job has written it yet.
 */
export function missionStatusOn(
	mission: { status: MissionStatus; startsOn: LocalDate },
	today: LocalDate,
): MissionStatus {
	return mission.status === "open" && mission.startsOn < today ? "expired" : mission.status;
}

/** A confirmed engagement is completed once its last day has passed. */
export function engagementStatusOn(
	engagement: { status: EngagementStatus; endsOn: LocalDate },
	today: LocalDate,
): EngagementStatus {
	return engagement.status === "confirmed" && engagement.endsOn < today
		? "completed"
		: engagement.status;
}

/** How long both sides keep each other's contact details after the last day. */
const CONTACTS_DAYS_AFTER_END = 30;

/** Whether the two sides may read each other's contact details: never once cancelled. */
export function contactsVisible(
	engagement: { status: EngagementStatus; endsOn: LocalDate },
	today: LocalDate,
): boolean {
	return (
		engagement.status !== "cancelled" &&
		today <= addDays(engagement.endsOn, CONTACTS_DAYS_AFTER_END)
	);
}

/** A mission starting within this delay is urgent. */
const URGENT_MS = 48 * HOUR_MS;
const NOON = 12 * 60;

/** The instant a day starts at the practice: midnight, or noon for an afternoon. */
export function startOfDay(day: LocumDay, timeZone: string): number {
	return localToInstant(parseLocalDate(day.date), day.part === "afternoon" ? NOON : 0, timeZone);
}

/** Starts within 48 hours (real ones: a clock change counts), or has started today. */
export function isUrgent(firstDay: LocumDay, timeZone: string, nowMs: number): boolean {
	return startOfDay(firstDay, timeZone) - nowMs <= URGENT_MS;
}
