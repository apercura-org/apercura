/** Excel reads a file as UTF-8 only when it starts with this mark. */
const BOM = "\uFEFF";

/**
 * A typed text as one cell. A spreadsheet runs a cell that starts with one of these characters as
 * a formula: an apostrophe first makes it text. Line breaks become spaces: one row stays one line.
 */
export function csvText(value: string): string {
	const line = value.replace(/\s+/g, " ").trim();
	const safe = /^[=+\-@|%]/.test(line) ? `'${line}` : line;
	return /[";]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

/** A file of cells already written as they must read: UTF-8 with its mark, semicolons, CRLF. */
export const csvFile = (lines: readonly (readonly string[])[]): string =>
	`${BOM}${lines.map((line) => line.join(";")).join("\r\n")}\r\n`;
