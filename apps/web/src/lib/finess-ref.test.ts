import { describe, expect, it } from "vitest";
import { parseFinessRef } from "./finess-ref";

describe("parseFinessRef", () => {
	it("reads a number, with spaces or not, and a page address", () => {
		expect(parseFinessRef("759999106")).toBe("759999106");
		expect(parseFinessRef(" 75 999 910 6 ")).toBe("759999106");
		expect(parseFinessRef("2a0000001")).toBe("2A0000001");
		expect(
			parseFinessRef("https://apercura.test/fr/etablissement/centre-exemple-759999106?a=1#top"),
		).toBe("759999106");
	});

	it("refuses anything else", () => {
		for (const value of [null, "", "19999990013", "75999910", "centre-exemple", "/"]) {
			expect(parseFinessRef(value)).toBeNull();
		}
	});
});
