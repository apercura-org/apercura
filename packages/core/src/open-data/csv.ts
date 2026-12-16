/**
 * One field of a published CSV file (RFC 4180, commas). A spreadsheet runs a text that starts with
 * one of these characters as a formula: an apostrophe first makes it text. Numbers are ours, so a
 * negative longitude stays a number. Line breaks become spaces: one row is one line.
 */
export function openDataCell(value: string | number | null): string {
	if (value === null) return "";
	if (typeof value === "number") return String(value);
	const line = value.replace(/\s+/g, " ").trim();
	const safe = /^[=+\-@|%]/.test(line) ? `'${line}` : line;
	return /[",]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

/** A row of the file, ended by CRLF. */
export const openDataCsvLine = (cells: readonly (string | number | null)[]): string =>
	`${cells.map(openDataCell).join(",")}\r\n`;
