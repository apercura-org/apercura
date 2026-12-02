/**
 * Slovak phone numbers (`+421`) and postcodes: normalization and display in the national form.
 * Pure functions, no I/O.
 *
 * Numbering (the Regulatory Authority for Electronic Communications' plan): a trunk prefix `0`,
 * then nine digits. A fixed line's area code has one digit in Bratislava (`02`, then eight
 * digits) and two elsewhere (`048` Banská Bystrica, `033` Trnava, then seven digits); a mobile
 * starts with `9` (`0905`, `0918`). Written with the area code apart (`02 1234 5678`,
 * `048 123 45 67`) or after a slash (`048/123 45 67`), a mobile in groups of three
 * (`0905 123 456`).
 *
 * Postcodes (PSČ, Slovenská pošta): five digits written `974 01`, the first `0`, `8` or `9`.
 */

/** A fixed line after the trunk `0`: Bratislava's `2` and eight digits, or a two-digit area and seven. */
const FIXED = /^(?:2\d{8}|[3-5]\d{8})$/;

/** A mobile after the trunk `0`: nine digits starting with `9`. */
const MOBILE = /^9\d{8}$/;

/** A free or shared-cost number after the trunk `0` (`0800`, `0850`). */
const SPECIAL = /^8\d{8}$/;

/** One number of a published text, in E.164, or null. */
function oneToE164(raw: string): string | null {
	let digits = raw.replace(/\(0\)/g, "").replace(/[^\d+]/g, "");
	if (digits.startsWith("+")) {
		if (!digits.startsWith("+421")) return /^\+\d{8,15}$/.test(digits) ? digits : null;
		digits = digits.slice(4);
	} else if (digits.startsWith("00421")) {
		digits = digits.slice(5);
	} else if (digits.startsWith("421") && digits.length === 12) {
		digits = digits.slice(3);
	} else if (digits.startsWith("0")) {
		digits = digits.slice(1);
	} else {
		return null;
	}
	if (digits.startsWith("0")) digits = digits.slice(1);
	return FIXED.test(digits) || MOBILE.test(digits) || SPECIAL.test(digits) ? `+421${digits}` : null;
}

/** A word standing alone between two numbers (`048 123 45 67 a 0905 123 456`). */
const SEPARATOR_WORDS = new Set(["/", "-", "a", "alebo"]);

/**
 * The parts of a published text that may each hold one number, in one pass over its characters
 * (no backtracking): `,`, `;` and line breaks end a part, and so does a word that stands alone
 * between spaces: `/`, `-`, `a`, `alebo` (`048/8775007` keeps its slash: it is no word).
 */
function numberParts(raw: string): string[] {
	const parts: string[] = [];
	let words: string[] = [];
	let word = "";
	const endWord = () => {
		if (!word) return;
		if (SEPARATOR_WORDS.has(word.toLowerCase())) {
			parts.push(words.join(" "));
			words = [];
		} else {
			words.push(word);
		}
		word = "";
	};
	for (const char of raw) {
		if (char === "," || char === ";" || char === "\n") {
			endWord();
			parts.push(words.join(" "));
			words = [];
		} else if (char.trim() === "") {
			endWord();
		} else {
			word += char;
		}
	}
	endWord();
	parts.push(words.join(" "));
	return parts;
}

/** The numbers of a published text (`02/77270107, 048/8775007`), each in E.164, in order. */
export function phonesSk(raw: string | null | undefined): string[] {
	if (!raw) return [];
	return numberParts(raw)
		.map((part) => oneToE164(part))
		.filter((phone): phone is string => phone !== null);
}

/**
 * Converts a Slovak number as published (`+421 48 415 5190`, `048/415 51 90`, `0905 123 456`,
 * `00421 2 1234 5678`) to E.164 (`+421484155190`). Returns null when it is not a plausible
 * Slovak number. A list of numbers gives its first one. Numbers of another country keep their
 * international form.
 */
export function toE164Sk(raw: string | null | undefined): string | null {
	return phonesSk(raw)[0] ?? null;
}

/** True for a Slovak mobile number (`+421905123456`): a person's line as often as a place's. */
export function isSkMobile(e164: string): boolean {
	return e164.startsWith("+421") && MOBILE.test(e164.slice(4));
}

/**
 * Prints a Slovak E.164 number the way Slovakia writes it: the trunk `0` and the area code apart,
 * then the subscriber number in groups (`02 1234 5678`, `048 415 51 90`), a mobile in threes
 * (`0905 123 456`), a free number after `0800` (`0800 123 456`). Numbers of another country are
 * returned unchanged.
 */
export function formatPhoneSk(e164: string): string {
	if (!e164.startsWith("+421")) return e164;
	const national = e164.slice(4);
	if (MOBILE.test(national) || SPECIAL.test(national)) {
		return `0${national.slice(0, 3)} ${national.slice(3, 6)} ${national.slice(6)}`;
	}
	if (!FIXED.test(national)) return e164;
	if (national.startsWith("2")) {
		return `02 ${national.slice(1, 5)} ${national.slice(5)}`;
	}
	return `0${national.slice(0, 2)} ${national.slice(2, 5)} ${national.slice(5, 7)} ${national.slice(7)}`;
}

/** A Slovak postcode in its written form: five digits, `974 01`. */
export const SK_POSTCODE = /^[089]\d{2} \d{2}$/;

/**
 * A postcode as published (`97401`, `974 01`, `SK-974 01`, the number `97401`) in its written
 * form, `974 01`; null when it is not one.
 */
export function normalizeSkPostcode(raw: string | number | null | undefined): string | null {
	if (raw === null || raw === undefined) return null;
	const digits = String(raw)
		.trim()
		.replace(/^SK[\s-]*/i, "")
		.replace(/\s+/g, "");
	if (!/^[089]\d{4}$/.test(digits)) return null;
	return `${digits.slice(0, 3)} ${digits.slice(3)}`;
}
