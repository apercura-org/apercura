import { describe, expect, it } from "vitest";
import { requestedRange } from "./byte-range";

describe("the part of a file a Range header asks for", () => {
	it("reads a start, a start and an end, or the last bytes", () => {
		expect(requestedRange("bytes=0-", 100)).toEqual({ start: 0, end: 99 });
		expect(requestedRange("bytes=10-19", 100)).toEqual({ start: 10, end: 19 });
		expect(requestedRange("bytes=90-500", 100)).toEqual({ start: 90, end: 99 });
		expect(requestedRange("bytes=-10", 100)).toEqual({ start: 90, end: 99 });
		expect(requestedRange("bytes=-500", 100)).toEqual({ start: 0, end: 99 });
	});

	it("gives the whole file without one it can read", () => {
		for (const header of [null, "", "bytes=-", "bytes=5-2", "bytes=0-1,5-6", "items=0-1"]) {
			expect(requestedRange(header, 100), String(header)).toBeNull();
		}
	});

	it("refuses a part past the end", () => {
		expect(requestedRange("bytes=100-", 100)).toBe("unsatisfiable");
		expect(requestedRange("bytes=-0", 100)).toBe("unsatisfiable");
	});
});
