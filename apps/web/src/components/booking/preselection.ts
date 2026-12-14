/**
 * A booking link that opens the practitioner page's booking panel on a given calendar, reason and
 * time: `?rdv=1&agenda=<calendar id>&motif=<appointment type id>&creneau=<UTC instant>`. The MCP
 * server's `list_appointment_slots` builds these links; the panel reads them on the client.
 *
 * It only preselects: the panel keeps a calendar and a reason the server lists as open and
 * active, a time only when the server's slot grid lists it as free, and the patient still gives
 * their details, solves the proof of work and confirms with the emailed code. A link that names
 * anything else opens the panel as `?rdv=1` alone does.
 */

/** The booking panel's own parameter: present, the panel is open. */
export const PANEL_PARAM = "rdv";
export const CALENDAR_PARAM = "agenda";
export const TYPE_PARAM = "motif";
export const SLOT_PARAM = "creneau";

export interface BookingPreselection {
	calendarId: string;
	typeId: string | null;
	/** The start the link names (epoch ms), or null. */
	slotMs: number | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** A UTC instant to the minute or second, as `Date.toISOString` writes it (milliseconds optional). */
const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{3})?)?Z$/;

function uuidOf(value: string | null): string | null {
	return value !== null && UUID.test(value) ? value.toLowerCase() : null;
}

function instantOf(value: string | null): number | null {
	if (value === null || !INSTANT.test(value)) return null;
	const ms = Date.parse(value);
	return Number.isFinite(ms) ? ms : null;
}

/**
 * The calendar, reason and time a booking link names, or null when it names no valid calendar.
 * A reason without its calendar, or a time without its reason, is ignored: neither means anything
 * alone.
 */
export function parseBookingPreselection(search: string): BookingPreselection | null {
	const params = new URLSearchParams(search);
	const calendarId = uuidOf(params.get(CALENDAR_PARAM));
	if (!calendarId) return null;
	const typeId = uuidOf(params.get(TYPE_PARAM));
	return {
		calendarId,
		typeId,
		slotMs: typeId ? instantOf(params.get(SLOT_PARAM)) : null,
	};
}

/**
 * The query string (with its `?`) of a booking link: the panel open on a calendar, and on a
 * reason and a time when given.
 */
export function bookingLinkQuery(input: {
	calendarId: string;
	typeId?: string | null;
	startsAt?: Date | null;
}): string {
	const params = new URLSearchParams({ [PANEL_PARAM]: "1", [CALENDAR_PARAM]: input.calendarId });
	if (input.typeId) {
		params.set(TYPE_PARAM, input.typeId);
		if (input.startsAt) params.set(SLOT_PARAM, input.startsAt.toISOString());
	}
	return `?${params.toString()}`;
}

/**
 * The first day of the 14-day window that holds `day`, counted from `today` in whole windows, as
 * the slot grid pages through them; `today` itself for a day in the past or more than a year
 * ahead.
 */
export function windowStartFor(
	today: string,
	day: string,
	windowDays: number,
	addDays: (day: string, days: number) => string,
): string {
	const elapsed = Math.round(
		(Date.parse(`${day}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 86_400_000,
	);
	if (!Number.isFinite(elapsed) || elapsed < 0 || elapsed > 366) return today;
	return addDays(today, Math.floor(elapsed / windowDays) * windowDays);
}
