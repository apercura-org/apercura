"use client";

import { useFormatter } from "next-intl";

/** A window that opens and closes at midnight, said as its first and last days at the practice. */
export function useWindowText(timeZone: string) {
	const format = useFormatter();
	const day = (at: number) =>
		format.dateTime(at, { timeZone, day: "numeric", month: "long", year: "numeric" });
	return (window: { from: Date; until: Date }) => ({
		from: day(window.from.getTime()),
		until: day(window.until.getTime() - 1),
	});
}
