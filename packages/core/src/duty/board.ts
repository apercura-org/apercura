/**
 * What a page of on-duty pharmacies shows at an instant: the pharmacies on duty now, the next
 * ones when none is, and the days ahead. Pure, so the page computes it for each request from the
 * slots it caches (`apps/web/src/server/queries/duty.ts`): a cached copy of "on duty now" would
 * be wrong within the hour, the slots it is computed from stay right until the rota changes.
 *
 * Days are the local days of the market's time zone: a slot belongs to the day it starts on, so
 * a night duty from 20:00 to 08:00 is that evening's, and a daylight saving change inside a day
 * changes nothing (the time zone turns instants into days, never a count of hours).
 */
import { instantToLocalDate, type LocalDate } from "../time";
import { type DutySlot, type DutyWindow, dutyWindow, onDutyAt } from "./slots";

/** How many local days a page shows, today included. */
export const DUTY_BOARD_DAYS = 7;

type Timed = Pick<DutySlot, "startsAt" | "endsAt">;

export type DutyBoardDay<T> = {
	/** The local day (`YYYY-MM-DD`). */
	readonly date: LocalDate;
	/** The slots that start that day and are not over, by start. */
	readonly slots: T[];
};

export type DutyBoard<T> = {
	/** The local day of the instant. */
	readonly today: LocalDate;
	/** The slots that cover the instant, the one ending last first. */
	readonly now: T[];
	/**
	 * The slots that start next after the instant (every one starting at that same time), within
	 * the days shown; empty when none does.
	 */
	readonly next: T[];
	/** Today and the following days, each with the slots that start on it and are not over. */
	readonly days: DutyBoardDay<T>[];
};

/**
 * The window a page reads its slots in: from the day before (a night duty that started then may
 * still run) to the last day shown, whole local days.
 */
export function dutyBoardWindow(
	at: number,
	timeZone: string,
	days: number = DUTY_BOARD_DAYS,
): DutyWindow {
	return dutyWindow(at, timeZone, { before: 1, after: days - 1 });
}

/** The board at the instant `at` (UTC ms) in `timeZone`, over `days` local days from today. */
export function dutyBoard<T extends Timed>(
	slots: readonly T[],
	at: number,
	timeZone: string,
	days: number = DUTY_BOARD_DAYS,
): DutyBoard<T> {
	const window = dutyBoardWindow(at, timeZone, days);
	const today = instantToLocalDate(at, timeZone);
	const dates: LocalDate[] = Array.from({ length: days }, (_, index) =>
		today.add({ days: index }).toString(),
	);
	const byDay = new Map<LocalDate, T[]>(dates.map((date) => [date, []]));
	const ahead = slots
		.filter((slot) => slot.endsAt > at && slot.startsAt < window.to)
		.sort((a, b) => a.startsAt - b.startsAt || a.endsAt - b.endsAt);
	for (const slot of ahead) {
		byDay.get(instantToLocalDate(slot.startsAt, timeZone).toString())?.push(slot);
	}
	const upcoming = ahead.filter((slot) => slot.startsAt > at);
	const first = upcoming[0]?.startsAt;
	return {
		today: today.toString(),
		now: onDutyAt(ahead, at),
		next: first === undefined ? [] : upcoming.filter((slot) => slot.startsAt === first),
		days: dates.map((date) => ({ date, slots: byDay.get(date) ?? [] })),
	};
}

/**
 * Whether a page of on-duty pharmacies has anything to show at `at`: a slot on now, or one that
 * starts on a day shown. Such a page is indexed; one without is not (it says when to look again).
 */
export function hasDutyAhead(
	slots: readonly Timed[],
	at: number,
	timeZone: string,
	days: number = DUTY_BOARD_DAYS,
): boolean {
	const board = dutyBoard(slots, at, timeZone, days);
	return board.now.length > 0 || board.days.some((day) => day.slots.length > 0);
}
