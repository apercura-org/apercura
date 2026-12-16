/**
 * What a line of a prospecting list says of who it is about, read generously: the check of
 * opt-outs (docs/pro-api.md) must rather find one contact too many than miss one. A list is
 * pasted from a spreadsheet, so a line mixes columns in any order.
 */
import { normalizeEmail, normalizePhone } from "../crypto/phone";

export type ContactLine = {
	/** Normalised addresses (`normalizeEmail`). */
	emails: string[];
	/** E.164 numbers (`normalizePhone`). */
	phones: string[];
	/** RPPS and FINESS numbers, as written. */
	nationalIds: string[];
	/** Addresses of web pages: the caller keeps those of the directory. */
	urls: string[];
};

const URL_PATTERN = /https?:\/\/[^\s;,|"<>]+/gi;
const EMAIL_PATTERN = /[^\s@;,|"'<>()[\]:]+@[^\s@;,|"'<>()[\]:]+\.[^\s@;,|"'<>()[\]:]+/g;
/** A French number as written (`01 23 45 67 89`, `01.23.45.67.89`). */
const NATIONAL_PATTERN = /(?<![\d+])0[1-9](?:[\s.\-/]?\d{2}){4}(?!\d)/g;
/** An international one (`+33 1 23 45 67 89`, `0033 (0)1 23 45 67 89`). */
const INTERNATIONAL_PATTERN = /(?<!\d)(?:\+|00)[1-9](?:[\s.\-/()]{0,3}\d){7,15}(?!\d)/g;

function phoneOf(text: string): string | null {
	try {
		return normalizePhone(text);
	} catch {
		return null;
	}
}

const present = (value: string | null): value is string => value !== null;

/** The contacts a line names; all empty when it names nobody the check can look up. */
export function readContactLine(line: string): ContactLine {
	const urls = line.match(URL_PATTERN) ?? [];
	const rest = line.replace(URL_PATTERN, " ");
	const emails = rest.match(EMAIL_PATTERN) ?? [];
	const text = rest.replace(EMAIL_PATTERN, " ");
	const phones = [
		...(text.match(NATIONAL_PATTERN) ?? []),
		...(text.match(INTERNATIONAL_PATTERN) ?? []),
	];
	const numbers = text.match(/(?<![\d+])\d{9,11}(?!\d)/g) ?? [];
	for (const number of numbers) {
		// A spreadsheet drops what it takes for decoration: the leading 0, or the + of +33.
		if (/^[1-9]\d{8}$/.test(number)) phones.push(`0${number}`);
		if (/^33[1-9]\d{8}$/.test(number)) phones.push(`+${number}`);
	}
	return {
		emails: [...new Set(emails.map((email) => normalizeEmail(email.replace(/\.+$/, ""))))],
		phones: [...new Set(phones.map(phoneOf).filter(present))],
		nationalIds: [
			...new Set([
				...numbers.filter((number) => number.length === 11 || number.length === 9),
				// Corsica's FINESS numbers: 2A0000012.
				...(text.match(/\b2[AB]\d{7}\b/g) ?? []),
			]),
		],
		urls: [...new Set(urls)],
	};
}
