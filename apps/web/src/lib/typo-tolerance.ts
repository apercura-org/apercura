/**
 * Typo tolerance for the "Qui ?" of a search: a near spelling of a listing's label or alias
 * ("cardilogue", "Kinderartz", "farmcia") is read as that word. Pure and allocation-light: the
 * keys are bucketed once per market or locale, and a query only measures the keys whose length
 * could be close enough.
 *
 * Thresholds, on normalized words (unaccented, lowercase, `normalizeText`), an edit being a
 * letter added, dropped or changed, or two neighbours swapped:
 * - no edit when either word has under 5 letters, or neither has 7. Short words are where
 *   people's names and the words of care meet: "Artz" is one edit from "Arzt", "Kint" from
 *   "kiné", "Medina" from "médica", "Molina" from "médico", and someone typing them means the
 *   person far more often than a typo;
 * - one edit when the longer word has 7 letters or more ("Spittal" for "Spital", "farmcia",
 *   "dentita", "pharmcy");
 * - two edits when the shorter has 8 letters or more and the longer 9 ("cardilogue",
 *   "kardiologue", "Kinderartz");
 * - the last word typed may also stop short of a long word: 9 letters or more that start a
 *   longer word ("dermatolog", "ophtalmolo"), counted as two edits.
 * A query is read as a key only when exactly one target is closest: a tie names nothing.
 */

/** Fewest letters a word needs before a typo in it is tolerated. */
export const MIN_TYPO_LENGTH = 5;

/** Fewest letters the start of a long word needs to be read as that word. */
export const MIN_PREFIX_LENGTH = 9;

/** The edits tolerated between two words of these lengths. */
export function allowedEdits(a: number, b: number): number {
	const shorter = Math.min(a, b);
	const longer = Math.max(a, b);
	if (shorter < MIN_TYPO_LENGTH || longer < 7) return 0;
	return shorter >= 8 && longer >= 9 ? 2 : 1;
}

/** The most edits a word of `length` letters is ever allowed, whatever the other word. */
function mostEdits(length: number): number {
	if (length < MIN_TYPO_LENGTH) return 0;
	return length >= 8 ? 2 : 1;
}

/**
 * The optimal string alignment distance between two words (Damerau-Levenshtein where no
 * substring is edited twice: insertions, deletions, substitutions and swaps of neighbours),
 * or `max + 1` as soon as it is known to exceed `max`.
 */
export function editDistance(a: string, b: string, max: number): number {
	if (a === b) return 0;
	if (Math.abs(a.length - b.length) > max) return max + 1;
	const width = b.length + 1;
	if (rows.length < width * 3) rows = new Int32Array(width * 3);
	// Three rows of the matrix in one reused buffer: two rows back, the previous, the current.
	let before = 0;
	let previous = width;
	let current = 2 * width;
	for (let j = 0; j < width; j++) rows[previous + j] = j;
	for (let i = 1; i <= a.length; i++) {
		rows[current] = i;
		let rowMin = i;
		const letter = a.charCodeAt(i - 1);
		for (let j = 1; j <= b.length; j++) {
			const cost = letter === b.charCodeAt(j - 1) ? 0 : 1;
			let value = Math.min(
				(rows[previous + j] ?? 0) + 1,
				(rows[current + j - 1] ?? 0) + 1,
				(rows[previous + j - 1] ?? 0) + cost,
			);
			if (
				i > 1 &&
				j > 1 &&
				letter === b.charCodeAt(j - 2) &&
				a.charCodeAt(i - 2) === b.charCodeAt(j - 1)
			) {
				value = Math.min(value, (rows[before + j - 2] ?? 0) + 1);
			}
			rows[current + j] = value;
			if (value < rowMin) rowMin = value;
		}
		if (rowMin > max) return max + 1;
		[before, previous, current] = [previous, current, before];
	}
	const distance = rows[previous + b.length] ?? max + 1;
	return distance > max ? max + 1 : distance;
}

/** The buffer of `editDistance`'s rows, grown as needed, never shrunk. */
let rows = new Int32Array(3 * 64);

/**
 * The letters a word holds, one bit each (`a`–`z`, digits folded onto the remaining bits). One
 * edit adds or removes at most two letters from the set, so two words whose sets differ by more
 * than twice the edits allowed are too far apart, without measuring them.
 */
export function letterMask(word: string): number {
	let mask = 0;
	for (let i = 0; i < word.length; i++) {
		const code = word.charCodeAt(i);
		mask |= 1 << (code >= 97 ? (code - 97) % 32 : 26 + (code % 6));
	}
	return mask;
}

function bitCount(value: number): number {
	let bits = value - ((value >>> 1) & 0x55555555);
	bits = (bits & 0x33333333) + ((bits >>> 2) & 0x33333333);
	return (((bits + (bits >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}

/** The cost of reading a typed word as a key's word, or null when it is too far. */
function wordCost(
	typed: string,
	typedMask: number,
	key: string,
	keyMask: number,
	last: boolean,
): number | null {
	if (typed === key) return 0;
	const allowed = allowedEdits(typed.length, key.length);
	if (allowed > 0 && bitCount(typedMask ^ keyMask) <= 2 * allowed) {
		const distance = editDistance(typed, key, allowed);
		if (distance <= allowed) return distance;
	}
	if (last && typed.length >= MIN_PREFIX_LENGTH && key.startsWith(typed)) return 2;
	return null;
}

/**
 * The cost of reading a typed word as the start of a key's word, as it is being typed: the
 * fewest edits between the word and the key word's start of about its length (one letter less
 * or more), as many as `allowedEdits` tolerates between the two, or null when it is too far.
 */
function startCost(typed: string, key: string): number | null {
	if (key.startsWith(typed)) return 0;
	if (key.length < typed.length - 1 || mostEdits(typed.length) === 0) return null;
	let best: number | null = null;
	for (let length = typed.length - 1; length <= Math.min(typed.length + 1, key.length); length++) {
		const allowed = allowedEdits(typed.length, length);
		if (allowed === 0) continue;
		const distance = editDistance(typed, key.slice(0, length), allowed);
		if (distance <= allowed && (best === null || distance < best)) best = distance;
	}
	return best;
}

type TypoKey<T> = { words: string[]; masks: number[]; target: T };

function push<K, V>(map: Map<K, V[]>, key: K, value: V): void {
	const values = map.get(key);
	if (values) values.push(value);
	else map.set(key, [value]);
}

/**
 * Keys (normalized label and alias forms) and what each names, bucketed by word count then by
 * length, so a query only measures the keys as many letters longer or shorter as it may have
 * edits; and by the first letters of their last word, for a long word typed short.
 */
export class TypoIndex<T> {
	private readonly buckets = new Map<string, TypoKey<T>[]>();
	/** The same keys by word count and the first letters of their last word, for truncations. */
	private readonly starts = new Map<string, TypoKey<T>[]>();

	constructor(entries: Iterable<readonly [string, T]>) {
		for (const [key, target] of entries) {
			const words = key.split(" ").filter(Boolean);
			if (words.length === 0) continue;
			const entry = { words, masks: words.map(letterMask), target };
			push(this.buckets, `${words.length}:${key.length}`, entry);
			const last = words.at(-1) ?? "";
			if (last.length > MIN_PREFIX_LENGTH) {
				push(this.starts, `${words.length}:${last.slice(0, MIN_PREFIX_LENGTH)}`, entry);
			}
		}
	}

	/**
	 * The targets of the keys closest to any of the forms of a query, whole words compared (the
	 * last one may stop short of a long word): none when no key is close enough, several on a
	 * tie. Exact keys are the caller's: a form equal to a key costs nothing here.
	 */
	closest(forms: readonly string[]): T[] {
		let best = Number.POSITIVE_INFINITY;
		let targets: T[] = [];
		for (const form of forms) {
			const words = form.split(" ").filter(Boolean);
			if (words.length === 0) continue;
			const masks = words.map(letterMask);
			for (const key of this.candidatesOf(words, form.length)) {
				const cost = this.cost(words, masks, key);
				if (cost === null || cost > best) continue;
				if (cost < best) {
					best = cost;
					targets = [];
				}
				if (!targets.includes(key.target)) targets.push(key.target);
			}
		}
		return targets;
	}

	/** The keys a query of these words and length may be close to. */
	private *candidatesOf(words: string[], length: number): Generator<TypoKey<T>> {
		const spread = words.reduce((sum, word) => sum + mostEdits(word.length), 0);
		if (spread > 0) {
			for (let size = length - spread; size <= length + spread; size++) {
				yield* this.buckets.get(`${words.length}:${size}`) ?? [];
			}
		}
		// A truncated long word may stop any number of letters short: the keys it starts (a key
		// met twice costs the same twice, and `closest` keeps each target once).
		const last = words.at(-1) ?? "";
		if (last.length >= MIN_PREFIX_LENGTH) {
			yield* this.starts.get(`${words.length}:${last.slice(0, MIN_PREFIX_LENGTH)}`) ?? [];
		}
	}

	private cost(words: string[], masks: number[], key: TypoKey<T>): number | null {
		let total = 0;
		for (let index = 0; index < words.length; index++) {
			const cost = wordCost(
				words[index] ?? "",
				masks[index] ?? 0,
				key.words[index] ?? "",
				key.masks[index] ?? 0,
				index === words.length - 1,
			);
			if (cost === null) return null;
			total += cost;
		}
		return total;
	}
}

/**
 * Keys and what each names, for words still being typed: each typed word must start one of a
 * key's words, in any order (as the word-prefix suggestions read them), with the edits
 * `allowedEdits` tolerates. The distinct words of the keys are measured once per typed word,
 * longest first, so the words too short to be started are never measured.
 */
export class TypoStartIndex<T> {
	/** The distinct words of the keys, longest first. */
	private readonly words: string[];
	private readonly keys: { words: string[]; target: T }[] = [];

	constructor(entries: Iterable<readonly [string, T]>) {
		const words = new Set<string>();
		for (const [key, target] of entries) {
			const keyWords = key.split(" ").filter(Boolean);
			if (keyWords.length === 0) continue;
			this.keys.push({ words: keyWords, target });
			for (const word of keyWords) words.add(word);
		}
		this.words = [...words].sort((a, b) => b.length - a.length);
	}

	/**
	 * The targets of the keys the typed words start most closely, at least one typo away (an
	 * exact start is the caller's): none when no key is close enough, several on a tie. Only
	 * words of `MIN_TYPO_LENGTH` letters or more may carry a typo; the others must start a word.
	 */
	closest(typed: readonly string[]): T[] {
		if (!typed.some((word) => word.length >= MIN_TYPO_LENGTH)) return [];
		const costs = typed.map((word) => {
			const byWord = new Map<string, number>();
			for (const candidate of this.words) {
				if (candidate.length < word.length - 1) break;
				const cost = startCost(word, candidate);
				if (cost !== null) byWord.set(candidate, cost);
			}
			return byWord;
		});
		let best = Number.POSITIVE_INFINITY;
		let targets: T[] = [];
		for (const key of this.keys) {
			let total = 0;
			for (const byWord of costs) {
				let cost = Number.POSITIVE_INFINITY;
				for (const word of key.words) cost = Math.min(cost, byWord.get(word) ?? cost);
				total += cost;
				if (total > best) break;
			}
			if (total > best) continue;
			if (total < best) {
				best = total;
				targets = [];
			}
			if (!targets.includes(key.target)) targets.push(key.target);
		}
		return best === Number.POSITIVE_INFINITY ? [] : targets;
	}
}
