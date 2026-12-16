/**
 * What the pages of on-duty pharmacies print from their slots, pure so it is unit-tested
 * without Next.js: a duty's local hours, the areas a page links to with where each stands, and
 * the pharmacies of the structured data. Every time is the market's (`DutyMarket.timeZone`),
 * never the visitor's.
 */
import { dutyBoard } from "@apercura/core/duty";
import { instantToLocalDate, isoWeekday } from "@apercura/core/time";
import type { DutyPharmacyInput, OpeningHoursInput } from "~/lib/structured-data";
import type { DutyEntry } from "~/server/queries/duty";
import type { PlaceRef } from "~/server/queries/types";

const SCHEMA_DAYS = [
	"Monday",
	"Tuesday",
	"Wednesday",
	"Thursday",
	"Friday",
	"Saturday",
	"Sunday",
] as const;

const clocks = new Map<string, Intl.DateTimeFormat>();

/** `HH:mm` of an instant in `timeZone`, on a 24-hour clock. */
export function localClock(ms: number, timeZone: string): string {
	let clock = clocks.get(timeZone);
	if (!clock) {
		clock = new Intl.DateTimeFormat("en-GB", {
			timeZone,
			hour: "2-digit",
			minute: "2-digit",
			hourCycle: "h23",
		});
		clocks.set(timeZone, clock);
	}
	return clock.format(ms);
}

/** An address and a phone, either of which a rota or a page may not give. */
type Contact = { address: string | null; phone: string | null };

/**
 * Where and how to reach a pharmacy on duty: the rota's address and number, the freshest (the
 * pharmacy's page may come from an older edition of a register and still hold the address it
 * moved from), each else the page's when the rota gives none (Florence's rota has no number).
 * `page` is null when the slot has no published page.
 */
export function dutyContact(
	rota: Contact,
	page: Contact | null,
): Pick<DutyEntry, "address" | "addressFromRota" | "phone"> {
	return {
		address: rota.address || page?.address || null,
		addressFromRota: Boolean(rota.address),
		phone: rota.phone || page?.phone || null,
	};
}

/**
 * The address line of a duty: the rota's as it writes it, which ends with its own town (the name
 * of the place it is in may differ: `Castellón` in Castelló de la Plana, `Mutilva` in Aranguren);
 * else the page's street, then the place's name `town`; else that name alone.
 */
export function dutyAddressLine(
	entry: Pick<DutyEntry, "address" | "addressFromRota">,
	town: string,
): string {
	if (entry.address && (entry.addressFromRota || entry.address.endsWith(town))) {
		return entry.address;
	}
	return [entry.address, town].filter(Boolean).join(", ");
}

/** A duty's local hours: the day it starts on, its opening and closing time. */
export type DutyHours = {
	/** The local day the duty starts on (`YYYY-MM-DD`). */
	day: string;
	opens: string;
	closes: string;
	/** Whether it closes on a later local day than it opens (a night duty). */
	overnight: boolean;
};

export function dutyHours(
	slot: Pick<DutyEntry, "startsAt" | "endsAt">,
	timeZone: string,
): DutyHours {
	const day = instantToLocalDate(slot.startsAt, timeZone).toString();
	// The end is excluded: a duty to midnight closes on its own day.
	const lastDay = instantToLocalDate(slot.endsAt - 1, timeZone).toString();
	return {
		day,
		opens: localClock(slot.startsAt, timeZone),
		closes: localClock(slot.endsAt, timeZone),
		overnight: lastDay !== day,
	};
}

/** Whether a duty on now ends on a later local day than `today` (the market's day, `YYYY-MM-DD`). */
export function endsAfterToday(
	slot: Pick<DutyEntry, "endsAt">,
	timeZone: string,
	today: string,
): boolean {
	return instantToLocalDate(slot.endsAt - 1, timeZone).toString() !== today;
}

/** A duty as schema.org opening hours: its weekday and hours, valid on that one date. */
export function dutyOpeningHours(
	slot: Pick<DutyEntry, "startsAt" | "endsAt">,
	timeZone: string,
): OpeningHoursInput {
	const hours = dutyHours(slot, timeZone);
	const weekday = isoWeekday(instantToLocalDate(slot.startsAt, timeZone));
	return {
		days: [SCHEMA_DAYS[weekday - 1] ?? "Monday"],
		opens: hours.opens,
		closes: hours.closes,
		validFrom: hours.day,
		validThrough: hours.day,
	};
}

/** Where an area stands: a pharmacy on duty now, the next duty, or none in the days shown. */
export type DutyAreaStatus =
	| { status: "now" }
	| { status: "next"; startsAt: number }
	| { status: "other" };

export type DutyArea = {
	place: PlaceRef;
	/** The department of a commune (its page's first segment), the place itself for a department. */
	department: PlaceRef;
} & DutyAreaStatus;

/**
 * The areas of a page's slots, by name: each department (`by: "department"`, the market's page)
 * or each commune (`by: "place"`, a department's page), with where it stands at `at`.
 */
export function dutyAreas(
	entries: readonly DutyEntry[],
	by: "department" | "place",
	at: number,
	timeZone: string,
	locale: string,
): DutyArea[] {
	const groups = new Map<number, { place: PlaceRef; department: PlaceRef; slots: DutyEntry[] }>();
	for (const entry of entries) {
		const department = entry.department;
		if (!department) continue;
		const place = by === "department" ? department : entry.place;
		const group = groups.get(place.id) ?? { place, department, slots: [] };
		group.slots.push(entry);
		groups.set(place.id, group);
	}
	const collator = new Intl.Collator(locale);
	return [...groups.values()]
		.map(({ place, department, slots }): DutyArea => {
			const board = dutyBoard(slots, at, timeZone);
			const first = board.next[0];
			if (board.now.length > 0) return { place, department, status: "now" };
			if (first) return { place, department, status: "next", startsAt: first.startsAt };
			return { place, department, status: "other" };
		})
		.sort((a, b) => collator.compare(a.place.name, b.place.name));
}

/**
 * The pharmacies of a page's slots for its structured data, in the order they first appear,
 * each with its duties as dated opening hours. `pageUrl` gives the absolute URL of a pharmacy's
 * page; `pageId` the `@id` of the subject of that page, so both pages describe one entity.
 */
export function dutyPharmacies(
	entries: readonly DutyEntry[],
	input: {
		url: string;
		country: string;
		timeZone: string;
		pageUrl: (slug: string) => string;
		pageId: (url: string) => string;
		fragmentId: (url: string, key: string) => string;
	},
): DutyPharmacyInput[] {
	const byKey = new Map<string, DutyPharmacyInput & { hours: OpeningHoursInput[] }>();
	for (const entry of entries) {
		const key = `${entry.source}:${entry.sourceKey}`;
		let pharmacy = byKey.get(key);
		if (!pharmacy) {
			const url = entry.page ? input.pageUrl(entry.page.slug) : null;
			pharmacy = {
				id: url
					? input.pageId(url)
					: input.fragmentId(input.url, `${entry.source}-${entry.sourceKey}`),
				name: entry.name,
				url,
				phone: entry.phone,
				addressLine: entry.address,
				addressComplement: null,
				postcode: null,
				placeName: entry.place.name,
				country: input.country,
				hours: [],
			};
			byKey.set(key, pharmacy);
		}
		pharmacy.hours.push(dutyOpeningHours(entry, input.timeZone));
	}
	return [...byKey.values()];
}
