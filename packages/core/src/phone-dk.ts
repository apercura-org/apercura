/**
 * Danish phone numbers (`+45`) and postcodes: normalization and display in the national form.
 * Pure functions, no I/O.
 *
 * Numbering (the Danish numbering plan, managed by the Agency for Data Supply and
 * Infrastructure): no trunk prefix and no area codes, eight digits, never starting with 0 or 1
 * (`33 12 34 56`, `20 12 34 56`). Written in four pairs.
 *
 * Postcodes (PostNord): four digits, the first not 0 (`1264`, `8800`); the postal district's name
 * follows them in an address (`8800 Viborg`). Copenhagen's inner postcodes (1050–1799) name a
 * few streets each.
 */

/** A Danish subscriber number: eight digits, never starting with 0 or 1. */
const NATIONAL = /^[2-9]\d{7}$/;

/**
 * Converts a Danish number as published (`33 12 34 56`, `+45 33123456`, `0045 3312 3456`,
 * `(+45) 33-12-34-56`) to E.164 (`+4533123456`). Returns null when it is not a plausible Danish
 * number. A list of numbers (`33 12 34 56 / 20 12 34 56`) gives its first one. Numbers of another
 * country keep their international form.
 */
export function toE164Dk(raw: string | null | undefined): string | null {
	if (!raw) return null;
	const first = raw.split(/[,;/]| eller | or /i)[0] ?? "";
	let digits = first.replace(/[^\d+]/g, "");
	if (digits.startsWith("+")) {
		if (!digits.startsWith("+45")) return /^\+\d{8,15}$/.test(digits) ? digits : null;
		digits = digits.slice(3);
	} else if (digits.startsWith("0045")) {
		digits = digits.slice(4);
	}
	return NATIONAL.test(digits) ? `+45${digits}` : null;
}

/**
 * Prints a Danish E.164 number the way Denmark writes it, in four pairs (`33 12 34 56`). Numbers
 * of another country are returned unchanged.
 */
export function formatPhoneDk(e164: string): string {
	if (!e164.startsWith("+45")) return e164;
	const national = e164.slice(3);
	if (!NATIONAL.test(national)) return e164;
	return national.replace(/(\d{2})(\d{2})(\d{2})(\d{2})/, "$1 $2 $3 $4");
}

/** A Danish postcode: four digits, the first not 0 (`8800`). */
export const DK_POSTCODE = /^[1-9]\d{3}$/;

/**
 * A postcode as published (`8800`, ` 8800 `, `DK-8800`, `DK 8800`) in its written form, four
 * digits (`8800`); null when it is not one (an empty cell, a Faroese or Greenlandic code of three
 * digits). The country prefix is stripped with string operations, not a pattern of optional
 * spaces around an optional dash, so a long run of spaces is read in linear time.
 */
export function normalizeDkPostcode(raw: string | null | undefined): string | null {
	if (!raw) return null;
	let rest = raw.trim();
	if (rest.slice(0, 2).toUpperCase() === "DK") {
		rest = rest.slice(2).trimStart();
		if (rest.startsWith("-")) rest = rest.slice(1).trimStart();
	}
	return DK_POSTCODE.test(rest) ? rest : null;
}
