/**
 * Croatian phone numbers (`+385`) and postcodes: normalization and display in the national
 * forms. Pure functions, no I/O.
 *
 * Numbering (HAKOM, the national numbering plan): a trunk `0`, then eight or nine digits.
 * Geographic numbers have a one-digit area code for Zagreb (`1`) and a two-digit one elsewhere
 * (`20`–`53`); Zagreb's are written `01 234 5678`, the others `021 123 456` or `021 1234 567`.
 * Mobile numbers have a two-digit code (`91`, `92`, `95`, `97`, `98`, `99`) and six or seven
 * digits, written `091 123 4567`. Freephone and premium numbers (`0800`, `060`, `061`, `064`,
 * `069`) have four to six digits after their code. Postcodes: five digits, the first 1 to 5
 * (`10000 Zagreb`, `21000 Split`).
 */

/** Two-digit geographic area codes (`20`–`23`, `31`–`35`, `40`, `42`–`44`, `47`–`49`, `51`–`53`). */
const AREA = /^(?:2[0-3]|3[1-5]|40|4[2-4]|4[7-9]|5[1-3])\d{6,7}$/;
const ZAGREB = /^1\d{6,7}$/;
const MOBILE = /^9[125789]\d{6,7}$/;
const SPECIAL = /^(?:800|6[0149])\d{4,6}$/;

/**
 * Converts a Croatian number as published (`01 234 5678`, `+385 1 234 5678`, `00385 91 123 4567`,
 * `021/123-456`) to E.164 (`+38512345678`). Returns null when it is not a plausible Croatian
 * number. A list of numbers gives its first one; numbers of another country keep their
 * international form.
 */
export function toE164Hr(raw: string | null | undefined): string | null {
	if (!raw) return null;
	const first = raw.split(/[,;]| ili /)[0] ?? "";
	let digits = first.replace(/[^\d+]/g, "");
	if (digits.startsWith("+")) {
		if (!digits.startsWith("+385")) return /^\+\d{8,15}$/.test(digits) ? digits : null;
		digits = digits.slice(4).replace(/^0/, "");
	} else if (digits.startsWith("00385")) {
		digits = digits.slice(5).replace(/^0/, "");
	} else if (digits.startsWith("0")) {
		digits = digits.slice(1);
	} else {
		return null;
	}
	return ZAGREB.test(digits) || AREA.test(digits) || MOBILE.test(digits) || SPECIAL.test(digits)
		? `+385${digits}`
		: null;
}

/**
 * Prints a Croatian E.164 number the way it is written in Croatia: `01 234 5678` in Zagreb,
 * `021 123 456` elsewhere, `091 123 4567` for a mobile one. Numbers of another country are
 * returned unchanged.
 */
export function formatPhoneHr(e164: string): string {
	if (!e164.startsWith("+385")) return e164;
	const national = e164.slice(4);
	if (ZAGREB.test(national)) {
		return `01 ${national.slice(1, 4)} ${national.slice(4)}`;
	}
	if (SPECIAL.test(national)) {
		const code = national.startsWith("800") ? 3 : 2;
		return `0${national.slice(0, code)} ${national.slice(code)}`;
	}
	if (AREA.test(national) || MOBILE.test(national)) {
		return `0${national.slice(0, 2)} ${national.slice(2, 5)} ${national.slice(5)}`;
	}
	return e164;
}

/** A Croatian postcode (`10000`, `21000`). */
export const HR_POSTCODE = /^[1-5]\d{4}$/;

/** A postcode as published (`10000`, `HR-10000`, `10000.0`) in its written form, or null. */
export function normalizeHrPostcode(raw: string | null | undefined): string | null {
	if (!raw) return null;
	const compact = raw
		.trim()
		.replace(/^HR\s*-\s*/i, "")
		.replace(/\.0$/, "");
	return HR_POSTCODE.test(compact) ? compact : null;
}
