import { describe, expect, it } from "vitest";
import { laterCheck } from "./provenance-note";

describe("laterCheck", () => {
	it("gives the day the source was checked when the facts changed before it (#354)", () => {
		// /no/virksomhet/vitusapotek-roros-971760834: changed on 27 November, the sources read
		// on 1 December, as /no/data says.
		expect(laterCheck("2026-11-27", "2026-12-01")).toBe("2026-12-01");
	});

	it("says nothing more when the facts changed on the day of the check, or none is known", () => {
		expect(laterCheck("2026-12-01", "2026-12-01")).toBeNull();
		expect(laterCheck("2026-12-01", "2026-11-30")).toBeNull();
		expect(laterCheck("2026-12-01", null)).toBeNull();
		expect(laterCheck("2026-12-01", undefined)).toBeNull();
	});
});
