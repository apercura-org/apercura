import {
	FACILITY_NAME_CONNECTORS,
	facilityKindWordsOf,
	SEARCH_ALIASES,
} from "@apercura/core/taxonomy";
import type { MarketCountry } from "~/i18n/locales";
import { normalizeText } from "./listing-index";

/**
 * A "Qui ?" text as the search matches it against names (`nameMatch`, server side): the text as
 * typed, and the words a name must contain. A person's name keeps every word ("dent" never
 * finds Denise, "kine" never Kintz). A text naming an establishment by its kind ("Hôpital
 * Lariboisière", "Ospedale di Cles", "Centro de Salud Benasque") need not repeat that kind, nor
 * the little words around it: the establishment's own name ("Lariboisière", "Cles",
 * "Benasque") is what it must contain (`FACILITY_KIND_WORDS`).
 */
export type NameQuery = {
	/** The whole text: an exact or near-exact name ranks first. */
	full: string;
	/** The words every name found must contain, as typed (unnormalised): the distinctive ones. */
	words: string[];
	/** The text names a kind of establishment: a word may also be a near spelling of the name's. */
	facility: boolean;
	/** An exact institutional expansion may match its registered acronym, not a longer word. */
	wholeWords?: true;
};

/** The words of a text, as typed: split on spaces and punctuation, as `text_norm` splits them. */
function tokensOf(text: string): string[] {
	return text.split(/[\s\p{P}\p{S}]+/u).filter((token) => normalizeText(token) !== "");
}

const isKindWord = (kinds: ReadonlySet<string>, token: string) => {
	const word = normalizeText(token.replace(/ß/g, "ss"));
	return kinds.has(word) || kinds.has(word.replace(/s$/, ""));
};

/** How a text is matched against names in a market (`NameQuery`). */
export function nameQueryOf(text: string, country: MarketCountry): NameQuery {
	const tokens = tokensOf(text);
	const kinds = facilityKindWordsOf(country);
	const facility = tokens.some((token) => isKindWord(kinds, token));
	const distinctive = facility
		? tokens.filter(
				(token) => !isKindWord(kinds, token) && !FACILITY_NAME_CONNECTORS.has(normalizeText(token)),
			)
		: tokens;
	// A text of kind words only ("Centre hospitalier") keeps them all.
	return { full: text.trim(), words: distinctive.length > 0 ? distinctive : tokens, facility };
}

/**
 * The name queries of a "Qui ?" text: the text itself; for a proper name of one institution
 * (`institutions` of the market's search aliases: "CHUV", "HUG"), the name its pages carry (or the exact full name, to find pages carrying its acronym); and
 * for a text holding an abbreviation of a name's words (`abbreviations`: "UZ Gent"), the text
 * with those words ("Universitair Ziekenhuis Gent", #352).
 */
export function nameQueriesOf(text: string, country: MarketCountry): NameQuery[] {
	const typed = normalizeText(text);
	const queries = [nameQueryOf(text, country)];
	const spelt = new Map<string, string>();
	for (const aliases of Object.values(SEARCH_ALIASES[country])) {
		for (const [word, name] of Object.entries(aliases.institutions ?? {})) {
			if (normalizeText(word) === typed) queries.push(nameQueryOf(name, country));
			else if (normalizeText(name) === typed) {
				queries.push({ ...nameQueryOf(word, country), wholeWords: true });
			}
		}
		for (const [abbreviation, words] of Object.entries(aliases.abbreviations ?? {})) {
			spelt.set(normalizeText(abbreviation), words);
		}
	}
	const tokens = tokensOf(text);
	if (tokens.length > 1 && tokens.some((token) => spelt.has(normalizeText(token)))) {
		const expanded = tokens.map((token) => spelt.get(normalizeText(token)) ?? token).join(" ");
		queries.push(nameQueryOf(expanded, country));
	}
	return queries;
}
