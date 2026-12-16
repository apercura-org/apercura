import type { CalendarDate } from "@internationalized/date";
import { instantToLocalDate, localToInstant } from "../time/local";

/** Text messages leave from 8:00 to 20:00, in the practice's time. */
const OPEN_MINUTES = 8 * 60;
const CLOSE_MINUTES = 20 * 60;
/**
 * A reminder that would fall at night leaves at 19:30 the evening before it instead: half an hour
 * of margin for the jobs, which run every few minutes.
 */
const EVENING_MINUTES = 19 * 60 + 30;

/** How long before the appointment a practice may have its reminders sent, in hours. */
export const SMS_DELAYS = [24, 48] as const;
export type SmsDelay = (typeof SMS_DELAYS)[number];

/** Minutes after midnight on the clock of `timeZone`. */
function wallMinutes(ms: number, timeZone: string): number {
	const parts = new Intl.DateTimeFormat("en-GB", {
		timeZone,
		hour: "2-digit",
		minute: "2-digit",
		hourCycle: "h23",
	}).formatToParts(ms);
	const part = (type: "hour" | "minute") =>
		Number(parts.find((item) => item.type === type)?.value ?? 0);
	return part("hour") * 60 + part("minute");
}

/** Whether `ms` is at night at the practice: no text message leaves from 20:00 to 8:00. */
export function isSmsNight(ms: number, timeZone: string): boolean {
	const minutes = wallMinutes(ms, timeZone);
	return minutes < OPEN_MINUTES || minutes >= CLOSE_MINUTES;
}

/** The next 8:00 at the practice, for a message held back at night. */
export function smsMorningAfter(ms: number, timeZone: string): number {
	const day: CalendarDate = instantToLocalDate(ms, timeZone);
	const morning = localToInstant(day, OPEN_MINUTES, timeZone);
	return morning > ms ? morning : localToInstant(day.add({ days: 1 }), OPEN_MINUTES, timeZone);
}

/**
 * When the reminder of an appointment leaves: the same time of day one or two days before, on the
 * practice's clock (so 23 or 25 hours before across a clock change), moved to the evening before
 * when that is at night. Always earlier, never later, than the delay the practice chose.
 */
export function smsReminderAt(startsAtMs: number, delay: SmsDelay, timeZone: string): number {
	const day = instantToLocalDate(startsAtMs, timeZone).subtract({ days: delay / 24 });
	const minutes = wallMinutes(startsAtMs, timeZone);
	if (minutes < OPEN_MINUTES) {
		return localToInstant(day.subtract({ days: 1 }), EVENING_MINUTES, timeZone);
	}
	return localToInstant(day, minutes >= CLOSE_MINUTES ? EVENING_MINUTES : minutes, timeZone);
}
