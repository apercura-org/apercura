/**
 * Dutch phone numbers (`+31`) and postcodes: normalization and display in the national form.
 * Pure functions, no I/O.
 *
 * Numbering (the Netherlands' national numbering plan, managed by the Authority for Consumers and
 * Markets): a trunk prefix `0`, then nine digits. Geographic numbers have an area code of two
 * digits (`020` Amsterdam, `010` Rotterdam, `070` Den Haag) or three (`0187`, `0598`), mobiles
 * start `06`, and the services `0800`, `0900`, `085`, `088`. Written with the area code apart
 * (`020 123 4567`, `0598 123 456`, `06 1234 5678`).
 *
 * Postcodes (PostNL): four digits, the first not 0, a space and two capital letters
 * (`1431 LA`); the four digits alone are the postcode area (PC4) the letters divide.
 */

/** The two-digit area codes, written without the trunk prefix (`10` Rotterdam, `20` Amsterdam). */
const TWO_DIGIT_AREAS = new Set([
	"10",
	"13",
	"15",
	"20",
	"23",
	"24",
	"26",
	"30",
	"33",
	"35",
	"36",
	"38",
	"40",
	"43",
	"45",
	"46",
	"50",
	"53",
	"55",
	"58",
	"70",
	"71",
	"72",
	"73",
	"74",
	"75",
	"76",
	"77",
	"78",
	"79",
]);

/** A Dutch national significant number: nine digits, never starting with 0. */
const NATIONAL = /^[1-9]\d{8}$/;

/**
 * Converts a Dutch number as published (`020-1234567`, `(0598) 12 34 56`, `+31 6 1234 5678`,
 * `0031 20 123 4567`) to E.164 (`+31201234567`). Returns null when it is not a plausible Dutch
 * number. A list of numbers (`020-1234567 / 06-12345678`) gives its first one. Numbers of another
 * country keep their international form.
 */
export function toE164Nl(raw: string | null | undefined): string | null {
	if (!raw) return null;
	const first = raw.split(/[,;/]| of | or /i)[0] ?? "";
	let digits = first.replace(/\(0\)/g, "").replace(/[^\d+]/g, "");
	if (digits.startsWith("+")) {
		if (!digits.startsWith("+31")) return /^\+\d{8,15}$/.test(digits) ? digits : null;
		digits = digits.slice(3);
	} else if (digits.startsWith("0031")) {
		digits = digits.slice(4);
	} else if (digits.startsWith("0")) {
		digits = digits.slice(1);
	} else {
		return null;
	}
	return NATIONAL.test(digits) ? `+31${digits}` : null;
}

/**
 * Prints a Dutch E.164 number the way the Netherlands writes it: the area code with its trunk
 * prefix, then the subscriber number (`020 123 4567`, `0598 123 456`, `06 1234 5678`). Numbers of
 * another country are returned unchanged.
 */
export function formatPhoneNl(e164: string): string {
	if (!e164.startsWith("+31")) return e164;
	const national = e164.slice(3);
	if (!NATIONAL.test(national)) return e164;
	if (national.startsWith("6")) return `06 ${national.slice(1, 5)} ${national.slice(5)}`;
	if (national.startsWith("800") || national.startsWith("900") || national.startsWith("909")) {
		return `0${national.slice(0, 3)} ${national.slice(3)}`;
	}
	const area = national.slice(0, 2);
	if (TWO_DIGIT_AREAS.has(area) || area === "85" || area === "88") {
		return `0${area} ${national.slice(2, 5)} ${national.slice(5)}`;
	}
	return `0${national.slice(0, 3)} ${national.slice(3, 6)} ${national.slice(6)}`;
}

/** A Dutch postcode: four digits, the first not 0, a space and two capital letters (`1431 LA`). */
export const NL_POSTCODE = /^[1-9]\d{3} [A-Z]{2}$/;

/**
 * A postcode as published (`1431LA`, `1431 la`, `1431  LA`) in its written form, four digits, one
 * space and two capitals (`1431 LA`); null when it is not one (an empty cell, `X`, a Caribbean
 * address with none).
 */
export function normalizeNlPostcode(raw: string | null | undefined): string | null {
	if (!raw) return null;
	const match = /^([1-9]\d{3})\s*([A-Za-z]{2})$/.exec(raw.trim());
	return match ? `${match[1]} ${(match[2] ?? "").toUpperCase()}` : null;
}
