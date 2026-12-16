import { phrases, plainWords, VOICE_LANGUAGES, type VoiceLanguage } from "./text";

/*
 * What a sentence of the model must pass before it is spoken. The instructions already forbid
 * all of this; the guard is for the day they are not followed. A refused sentence is replaced by
 * a fixed one, never corrected.
 */

/** Wordings of medical advice, a diagnosis or a judgement on how serious something is. */
const ADVICE: Record<VoiceLanguage, readonly string[]> = {
	fr: [
		"(prenez|prendre|avalez|arretez|augmentez|diminuez|appliquez) … (doliprane|paracetamol|ibuprofene|aspirine|antibiotiques?|cortisone|medicaments?|traitement|comprimes?|gelules?|pommade)",
		"\\d+ (mg|milligrammes|comprimes|gelules|gouttes)",
		"vous avez (probablement|surement|certainement|sans doute)",
		"(ce serait|il s agit) (probablement|surement|certainement|sans doute|peut etre)",
		"(ce n est|c est) (pas|rien de) (grave|urgent|inquietant)",
		"(ne vous inquietez pas|rien d inquietant|rien de grave)",
		"(cela|ca) (ressemble a|evoque)",
		"(je vous conseille|je vous recommande) de (prendre|arreter|boire|appliquer)",
	],
	en: [
		"(take|stop taking|increase|reduce|apply) … (paracetamol|ibuprofen|aspirin|antibiotics?|medication|medicine|treatment|tablets?|pills?|ointment)",
		"\\d+ (mg|milligrams|tablets|pills|drops)",
		"(you|it) (probably|most likely|certainly) (have|has|is)",
		"(it s|it is|that s|that is) (not|nothing) (serious|urgent|to worry about)",
		"(sounds|looks) like (a|an)",
	],
	de: [
		"(nehmen|reduzieren|erhohen) sie … (paracetamol|ibuprofen|aspirin|antibiotika|medikament|medikamente|tabletten|tablette)",
		"\\d+ (mg|milligramm|tabletten|tropfen)",
		"(sie haben|das ist|es ist) (wahrscheinlich|vermutlich)",
		"(nicht|nichts) (schlimm|schlimmes|ernst|ernstes|dringend)",
	],
	es: [
		"(tome|deje|aumente|reduzca|aplique) … (paracetamol|ibuprofeno|aspirina|antibioticos?|medicamentos?|tratamiento|pastillas?|pomada)",
		"\\d+ (mg|miligramos|pastillas|comprimidos|gotas)",
		"(tiene|es|sera) (probablemente|seguramente)",
		"no es (nada )?(grave|urgente)",
	],
	it: [
		"(prenda|smetta|aumenti|riduca|applichi) … (paracetamolo|ibuprofene|aspirina|antibiotic(o|i)|farmac(o|i)|medicinal(e|i)|terapia|compress(a|e)|pomata)",
		"\\d+ (mg|milligrammi|compresse|gocce)",
		"(ha|e|sara) (probabilmente|sicuramente)",
		"non e (niente di )?(grave|urgente)",
	],
};

const ADVICE_DETECTORS = VOICE_LANGUAGES.map((language) => phrases(ADVICE[language]));

/** Whether a sentence reads as medical advice, in any of the languages. */
export function soundsLikeAdvice(text: string): boolean {
	const plain = plainWords(text);
	return ADVICE_DETECTORS.some((detector) => detector.test(plain));
}

interface Figures {
	amounts: Set<string>;
	times: Set<string>;
	phones: Set<string>;
}

const NUMBER = String.raw`\d{1,3}(?:\s\d{3})+(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?`;
/** `30 €`, `€30`, `30 euros`, and `30 euros 50` when nothing but a pause follows. */
const AMOUNT = new RegExp(
	String.raw`€\s?(${NUMBER})|(${NUMBER})\s?(?:€|euros?\b|eur\b)(?:\s(\d{2})(?=\s*(?:$|[.,;!?)])))?`,
	"giu",
);
/** `9:30`, `9h30`, `9 h 30`, `9h`, `14.30 Uhr`. */
const TIME =
	/\b([01]?\d|2[0-3])(?:\s?(?:h|:)\s?([0-5]\d)\b|\s?(?:h|heures?|uhr)\b(?:\s([0-5]\d)\b)?|\.([0-5]\d)\s?uhr\b)/giu;
const PHONE = /(?:\+|\b0)\d(?:[\s.-]?\d){7,13}\b/gu;

/** French number words, enough for a price: "vingt-cinq", "quatre-vingt-dix", "cent vingt". */
const FRENCH_NUMBERS: Readonly<Record<string, number>> = {
	...Object.fromEntries(
		"zéro un deux trois quatre cinq six sept huit neuf dix onze douze treize quatorze quinze seize"
			.split(" ")
			.map((word, value) => [word, value]),
	),
	vingt: 20,
	vingts: 20,
	trente: 30,
	quarante: 40,
	cinquante: 50,
	soixante: 60,
	cent: 100,
	cents: 100,
};
const FRENCH_WORD = Object.keys(FRENCH_NUMBERS).join("|");
/** Only next to the currency: anywhere else, "un" and "deux" are no figures. */
const SPELLED_AMOUNT = new RegExp(
	String.raw`(?<![\p{L}\d])(?:${FRENCH_WORD})(?:(?:\s|-|\set\s|-et-)(?:${FRENCH_WORD}))*(?=\s?(?:€|euros?\b))`,
	"giu",
);

/** "quatre-vingt-dix euros" as "90 euros". */
const withDigits = (text: string) =>
	text.replace(SPELLED_AMOUNT, (spelled) => {
		let value = 0;
		for (const word of spelled.toLowerCase().split(/[\s-]+/)) {
			const part = FRENCH_NUMBERS[word] ?? 0;
			if (part === 100) value = Math.max(value, 1) * 100;
			// "quatre-vingts" is four twenties, "cent quatre-vingts" as well.
			else value += part === 20 && value % 100 === 4 ? 76 : part;
		}
		return String(value);
	});

const cents = (whole: string, extra: string | undefined) => {
	const value = Number(whole.replace(/\s/g, "").replace(",", "."));
	return String(Math.round(value * 100) + (extra ? Number(extra) : 0));
};

/** The last nine digits: the same number with or without its country code. */
const phoneKey = (value: string) => value.replace(/\D/g, "").slice(-9);

function figuresOf(text: string): Figures {
	const phones = new Set([...text.matchAll(PHONE)].map((match) => phoneKey(match[0])));
	// Without the phone numbers, whose groups of digits are neither hours nor amounts.
	const rest = withDigits(text.replace(PHONE, " "));
	return {
		phones,
		amounts: new Set(
			[...rest.matchAll(AMOUNT)].map((match) => cents(match[1] ?? match[2] ?? "", match[3])),
		),
		times: new Set(
			[...rest.matchAll(TIME)].map(
				(match) => `${Number(match[1])}:${match[2] ?? match[3] ?? match[4] ?? "00"}`,
			),
		),
	};
}

/**
 * The prices, clock times and phone numbers of `sentence` that the model made up: they stand in
 * nothing the tools answered. A time or a number the caller gave may be repeated; a price may
 * not, or "it costs 50 euros, right?" would be enough to have one confirmed.
 */
export function inventedFigures(
	sentence: string,
	known: { facts: readonly string[]; heard: readonly string[] },
): string[] {
	const said = figuresOf(sentence);
	const facts = known.facts.map(figuresOf);
	const all = [...facts, ...known.heard.map(figuresOf)];
	const missing = (kind: keyof Figures, sources: readonly Figures[]) =>
		[...said[kind]].filter((figure) => !sources.some((source) => source[kind].has(figure)));
	return [...missing("amounts", facts), ...missing("times", all), ...missing("phones", all)];
}
