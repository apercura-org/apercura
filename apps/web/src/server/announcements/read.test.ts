import { describe, expect, it } from "vitest";
import { announcementsOn, announcementToday, type ShownAnnouncement } from "./read";

const of = (id: number, startsOn: string, endsOn: string, pinned = false): ShownAnnouncement => ({
	id,
	kind: "info",
	title: `Information ${id}`,
	body: "Texte.",
	startsOn,
	endsOn,
	pinned,
});

describe("announcementsOn", () => {
	it("prints those of the day, pinned first, then the most recent", () => {
		const found = announcementsOn(
			[
				of(1, "2027-07-01", "2027-07-31"),
				of(2, "2027-07-10", "2027-07-15", true),
				of(3, "2027-07-12", "2027-07-20"),
				of(4, "2027-07-16", "2027-07-31"),
				of(5, "2027-06-01", "2027-07-11"),
			],
			"2027-07-12",
		);
		expect(found.shown.map((item) => item.id)).toEqual([2, 3, 1]);
		expect(found.changesWithDay).toBe(true);
	});

	it("shows one on its last day, and nothing more once every one is over", () => {
		expect(announcementsOn([of(1, "2027-07-01", "2027-07-12")], "2027-07-12").shown).toHaveLength(
			1,
		);
		expect(announcementsOn([of(1, "2027-07-01", "2027-07-12")], "2027-07-13")).toEqual({
			shown: [],
			changesWithDay: false,
		});
	});
});

describe("announcementToday", () => {
	it("reads the day in the place's time zone", () => {
		// 23:30 UTC on 31 December: already 1 January in Paris, still 31 December in Martinique.
		const nowMs = Date.parse("2026-12-31T23:30:00Z");
		expect(announcementToday("FR", "75", nowMs)).toBe("2027-01-01");
		expect(announcementToday("FR", "972", nowMs)).toBe("2026-12-31");
		expect(announcementToday("FR", null, nowMs)).toBe("2027-01-01");
	});
});
