import { describe, expect, it } from "vitest";
import { OWNER_SHOWS_PHONE, ownerShowsPhone, PROFILE_SHOWS_PHONE } from "./owner-phone";

describe("ownerShowsPhone", () => {
	it("shows the phone of a page without a profile", () => {
		expect(ownerShowsPhone(null)).toBe(true);
		expect(ownerShowsPhone(undefined)).toBe(true);
	});

	it("shows it until the owner's page is published, whatever the owner chose", () => {
		expect(ownerShowsPhone({ publishedAt: null, showPhone: false })).toBe(true);
		expect(ownerShowsPhone({ publishedAt: null, showPhone: true })).toBe(true);
	});

	it("follows the owner's choice once the page is published", () => {
		expect(ownerShowsPhone({ publishedAt: new Date(), showPhone: true })).toBe(true);
		expect(ownerShowsPhone({ publishedAt: new Date(), showPhone: false })).toBe(false);
		expect(ownerShowsPhone({ publishedAt: "2026-12-14T10:00:00Z", showPhone: false })).toBe(false);
	});
});

describe("the rule in SQL", () => {
	it("reads a joined profile row, a missing one showing the phone", () => {
		expect(PROFILE_SHOWS_PHONE("pr")).toBe("(pr.published_at IS NULL OR pr.show_phone)");
	});

	it("looks up the practitioner's profile by its id, hidden only when published", () => {
		const fragment = OWNER_SHOWS_PHONE("p.id").replace(/\s+/g, " ");
		expect(fragment).toBe(
			"NOT EXISTS (SELECT 1 FROM directory.practitioner_profiles owner_choice " +
				"WHERE owner_choice.practitioner_id = p.id " +
				"AND NOT (owner_choice.published_at IS NULL OR owner_choice.show_phone))",
		);
	});

	it("takes an alias or a column, never anything else", () => {
		expect(() => OWNER_SHOWS_PHONE("sd.practitioner_id")).not.toThrow();
		expect(() => OWNER_SHOWS_PHONE("p.id; DROP TABLE x")).toThrow(/identifier/);
		expect(() => OWNER_SHOWS_PHONE("1")).toThrow(/identifier/);
		expect(() => PROFILE_SHOWS_PHONE("pr)")).toThrow(/identifier/);
	});
});
