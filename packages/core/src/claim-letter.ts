/**
 * The letter that proves a claim: a code sent by post to the address the register holds. What the
 * code is made of, which address a letter can go to, and the limits. Pure: the pages, the server
 * and the jobs share one definition.
 */

/**
 * Capitals and figures nobody mistakes for one another on paper: neither 0 nor O, 1, I nor L, 2
 * nor Z, 5 nor S, 8 nor B, U nor V.
 */
export const LETTER_CODE_ALPHABET = "ACDEFGHJKMNPQRTWXY34679";
export const LETTER_CODE_LENGTH = 8;

/** How long a code works once its letter has left, or was printed if nobody said it left. */
export const LETTER_CODE_DAYS = 30;
/** Wrong codes a letter bears: the last one closes it. */
export const LETTER_CODE_ATTEMPTS = 5;
/** The claimant is reminded this long before the code stops working. */
export const LETTER_REMINDER_DAYS = 7;

/** Letters that left or are waiting to leave, over the last 365 days. */
export const LETTERS_PER_PAGE = 3;
export const LETTERS_PER_ACCOUNT = 5;
export const LETTER_LIMIT_DAYS = 365;

/** `ABCD-EFGH`, as the letter prints it. */
export function formatLetterCode(code: string): string {
	const half = LETTER_CODE_LENGTH / 2;
	return `${code.slice(0, half)}-${code.slice(half)}`;
}

/** What someone typed as the letter's code, without spaces, hyphens nor case; null if it is none. */
export function parseLetterCode(typed: string): string | null {
	const code = typed.replace(/[\s\-‐-―]/g, "").toUpperCase();
	return code.length === LETTER_CODE_LENGTH &&
		[...code].every((char) => LETTER_CODE_ALPHABET.includes(char))
		? code
		: null;
}

/** A place of the register, as far as a letter goes. */
export type PostalPlace = {
	/** Name of the practice or of the centre, printed under the practitioner's. */
	name: string | null;
	complement: string | null;
	/** Number and street. */
	street: string | null;
	/** "BP 12" and the like. */
	distribution: string | null;
	postcode: string | null;
	town: string | null;
};

const clean = (text: string | null) => text?.replace(/\s+/g, " ").trim() || null;

/** Without accents, case nor punctuation: what makes two spellings the same address. */
const fold = (text: string) =>
	text
		.normalize("NFD")
		.replace(/\p{Mn}/gu, "")
		.toUpperCase()
		.replace(/[^A-Z0-9]+/g, " ")
		.trim();

/**
 * The lines of an address under its addressee, or null when the register does not say enough for
 * the post: a street (or a post-office box), a French postcode and its town.
 */
export function postalLines(place: PostalPlace): string[] | null {
	const street = clean(place.street);
	const distribution = clean(place.distribution);
	const postcode = clean(place.postcode);
	const town = clean(place.town);
	if ((!street && !distribution) || !postcode || !/^\d{5}$/.test(postcode) || !town) return null;
	return [clean(place.name), clean(place.complement), street, distribution, `${postcode} ${town}`]
		.filter((line) => line !== null)
		.filter(
			(line, index, lines) => lines.findIndex((other) => fold(other) === fold(line)) === index,
		);
}

/**
 * What tells an address from another: where the post goes, whatever the practice is called and
 * however its street is spelled.
 */
export function postalKey(place: PostalPlace): string {
	return [place.street, place.distribution, place.postcode, place.town]
		.map((part) => fold(part ?? ""))
		.join("|");
}
