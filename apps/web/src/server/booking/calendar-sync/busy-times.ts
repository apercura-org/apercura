/**
 * From iCalendar files to the times someone is busy, and nothing else.
 *
 * The lines that could hold health data (title, place, guests, description, notes) are dropped
 * before the file is even parsed. Transparent and cancelled events do not count, nor do the
 * events this application wrote itself. Recurrences are expanded by ical.js, inside the window
 * only, and under a budget: a rule is written by anyone, and some never match any day.
 */
import { localToInstant } from "@apercura/core/time";
import { CalendarDate, CalendarDateTime, toZoned } from "@internationalized/date";
import ICAL from "ical.js";
import { SYNC_LIMITS } from "./config";
import { CalendarSyncError } from "./errors";

const DAY_MS = 86_400_000;

export interface ReadWindow {
	fromMs: number;
	untilMs: number;
	/** Zone of whole days, and of the times that name none this server knows. */
	timeZone: string;
}

export interface BusyRange {
	startMs: number;
	endMs: number;
}

export interface BusyTimes {
	/** Merged, in order. */
	ranges: BusyRange[];
	/** Events that could not be understood: they block nothing, and the practitioner is told. */
	unread: number;
}

/** The properties that say when, and whether it counts. */
const KEPT = new Set([
	"BEGIN",
	"END",
	"UID",
	"DTSTART",
	"DTEND",
	"DURATION",
	"RRULE",
	"RDATE",
	"EXDATE",
	"RECURRENCE-ID",
	"STATUS",
	"TRANSP",
	"TZID",
	"TZOFFSETFROM",
	"TZOFFSETTO",
]);

function withoutContent(file: string): string {
	return file
		.replace(/\r?\n[ \t]/g, "")
		.split(/\r?\n/)
		.filter((line) => KEPT.has((/^[^:;]*/.exec(line)?.[0] ?? "").trim().toUpperCase()))
		.join("\r\n");
}

// ---------------------------------------------------------------------------
// Time zones
// ---------------------------------------------------------------------------

type OffsetOf = (time: ICAL.Time) => number;

/** A zone for ical.js that remembers the days whose clock does not change (nearly all of them). */
class Zone extends ICAL.Timezone {
	readonly #offsetOf: OffsetOf;
	readonly #days = new Map<string, number | null>();

	constructor(tzid: string, offsetOf: OffsetOf) {
		super({ tzid });
		this.#offsetOf = offsetOf;
	}

	override utcOffset(time: ICAL.Time): number {
		const key = `${time.year}-${time.month}-${time.day}`;
		let known = this.#days.get(key);
		if (known === undefined) {
			const at = (hour: number, minute: number) =>
				this.#offsetOf(
					new ICAL.Time(
						{ year: time.year, month: time.month, day: time.day, hour, minute, isDate: false },
						this,
					),
				);
			const first = at(0, 0);
			known = first === at(12, 0) && first === at(23, 59) ? first : null;
			if (this.#days.size > 20_000) this.#days.clear();
			this.#days.set(key, known);
		}
		return known ?? this.#offsetOf(time);
	}
}

/** Offset of a wall-clock time from the runtime's own time zone database, in seconds. */
function systemOffset(timeZone: string): OffsetOf {
	return ({ year, month, day, hour, minute, second }) => {
		const local = new CalendarDateTime(year, month, day, hour, minute, second);
		const wallMs = Date.UTC(year, month - 1, day, hour, minute, second);
		return (wallMs - toZoned(local, timeZone, "compatible").toDate().getTime()) / 1000;
	};
}

/** The runtime's name of an IANA zone, or null when it knows none by that name. */
function systemZone(tzid: string): string | null {
	if (!/^[A-Za-z]/.test(tzid)) return null;
	try {
		return new Intl.DateTimeFormat("en", { timeZone: tzid }).resolvedOptions().timeZone;
	} catch {
		return null;
	}
}

/** Custom zones one file may define (Outlook writes one or two). */
const MAX_FILE_ZONES = 20;

/**
 * Whether a VTIMEZONE can be expanded without a budget: ical.js does it out of our reach, so only
 * yearly changes are accepted, which is what every zone in use has.
 */
function isPlainZone(zone: ICAL.Component): boolean {
	return zone.getAllSubcomponents().every((change) =>
		change.getAllProperties("rrule").every((property) => {
			const rule = property.getFirstValue() as ICAL.Recur;
			return rule.freq === "YEARLY" && Object.values(rule.parts).flat().length <= 10;
		}),
	);
}

/**
 * Gives every time of the file a zone that can be trusted, then runs `read`. The runtime's zones
 * come first (a file may carry outdated rules), then the file's own for the names only it knows
 * ("Romance Standard Time"), then the calendar's zone. ical.js looks zones up in one registry for
 * the whole process: nothing here waits, so the file's own zones are gone before anyone else looks.
 */
function withZones<T>(root: ICAL.Component, fallback: string, read: () => T): T {
	const registry = ICAL.TimezoneService;
	const registered: string[] = [];
	const own = new Map<string, string>();
	const resolved = new Map<string, string>();
	const system = (timeZone: string) => {
		if (!registry.has(timeZone)) {
			registry.register(new Zone(timeZone, systemOffset(timeZone)), timeZone);
		}
		return timeZone;
	};
	try {
		for (const zone of root.getAllSubcomponents("vtimezone")) {
			const tzid = String(zone.getFirstPropertyValue("tzid") ?? "");
			if (tzid && !systemZone(tzid) && own.size < MAX_FILE_ZONES && isPlainZone(zone)) {
				const name = `file:${own.size}`;
				const definition = new ICAL.Timezone({ component: zone, tzid });
				registry.register(new Zone(name, (time) => definition.utcOffset(time)), name);
				registered.push(name);
				own.set(tzid, name);
			}
		}
		root.removeAllSubcomponents("vtimezone");
		for (const event of root.getAllSubcomponents("vevent")) {
			for (const property of event.getAllProperties()) {
				if (!["date-time", "period"].includes(property.type)) continue;
				const tzid = String(property.getParameter("tzid") ?? "");
				let name = resolved.get(tzid);
				if (name === undefined) {
					name = own.get(tzid) ?? system(systemZone(tzid) ?? fallback);
					resolved.set(tzid, name);
				}
				// Ignored by ical.js for a UTC time, which says so itself.
				property.setParameter("tzid", name);
			}
		}
		return read();
	} finally {
		for (const name of registered) registry.remove(name);
	}
}

// ---------------------------------------------------------------------------
// Recurrences
// ---------------------------------------------------------------------------

/** Steps one event may take: a daily one since 1900 fits. */
const MAX_EVENT_STEPS = 60_000;
/** Values of one rule: BYDAY, BYMONTHDAY, BYYEARDAY… */
const MAX_RULE_VALUES = 400;

class RuleTooLong extends Error {}

/** Steps left, for one event and for the whole reading. */
interface Budget {
	event: number;
	total: number;
}

function spend(budget: Budget, steps: number) {
	const taken = Math.min(steps, budget.event);
	budget.event -= taken;
	budget.total -= taken;
	if (budget.total < 0) throw new CalendarSyncError("SYNC_TOO_LARGE");
	if (taken < steps) throw new RuleTooLong();
}

/**
 * ical.js's iterator, which can look for a matching day for ever ("every 7 days, on Mondays",
 * from a Tuesday): each of its loops goes through one of these methods.
 */
class BoundedIterator extends ICAL.RecurIterator {
	declare budget: Budget;
	declare lastYear: number;

	constructor(options: {
		rule: ICAL.Recur;
		dtstart: ICAL.Time;
		budget: Budget;
		lastYear: number;
	}) {
		super(options);
	}

	// Called by the parent's constructor, before this class could set anything itself.
	override fromData(options: {
		rule: ICAL.Recur;
		dtstart: ICAL.Time;
		budget?: Budget;
		lastYear?: number;
	}) {
		this.budget = options.budget ?? { event: 0, total: 0 };
		this.lastYear = options.lastYear ?? 0;
		super.fromData(options);
	}

	override check_contracting_rules(): boolean {
		spend(this.budget, 1);
		// Past the window, any day will do: the caller stops there.
		return this.last.year > this.lastYear || super.check_contracting_rules();
	}

	override increment_monthday(days: number) {
		// One turn of a loop for each day.
		spend(this.budget, Math.floor(days / 100));
		super.increment_monthday(days);
	}

	override increment_month() {
		spend(this.budget, 1);
		super.increment_month();
	}

	override increment_year(years: number) {
		spend(this.budget, 1);
		super.increment_year(years);
	}
}

/** The start of an occurrence, as RECURRENCE-ID and EXDATE name it. */
const dayKey = (time: ICAL.Time) => `${time.year}-${time.month}-${time.day}`;
const instantKey = (time: ICAL.Time) => (time.isDate ? dayKey(time) : String(time.toUnixTime()));

function ruleOf(property: ICAL.Property, start: ICAL.Time): ICAL.Recur {
	const rule = property.getFirstValue() as ICAL.Recur;
	if (Object.values(rule.parts).flat().length > MAX_RULE_VALUES) throw new RuleTooLong();
	if (rule.until?.isDate && !start.isDate) {
		// "Until the 12th" for an event with a time: that day included.
		const { year, month, day } = rule.until;
		rule.until = new ICAL.Time(
			{ year, month, day, hour: 23, minute: 59, second: 59, isDate: false },
			start.zone,
		);
	}
	return rule;
}

/** The busy ranges of one series: its events without RECURRENCE-ID, then its changed occurrences. */
function seriesRanges(
	events: readonly ICAL.Component[],
	window: ReadWindow,
	budget: Budget,
): BusyRange[] {
	const ranges: BusyRange[] = [];
	const add = (startMs: number, endMs: number) => {
		if (endMs > startMs && endMs > window.fromMs && startMs < window.untilMs) {
			ranges.push({ startMs, endMs: Math.min(endMs, window.untilMs) });
		}
	};
	// An occurrence moved or cancelled on its own replaces the one of the series.
	const replaced = new Set<string>();
	for (const event of events) {
		const id = event.getFirstPropertyValue("recurrence-id") as ICAL.Time | null;
		if (id) replaced.add(instantKey(id));
	}
	for (const event of events) {
		if (
			event.getFirstPropertyValue("status") === "CANCELLED" ||
			event.getFirstPropertyValue("transp") === "TRANSPARENT"
		) {
			continue;
		}
		const start = event.getFirstPropertyValue("dtstart") as ICAL.Time | null;
		if (!start) throw new RangeError("An event without a start");
		const rangeAt = rangeOf(event, start, window.timeZone);
		const recurs = event.hasProperty("rrule") || event.hasProperty("rdate");
		if (!recurs || event.hasProperty("recurrence-id")) {
			add(...rangeAt(start));
			continue;
		}

		const skipped = new Set(replaced);
		for (const property of event.getAllProperties("exdate")) {
			for (const date of property.getValues() as ICAL.Time[]) skipped.add(instantKey(date));
		}
		const occurs = (time: ICAL.Time) => {
			// An exception given as a day also cancels the occurrence of that day.
			if (!skipped.has(instantKey(time)) && !skipped.has(dayKey(time))) add(...rangeAt(time));
		};
		occurs(start);
		for (const property of event.getAllProperties("rdate")) {
			for (const value of property.getValues() as (ICAL.Time | ICAL.Period)[]) {
				spend(budget, 1);
				if (value instanceof ICAL.Period) {
					add(value.start.toUnixTime() * 1000, value.getEnd().toUnixTime() * 1000);
				} else {
					occurs(value);
				}
			}
		}
		for (const property of event.getAllProperties("rrule")) {
			const rule = ruleOf(property, start);
			const [startMs, endMs] = rangeAt(start);
			const reachMs = window.fromMs - (endMs - startMs) - DAY_MS;
			// Over before the window, as most old series are: not worth walking through.
			if (rule.until && rule.until.toUnixTime() * 1000 < reachMs) continue;
			const iterator = new BoundedIterator({
				rule,
				dtstart: start,
				budget,
				lastYear: new Date(window.untilMs).getUTCFullYear() + 1,
			});
			for (let time = iterator.next(); time; time = iterator.next()) {
				const ms = time.toUnixTime() * 1000;
				if (ms >= window.untilMs + DAY_MS) break;
				if (ms >= reachMs) occurs(time);
			}
		}
	}
	return ranges;
}

/** The range of an occurrence from its start: the event's own length, in whole days or exact time. */
function rangeOf(event: ICAL.Component, start: ICAL.Time, timeZone: string) {
	const end = event.getFirstPropertyValue("dtend") as ICAL.Time | null;
	const duration = event.getFirstPropertyValue("duration") as ICAL.Duration | null;
	if (start.isDate) {
		const utcDay = (time: ICAL.Time) => Date.UTC(time.year, time.month - 1, time.day) / DAY_MS;
		const length = end ? utcDay(end) - utcDay(start) : (duration?.toSeconds() ?? 0) / 86_400;
		const days = Math.max(1, Math.ceil(length));
		return (time: ICAL.Time): [number, number] => {
			const day = new CalendarDate(time.year, time.month, time.day);
			return [localToInstant(day, 0, timeZone), localToInstant(day.add({ days }), 0, timeZone)];
		};
	}
	const seconds = end ? end.toUnixTime() - start.toUnixTime() : (duration?.toSeconds() ?? 0);
	return (time: ICAL.Time): [number, number] => {
		const startMs = time.toUnixTime() * 1000;
		return [startMs, startMs + seconds * 1000];
	};
}

/** Sorted ranges without overlap: what is left says when, not how many events there were. */
export function mergeRanges(ranges: readonly BusyRange[]): BusyRange[] {
	const merged: BusyRange[] = [];
	for (const range of [...ranges].sort((a, b) => a.startMs - b.startMs)) {
		const last = merged.at(-1);
		if (last && range.startMs <= last.endMs) {
			last.endMs = Math.max(last.endMs, range.endMs);
		} else {
			merged.push({ ...range });
		}
	}
	return merged;
}

/** The busy times of iCalendar files (one, or one for each event of a CalDAV calendar). */
export function busyTimes(
	files: readonly string[],
	window: ReadWindow,
	ownEvents: ReadonlySet<string>,
): BusyTimes {
	const ranges: BusyRange[] = [];
	const budget: Budget = { event: 0, total: SYNC_LIMITS.maxRecurrenceSteps };
	let unread = 0;
	for (const file of files) {
		for (const root of calendarsOf(file)) {
			withZones(root, window.timeZone, () => {
				for (const events of seriesOf(root, ownEvents)) {
					budget.event = MAX_EVENT_STEPS;
					try {
						for (const range of seriesRanges(events, window, budget)) ranges.push(range);
					} catch (error) {
						if (error instanceof CalendarSyncError) throw error;
						unread += 1;
					}
				}
			});
		}
	}
	const merged = mergeRanges(ranges);
	if (merged.length > SYNC_LIMITS.maxRanges) throw new CalendarSyncError("SYNC_TOO_LARGE");
	return { ranges: merged, unread };
}

function calendarsOf(file: string): ICAL.Component[] {
	if (!/^\uFEFF?\s*BEGIN:VCALENDAR/i.test(file)) {
		throw new CalendarSyncError("SYNC_NOT_A_CALENDAR");
	}
	try {
		// One array for one calendar, an array of them for several in a row.
		const parsed = ICAL.parse(withoutContent(file.replace(/^\uFEFF/, "").trimStart())) as unknown[];
		const calendars = (typeof parsed[0] === "string" ? [parsed] : parsed) as unknown[][];
		return calendars.map((calendar) => new ICAL.Component(calendar));
	} catch {
		throw new CalendarSyncError("SYNC_NOT_A_CALENDAR");
	}
}

/** The events grouped by UID, without those this application wrote. */
function seriesOf(
	root: ICAL.Component,
	ownEvents: ReadonlySet<string>,
): Iterable<ICAL.Component[]> {
	const series = new Map<string, ICAL.Component[]>();
	for (const [index, event] of root.getAllSubcomponents("vevent").entries()) {
		const uid = String(event.getFirstPropertyValue("uid") ?? "");
		if (uid && ownEvents.has(uid)) continue;
		const key = uid ? `uid:${uid}` : `event:${index}`;
		const events = series.get(key);
		if (events) events.push(event);
		else series.set(key, [event]);
	}
	return series.values();
}
