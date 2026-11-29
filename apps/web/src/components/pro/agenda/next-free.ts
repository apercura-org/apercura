import type { CalendarDate } from "@internationalized/date";
import { isoWeekday, localMinutes, minutesOf } from "~/lib/agenda-time";
import type { AgendaCalendar, AgendaEntry } from "./agenda-shared";

/**
 * Where "add an appointment" opens: the first quarter hour from now that is inside today's
 * opening hours and free for the first type's duration; else the next opening day.
 */
export function nextFreeStart({
	calendar,
	day,
	today,
	nowMs,
	dayEnd,
}: {
	calendar: AgendaCalendar;
	/** Today's entries. */
	day: readonly AgendaEntry[];
	today: CalendarDate;
	nowMs: number;
	/** The end of today, in ms. */
	dayEnd: number;
}): { date: CalendarDate; minute: number } {
	const timeZone = calendar.timeZone;
	const step = 15;
	const duration = calendar.types.find((type) => type.active)?.durationMin ?? step;
	const windowsOn = (date: CalendarDate) => {
		const iso = date.toString();
		return calendar.rules
			.filter(
				(rule) =>
					rule.weekday === isoWeekday(date) &&
					(!rule.validFrom || rule.validFrom <= iso) &&
					(!rule.validUntil || rule.validUntil >= iso),
			)
			.map((rule) => [minutesOf(rule.startTime) ?? 0, minutesOf(rule.endTime) ?? 0] as const)
			.sort((a, b) => a[0] - b[0]);
	};
	const busy = day
		.filter(
			(entry) => entry.kind === "block" || ["held", "pending", "confirmed"].includes(entry.status),
		)
		.map((entry) => [
			localMinutes(entry.startsAt.getTime(), timeZone),
			entry.endsAt.getTime() >= dayEnd ? 24 * 60 : localMinutes(entry.endsAt.getTime(), timeZone),
		]);
	const open = windowsOn(today);
	for (
		let minute = Math.ceil(localMinutes(nowMs, timeZone) / step) * step;
		minute + duration <= 24 * 60;
		minute += step
	) {
		const inside = open.some(([from, until]) => from <= minute && minute + duration <= until);
		const free = !busy.some(
			([from, until]) => (from ?? 0) < minute + duration && minute < (until ?? 0),
		);
		if (inside && free) return { date: today, minute };
	}
	for (let offset = 1; offset <= 14; offset += 1) {
		const date = today.add({ days: offset });
		const first = windowsOn(date)[0];
		if (first) return { date, minute: first[0] };
	}
	return { date: today.add({ days: 1 }), minute: 9 * 60 };
}
