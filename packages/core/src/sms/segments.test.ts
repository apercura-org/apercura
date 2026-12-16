import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { smsLength, toGsm7 } from "./segments";

/** One unit each in the GSM alphabet, two for the last one, and two outside of it. */
const gsmCharacter = fc.constantFrom("a", "Z", "0", " ", "é", "à", "@", "\n", "€", "[");
const anyCharacter = fc.oneof(gsmCharacter, fc.constantFrom("ê", "中", "\u{1f600}"));
const join = (characters: string[]) => characters.join("");

describe("smsLength", () => {
	it("counts the parts on both sides of each limit", () => {
		expect(smsLength("")).toEqual({ encoding: "gsm7", units: 0, segments: 0 });
		expect(smsLength("a".repeat(160))).toEqual({ encoding: "gsm7", units: 160, segments: 1 });
		expect(smsLength("a".repeat(161)).segments).toBe(2);
		expect(smsLength("a".repeat(306)).segments).toBe(2);
		expect(smsLength("a".repeat(307)).segments).toBe(3);
		expect(smsLength("中".repeat(70))).toEqual({ encoding: "ucs2", units: 70, segments: 1 });
		expect(smsLength("中".repeat(71)).segments).toBe(2);
		expect(smsLength("中".repeat(134)).segments).toBe(2);
		expect(smsLength("中".repeat(135)).segments).toBe(3);
	});

	it("counts two units for an extended character, never cut from its escape", () => {
		expect(smsLength("€".repeat(80))).toEqual({ encoding: "gsm7", units: 160, segments: 1 });
		// 306 units fit in two parts, but the 153rd place of the first cannot hold half of one.
		expect(smsLength("€".repeat(153))).toEqual({ encoding: "gsm7", units: 306, segments: 3 });
	});

	it("never cuts a surrogate pair", () => {
		expect(smsLength("\u{1f600}".repeat(35))).toEqual({ encoding: "ucs2", units: 70, segments: 1 });
		// 134 units: 33 pairs a part, so a third one.
		expect(smsLength("\u{1f600}".repeat(67)).segments).toBe(3);
	});

	it("uses one character outside the alphabet to change the whole message", () => {
		expect(smsLength("a".repeat(100)).segments).toBe(1);
		expect(smsLength(`${"a".repeat(99)}ê`)).toEqual({ encoding: "ucs2", units: 100, segments: 2 });
	});

	it("gives the parts exactly the room the units need", () => {
		fc.assert(
			fc.property(fc.array(anyCharacter, { maxLength: 800 }).map(join), (text) => {
				const { encoding, units, segments } = smsLength(text);
				const [alone, joined] = encoding === "gsm7" ? [160, 153] : [70, 67];
				if (units <= alone) {
					expect(segments).toBe(units === 0 ? 0 : 1);
					return;
				}
				expect(segments * joined).toBeGreaterThanOrEqual(units);
				// A part loses one unit at most to a character that does not fit.
				expect(segments).toBeLessThanOrEqual(Math.ceil(units / (joined - 1)));
			}),
		);
	});

	it("never takes fewer parts for a longer text of the same alphabet", () => {
		fc.assert(
			fc.property(
				fc.array(gsmCharacter, { maxLength: 500 }).map(join),
				fc.array(gsmCharacter, { maxLength: 200 }).map(join),
				(text, more) => {
					expect(smsLength(text + more).segments).toBeGreaterThanOrEqual(smsLength(text).segments);
				},
			),
		);
	});
});

describe("toGsm7", () => {
	it("keeps the accents the alphabet has and drops the others", () => {
		expect(toGsm7("Hôpital de l’Être, santé à Orléans")).toBe("Hopital de l'Etre, santé à Orléans");
		expect(toGsm7("sábado – « cœur » …")).toBe('sabado - " coeur " ...');
		expect(toGsm7("24\u00a0h\u202f: oui")).toBe("24 h : oui");
	});

	it("reads a decomposed accent like a composed one", () => {
		expect(toGsm7("e\u0301te\u0301")).toBe("\u00e9t\u00e9");
	});

	it("keeps what has no equivalent, and the message is then counted in UCS-2", () => {
		expect(toGsm7("Κέντρο 中")).toContain("中");
		expect(smsLength(toGsm7("中")).encoding).toBe("ucs2");
	});

	it("is stable, and puts any accented Latin text in the alphabet", () => {
		const latin = fc.constantFrom(
			..."abcXYZ 09.,:/-çÇêëîïôûùéèàâÿñáíóúãõäöüÄÖÜß’“”«»…œŒ–—\u00a0\u202f",
		);
		fc.assert(
			fc.property(fc.array(latin, { maxLength: 200 }).map(join), (text) => {
				const plain = toGsm7(text);
				expect(smsLength(plain).encoding).toBe("gsm7");
				expect(toGsm7(plain)).toBe(plain);
			}),
		);
	});
});
