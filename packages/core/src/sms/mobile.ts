/**
 * Mobile numbers of the French numbering plan, in E.164: France (6 and 7), and the overseas
 * departments, whose mobile ranges have codes of their own (the same list as the landlines' in
 * `crypto/phone.ts`). A reminder never goes to another country: its price is not the practice's.
 */
const MOBILE_E164 =
	/^\+(?:33[67]\d{8}|590(?:690|691)\d{6}|594694\d{6}|596(?:696|697)\d{6}|262(?:692|693|639)\d{6})$/;

/** Country code of each overseas mobile range, by its first three digits. */
const OVERSEAS: Readonly<Record<string, string>> = {
	"690": "590",
	"691": "590",
	"694": "594",
	"696": "596",
	"697": "596",
	"692": "262",
	"693": "262",
	"639": "262",
};

/** Whether a normalized (E.164) number is a French mobile one. */
export function isMobileNumber(e164: string): boolean {
	return MOBILE_E164.test(e164);
}

/** What a phone field holds while it is typed: a complete number, French mobile or not, or neither. */
export type TypedNumber = "mobile" | "other" | "incomplete";

/**
 * Reads a number as a person types it (`06 12 34 56 78`, `+33 (0)6…`, `0033…`). For the form, which
 * offers a text message to a mobile number and must not take the choice back while a digit is being
 * corrected: the server decides on the normalized number.
 */
export function typedNumber(typed: string): TypedNumber {
	const compact = typed
		.trim()
		.replace(/\(0\)/g, "")
		.replace(/[\s.\-()/]/g, "")
		.replace(/^00/, "+");
	const international = /^\+(33|590|594|596|262)0?([1-9]\d{8})$/.exec(compact);
	const national = /^0([1-9]\d{8})$/.exec(compact);
	const digits = international?.[2] ?? national?.[1];
	if (digits) {
		const written = international?.[1] ?? "33";
		const code = written === "33" ? (OVERSEAS[digits.slice(0, 3)] ?? "33") : written;
		return isMobileNumber(`+${code}${digits}`) ? "mobile" : "other";
	}
	// Another country's: nothing tells its last digit, and it is never a French mobile one.
	return /^\+(?!33|590|594|596|262)[1-9]\d{7,14}$/.test(compact) ? "other" : "incomplete";
}
