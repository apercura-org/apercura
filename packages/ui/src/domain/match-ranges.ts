/** A character in the form it is compared in: lowercase, without its accents. */
function fold(char: string): string {
	return char
		.normalize("NFD")
		.replace(/\p{Mark}/gu, "")
		.toLowerCase();
}

const WORD_CHAR = /[\p{Letter}\p{Number}]/u;

/**
 * Where the words typed start words of a text, as `[start, end)` ranges of the text: what a
 * suggestion prints in bold. Case and accents do not matter ("kine" in "Masseur-kinésithérapeute",
 * "gene" in "Médecin généraliste"); a word typed is found only at the start of a word of the
 * text, its first such place, and overlapping ranges are merged.
 */
export function matchRanges(text: string, query: string): [number, number][] {
	const words = [
		...new Set(
			Array.from(query, fold)
				.join("")
				.split(/[^\p{Letter}\p{Number}]+/u)
				.filter(Boolean),
		),
	];
	if (words.length === 0) return [];
	// The folded text, and for each of its code units the text's range it comes from.
	let folded = "";
	const starts: number[] = [];
	const ends: number[] = [];
	let index = 0;
	for (const char of text) {
		const form = fold(char);
		for (let unit = 0; unit < form.length; unit++) {
			starts.push(index);
			ends.push(index + char.length);
		}
		folded += form;
		index += char.length;
	}
	const ranges: [number, number][] = [];
	for (const word of words) {
		let at = folded.indexOf(word);
		while (at !== -1 && at > 0 && WORD_CHAR.test(folded[at - 1] ?? "")) {
			at = folded.indexOf(word, at + 1);
		}
		const start = starts[at];
		const end = ends[at + word.length - 1];
		if (at !== -1 && start !== undefined && end !== undefined) ranges.push([start, end]);
	}
	ranges.sort((a, b) => a[0] - b[0]);
	const merged: [number, number][] = [];
	for (const range of ranges) {
		const last = merged.at(-1);
		if (last && range[0] <= last[1]) last[1] = Math.max(last[1], range[1]);
		else merged.push([range[0], range[1]]);
	}
	return merged;
}
