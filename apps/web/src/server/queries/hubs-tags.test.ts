/**
 * The tags the views that sum up a market or a place carry (#275): the ones the import derives
 * from what it changed (`market:<cc>`, `hub:<place id>`, packages/etl/src/outbox.ts), next to the
 * coarse ones. Without them a market's first import left its home and directory index empty for
 * weeks. A fake database answers every query with no rows: only the tags are looked at.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PlaceRef } from "./types";

const tags: string[] = [];

vi.mock("next/cache", () => ({
	cacheLife: () => {},
	cacheTag: (...added: string[]) => {
		tags.push(...added);
	},
}));

vi.mock("~/server/db", () => {
	const sql = Object.assign(async () => [], { unsafe: (text: string) => text });
	return { getSql: () => sql, hasDatabaseUrl: () => true };
});

const utrecht: PlaceRef = {
	id: 42,
	kind: "department",
	code: "26",
	name: "Utrecht",
	slug: "utrecht",
	departmentCode: "26",
};

beforeEach(() => {
	tags.length = 0;
});

describe("tags of the market and place summaries", () => {
	it("tag the home's figures with their market", async () => {
		const { getMarketOverview } = await import("./hubs");
		await getMarketOverview("BE");
		expect(tags).toEqual(expect.arrayContaining(["market:be", "market:*", "listing:*"]));
	});

	it("tag the directory index with its market", async () => {
		const { getDirectoryIndex } = await import("./hubs");
		await getDirectoryIndex("NL");
		expect(tags).toEqual(expect.arrayContaining(["market:nl", "market:*", "listing:*", "place:*"]));
		expect(tags).not.toContain("market:fr");
	});

	it("tag a place hub with its place's hub tag", async () => {
		const { getPlaceHub } = await import("./hubs");
		await getPlaceHub("NL", utrecht, false);
		expect(tags).toEqual(expect.arrayContaining(["hub:42", "hub:*", "place:42", "listing:*"]));
	});

	it("tag the listing coverage with its market", async () => {
		const { getListingCoverage } = await import("./hubs");
		await getListingCoverage("HR", "ljekarne");
		expect(tags).toEqual(expect.arrayContaining(["market:hr", "sitemap"]));
	});

	it("tag a slug no place bears yet with its market, until the market's places come", async () => {
		const { resolvePlace } = await import("./places");
		expect(await resolvePlace("NL", "noord-holland", null)).toEqual({ kind: "not_found" });
		expect(tags).toEqual(expect.arrayContaining(["market:nl", "place:*"]));
	});
});
