/**
 * Doctors' names as the Austrian lists write them: academic and professional
 * titles before the name ("Ao.Univ.Prof. Dr.", "MR Dr.", "Prim. Priv.-Doz.
 * DDr."), degrees after it (", MSc", "PhD"), and in two of the lists the whole
 * name in one field: given name first in Vienna's, surname first in the
 * Salzburg dentists'. Pure functions, no I/O.
 */
import { formatPersonName, slugifyDe } from "@apercura/core";
import { AT_GIVEN_NAMES } from "./given-names";

/** Titles written without a final dot (Medizinalrat, Obermedizinalrat, Primar…). */
const BARE_TITLES = new Set([
	"mr",
	"omr",
	"smr",
	"vr",
	"hr",
	"kr",
	"prim",
	"primar",
	"primaria",
	"professor",
	"professorin",
	"prof",
	"ddr",
	"dr",
	"mag",
	"di",
	"ing",
	"za",
	"zä",
	"zahnärztin",
	"zahnarzt",
	"msc",
	"mba",
	"mph",
	"phd",
	"bsc",
	"ma",
	"llm",
	"bc",
	"dott",
	"dott.ssa",
	"med",
	"univ",
	"i.r",
	"ir",
]);

/** Name particles of family names ("von Muster", "de Beispiel"). */
const PARTICLES = new Set([
	"von",
	"van",
	"der",
	"den",
	"de",
	"del",
	"della",
	"di",
	"da",
	"zu",
	"vom",
	"dos",
]);

/**
 * True for a token that is a title or degree: it ends with a dot ("Dr.",
 * "Univ.-Doz."), holds one inside ("Dr.med.univ"), or is a known bare title.
 */
export function isTitleToken(token: string): boolean {
	const bare = token.replace(/[,;]+$/g, "");
	if (bare === "") return true;
	if (/\.$/.test(bare) || /\.[A-Za-zÄÖÜäöü]/.test(bare)) return true;
	return BARE_TITLES.has(bare.toLowerCase());
}

/** Title codes of the directory (`taxonomy.title.*`) that the Austrian lists' titles give. */
export type AtTitleCode = "PR" | "DDR" | "DR";

/**
 * A doctorate in a list of titles: "Dr.", "DDr." (two), "DDDr." (three), "Dr.med.univ.",
 * "MUDr.", "Dr-medic".
 */
const DOCTORATE = /(?<![a-zäöü])(?:d{1,3}r|mudr|mddr|dott|d\.med)(?![a-zäöü])/gi;

/**
 * Title code of the directory (`taxonomy.title.*`): a professor, a doctor of
 * several doctorates ("DDr.", "Dr. Dr.", "DDDr.", printed "DDr."), a doctor, or
 * none. A professor reads "Prof." whatever their doctorates.
 */
export function titleCodeOf(titles: string): AtTitleCode | null {
	if (/prof/i.test(titles)) return "PR";
	const doctorates = (titles.match(DOCTORATE) ?? []).reduce(
		(count, title) => count + (/^d+r$/i.test(title) ? title.length - 1 : 1),
		0,
	);
	if (doctorates >= 2) return "DDR";
	return doctorates === 1 ? "DR" : null;
}

export type ParsedName = {
	/** Titles and degrees, in source order ("Ao.Univ.Prof. Dr., MSc"). */
	titles: string;
	firstName: string;
	lastName: string;
};

/**
 * Splits a full name ("Ao.Univ.Prof. Dr. Maria Theresia Muster-Beispiel, MSc")
 * into titles, first names and family name. The family name is the last word,
 * with the particles before it ("Anna von Muster"): the lists never mark it, so
 * a two-word family name without a hyphen reads as a first name and a family
 * name. Returns null when no name is left once the titles are removed.
 */
export function splitFullName(raw: string): ParsedName | null {
	const text = raw.replace(/\s+/g, " ").trim();
	if (text === "") return null;
	const [main = "", ...suffixes] = text.split(",");
	const titles: string[] = [];
	const words: string[] = [];
	for (const token of main.trim().split(" ")) {
		if (words.length === 0 && isTitleToken(token)) titles.push(token);
		else if (words.length > 0 && isTitleToken(token) && /\./.test(token)) titles.push(token);
		else words.push(token);
	}
	for (const suffix of suffixes) {
		const degree = suffix.trim();
		if (degree) titles.push(degree);
	}
	if (words.length === 0) return null;
	if (words.length === 1)
		return { titles: titles.join(" "), firstName: "", lastName: words[0] ?? "" };
	let split = words.length - 1;
	while (split > 1 && PARTICLES.has((words[split - 1] ?? "").toLowerCase())) split--;
	return {
		titles: titles.join(" "),
		firstName: words.slice(0, split).join(" "),
		lastName: words.slice(split).join(" "),
	};
}

/** A word of given names only ("Anna", "Marie-Theres"), as `AT_GIVEN_NAMES` knows them. */
const isGivenName = (word: string) =>
	word
		.split("-")
		.every((part) => part !== "" && AT_GIVEN_NAMES.has(part.toLowerCase().normalize("NFC")));

/** "jun." and "sen.": part of the name, printed after it. */
const GENERATION = /^(?:jun|sen)\.?$/i;

/**
 * Titles without a dot that only the dentists' list writes ("Dr-medic", "Dr. medic stom.").
 * Not in `BARE_TITLES`: `splitFullName` derives the dentists' keys and must read as it did.
 */
const ONE_FIELD_TITLES = new Set(["dr-medic", "medic", "mudr", "mddr"]);

/**
 * Splits a name written in one field surname first, as the Salzburg dentists'
 * list writes it ("Priv.-Doz. DDr. Webersberger Ulrike, M.Sc." is Ulrike
 * Webersberger): titles before the name, degrees after it (with or without a
 * comma: "Wiedemann Ena MSc", "Borovickic Nikolina dr. med. dent."), then the
 * family name with its particles ("van der Velden Abraham") and the given
 * names. Some rows are written given name first ("DDr. Johannes Hubner"): a
 * name whose first word is a known given name and whose last word is not
 * (`AT_GIVEN_NAMES`) is read that way, its last word being the family name.
 * A title glued to the name ("Dr.Wimmer Lukas") is split off; of a row naming
 * two people ("… und Dr. …"), the first is read. Returns null when no name is
 * left once the titles are removed.
 */
export function splitSurnameFirst(raw: string): ParsedName | null {
	const text = raw
		.replace(/\s+/g, " ")
		// "Täubl- Neureiter" is one family name.
		.replace(/(\p{L}) ?- ?(?=\p{L})/gu, "$1-")
		// "Dr.Wimmer" is a title and a name.
		.replace(/\.(?=\p{Lu}\p{Ll}+(?:[\s,]|$))/gu, ". ")
		.split(/ und /)[0]
		?.trim();
	if (!text) return null;
	const [main = "", ...suffixes] = text.split(",");
	const titles: string[] = [];
	const words: string[] = [];
	let generation = "";
	for (const token of main.trim().split(" ")) {
		if (token === "") continue;
		const bare = token.toLowerCase();
		// "Di" opens a family name ("Di Bora"); "DI" is the engineer's title.
		const particle = PARTICLES.has(bare) && token !== token.toUpperCase();
		const title = isTitleToken(token) || ONE_FIELD_TITLES.has(bare);
		if (words.length > 0 && GENERATION.test(token)) generation = token;
		else if (
			!particle &&
			title &&
			(words.length === 0 ||
				/\./.test(token) ||
				BARE_TITLES.has(bare) ||
				ONE_FIELD_TITLES.has(bare))
		)
			titles.push(token);
		else words.push(token);
	}
	for (const suffix of suffixes) {
		const degree = suffix.trim();
		if (degree) titles.push(degree);
	}
	if (words.length === 0) return null;
	const result = (firstName: string[], lastName: string[]) => ({
		titles: titles.join(" "),
		firstName: firstName.join(" "),
		lastName: [...lastName, generation].filter(Boolean).join(" "),
	});
	if (words.length === 1) return result([], words);
	if (isGivenName(words[0] ?? "") && !isGivenName(words[words.length - 1] ?? "")) {
		// The given names are the known ones the name opens with ("Ida Maria Hamminger"); the
		// rest is the family name ("Kristina Havaic Zlibanovic").
		let split = 1;
		while (split < words.length - 1 && isGivenName(words[split] ?? "")) split++;
		return result(words.slice(0, split), words.slice(split));
	}
	let split = 1;
	while (split < words.length - 1 && PARTICLES.has((words[split - 1] ?? "").toLowerCase())) split++;
	return result(words.slice(split), words.slice(0, split));
}

/** Display forms of a first and family name (`HUBER` → `Huber`, mixed case kept). */
export function displayNames(firstName: string, lastName: string) {
	return {
		firstName: formatPersonName(firstName),
		// "jun." and "sen." stay lowercase after the name ("Deuring jun.").
		lastName: formatPersonName(lastName, { familyName: true }).replace(
			/(?<=\s)(?:Jun|Sen)\.?$/,
			(word) => word.toLowerCase(),
		),
	};
}

/**
 * A deterministic 9-digit key for a person of a list without numbers
 * (Salzburg): FNV-1a over the normalized names (and the gender when the list
 * gives one), folded to 100000000–999999999. The same names give the same key
 * on every run; a change of name gives a new page (docs/data-import.md).
 */
export function atNameKey(lastName: string, firstName: string, gender = ""): string {
	const input = [slugifyDe(lastName), slugifyDe(firstName), gender.toLowerCase()].join("|");
	let hash = 0x811c9dc5;
	for (const byte of Buffer.from(input, "utf8")) {
		hash ^= byte;
		hash = Math.imul(hash, 0x01000193) >>> 0;
	}
	return String(100_000_000 + (hash % 900_000_000));
}
