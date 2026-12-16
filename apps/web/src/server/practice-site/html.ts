/**
 * The HTML of the practice sites, written by hand rather than with React: the same strings are the
 * public page, the preview and the files of the export, byte for byte, with no script, no
 * attribute and no comment a framework would add.
 *
 * Everything put in a template is escaped, owner texts first. Only what `html` itself made, or
 * `trustedHtml` marks, is printed as markup.
 */
export class Html {
	constructor(readonly text: string) {}
	toString(): string {
		return this.text;
	}
}

type Part = Html | string | number | null | undefined | false | readonly Part[];

const ESCAPES: Record<string, string> = {
	"&": "&amp;",
	"<": "&lt;",
	">": "&gt;",
	'"': "&quot;",
	"'": "&#39;",
};

const escapeHtml = (value: string) =>
	value.replace(/[&<>"']/g, (character) => ESCAPES[character] ?? character);

function print(part: Part): string {
	if (part === null || part === undefined || part === false) return "";
	if (part instanceof Html) return part.text;
	if (typeof part === "object") return part.map(print).join("");
	return escapeHtml(String(part));
}

/** Markup with its values escaped; attribute values must be in double quotes. */
export function html(strings: TemplateStringsArray, ...parts: Part[]): Html {
	return new Html(strings.reduce((text, string, index) => text + print(parts[index - 1]) + string));
}

/** Markup escaped by someone else (the JSON of the structured data). */
export const trustedHtml = (text: string) => new Html(text);

/** A plain text of several paragraphs, separated by a blank line; its line breaks are kept. */
export const paragraphs = (text: string): Html[] =>
	text.split(/\n{2,}/).map((paragraph) => html`<p class="text">${paragraph}</p>`);
