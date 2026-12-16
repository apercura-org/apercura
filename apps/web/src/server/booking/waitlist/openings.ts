import { computeSlots, MAX_SLOT_DAYS } from "@apercura/core/booking";
import { instantToLocalDate, parseLocalDate } from "@apercura/core/time";
import type { Executor } from "~/server/db-executor";
import { type AppointmentTypeRow, type CalendarRow, slotQuery } from "../availability";

/**
 * Bookable starts (UTC ms, ascending) of a reason from now to the end of the local day `untilDay`,
 * within the calendar's horizon: the engine's own answer, as the booking panel shows it.
 */
export async function bookableStarts(
	db: Executor,
	calendar: CalendarRow,
	type: AppointmentTypeRow,
	untilDay: string,
	nowMs: number,
): Promise<number[]> {
	const today = instantToLocalDate(nowMs, calendar.timeZone);
	const last = parseLocalDate(untilDay);
	const horizon = today.add({ days: calendar.horizonDays });
	const days = (last.compare(horizon) < 0 ? last : horizon).compare(today) + 1;
	if (days < 1) {
		return [];
	}
	const query = await slotQuery(db, calendar, type, { fromDate: today.toString(), days }, nowMs);
	const starts: number[] = [];
	for (let offset = 0; offset < days; offset += MAX_SLOT_DAYS) {
		starts.push(
			...computeSlots({
				...query,
				fromDate: today.add({ days: offset }).toString(),
				days: Math.min(MAX_SLOT_DAYS, days - offset),
			}),
		);
	}
	return starts;
}
