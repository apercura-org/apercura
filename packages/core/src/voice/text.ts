/** The languages the phone assistant speaks: those of the full catalogs. */
export const VOICE_LANGUAGES = ["fr", "en", "de", "es", "it"] as const;
export type VoiceLanguage = (typeof VOICE_LANGUAGES)[number];

/**
 * A transcript as the detectors read it: no accent, no case, no punctuation, single spaces. A
 * recogniser writes "j'ai", "j’ai" or "j ai", and "thoracique" with or without its accents.
 */
export function plainWords(text: string): string {
	return text
		.normalize("NFD")
		.replace(/\p{M}/gu, "")
		.toLowerCase()
		.replace(/œ/g, "oe")
		.replace(/ß/g, "ss")
		.replace(/[^\p{L}\p{N}]+/gu, " ")
		.trim();
}

/**
 * One expression for a list of phrases written in plain words. `(a|b)` gives variants and `…` up
 * to three words in between ("mal … poitrine"); a phrase only matches whole words.
 */
export function phrases(list: readonly string[]): RegExp {
	const source = list
		.map((phrase) => phrase.replaceAll(" … ", "(?: [a-z0-9]+){0,3} ").replaceAll(" ", "\\s"))
		.join("|");
	return new RegExp(`(?:^|\\s)(?:${source})(?=\\s|$)`);
}
