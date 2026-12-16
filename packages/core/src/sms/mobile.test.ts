import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { normalizePhone } from "../crypto/phone";
import { isMobileNumber, typedNumber } from "./mobile";

describe("isMobileNumber", () => {
	it.each([
		["+33612345678", true],
		["+33712345678", true],
		["+590690123456", true],
		["+590691123456", true],
		["+594694123456", true],
		["+596696123456", true],
		["+596697123456", true],
		["+262692123456", true],
		["+262693123456", true],
		["+262639123456", true],
		// Landlines, special numbers and other countries.
		["+33142345678", false],
		["+33912345678", false],
		["+590590123456", false],
		["+262262123456", false],
		["+32470123456", false],
		["+352621123456", false],
		["+3361234567", false],
		["0612345678", false],
	])("%s → %s", (number, mobile) => {
		expect(isMobileNumber(number)).toBe(mobile);
	});
});

describe("typedNumber", () => {
	it.each([
		"06 12 34 56 78",
		"07.12.34.56.78",
		"+33 6 12 34 56 78",
		"+33 (0)6 12 34 56 78",
		"0033 6 12 34 56 78",
		"0690 12 34 56",
		"+33 690 12 34 56",
		"+262 692 12 34 56",
	])("reads %s as a mobile number", (typed) => {
		expect(typedNumber(typed)).toBe("mobile");
	});

	it.each(["01 23 45 67 89", "+33 1 23 45 67 89", "0590 12 34 56", "+32 470 12 34 56"])(
		"reads %s as another complete number",
		(typed) => {
			expect(typedNumber(typed)).toBe("other");
		},
	);

	it.each(["", "06", "06 12 34 56 7", "+33 6 12 34 56", "+262 692 12", "06 12 34 56 789", "abc"])(
		"takes “%s” for a number still being typed",
		(typed) => {
			expect(typedNumber(typed)).toBe("incomplete");
		},
	);

	it("agrees with the number the server keeps", () => {
		const digits = fc.array(fc.integer({ min: 0, max: 9 }), { minLength: 6, maxLength: 9 });
		const prefix = fc.constantFrom(
			...["0", "+33", "+330", "0033", "+590", "+594", "+596", "+262", "+32", "00262"],
		);
		const start = fc.constantFrom("", "6", "7", "690", "694", "696", "692", "639", "590", "1");
		fc.assert(
			fc.property(prefix, start, digits, (code, range, rest) => {
				const typed = code + range + rest.join("");
				let expected = "incomplete";
				try {
					expected = isMobileNumber(normalizePhone(typed)) ? "mobile" : "other";
				} catch {
					// Not a number yet.
				}
				expect(typedNumber(typed)).toBe(expected);
			}),
			{ numRuns: 1_000 },
		);
	});
});
