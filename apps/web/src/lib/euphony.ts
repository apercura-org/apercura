import { CATALOG_LANGUAGES, type Locale } from "~/i18n/locales";

/*
 * Italian adds a d to the preposition "a" before a word that starts with the same vowel (the d
 * eufonica): "ad Aosta", "ad Ancona", never "a Aosta". The catalogs write "a {place}", and the
 * place is only known when the page renders (/it/struttura/ospedale-regionale-umberto-parini-s020001
 * read "ospedale a Aosta", #354). Italian's static texts already write "ad" ("ad altri
 * pazienti"); before another vowel the plain "a" stays ("a Empoli", "a Imola"), as current usage
 * keeps the d for the same vowel only.
 */

/**
 * The preposition "a" as a word, followed by a word that starts with an a (with or without its
 * accent). A capital "A" is left alone: no message starts with the preposition before a place,
 * and a name may hold the letter ("Serie A Arezzo").
 */
const A_BEFORE_A = /(^|[^\p{L}\p{N}'’])a (?=[aAàÀáÁâÂ])/gu;

/** Italian text with the d eufonica: "a Aosta" → "ad Aosta", "a Ancona" → "ad Ancona". */
export function italianEuphony(text: string): string {
	return text.replace(A_BEFORE_A, "$1ad ");
}

/**
 * A translator whose messages read with the d eufonica in Italian ("{occupation} a {place}" with
 * Aosta: "ospedale ad Aosta"); in any other language `t` itself. Only its calls are changed:
 * `t.rich`, `t.raw` and `t.has` read as before.
 */
export function euphonic<T extends object>(t: T, locale: Locale): T {
	if (CATALOG_LANGUAGES[locale] !== "it") return t;
	return new Proxy(t, {
		apply: (target, self, args) => {
			const text = Reflect.apply(target as (...values: unknown[]) => unknown, self, args);
			return typeof text === "string" ? italianEuphony(text) : text;
		},
	});
}
