/**
 * Reading the Dutch lists: the IGJ register's CSV (UTF-8 with a byte order mark, semicolons,
 * CRLF line ends) and the names and addresses both lists write.
 */
import { parseQuotedRecord } from "../../lib/text";

/** The records of a delimited file, its header first (quoted line breaks joined, blank rows skipped). */
export function csvRecords(
	data: Buffer,
	delimiter: string,
): { lineNo: number; fields: string[] }[] {
	const text = new TextDecoder("utf-8", { fatal: true }).decode(data).replace(/^﻿/, "");
	const records: { lineNo: number; fields: string[] }[] = [];
	let pending: string | null = null;
	let start = 0;
	const lines = text.split(/\r?\n/);
	lines.forEach((line, index) => {
		const input: string = pending === null ? line : `${pending}\n${line}`;
		if (pending === null) start = index + 1;
		const fields = parseQuotedRecord(input, delimiter);
		if (fields === null) {
			pending = input;
			return;
		}
		pending = null;
		if (fields.every((field) => field.trim() === "")) return;
		records.push({ lineNo: start, fields });
	});
	if (pending !== null) throw new Error(`a quoted field opened on line ${start} never closes`);
	return records;
}

/**
 * The index of each column the parser reads, by its header (case, accents and spacing forgiven).
 * Only the columns asked for are mapped: the others (a pharmacist's name, BIG number) are never
 * read. Throws when one is missing.
 */
export function columnsOf<Key extends string>(
	header: readonly string[],
	wanted: Readonly<Record<Key, readonly string[]>>,
	file: string,
): Record<Key, number> {
	const normalized = header.map(headerKey);
	const indexes = {} as Record<Key, number>;
	const missing: string[] = [];
	for (const [key, names] of Object.entries(wanted) as [Key, readonly string[]][]) {
		const wishes = new Set(names.map(headerKey));
		const index = normalized.findIndex((name) => wishes.has(name));
		if (index < 0) missing.push(names[0] ?? key);
		else indexes[key] = index;
	}
	if (missing.length > 0) throw new Error(`not the ${file}: no column ${missing.join(", ")}`);
	return indexes;
}

const headerKey = (name: string) =>
	name
		.normalize("NFD")
		.replace(/\p{Mark}/gu, "")
		.replace(/[\s._-]+/g, "")
		.toLowerCase();

/** Whitespace collapsed and trimmed; `undefined` reads as empty. */
export function clean(value: string | undefined): string {
	return (value ?? "").replace(/\s+/g, " ").trim();
}

/** The key a name is compared by: lowercase, unaccented, `'s-` and punctuation as spaces. */
export function nameKey(value: string): string {
	return value
		.normalize("NFD")
		.replace(/\p{Mark}/gu, "")
		.toLowerCase()
		.replace(/[^\p{L}\p{N}]+/gu, " ")
		.trim();
}

/**
 * The house number of a street as the lists write it: the first number after the street's name
 * (`Drie Kolommenplein 1 A` → 1, `Poldermeesterplein 16 -18` → 16, `Heidelberglaan 100 Kamer
 * D00.204` → 100), never the street's first word (`2e Kruisstraat 4` → 4); null when there is
 * none.
 */
export function houseNumberOf(street: string): number | null {
	const words = clean(street).split(" ");
	for (const word of words.slice(1)) {
		const digits = /^(\d{1,5})(?!\d)/.exec(word)?.[1];
		if (digits) return Number(digits) > 0 ? Number(digits) : null;
	}
	return null;
}

/**
 * A Dutch company form written as a word of a name: `B.V.`, `BV`, `V.O.F.`, `VOF` (and the
 * register's `VO.F.`), `C.V.`, `N.V.`. `CV` and `NV` without dots are left alone: they may be
 * initials.
 */
const COMPANY_FORM =
	/(^|[\s,])(?:B\.\s?V\.?|BV|V\.?\s?O\.\s?F\.?|VOF|C\.\s?V\.?|N\.\s?V\.?)(?=$|[\s,|/])/giu;

/**
 * A name without its company forms (`Apotheek Vaals B.V.` → `Apotheek Vaals`, `V.O.F. Apotheek
 * Terwinselen` → `Apotheek Terwinselen`, `Apotheek Steyl B.V., locatie …` → `Apotheek Steyl,
 * locatie …`), the separators they leave behind cleaned. The name as written when nothing else
 * would be left.
 */
export function withoutCompanyForm(value: string): string {
	const stripped = clean(value)
		.replace(COMPANY_FORM, "$1")
		.replace(/\s+,/g, ",")
		.replace(/,{2,}/g, ",")
		.replace(/\s{2,}/g, " ")
		.replace(/^[\s,|/-]+|[\s,|/-]+$/g, "")
		.trim();
	return stripped || clean(value);
}

/** Little words a Dutch place name keeps in lowercase (`Alphen aan den Rijn`, `Bergen op Zoom`). */
const LOWERCASE_WORDS = new Set([
	"aan",
	"op",
	"en",
	"bij",
	"in",
	"de",
	"den",
	"der",
	"het",
	"van",
	"ter",
	"ten",
]);

/**
 * A town the IGJ register writes in capitals as a page prints it: `AALSMEER` → `Aalsmeer`,
 * `ALPHEN AAN DEN RIJN` → `Alphen aan den Rijn`, `'S-HERTOGENBOSCH` → `'s-Hertogenbosch`,
 * `IJMUIDEN` → `IJmuiden`, `DEN HAAG` → `Den Haag`. A name already in mixed case is kept.
 */
export function townName(value: string): string {
	const text = clean(value);
	if (text !== text.toUpperCase()) return text;
	return text
		.toLowerCase()
		.split(" ")
		.map((word, index) => {
			if (index > 0 && LOWERCASE_WORDS.has(word)) return word;
			return word.replace(/(^|[-'’])(ij|\p{L})/gu, (_, before: string, letter: string) =>
				before === "'" || before === "’"
					? `${before}${letter}`
					: `${before}${letter === "ij" ? "IJ" : letter.toUpperCase()}`,
			);
		})
		.join(" ")
		.replace(/^(['’])S-/i, "$1s-");
}
