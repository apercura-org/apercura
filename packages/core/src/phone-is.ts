/**
 * Icelandic phone numbers (`+354`) and postcodes: normalization and display in the national form.
 * Pure functions, no I/O.
 *
 * Numbering (the Electronic Communications Office's numbering plan, Fjarskiptastofa): a closed
 * plan of seven digits, dialled without a trunk prefix. Fixed lines begin with `4` or `5`, mobiles
 * with `6`, `7` or `8`, freephone with `800`. Written as three digits, a space and four
 * (`534 3080`, `864 1234`), as the Icelandic Medicines Agency's lists and Icelandic directories
 * print them.
 *
 * Postcodes (Pósturinn): three digits, the first not 0 (`101` Reykjavík, `600` Akureyri), written
 * before the post town (`203 Kópavogur`).
 */

/** An Icelandic number: seven digits, the first from 4 to 9 (fixed, mobile or service). */
const NATIONAL = /^[4-9]\d{6}$/;

/**
 * Converts an Icelandic number as published (`534 3080`, `575-1700`, `4341158`, `+354 534 3080`,
 * `00354 5343080`) to E.164 (`+3545343080`). Returns null when it is not a plausible Icelandic
 * number. A list of numbers (`544 4114, 1770`, `534 3080 / 534 3081`) gives its first one.
 * Numbers of another country keep their international form.
 */
export function toE164Is(raw: string | null | undefined): string | null {
	if (!raw) return null;
	// The first number of a list: `/`, `,`, `;` and ` eða ` never occur inside one.
	const first = raw.split(/[,;/]| eða | or /i)[0] ?? "";
	let digits = first.replace(/[^\d+]/g, "");
	if (digits.startsWith("+")) {
		if (!digits.startsWith("+354")) return /^\+\d{8,15}$/.test(digits) ? digits : null;
		digits = digits.slice(4);
	} else if (digits.startsWith("00354")) {
		digits = digits.slice(5);
	} else if (digits.startsWith("354") && digits.length === 10) {
		digits = digits.slice(3);
	}
	return NATIONAL.test(digits) ? `+354${digits}` : null;
}

/**
 * Prints an Icelandic E.164 number the way Iceland writes it: three digits, a space and four
 * (`534 3080`). Numbers of another country are returned unchanged.
 */
export function formatPhoneIs(e164: string): string {
	if (!e164.startsWith("+354")) return e164;
	const national = e164.slice(4);
	if (!NATIONAL.test(national)) return e164;
	return `${national.slice(0, 3)} ${national.slice(3)}`;
}

/** An Icelandic postcode: three digits, the first not 0 (`101`, `600`). */
export const IS_POSTCODE = /^[1-9]\d{2}$/;

/**
 * A postcode as published (`101`, ` 203 `, `IS-600`, `IS 600`) in its written form, three digits;
 * null when it is not one.
 */
export function normalizeIsPostcode(raw: string | null | undefined): string | null {
	if (!raw) return null;
	const compact = raw
		.toUpperCase()
		.replace(/[\s.\-–]+/g, "")
		.replace(/^IS(?=\d)/, "");
	return IS_POSTCODE.test(compact) ? compact : null;
}
