import { parseTime, type Time } from "@internationalized/date";
import { hhmm, minutesOf } from "~/lib/agenda-time";

/** "08:30" (or "24:00") as a time field's value, capped at 23:59. */
export const timeOf = (value: string) => {
	const minutes = minutesOf(value);
	return minutes === null ? null : parseTime(hhmm(Math.min(minutes, 23 * 60 + 59)));
};

/** A time field's value as "08:30", or null when empty. */
export const textOf = (time: Time | null) => (time ? hhmm(time.hour * 60 + time.minute) : null);

/** A time field's value in minutes since midnight, or null when empty. */
export const minutesOfTime = (time: Time | null) => (time ? time.hour * 60 + time.minute : null);
