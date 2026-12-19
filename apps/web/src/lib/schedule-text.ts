import type { OpeningRange } from "@apercura/core/schedule";
import type { IsoWeekday } from "@apercura/core/time";
import { localeTag } from "./slot-format";

/*
 * How opening hours and absences are written, in the page's language: the practitioner page, the
 * result cards, the MCP server and the owner's editor write them alike. Civil days and times, so
 * no time zone takes part: everything is formatted in UTC.
 */

/** A Monday: the day `weekday - 1` days later is the ISO weekday. */
const MONDAY = Date.UTC(2024, 0, 1);
const DAY_MS = 86_400_000;

/** "Monday", as a label: with a capital in every language. */
export function weekdayLabel(weekday: IsoWeekday, locale: string): string {
	const tag = localeTag(locale);
	const name = new Intl.DateTimeFormat(tag, { timeZone: "UTC", weekday: "long" }).format(
		MONDAY + (weekday - 1) * DAY_MS,
	);
	return name.charAt(0).toLocaleUpperCase(tag) + name.slice(1);
}

/** "09:00"; `24:00`, which ends a day, reads "00:00". */
export function timeText(value: string, locale: string): string {
	const [hours, minutes] = value.split(":").map(Number);
	return new Intl.DateTimeFormat(localeTag(locale), {
		timeZone: "UTC",
		hour: "2-digit",
		minute: "2-digit",
		hourCycle: "h23",
	}).format(MONDAY + ((hours ?? 0) * 60 + (minutes ?? 0)) * 60_000);
}

/** "09:00–12:30"; a range that ends with the day reads "18:00–00:00". */
export function rangeText({ start, end }: OpeningRange, locale: string): string {
	return `${timeText(start, locale)}–${timeText(end, locale)}`;
}

export const isWholeDay = (ranges: readonly OpeningRange[]): boolean =>
	ranges.length === 1 && ranges[0]?.start === "00:00" && ranges[0].end === "24:00";

/**
 * A civil date in full ("3 August 2027"), or without its year. French writes the first day of a
 * month as an ordinal ("1er janvier 2027"), which `Intl` does not.
 */
export function civilDateText(date: string, locale: string, withYear = true): string {
	const tag = localeTag(locale);
	const parts = new Intl.DateTimeFormat(tag, {
		timeZone: "UTC",
		day: "numeric",
		month: "long",
		...(withYear ? { year: "numeric" } : {}),
	}).formatToParts(Date.parse(`${date}T12:00:00Z`));
	const french = new Intl.Locale(tag).language === "fr";
	return parts
		.map(({ type, value }) => (french && type === "day" && value === "1" ? "1er" : value))
		.join("");
}

/**
 * A civil day with its weekday, as a list of days names it: "lun. 21 déc." (`short`), or in full
 * for a screen reader, "lundi 21 décembre" (`long`). French writes the first of a month "1er".
 */
export function dayText(date: string, locale: string, style: "short" | "long"): string {
	const tag = localeTag(locale);
	const parts = new Intl.DateTimeFormat(tag, {
		timeZone: "UTC",
		weekday: style,
		day: "numeric",
		month: style,
	}).formatToParts(Date.parse(`${date}T12:00:00Z`));
	const french = new Intl.Locale(tag).language === "fr";
	return parts
		.map(({ type, value }) => (french && type === "day" && value === "1" ? "1er" : value))
		.join("");
}

/** The message of an absence's dates (`Schedule`), and its arguments. */
export function absenceMessage(
	absence: { startsOn: string; endsOn: string },
	locale: string,
	/** A practice, a facility or one place of several closes; a person is away. */
	closes: boolean,
) {
	const oneDay = absence.startsOn === absence.endsOn;
	const key = closes
		? oneDay
			? ("closedDay" as const)
			: ("closedDates" as const)
		: oneDay
			? ("awayDay" as const)
			: ("away" as const);
	// "from 3 August to 20 August 2027": the year once, unless the dates have two.
	const sameYear = absence.startsOn.slice(0, 4) === absence.endsOn.slice(0, 4);
	return {
		key,
		values: {
			from: civilDateText(absence.startsOn, locale, oneDay || !sameYear),
			until: civilDateText(absence.endsOn, locale),
		},
	};
}

/**
 * Who replaces during an absence (`Schedule`): the dates are repeated only when they are not the
 * absence's own.
 */
export function replacementMessage(
	replacement: { name: string; startsOn: string; endsOn: string; everyDay: boolean },
	absence: { startsOn: string; endsOn: string },
	locale: string,
) {
	const { name, startsOn, endsOn, everyDay } = replacement;
	const throughout = everyDay && startsOn === absence.startsOn && endsOn === absence.endsOn;
	const key = throughout
		? ("replaced" as const)
		: startsOn === endsOn
			? ("replacedDay" as const)
			: everyDay
				? ("replacedDates" as const)
				: ("replacedSome" as const);
	const { values } = absenceMessage(replacement, locale, false);
	return { key, values: { name, ...values } };
}

/** A page's places as an absence names them. */
export type NamedPlace = { siteId: number; name: string };

/**
 * The same for an absence of a page: about one of its several places, it names the place, which
 * closes whoever the page is about.
 */
export function pageAbsence(
	absence: { siteId: number | null; startsOn: string; endsOn: string },
	{ places, closes, locale }: { places: readonly NamedPlace[]; closes: boolean; locale: string },
) {
	const onePlace = absence.siteId !== null && places.length > 1;
	return {
		...absenceMessage(absence, locale, closes || onePlace),
		place: onePlace ? places.find((item) => item.siteId === absence.siteId)?.name : undefined,
	};
}
