import { expect, it, vi } from "vitest";
import type { BookingRuntime } from "~/server/booking/runtime";
import { practiceFacts } from "./facts";

const type = (name: string, location: "site" | "home", video = false) => ({
	id: name,
	name,
	durationMin: 20,
	audience: "all",
	location,
	video,
});

vi.mock("~/server/mcp/pages", () => ({ readablePractitionerPage: async () => ({}) }));
vi.mock("~/server/mcp/tools/get-page", () => ({
	describePractitioner: async () => ({ name: "Camille Exemple", places: [], fees: null }),
}));
vi.mock("~/server/booking/public", () => ({
	bookingOptions: async () => ({
		calendars: [
			{
				id: "calendar",
				types: [
					type("Suivi", "site"),
					type("Suivi en vidéo", "site", true),
					type("Visite", "home"),
				],
			},
		],
	}),
}));

it("gives ids to book only for what happens at the practice", async () => {
	const { appointments } = await practiceFacts({} as BookingRuntime, {
		organizationId: "practice",
		practitionerId: 1,
		slug: "camille-exemple",
		language: "fr",
	});
	expect(appointments).toHaveLength(1);
	expect(appointments[0]?.kinds.map(({ name }) => name)).toEqual(["Suivi"]);
	expect(appointments[0]?.held_by_video_booked_only_online).toEqual(["Suivi en vidéo"]);
	expect(appointments[0]?.home_visits).toBe(true);
});
