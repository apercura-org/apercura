import { describe, expect, it } from "vitest";
import { readTogether } from "./read-together";

const read = { isPending: false, isError: false, failureCount: 0, errorUpdateCount: 0 };
const waiting = { ...read, isPending: true };
const retrying = { ...waiting, failureCount: 1 };
const failed = { ...read, isError: true, failureCount: 4, errorUpdateCount: 1 };
/** Asked again by the reader: pending as at first, but already known to fail. */
const askedAgain = { ...waiting, errorUpdateCount: 1 };
const IDS = ["practice", "centre", "house"];

describe("readTogether", () => {
	it("waits for everyone as long as nothing failed", () => {
		expect(readTogether([read, waiting, read], IDS)).toEqual({
			isPending: true,
			isError: false,
			unread: [],
		});
		expect(readTogether([read, read, read], IDS)).toEqual({
			isPending: false,
			isError: false,
			unread: [],
		});
	});

	it("shows the practice's agenda without a structure's that fails, and names it", () => {
		for (const failing of [retrying, failed, askedAgain]) {
			expect(readTogether([read, read, failing], IDS)).toEqual({
				isPending: false,
				isError: false,
				unread: ["house"],
			});
		}
	});

	it("fails with the practice's own agenda, and waits while it is tried again", () => {
		expect(readTogether([failed, read], IDS)).toMatchObject({ isError: true, unread: [] });
		expect(readTogether([retrying, read], IDS)).toMatchObject({ isPending: true, isError: false });
	});
});
