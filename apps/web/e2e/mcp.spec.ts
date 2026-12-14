import { type APIRequestContext, expect, test } from "@playwright/test";
import { addDays, ownClientAddress, panel, practiceDay } from "./booking-helpers";
import { BOOKING_PRACTITIONERS } from "./booking-seed";

/*
 * The public MCP server (`/mcp`, docs/mcp.md) on the test server: a client's JSON-RPC calls, and
 * the booking link `list_appointment_slots` returns, which opens the practitioner's booking panel
 * on the time it names. The synthetic fixtures and agendas only (`booking-seed.ts`).
 */

const { direct } = BOOKING_PRACTITIONERS;

/** One JSON-RPC exchange in the 2025 (stateless) era; the answer may come as one SSE event. */
async function rpc(
	request: APIRequestContext,
	method: string,
	params: Record<string, unknown> = {},
	headers: Record<string, string> = {},
) {
	const response = await request.post("/mcp", {
		headers: {
			"content-type": "application/json",
			accept: "application/json, text/event-stream",
			"mcp-protocol-version": "2025-11-25",
			// Its own rate-limit bucket (the test server trusts one proxy hop).
			"x-forwarded-for": "10.250.0.7",
			...headers,
		},
		data: { jsonrpc: "2.0", id: 1, method, params },
	});
	expect(response.status()).toBe(200);
	const text = await response.text();
	const json = text.trimStart().startsWith("{")
		? text
		: (text
				.split("\n")
				.find((line) => line.startsWith("data: "))
				?.slice(6) ?? "{}");
	return JSON.parse(json) as { result: Record<string, unknown> };
}

async function callTool(
	request: APIRequestContext,
	name: string,
	args: Record<string, unknown>,
	headers: Record<string, string> = {},
) {
	const { result } = await rpc(request, "tools/call", { name, arguments: args }, headers);
	expect(result.isError ?? false).toBe(false);
	return result.structuredContent as Record<string, unknown>;
}

test("the server lists its four read-only tools", async ({ request }) => {
	const init = await rpc(request, "initialize", {
		protocolVersion: "2025-11-25",
		capabilities: {},
		clientInfo: { name: "e2e", version: "1" },
	});
	expect(init.result.serverInfo).toMatchObject({ name: "apercura" });
	const { result } = await rpc(request, "tools/list");
	const tools = result.tools as { name: string; annotations: { readOnlyHint: boolean } }[];
	expect(tools.map((tool) => tool.name).sort()).toEqual([
		"find_on_duty_pharmacy",
		"get_page",
		"list_appointment_slots",
		"search_care",
	]);
	expect(tools.every((tool) => tool.annotations.readOnlyHint)).toBe(true);
	expect((await request.get("/mcp")).status()).toBe(405);
});

test("a pharmacy on duty is read from the rota, with the advice to call first", async ({
	request,
}) => {
	const answer = await callTool(request, "find_on_duty_pharmacy", {
		market: "CY",
		place: "Lefkosia",
		language: "en",
	});
	expect(answer.kind).toBe("rota");
	expect(answer.notice).toContain("Call the pharmacy before you go");
	expect(answer.notice).toContain("112");
	const rota = answer.rota as { onDutyNow: unknown[] };
	expect(rota.onDutyNow.length).toBeGreaterThan(0);
});

test("an assistant's booking link opens the panel on the time it names", async ({
	page,
	request,
}) => {
	await ownClientAddress(page);
	// Past the booking tests' times (they take the first free ones), and in the grid's second
	// 14-day window, which the panel must open on.
	const from = addDays(practiceDay(new Date()), 16);
	const answer = await callTool(request, "list_appointment_slots", {
		url: `https://apercura.org/fr/praticien/${direct.slug}`,
		from,
		days: 3,
	});
	type Slot = { localTime: string; bookingUrl: string };
	const calendars = answer.calendars as {
		appointmentTypes: { name: string; availability: { slots: Slot[] } | null }[];
	}[];
	const consultation = calendars
		.flatMap((calendar) => calendar.appointmentTypes)
		.find((type) => type.name === "Consultation");
	const slot = consultation?.availability?.slots[3];
	expect(slot).toBeDefined();
	const link = new URL((slot as Slot).bookingUrl);
	await page.goto(`${link.pathname}${link.search}`);

	const dialog = panel(page);
	await expect(dialog).toBeVisible();
	// The reason is the link's: the panel opens on its times, the link's time stamped.
	await expect(dialog.getByRole("heading", { name: "Choisissez un horaire" })).toBeVisible();
	const selected = dialog.locator('[role="gridcell"][aria-selected="true"]');
	await expect(selected).toHaveCount(1);
	await expect(selected).toHaveAttribute("aria-label", new RegExp((slot as Slot).localTime));
	// Closing the panel takes the link's parameters away with it.
	await page.keyboard.press("Escape");
	await expect(page).not.toHaveURL(/agenda=|motif=|creneau=/);
});
