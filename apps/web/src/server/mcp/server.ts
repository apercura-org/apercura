import "server-only";

import { McpServer, type ToolAnnotations } from "@modelcontextprotocol/server";
import type { McpContext } from "./context";
import { MARKETS } from "./locale";
import { runTool } from "./result";
import { appointmentSlotsInput, listAppointmentSlots } from "./tools/appointment-slots";
import { getPage, getPageInput } from "./tools/get-page";
import { findOnDutyPharmacy, onDutyInput } from "./tools/on-duty";
import { searchCare, searchCareInput } from "./tools/search-care";

/*
 * Apercura's public MCP server: four read-only tools over the directory's public pages. Nothing
 * here writes, holds a time, or takes a patient's name, email, phone or health information:
 * booking is finished by the patient on the website (docs/adr/0003-mcp-server.md).
 */

export const MCP_SERVER_NAME = "apercura";
export const MCP_SERVER_VERSION = "1.0.0";

export const MCP_INSTRUCTIONS = `Apercura (https://apercura.org) is a public directory of health practitioners and places of care in ${MARKETS.length} European markets (${MARKETS.join(", ")}), built from official registries. These tools read its public pages only.

- search_care: find practitioners, establishments and listings by kind of care or name, and place.
- get_page: the public facts of one practitioner's or establishment's page (addresses, phones, languages, fees where shown, booking, sources).
- find_on_duty_pharmacy: the pharmacies on duty where Apercura reads the official rota (Cyprus; Madrid, Navarra, Castellón and Zaragoza in Spain; Friuli Venezia Giulia and Florence in Italy); elsewhere, the official services that say which pharmacy is on duty. Never say a pharmacy is on duty without a rota answer, and always tell the user to call the pharmacy before going.
- list_appointment_slots: the appointment types and free times of a practitioner who takes online bookings, each with a link. The patient books on apercura.org themselves (their details, then a code sent by email): these tools cannot book, cancel or hold a time.

This is a directory, not medical advice. In an emergency, the user must call 112 (or the local emergency number the answers give), not look for a practitioner. Quote each page's URL and its sources when you use its facts.`;

/** Every tool reads public pages only, and the same call answers the same way. */
const READ_ONLY: ToolAnnotations = {
	readOnlyHint: true,
	destructiveHint: false,
	idempotentHint: true,
	openWorldHint: false,
};

/** A fresh server for one request (the transport is stateless: no session outlives it). */
export function createMcpServer(ctx: McpContext): McpServer {
	const server = new McpServer(
		{ name: MCP_SERVER_NAME, version: MCP_SERVER_VERSION, title: "Apercura" },
		{ instructions: MCP_INSTRUCTIONS },
	);

	server.registerTool(
		"search_care",
		{
			title: "Search the directory",
			description:
				"Search Apercura's directory as its search page does: a kind of care or a name, and a place. Returns the listing page the site would open (with its count), and matching practitioners and establishments, each with its page URL, whether it takes new patients where that is stated, and whether it takes online bookings. Phones are not listed here: get_page gives them as the page shows them.",
			inputSchema: searchCareInput,
			annotations: { ...READ_ONLY, title: "Search the directory" },
		},
		(input) => runTool(ctx, "search_care", () => searchCare(input)),
	);

	server.registerTool(
		"get_page",
		{
			title: "Read a directory page",
			description:
				"The public facts of one practitioner's, facility's or establishment's page on apercura.org: name, profession, places with addresses and public phones, the opening hours (the usual week, then the next 14 days by date with public holidays, special hours and locums), the absences and whether new patients are taken, as an owner states them, languages, fees where the market shows them, online booking, sources and last update. Only what the page itself shows.",
			inputSchema: getPageInput,
			annotations: { ...READ_ONLY, title: "Read a directory page" },
		},
		(input) => runTool(ctx, "get_page", () => getPage(input)),
	);

	server.registerTool(
		"find_on_duty_pharmacy",
		{
			title: "Find an on-duty pharmacy",
			description:
				"Pharmacies on duty now and next, with address, phone and hours, where Apercura reads the official rota; elsewhere the official services that say which pharmacy is on duty (with their price when stated) and the place's pharmacies in the directory. Always includes the emergency numbers and the advice to call the pharmacy before going.",
			inputSchema: onDutyInput,
			annotations: { ...READ_ONLY, idempotentHint: false, title: "Find an on-duty pharmacy" },
		},
		(input) => runTool(ctx, "find_on_duty_pharmacy", () => findOnDutyPharmacy(ctx, input)),
	);

	server.registerTool(
		"list_appointment_slots",
		{
			title: "List free appointment times",
			description:
				"For a practitioner who takes online bookings on Apercura: the calendars, appointment types (duration, new or existing patients, home visits) and free times over up to 14 days, each with a link that opens the booking on that time on apercura.org. Read-only: the patient completes the booking on the website. Without online booking, says so and gives the page's phone.",
			inputSchema: appointmentSlotsInput,
			annotations: { ...READ_ONLY, idempotentHint: false, title: "List free appointment times" },
		},
		(input) => runTool(ctx, "list_appointment_slots", () => listAppointmentSlots(ctx, input)),
	);

	return server;
}
