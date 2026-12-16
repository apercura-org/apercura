import "server-only";
import { randomInt } from "node:crypto";
import { LETTER_CODE_ALPHABET, LETTER_CODE_LENGTH } from "@apercura/core/claim-letter";
import { macText, openText, resealText, safeEqual, sealText } from "~/server/crypto/platform";

/*
 * The code of a letter at rest, both bound to its row: a keyed hash to compare with, and a
 * ciphertext under the platform key for whoever prints it, deleted when the letter leaves. The hash
 * is keyed because 36 bits are soon guessed: the database alone must not be enough.
 */

const AT_REST = ["claim_letters", "code_enc"] as const;

export function newLetterCode(): string {
	return Array.from({ length: LETTER_CODE_LENGTH }, () =>
		LETTER_CODE_ALPHABET.charAt(randomInt(LETTER_CODE_ALPHABET.length)),
	).join("");
}

export const hashLetterCode = (code: string, letterId: string) =>
	macText(code, "claim_letters", "code_hash", letterId);

/** Compared in constant time. */
export const letterCodeMatches = (code: string, stored: string, letterId: string) =>
	safeEqual(hashLetterCode(code, letterId), stored);

export const sealLetterCode = (code: string, letterId: string) =>
	sealText(code, ...AT_REST, letterId);
export const openLetterCode = (sealed: string, letterId: string) =>
	openText(sealed, ...AT_REST, letterId);
/** Key rotation: null when the code already is under the active key. */
export const resealLetterCode = (sealed: string, letterId: string) =>
	resealText(sealed, ...AT_REST, letterId);
