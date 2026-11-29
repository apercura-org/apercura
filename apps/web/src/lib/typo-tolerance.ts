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
	let previous2: number[] = [];
	let previous: number[] = Array.from({ length: b.length + 1 }, (_, j) => j);
	for (let i = 1; i <= a.length; i++) {
		const current: number[] = [i];
		let rowMin = i;
		for (let j = 1; j <= b.length; j++) {
			const cost = a[i - 1] === b[j - 1] ? 0 : 1;
			let value = Math.min(
				(previous[j] ?? 0) + 1,
				(current[j - 1] ?? 0) + 1,
				(previous[j - 1] ?? 0) + cost,
			);
			if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
				value = Math.min(value, (previous2[j - 2] ?? 0) + 1);
			}
			current[j] = value;
			rowMin = Math.min(rowMin, value);
		}
		if (rowMin > max) return max + 1;
		previous2 = previous;
		previous = current;
	}
	const distance = previous[b.length] ?? max + 1;
	return distance > max ? max + 1 : distance;
}

/** The cost of reading a typed word as a key's word, or null when it is too far. */
function wordCost(typed: string, key: string, last: boolean): number | null {
	if (typed === key) return 0;
	const allowed = allowedEdits(typed.length, key.length);
	if (allowed > 0) {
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

type TypoKey<T> = { words: string[]; target: T };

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
			const entry = { words, target };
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
			const candidates = this.candidatesOf(words, form.length);
			for (const key of candidates) {
				const cost = this.cost(words, key.words);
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
	private candidatesOf(words: string[], length: number): TypoKey<T>[] {
		const candidates = new Set<TypoKey<T>>();
		const spread = words.reduce((sum, word) => sum + mostEdits(word.length), 0);
		if (spread > 0) {
			for (let size = length - spread; size <= length + spread; size++) {
				for (const key of this.buckets.get(`${words.length}:${size}`) ?? []) candidates.add(key);
			}
		}
		// A truncated long word may stop any number of letters short: the keys it starts.
		const last = words.at(-1) ?? "";
		if (last.length >= MIN_PREFIX_LENGTH) {
			const start = `${words.length}:${last.slice(0, MIN_PREFIX_LENGTH)}`;
			for (const key of this.starts.get(start) ?? []) candidates.add(key);
		}
		return [...candidates];
	}

	private cost(words: string[], key: string[]): number | null {
		let total = 0;
		for (const [index, word] of words.entries()) {
			const cost = wordCost(word, key[index] ?? "", index === words.length - 1);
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
