/**
 * Belgian phone numbers (`+32`) and postcodes: normalization and display in the national form.
 * Pure functions, no I/O.
 *
 * Numbering (the Belgian Institute for Postal Services and Telecommunications' plan): a trunk
 * prefix `0`, then eight digits for a fixed line, nine for a mobile (`04xx`). A fixed line's area
 * code has one digit in the four largest zones (`02` Brussels, `03` Antwerp, `04` Liège, `09`
 * Ghent) and two elsewhere (`071` Charleroi, `050` Bruges, `016` Leuven). Written with the area
 * code apart and the rest in pairs (`02 123 45 67`, `071 65 54 37`, `0470 12 34 56`); `0800`
 * numbers as `0800 12 345`.
 *
 * Postcodes (bpost): four digits, from `1000` (Brussels) to `9992`.
 */

/** The one-digit area codes of fixed lines: Brussels, Antwerp, Liège and Ghent. */
const ONE_DIGIT_AREAS = new Set(["2", "3", "4", "9"]);

/** A fixed line after the trunk `0`: eight digits, never starting with `0`. */
const FIXED = /^[1-9]\d{7}$/;

/** A mobile after the trunk `0`: nine digits starting with `4` (`0456`, `0470`–`0499`). */
const MOBILE = /^4[5-9]\d{7}$/;

/**
 * Converts a Belgian number as published (`+32-71-655437`, `071/65.54.37`, `0470 12 34 56`,
 * `0032 2 123 45 67`, `+32 (0)2 123 45 67`) to E.164 (`+3271655437`). Returns null when it is not
 * a plausible Belgian number. A list of numbers (`071 65 54 37 - 071 65 54 38`) gives its first
 * one. Numbers of another country keep their international form.
 */
export function toE164Be(raw: string | null | undefined): string | null {
	if (!raw) return null;
	const first = raw.split(/[,;]| \/ | - | of | ou | or /i)[0] ?? "";
	let digits = first.replace(/\(0\)/g, "").replace(/[^\d+]/g, "");
	if (digits.startsWith("+")) {
		if (!digits.startsWith("+32")) return /^\+\d{8,15}$/.test(digits) ? digits : null;
		digits = digits.slice(3);
	} else if (digits.startsWith("0032")) {
		digits = digits.slice(4);
	} else if (digits.startsWith("0")) {
		digits = digits.slice(1);
	} else {
		return null;
	}
	if (digits.startsWith("0")) digits = digits.slice(1);
	return MOBILE.test(digits) || FIXED.test(digits) ? `+32${digits}` : null;
}

/** True for a Belgian mobile number (`+32470123456`): a person's line as often as a place's. */
export function isBeMobile(e164: string): boolean {
	return e164.startsWith("+32") && MOBILE.test(e164.slice(3));
}

/**
 * Prints a Belgian E.164 number the way Belgium writes it: the trunk `0` and the area code, then
 * pairs (`02 123 45 67`, `071 65 54 37`), a mobile after its four-digit prefix (`0470 12 34 56`),
 * a free number after `0800` (`0800 12 345`). Numbers of another country are returned unchanged.
 */
export function formatPhoneBe(e164: string): string {
	if (!e164.startsWith("+32")) return e164;
	const national = e164.slice(3);
	if (MOBILE.test(national)) {
		return `0${national.slice(0, 3)} ${national.slice(3, 5)} ${national.slice(5, 7)} ${national.slice(7)}`;
	}
	if (!FIXED.test(national)) return e164;
	if (/^(?:800|90\d)/.test(national)) return `0${national.slice(0, 3)} ${national.slice(3)}`;
	if (ONE_DIGIT_AREAS.has(national.charAt(0))) {
		return `0${national.charAt(0)} ${national.slice(1, 4)} ${national.slice(4, 6)} ${national.slice(6)}`;
	}
	return `0${national.slice(0, 2)} ${national.slice(2, 4)} ${national.slice(4, 6)} ${national.slice(6)}`;
}

/** A Belgian postcode: four digits, from `1000` (`9000`). */
export const BE_POSTCODE = /^[1-9]\d{3}$/;

/**
 * A postcode as published (`9000`, `B-9000`, `BE 9000`, the number `9000`) in its written form,
 * four digits; null when it is not one.
 */
export function normalizeBePostcode(raw: string | number | null | undefined): string | null {
	if (raw === null || raw === undefined) return null;
	const text = String(raw)
		.trim()
		.replace(/^(?:BE?)[\s-]*/i, "");
	return BE_POSTCODE.test(text) ? text : null;
}
