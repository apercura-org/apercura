import { describe, expect, it } from "vitest";
import { announcementsEnabled, announcementsOffered, announcementsShown } from "./config";

const ON = { FEATURE_ANNOUNCEMENTS: "true" };

describe("the announcements' setting", () => {
	it("is off unless asked", () => {
		expect(announcementsEnabled({})).toBe(false);
		expect(announcementsEnabled({ FEATURE_ANNOUNCEMENTS: "false" })).toBe(false);
		expect(announcementsEnabled(ON)).toBe(true);
		expect(announcementsEnabled({ FEATURE_ANNOUNCEMENTS: "1" })).toBe(true);
	});

	it("prints them on France's pages, and offers the editor in France's space only", () => {
		expect(announcementsShown("FR", ON)).toBe(true);
		expect(announcementsShown("FR", {})).toBe(false);
		expect(announcementsShown("DE", ON)).toBe(false);
		for (const locale of ["fr", "en", "de", "es", "it"] as const) {
			expect(announcementsOffered(locale, ON), locale).toBe(true);
			expect(announcementsOffered(locale, {}), locale).toBe(false);
		}
		expect(announcementsOffered("de-AT", ON)).toBe(false);
		expect(announcementsOffered("en-GB", ON)).toBe(false);
	});
});
