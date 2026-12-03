/**
 * German phone numbers (`+49`) and postcodes: normalization and display in the national form.
 * Pure functions, no I/O.
 *
 * Numbering (Bundesnetzagentur, Nummernplan): a trunk prefix `0`, an area code
 * (Ortsnetzkennzahl) of two to five digits, then the subscriber number; area codes are
 * prefix-free (but for Haan's `2129` inside Solingen's `212`). Berlin (30), Hamburg (40),
 * Frankfurt am Main (69) and München (89) have two digits, the larger cities three, everywhere
 * else four, and only the eastern `03` zone has five. Mobile numbers start with 15, 16 or 17. Postcodes (Postleitzahl): five digits, `01067`
 * to `99998`.
 */

/** Two-digit area codes. */
const TWO_DIGIT = ["30", "40", "69", "89"];

/**
 * Three-digit area codes: the pattern `[2-9]d1` of the old main cities (`221` Köln, `711`
 * Stuttgart) and the cities numbered otherwise (`228` Bonn, `234` Bochum, `335` Frankfurt
 * (Oder), `340` Dessau…).
 */
const THREE_DIGIT_EXTRA = [
	"202",
	"203",
	"208",
	"209",
	"212",
	"214",
	"228",
	"234",
	"335",
	"340",
	"345",
	"355",
	"365",
	"375",
	"385",
	"395",
	"906",
];

/**
 * The `03` zone's blocks of five-digit area codes, by their first four digits: `3376` holds
 * Teupitz's `33766` and its neighbours', while `3375` (Königs Wusterhausen) is itself an area code.
 * Every other four digits of the zone (after its three-digit cities) are an area code of their
 * own. Read from the Bundesnetzagentur's list of area codes (Vorwahlverzeichnis, 5,202 codes,
 * of which 1,231 have five digits, all in the `03` zone); written by the second and third digits,
 * then the fourth and fifth of each block.
 */
const FIVE_DIGIT_BLOCKS: ReadonlySet<string> = new Set(
	Object.entries({
		"33": "05 08 09 20 23 33 36 39 43 45 47 60 63 65 67 70 73 74 76 83 84 87 92 93 96 97 98",
		"34": "20 22 24 26 29 32 34 36 38 42 44 46 49 60 63 65 67 69 72 74 77 78 90 92 95 97",
		"35": "02 03 05 20 24 26 32 34 36 38 43 45 47 60 69 72 75 77 79 82 84 87 89 93 95 97",
		"36": "02 04 07 08 20 25 33 37 42 45 46 48 60 62 64 65 69 70 73 74 76 78 84 87 92 94 96",
		"37": "20 29 32 34 36 38 42 43 46 60 75",
		"38": "20 22 23 29 30 32 33 35 37 39 42 45 46 48 72 73 75 78 79 82 84 85 87",
		"39": "00 03 05 06 08 20 22 24 26 29 32 34 36 38 39 40 42 45 48 60 72 74 75 77 82 83 85 86 88 92 93 95 97 99",
	}).flatMap(([zone, blocks]) => blocks.split(" ").map((block) => `${zone}${block}`)),
);

/**
 * Four-digit area codes that begin with a three-digit one: Haan (`2129`) inside Solingen's
 * `212`, whose numbers never start with 9.
 */
const FOUR_DIGIT_INSIDE_THREE = ["2129"];

/** Mobile network prefixes printed apart: 015x (four digits), 016x and 017x (three). */
function mobilePrefix(national: string): number {
	if (/^15\d/.test(national)) return 4;
	if (/^1[67]\d/.test(national)) return 3;
	return 0;
}

/**
 * The length of the area code of a national number (without its trunk 0): two to five digits,
 * as the Bundesnetzagentur's list gives every one of its 5,202 area codes.
 */
function areaCodeLength(national: string): number {
	const mobile = mobilePrefix(national);
	if (mobile) return mobile;
	if (/^(?:800|180|900|700)/.test(national)) return 3;
	if (TWO_DIGIT.some((code) => national.startsWith(code))) return 2;
	if (FOUR_DIGIT_INSIDE_THREE.some((code) => national.startsWith(code))) return 4;
	const three = national.slice(0, 3);
	if (/^[2-9]\d1$/.test(three) || THREE_DIGIT_EXTRA.includes(three)) return 3;
	if (FIVE_DIGIT_BLOCKS.has(national.slice(0, 4))) return 5;
	return 4;
}

/**
 * Converts a German number as published (`0461 812-0`, `040 1818-850`, `+49 (0)30 4505-0`,
 * `0049 89 12345`, `(0351) 458-0`) to E.164 (`+494618120`). Returns null when it is not a
 * plausible German number: no trunk 0 or international prefix, or fewer than 6 or more than 13
 * digits after `+49`. A list of numbers (`0461 812-0, 0461 812-1`) gives its first one.
 * Numbers of another country keep their international form.
 */
export function toE164De(raw: string | null | undefined): string | null {
	if (!raw) return null;
	// `0461 / 812-0` is one number written the old way (area code, slash, subscriber).
	const first = raw.split(/[,;]| oder | und /i)[0] ?? "";
	let digits = first.replace(/\(0\)/g, "").replace(/[^\d+]/g, "");
	if (digits.startsWith("+")) {
		if (!digits.startsWith("+49")) return /^\+\d{8,15}$/.test(digits) ? digits : null;
		digits = digits.slice(3);
	} else if (digits.startsWith("0049")) {
		digits = digits.slice(4);
	} else if (digits.startsWith("0")) {
		digits = digits.slice(1);
	} else {
		return null;
	}
	return /^[1-9]\d{5,12}$/.test(digits) ? `+49${digits}` : null;
}

/**
 * Prints a German E.164 number the way it is written in Germany (DIN 5008): the area code with
 * its trunk 0, a space, the subscriber number (`+494618120` → `0461 8120`, `+493045050` →
 * `030 45050`, `+4933766660` → `033766 660`, `+4915112345678` → `01511 2345678`). Numbers of
 * another country are returned unchanged.
 */
export function formatPhoneDe(e164: string): string {
	if (!e164.startsWith("+49")) return e164;
	const national = e164.slice(3);
	if (!/^\d+$/.test(national)) return e164;
	const length = areaCodeLength(national);
	if (national.length <= length) return `0${national}`;
	return `0${national.slice(0, length)} ${national.slice(length)}`;
}

/** A German postcode: five digits, `01001` to `99998`. */
export const DE_POSTCODE = /^(?!00)\d{5}$/;

/**
 * A postcode as published (`24939`, ` 1067 `, `D-01067`) in its written form, five digits; null
 * when it is not a German postcode. A four-digit code lost its leading zero in a spreadsheet
 * and gets it back.
 */
export function normalizeDePostcode(raw: string | null | undefined): string | null {
	if (!raw) return null;
	let compact = raw.replace(/\s+/g, "").replace(/^D-?/i, "");
	if (/^\d{4}$/.test(compact)) compact = `0${compact}`;
	return DE_POSTCODE.test(compact) ? compact : null;
}
