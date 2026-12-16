import * as schema from "@apercura/db/schema";
import { getTableConfig, PgTable } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";
import { APPOINTMENT_TABLES } from "./hand-over";

/**
 * The tables of an organization's bookings that name no appointment, and why a hand-over leaves
 * them where they are.
 */
const LEFT: Record<string, string> = {
	appointment_types:
		"Each agenda has its own: a moved appointment takes the receiver's (`typeIn`).",
	audit_events: "The log of who read what under that organization's key, its own to keep.",
	availability_exceptions: "The agenda's settings, copied when the receiver gets its own.",
	availability_rules: "The agenda's settings, copied when the receiver gets its own.",
	calendar_links: "The practitioner's own calendar, linked to their practice's agenda alone.",
	calendar_oauth_requests: "A link to an account under way, for one agenda.",
	calendars: "Each organization has its own at a place.",
	home_round_settings: "The agenda's settings, copied when the receiver gets its own.",
	organization_closures: "The organization itself.",
	organization_keys: "Its key never leaves it: what moves is encrypted again.",
	sms_settings: "What each organization chose, and pays for.",
	structure_agendas: "The agreement the hand-over is about.",
	video_appointment_types:
		"Says that a type is held by video: copied with the type (`copyType`), which stays.",
	voice_assistants: "The practice's phone line. A structure has none.",
	voice_calls: "What was said on that line, under its organization's key; names no appointment.",
	voice_messages: "Left on that line for the team that answers it; names no appointment.",
	waitlist_alerts: "The waiting list ends with the agenda (`stopCalendar`).",
	waitlist_ended_counts: "Figures of the agenda's past.",
	waitlist_entries: "The waiting list ends with the agenda (`stopCalendar`).",
};

const tables = Object.values(schema).flatMap((item) => {
	if (!(item instanceof PgTable)) return [];
	const { schema: owner, name, columns, foreignKeys } = getTableConfig(item);
	if (owner !== "care") return [];
	const keys = columns.map((column) => column.name.replaceAll("_", "").toLowerCase());
	return [
		{
			name,
			ofAppointment: keys.includes("appointmentid"),
			ofOrganization: keys.includes("organizationid"),
			parents: foreignKeys.map((key) => getTableConfig(key.reference().foreignTable).name),
		},
	];
});
const names = (found: typeof tables) => found.map(({ name }) => name).sort();

/*
 * A module that adds a table to schema `care` fails here until it says what a hand-over does with
 * it: forgotten, its rows would stay readable by the former organization, or under a key the new
 * one does not have.
 */
describe("what a hand-over moves", () => {
	it("decides for every table that names an appointment", () => {
		expect(names(tables.filter(({ ofAppointment }) => ofAppointment))).toEqual(
			Object.keys(APPOINTMENT_TABLES).sort(),
		);
	});

	it("leaves on purpose every other table of an organization", () => {
		expect(
			names(
				tables.filter(
					({ name, ofAppointment, ofOrganization }) =>
						ofOrganization && !ofAppointment && name !== "appointments",
				),
			),
		).toEqual(Object.keys(LEFT).sort());
	});

	it("knows of no table reached only through one that moves", () => {
		const moving = new Set(["appointments", ...Object.keys(APPOINTMENT_TABLES)]);
		const children = tables.filter(
			({ name, parents }) =>
				!moving.has(name) && !(name in LEFT) && parents.some((parent) => moving.has(parent)),
		);
		expect(names(children)).toEqual([]);
	});
});
