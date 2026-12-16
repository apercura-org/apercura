import { escapeText, foldLine, icsUtc } from "~/lib/ics";
import { appOrigin } from "../format";

/**
 * The event of an appointment, for the practitioner's eyes in a calendar that others may see or
 * host: never the patient, the place nor that anyone in particular comes. The reason only when the
 * practitioner asked for it.
 */
export interface AppointmentEvent {
	appointmentId: string;
	revision: number;
	startsAt: Date;
	endsAt: Date;
	stampedAt: Date;
	summary: string;
}

/** UID of an appointment's event, the same as in the private feed and in the emails. */
export function eventUid(appointmentId: string): string {
	return `${appointmentId}@${new URL(appOrigin()).host}`;
}

/** The event as an iCalendar file. */
export function eventFile(event: AppointmentEvent): string {
	const lines = [
		"BEGIN:VCALENDAR",
		"VERSION:2.0",
		"PRODID:-//Apercura//Calendar sync//EN",
		"CALSCALE:GREGORIAN",
		"BEGIN:VEVENT",
		`UID:${eventUid(event.appointmentId)}`,
		`DTSTAMP:${icsUtc(event.stampedAt)}`,
		`SEQUENCE:${event.revision}`,
		`DTSTART:${icsUtc(event.startsAt)}`,
		`DTEND:${icsUtc(event.endsAt)}`,
		`SUMMARY:${escapeText(event.summary)}`,
		"STATUS:CONFIRMED",
		"TRANSP:OPAQUE",
		"CLASS:PRIVATE",
		"END:VEVENT",
		"END:VCALENDAR",
	];
	return `${lines.map(foldLine).join("\r\n")}\r\n`;
}
