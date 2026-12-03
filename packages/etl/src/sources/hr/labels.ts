/**
 * The names of the insurer's institutions and practices as a page writes them (#350): the lists
 * write them in their own shorthand ("O.dz Zagreb-centar lok.Medveščak-om.", "P.O.Čigoja-Šibarić
 * dr.Bosiljka - opća med."), in capitals ("Ljekarne \"JOUKHADAR\""), with every word capitalised
 * ("Klinika za Dječje Bolesti Zagreb") or under the company's legal name ("FARMACIA zdravstvena
 * ustanova za ljekarničku djelatnost"). Each rule here only expands, re-cases or drops what the
 * list wrote: it never adds a word the list does not give (its abbreviations apart).
 *
 * Croatian writes names in sentence case: the first word and proper names capitalised, common
 * nouns and adjectives in small letters (`Klinika za dječje bolesti Zagreb`). Pure functions, no
 * I/O.
 */
import { capitalise, caseLabel, foldLabel, foldWord } from "./names";

/** What the names are cased and expanded with: the places' proper names, and their settlements. */
export type HrLabelContext = {
	/** Folded words of proper names and their spelling (`zdenci` → `Zdenci`), as the locator learns them. */
	proper: ReadonlyMap<string, string | null>;
	/**
	 * A place a list abbreviates (`D.Miholjac`, `Sl.Brod`), as the places write it (`Donji
	 * Miholjac`), or null when none, or several, fit.
	 */
	expandPlace?: (abbreviated: string) => string | null;
};

/**
 * Common nouns and adjectives the lists capitalise inside a name (`Klinika za Dječje Bolesti`,
 * `Specijalna bolnica za Medicinsku Rehabilitaciju`), folded: written in small letters anywhere
 * but first. None of them names a place or a person, so no proper name is ever lowered.
 */
const COMMON_INSIDE = new Set([
	"bolesti",
	"bolnica",
	"branitelja",
	"centar",
	"dentalne",
	"dentalnu",
	"djecu",
	"djece",
	"djecje",
	"dobi",
	"dom",
	"hrvatskih",
	"infektivne",
	"jedinica",
	"kronicne",
	"lijecenje",
	"ljekarna",
	"ljekarne",
	"medicine",
	"medicinu",
	"medicinsku",
	"memorijalna",
	"milosrdnice",
	"mladez",
	"motorickim",
	"neurorazvojnim",
	"obiteljske",
	"obiteljsku",
	"opce",
	"opcu",
	"ordinacija",
	"organizacijska",
	"ortopediju",
	"osmijeh",
	"palijativnu",
	"plucne",
	"pluca",
	"ponos",
	"primarnu",
	"produzeno",
	"psihijatriju",
	"rata",
	"reahabilitaciju",
	"rehabilitaciju",
	"reumatizma",
	"skrb",
	"smetnjama",
	"specijalna",
	"srca",
	"ustanova",
	"veterana",
	"veteranska",
	"zastite",
	"zastitu",
	"zdravlja",
	"zdravlje",
	"zdravstvena",
	"zdravstvenu",
	"zupanije",
	"za",
	"i",
	"u",
	"s",
	"sa",
	"na",
]);

/** Acronyms kept in capitals: a health centre (`DZ`), a hospital (`KBC`, `OB`), the ministry (`MUP`). */
const ACRONYMS = new Set([
	"dz",
	"kbc",
	"kb",
	"ob",
	"hzzo",
	"mup",
	"ip",
	"ii",
	"iii",
	"iv",
	// Counties written short (`BBŽ`, `PGŽ`, `ŠKŽ`).
	"bbz",
	"pgz",
	"skz",
	"smz",
	"vsz",
]);

/** Abbreviations always written in small letters (`d.o.o.`, `dr.`, `prim.`). */
const SMALL_ABBREVIATIONS = new Set([
	"d.o.o.",
	"j.d.o.o.",
	"d.d.",
	"dr.",
	"mr.",
	"prim.",
	"doc.",
	"prof.",
	"sc.",
	"med.",
	"dent.",
	"spec.",
	"univ.",
	"mag.",
	"pharm.",
]);

const isCapitals = (word: string) => /\p{Lu}/u.test(word) && !/\p{Ll}/u.test(word);

/**
 * One part of a word in capitals cased (`ZDRAVLJE`, or `DR` of `DR.KRAJNOVIĆ`; `dotted` when a
 * dot follows it). A proper name keeps the places' spelling only where it is the same word
 * (`Toplice`), never another one folded alike (`MILICA` is not the village of Milića).
 */
function casePart(part: string, first: boolean, dotted: boolean, context: HrLabelContext): string {
	if (!part) return part;
	const lower = part.toLocaleLowerCase("hr");
	const folded = foldWord(part);
	if (dotted && SMALL_ABBREVIATIONS.has(`${lower}.`)) return lower;
	if (ACRONYMS.has(folded)) return part;
	// A conjunction or preposition of one letter (`I`, `U`) inside a name.
	if (/^\p{L}$/u.test(part)) return first ? part : lower;
	if (!first && COMMON_INSIDE.has(folded)) return lower;
	// Letters joined by a sign (`B&M`, `FINDRI_GUŠTEK`): each run of letters capitalised.
	if (/[^\p{L}'’-]/u.test(part)) {
		return part.replace(/\p{L}+/gu, (run) => (run.length > 1 ? capitalise(run) : run));
	}
	const known = context.proper.get(folded);
	return known && known.toLocaleLowerCase("hr") === lower ? known : capitalise(part);
}

/**
 * A word written in capitals, cased: initials kept (`J.J.`), an abbreviation in small letters
 * (`d.o.o.`, `PRIM.` → `prim.`), an acronym in capitals (`DZ`), a common word in small letters but
 * first, else a proper name (the places' spelling, else capitalised); abbreviations run together
 * (`DR.KRAJNOVIĆ`) part by part.
 */
function caseCapitals(word: string, first: boolean, context: HrLabelContext): string {
	if (/^(?:\p{Lu}\.)+$/u.test(word) && !SMALL_ABBREVIATIONS.has(word.toLocaleLowerCase("hr"))) {
		return word;
	}
	const lower = word.toLocaleLowerCase("hr");
	if (SMALL_ABBREVIATIONS.has(lower)) return lower;
	const parts = word.split(".");
	return parts
		.map((part, index) => casePart(part, first && index === 0, index < parts.length - 1, context))
		.join(".");
}

/**
 * A compound adjective's second part in small letters (`Primorsko-Goranske` →
 * `Primorsko-goranske`, `Splitsko - dalmatinske` → `Splitsko-dalmatinske`): both parts are
 * adjectives, the first ending in `-sko`, `-čko` or `-ško`, as every county's name does; a
 * double surname (`Bračko-Lukač`) is left as written.
 */
export function compoundAdjectives(text: string): string {
	return text.replace(
		/(\p{L}+[sčš]ko)\s*-\s*(\p{L}+[sčšc]k\p{L}{1,3})(?!\p{L})/gu,
		(_, left: string, right: string) => `${left}-${right.toLocaleLowerCase("hr")}`,
	);
}

/**
 * A name written in sentence case: its words in capitals cased (`NAFTALAN` → `Naftalan`,
 * `"PRIM. DR. MARTIN HORVAT"` → `"Prim. dr. Martin Horvat"`), the common words it capitalises
 * inside lowered (`Klinika za Dječje Bolesti Zagreb` → `Klinika za dječje bolesti Zagreb`), and
 * the second part of a compound adjective lowered. A dash starts a new part (`Thalassotherapia
 * Opatija - specijalna bolnica …`); a word a quote opens is capitalised.
 */
export function sentenceCase(raw: string, context: HrLabelContext): string {
	const text = compoundAdjectives(raw.replace(/\s+/g, " ").trim());
	let first = true;
	const tokens = text.split(" ");
	return tokens
		.map((token, index) => {
			if (token === "-" || token === "–") {
				first = true;
				return token;
			}
			const match = /^(["„“”']*)(.*?)(["„“”',;:]*)$/u.exec(token);
			const lead = match?.[1] ?? "";
			const core = match?.[2] ?? token;
			const trail = match?.[3] ?? "";
			if (!core) return token;
			let word = core;
			if (core === "I" && index === tokens.length - 1) {
				// A Roman numeral ending the name (`Dr. Helga Dental I`), not the conjunction.
				word = core;
			} else if (isCapitals(core)) {
				word = caseCapitals(core, first, context);
			} else if (!first && /^\p{Lu}\p{Ll}+$/u.test(core) && COMMON_INSIDE.has(foldWord(core))) {
				word = core.toLocaleLowerCase("hr");
			}
			if (lead) word = (word[0]?.toLocaleUpperCase("hr") ?? "") + word.slice(1);
			first = false;
			return `${lead}${word}${trail}`;
		})
		.join(" ");
}

/**
 * A name written all in capitals, cased as the lists' streets and institutions are (`caseLabel`:
 * `KLINIKA ZA DJEČJE BOLESTI ZAGREB` → `Klinika za Dječje Bolesti Zagreb`), which the rules below
 * then read; a name with small letters as published.
 */
function casedFirst(raw: string, context: HrLabelContext): string {
	const text = raw.replace(/\s+/g, " ").trim();
	return /\p{Ll}/u.test(text) ? text : caseLabel(text, context.proper);
}

// ---------------------------------------------------------------------------------------------
// Hospitals

/**
 * A hospital's name in sentence case: the directory writes it in capitals, which `caseLabel`
 * cases word by word (`KLINIKA ZA DJEČJE BOLESTI ZAGREB` → `Klinika za Dječje Bolesti Zagreb`),
 * and the common words it capitalises are then written in small letters (`Klinika za dječje
 * bolesti Zagreb`), proper names kept.
 */
export function hospitalName(raw: string, context: HrLabelContext): string {
	return sentenceCase(casedFirst(raw, context), context);
}

// ---------------------------------------------------------------------------------------------
// Pharmacies

/** The legal forms a pharmacy's institution is named with, folded, dropped from its name. */
const PHARMACY_LEGAL_PREFIXES = [
	"zdravstvena ustanova ",
	"ljekarnicka ustanova ",
	"privatna ljekarna ",
];

/** Misspellings of the list's own common nouns (`Ljakrne PRIMA FARMACIA`). */
const NOUN_TYPOS: Readonly<Record<string, string>> = {
	ljakrne: "Ljekarne",
	ljekrne: "Ljekarne",
	ljakarne: "Ljekarne",
	ljekarane: "Ljekarne",
};

/** The pharmacists' degrees written after their names (`, mag.pharm.`, `mr. pharm.`). */
const PHARMACIST_DEGREE =
	/,?\s*(?:mag|mr|dipl\.?\s*in[žg])\.?\s*pharm\.?(?=\s|,|$)|,?\s*mag\.?\s*pharm(?=\s|,|$)/giu;

/** A health centre's name written short (`DZ Gospić`), in the nominative or after a noun. */
function expandHealthCentre(text: string): string {
	return text
		.replace(/^DZ\.?\s+/u, "Dom zdravlja ")
		.replace(/(\p{L})\s+DZ\.?\s+/gu, "$1 Doma zdravlja ")
		.replace(
			/\bZagreb\s*-\s*(Centar|Istok|Zapad)\b/giu,
			(_, part: string) => `Zagreb – ${capitalise(part)}`,
		);
}

/**
 * The brand a pharmacy is known by, from its institution's name as the list writes it: the legal
 * form dropped (`FARMACIA zdravstvena ustanova za ljekarničku djelatnost` → `Farmacia`,
 * `Zdravstvena ustanova Ljekarna "Jadran"` → `Ljekarna Jadran`), its quotes dropped and its
 * capitals cased (`Ljekarne "JOUKHADAR"` → `Ljekarne Joukhadar`), the pharmacists' degrees
 * dropped (`Ljekarna Ana Modrušan, mag.pharm.` → `Ljekarna Ana Modrušan`), a misspelt noun
 * corrected (`Ljakrne` → `Ljekarne`) and a health centre written in full (`DZ Gospić` → `Dom
 * zdravlja Gospić`). A name quoting its brand before the brand itself (`"Ljekarne Srce - Ljekarne
 * Osječko-baranjske županije" - Ljekarne Srce`) is the brand.
 */
export function pharmacyBrand(raw: string, context: HrLabelContext): string {
	let text = casedFirst(raw, context);
	// `"A - B" - A`: the brand, after the institution's full name.
	const quoted = /^["„“](.+?)["”“]\s*-\s*(.+)$/u.exec(text);
	if (quoted?.[1] && quoted[2] && foldLabel(quoted[1]).startsWith(foldLabel(quoted[2]))) {
		text = quoted[2];
	}
	text = text.replace(/\s+zdravstvena ustanova za ljekarni[čc]ku djelatnost\b/giu, "");
	text = text.replace(
		/,?\s*\b(?:j\.?\s?d\.?\s?o\.?\s?o|d\.?\s?o\.?\s?o|d\.\s?d)\.?(?=\s|,|$)/giu,
		"",
	);
	for (;;) {
		const folded = foldLabel(text);
		const prefix = PHARMACY_LEGAL_PREFIXES.find(
			(candidate) => folded.startsWith(candidate) && folded.length > candidate.length,
		);
		if (!prefix) break;
		// The prefix's words, as many as it has, dropped from the text as written.
		const words = prefix.trim().split(" ").length;
		const kept = text
			.replace(/^["„“]/u, "")
			.split(" ")
			.slice(words)
			.join(" ");
		// `Privatna ljekarna Ana X` is the pharmacy `Ljekarna Ana X`.
		text = prefix === "privatna ljekarna " ? `Ljekarna ${kept}` : kept;
	}
	text = text.replace(PHARMACIST_DEGREE, "");
	text = text
		.replace(/["„“”]/gu, "")
		.replace(/\s*&\s*$/u, "")
		.replace(/\s+/g, " ")
		.trim();
	// A name ending with a stray dot (`Iva Vučemilo. mag.pharm.`).
	text = text.replace(/[\s,]+$/u, "").replace(/(\p{Ll}{2})\.$/u, "$1");
	const [head = "", ...rest] = text.split(" ");
	const typo = NOUN_TYPOS[foldWord(head)];
	if (typo) text = [typo, ...rest].join(" ");
	// A word the quotes repeated (`Ljekarna "Bjelovar" Bjelovar`).
	text = text.replace(/(^|\s)(\p{L}+) \2(?=\s|$)/giu, "$1$2");
	return expandHealthCentre(sentenceCase(text, context));
}

/** A street as a pharmacy's name writes it after its brand: its name, without its house number. */
export function streetOfLine(line: string): string {
	return (
		line.replace(/\s+(?:\d+\s*\p{L}?(?:\s*[-/]\s*(?:\d+\s*\p{L}?|\p{L}))?|bb)$/iu, "").trim() ||
		line
	);
}

/**
 * A pharmacy or depot of the list: its page's key, its brand (`pharmacyBrand`), its address line
 * and its town (the list's post office's).
 */
export type HrPharmacyUnit = {
	key: string;
	brand: string;
	line: string | null;
	town: string | null;
};

/**
 * Each pharmacy's name: its brand alone when the brand has one pharmacy in the list; else the
 * brand and its street (`Ljekarne Prima Pharme, Avenija Dubrava`), with the house number when
 * another of the brand's pharmacies is on that street (`Farmacia, Ilica 1`, `Farmacia, Ilica
 * 222`), and the town when one in another town has the same address (`Ljekarne Prima Pharme,
 * Matije Gupca 1, Koška`), so that no two of a brand's pharmacies read alike but those at one
 * address (a pharmacy and its depot).
 */
export function pharmacyUnitNames(units: readonly HrPharmacyUnit[]): Map<string, string> {
	const byBrand = new Map<string, HrPharmacyUnit[]>();
	for (const unit of units) {
		const key = foldLabel(unit.brand);
		byBrand.set(key, [...(byBrand.get(key) ?? []), unit]);
	}
	const names = new Map<string, string>();
	for (const group of byBrand.values()) {
		if (group.length === 1) {
			const [unit] = group;
			if (unit) names.set(unit.key, unit.brand);
			continue;
		}
		const streets = new Map<string, Set<string>>();
		const towns = new Map<string, Set<string>>();
		for (const unit of group) {
			if (!unit.line) continue;
			const line = foldLabel(unit.line);
			const street = foldLabel(streetOfLine(unit.line));
			streets.set(street, (streets.get(street) ?? new Set()).add(line));
			towns.set(line, (towns.get(line) ?? new Set()).add(foldLabel(unit.town ?? "")));
		}
		for (const unit of group) {
			if (!unit.line) {
				names.set(unit.key, unit.brand);
				continue;
			}
			const street = streetOfLine(unit.line);
			const shared = (streets.get(foldLabel(street))?.size ?? 0) > 1;
			const elsewhere = (towns.get(foldLabel(unit.line))?.size ?? 0) > 1 && unit.town;
			const where = elsewhere ? `${unit.line}, ${unit.town}` : shared ? unit.line : street;
			names.set(unit.key, `${unit.brand}, ${where}`);
		}
	}
	return names;
}

// ---------------------------------------------------------------------------------------------
// Doctors' practices

/**
 * The activity a practice's name ends with (`- opća med.`, `-stom.`, `-om.`, `- pedijatrija`),
 * folded: the page says the doctor's kind already.
 */
const ACTIVITY_WORD =
	/^(?:om|o m|opc[aei]?|obit\w*|stom\w*|dent\w*|ped\w*|gin\w*|ob med|med|medicina|lijecni\w*|spec|specijalist\w*|zdr\w* zastit\w*)\d*(?:\s|$)/;

/** The name without the activity it ends with, or as it is when it ends with none. */
export function withoutActivity(name: string): string {
	let text = name.replace(/\s+/g, " ").trim();
	const dash = /\s*-+\s*([^-]*)$/u.exec(text);
	if (dash && ACTIVITY_WORD.test(foldLabel(dash[1] ?? ""))) {
		text = text.slice(0, dash.index).trim();
	} else {
		// The last words without a dash (`Zagreb-Zapad gin.`, `dr.Vera opća med.`), never a title's
		// last abbreviation (`dr. med. dent`).
		const last = /(\S+)\s+(?:(opć[aei]|opc[aei])\s+)?(\S+)$/iu.exec(text);
		const word = foldLabel(last?.[3] ?? "");
		const titled = /\.$/.test(last?.[1] ?? "") && !last?.[2];
		if (
			last &&
			!titled &&
			(last[2]
				? /^med\w*$/.test(word)
				: /^(?:om|gin|ped|stom|dent|stomatolog|pedijatar|ginekolog)$/.test(word))
		) {
			text = text.slice(0, last.index + (last[1]?.length ?? 0)).trim();
		}
	}
	return text.replace(/[\s,;-]+$/u, "");
}

/** The counties' names in the genitive, by the first letters of their abbreviations. */
const COUNTY_STEMS: readonly [RegExp, string][] = [
	[/^(?:zag|zg)/, "Zagrebačke županije"],
	[/^krap/, "Krapinsko-zagorske županije"],
	[/^(?:sis|smz)/, "Sisačko-moslavačke županije"],
	[/^karl/, "Karlovačke županije"],
	[/^var/, "Varaždinske županije"],
	[/^kop/, "Koprivničko-križevačke županije"],
	[/^(?:bjel|bbz)/, "Bjelovarsko-bilogorske županije"],
	[/^(?:prim|pgz)/, "Primorsko-goranske županije"],
	[/^lic/, "Ličko-senjske županije"],
	[/^vir/, "Virovitičko-podravske županije"],
	[/^poz/, "Požeško-slavonske županije"],
	[/^brod/, "Brodsko-posavske županije"],
	[/^zad/, "Zadarske županije"],
	[/^osj/, "Osječko-baranjske županije"],
	[/^sib/, "Šibensko-kninske županije"],
	[/^(?:vuk|vsz)/, "Vukovarsko-srijemske županije"],
	[/^split/, "Splitsko-dalmatinske županije"],
	[/^ist/, "Istarske županije"],
	[/^dub/, "Dubrovačko-neretvanske županije"],
	[/^medj/, "Međimurske županije"],
];

/** A county the name abbreviates (`Zag.žup.`, `Prim.-Goranske.žup.`, `BBŽ`), in full, or null. */
export function countyOf(text: string): string | null {
	const folded = foldLabel(text);
	const isCounty =
		/(?:^| )(?:z|zup|zupanij\w*)$/.test(folded) || /^(?:bbz|pgz|smz|vsz)$/.test(folded);
	if (!isCounty) return null;
	return COUNTY_STEMS.find(([stem]) => stem.test(folded))?.[1] ?? null;
}

/** A place a name abbreviates (`D.Miholjac`), in full when the places know it, else spaced (`D. Miholjac`). */
function placeOf(text: string, context: HrLabelContext): string {
	const trimmed = text.replace(/\s+/g, " ").trim();
	if (/^\p{L}{1,4}\.\s?\p{L}/u.test(trimmed)) {
		const full = context.expandPlace?.(trimmed);
		if (full) return full;
		return sentenceCase(trimmed.replace(/\.(?=\p{L})/gu, ". "), context);
	}
	return sentenceCase(trimmed, context);
}

/**
 * The health centre a practice's name abbreviates (`Zagreb-centar`, `Zag.žup.`, `Istarski dz`),
 * as the health centre is called, and whether that name stands without "Dom zdravlja" before it.
 */
function healthCentreOf(owner: string, context: HrLabelContext): { name: string; alone: boolean } {
	const text = owner
		.replace(/\s+/g, " ")
		.replace(/[\s.,-]+$/u, "")
		.trim();
	const folded = foldLabel(text);
	const zagreb = /^zagre?b?\s*(centar|istok|zapad)$/.exec(folded);
	if (zagreb?.[1]) return { name: `Zagreb – ${capitalise(zagreb[1])}`, alone: false };
	if (/^istarski(?: dz| domovi zdravlja)?$/.test(folded)) {
		return { name: "Istarski domovi zdravlja", alone: true };
	}
	if (/^mup a$/.test(folded)) return { name: "MUP-a", alone: false };
	const county = countyOf(text);
	if (county) return { name: county, alone: false };
	return { name: placeOf(text, context), alone: false };
}

/** A practice's location as its name writes it (`Medveščak`, `B.Manastir`, `DZ Sisak`). */
function locationOf(raw: string, context: HrLabelContext): string {
	const text = raw
		.replace(/^(?:dz\.?|doma? zdravlja)\s+/iu, "")
		.replace(/[\s.,-]+$/u, "")
		.trim();
	return text ? placeOf(text, context) : "";
}

/** `O.DZ …`, `O. DZ …`, `Ordinacija DZ …`, `O. DOM ZDRAVLA …`: a health centre's practice. */
const HEALTH_CENTRE_PRACTICE =
	/^(?:o\.?\s*|ord\.?\s*|ordinacija\s+)(?:u\s+)?(?:dz\b\.?|dz(?=(?:vs|bb|pg|sk|sm)[žz](?!\p{L}))|doma?\s+zdravl?j?a\b)\s*(.*)$/iu;

/** Where the location starts in a health centre's practice's name (`lok.`, `na lokaciji`). */
const LOCATION_MARK = /\s*-?\s*(?:,\s*)?(?:na\s+)?(?:lok(?:aciji)?\b\.?|lo\.)\s*-?\s*/iu;

/** A private practice (`P.O.`, `p.o.`, `P.O `) or a private practice of another kind (`P.P.`). */
const PRIVATE_PRACTICE = /^p\.?\s?(o|p)(?:\.\s*|\s+)(.*)$/iu;

/** The words of a doctor's title (`dr.`, `univ.mag.dent.`, `prim.`, `mr.sc.`). */
const TITLE_WORD = /^(?:dr|mr|prim|doc|prof|sc|univ|mag|med|dent|spec|stom)\.?$/i;

/** Titles written short with a dot and no space (`dr.Bosiljka`, `univ.mag.dent.Zrinka`), spaced. */
const spaceTitles = (text: string) =>
	text.replace(/\b(dr|mr|prim|doc|prof|sc|univ|mag|med|dent|spec)\.(?=\p{L})/giu, "$1. ");

/**
 * A person's name and title as a private practice's name writes them: the surname, the title and
 * the first name (`Čigoja-Šibarić dr.Bosiljka` → `dr. Bosiljka Čigoja-Šibarić`), or the name and
 * the title after it (`Ana Vuković, dr. med. dent`), the order kept.
 */
function personOf(raw: string): string {
	const words = spaceTitles(raw).replace(/\s+/g, " ").trim().split(" ");
	const cased = (word: string) =>
		isCapitals(word) && word.length > 1
			? capitalise(word)
			: /^\p{Ll}\p{Ll}/u.test(word) && !TITLE_WORD.test(word)
				? capitalise(word)
				: word;
	const titled = (from: number, to: number) =>
		words
			.slice(from, to)
			.map((word) => `${word.replace(/\.$/, "").toLocaleLowerCase("hr")}.`)
			.join(" ");
	const start = words.findIndex((word, index) => index > 0 && TITLE_WORD.test(word));
	if (start < 0) return words.map(cased).join(" ");
	let end = start;
	while (end < words.length && TITLE_WORD.test(words[end] ?? "")) end++;
	const before = words.slice(0, start).map(cased);
	const after = words.slice(end).map(cased);
	if (after.length === 0) {
		// `Ana Vuković, dr. med. dent`: the title after the name.
		const name = before.join(" ").replace(/,$/, "");
		return `${name}, ${titled(start, end)}`;
	}
	return [titled(start, end), ...after, ...before].join(" ");
}

/** The activity a private practice's name starts with (`dentalne med.`, `dent. med.`). */
const LEADING_DENTISTRY = /^dent(?:alne)?\.?\s*med(?:icine)?\.?\s*/iu;

/** `O.u ust.za zdrav.skrb …`, `O.UST.ZA ZDR.SKRB …`: a practice in a health institution. */
const INSTITUTION_PRACTICE =
	/^(?:o\.?\s*|ord\.?\s*|ordinacija\s+)(?:u\s+)?(?:ustanovi\b|ust\.|ust\b)\s*(.*)$/iu;

/**
 * A doctor's practice's name, from the list's (`Naziv ustanove`), written as a name: a health
 * centre's practice as the health centre and its location (`O.dz Zagreb-centar
 * lok.Medveščak-om.` → `Dom zdravlja Zagreb – Centar, Medveščak`), a private practice as the
 * doctor's (`P.O.Čigoja-Šibarić dr.Bosiljka - opća med.` → `Privatna ordinacija dr. Bosiljka
 * Čigoja-Šibarić`), a practice in a health institution as the institution (`O.u ust.za
 * zdrav.skrb Prim.gordana Štajminger -om.` → `Ustanova za zdravstvenu skrb prim. Gordana
 * Štajminger`); the activity it ends with dropped. Any other name as `caseText` writes it.
 */
export function practiceName(
	raw: string,
	context: HrLabelContext,
	fallback: (text: string) => string,
): string {
	const text = casedFirst(raw, context);
	const centre = HEALTH_CENTRE_PRACTICE.exec(text);
	if (centre) {
		const rest = withoutActivity(centre[1] ?? "");
		let owner = rest;
		let location = "";
		const mark = LOCATION_MARK.exec(rest);
		if (mark && mark.index > 0) {
			owner = rest.slice(0, mark.index);
			location = rest.slice(mark.index + mark[0].length);
		} else {
			const comma = rest.indexOf(",");
			if (comma > 0) {
				owner = rest.slice(0, comma);
				location = rest.slice(comma + 1);
			}
		}
		const { name, alone } = healthCentreOf(owner, context);
		if (!name) return fallback(text);
		const where = locationOf(withoutActivity(location), context);
		const head = alone ? name : `Dom zdravlja ${name}`;
		return where && foldLabel(where) !== foldLabel(name) ? `${head}, ${where}` : head;
	}
	const own = PRIVATE_PRACTICE.exec(text);
	if (own?.[2]) {
		const kind = (own[1] ?? "").toLowerCase() === "p" ? "Privatna praksa" : "Privatna ordinacija";
		let rest = withoutActivity(own[2]);
		const dentistry = LEADING_DENTISTRY.exec(rest);
		if (dentistry) rest = rest.slice(dentistry[0].length);
		const person = personOf(rest);
		if (!person) return fallback(text);
		return `${kind}${dentistry ? " dentalne medicine" : ""} ${person}`;
	}
	const institution = INSTITUTION_PRACTICE.exec(text);
	if (institution?.[1]) {
		const rest = withoutActivity(institution[1]).trim();
		const care = /^(?:za[\s.]+)?zdr(?:av)?(?:\.|stvenu)?\s*skrb\b\.?\s*(.*)$/iu.exec(rest);
		const name = care
			? `Ustanova za zdravstvenu skrb ${care[1] ?? ""}`
			: /^za\b/iu.test(rest)
				? `Ustanova ${rest}`
				: rest;
		if (!name.trim()) return fallback(text);
		const written = titlesSpaced(sentenceCase(name, context));
		return (written[0]?.toLocaleUpperCase("hr") ?? "") + written.slice(1);
	}
	// Any other name: in capitals, cased as the lists' streets are; else in sentence case, unless
	// it runs abbreviations together (`O.CENT.ZA …`), which only the rules above read.
	return /\p{Ll}/u.test(text) && !/\p{Lu}\.\p{L}/u.test(text)
		? sentenceCase(text, context)
		: fallback(text);
}

/**
 * The titles of a cased name written apart from the name they precede (`dr.Ines Diminić-Lisica`
 * → `dr. Ines Diminić-Lisica`, `Prim.gordana` → `prim. Gordana`), a run of abbreviations kept
 * (`dr.med.`).
 */
function titlesSpaced(text: string): string {
	return text.replace(
		/(^|[\s"„.])(prim|dr|mr|doc|prof)\.\s*(\p{L}[\p{L}'-]*)(\.?)/giu,
		(_, before: string, title: string, word: string, dot: string) =>
			dot || SMALL_ABBREVIATIONS.has(`${word.toLocaleLowerCase("hr")}.`)
				? `${before}${title.toLocaleLowerCase("hr")}.${word}${dot}`
				: `${before}${title.toLocaleLowerCase("hr")}. ${capitalise(word)}`,
	);
}
