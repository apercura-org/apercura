/**
 * Names and addresses as the insurer's lists write them, mostly in capitals with stray spaces
 * (` BURIĆ`, `MILAN `, `ANTUNA MIHANOVIĆA`), written the way Croatian writes them. Pure
 * functions, no I/O.
 */

/** A word capitalised, and each part after a hyphen or an apostrophe (`Orlović-Poljak`). */
export const capitalise = (word: string) =>
	word
		.toLocaleLowerCase("hr")
		.replace(
			/(^|[-'’])(\p{L})/gu,
			(_, before: string, letter: string) => `${before}${letter.toLocaleUpperCase("hr")}`,
		);

/** A person's name field written with capitals at each word (`ŠELOVIĆ BOBONJ` → `Šelović Bobonj`). */
export function personName(raw: string): string {
	return raw
		.replace(/\s*-\s*/g, "-")
		.split(/\s+/)
		.filter(Boolean)
		.map(capitalise)
		.join(" ");
}

/** A word folded for comparing: no case, no accents (`ŠIBENIK` → `sibenik`, `Đakovo` → `dakovo`). */
export function foldWord(word: string): string {
	return word
		.replace(/[đĐ]/g, "d")
		.normalize("NFKD")
		.replace(/\p{Mark}/gu, "")
		.toLowerCase();
}

/** A label folded for comparing: no case, accents or punctuation, single spaces. */
export function foldLabel(value: string): string {
	return foldWord(value)
		.replace(/[^a-z0-9]+/g, " ")
		.trim();
}

/** Abbreviations written in small letters wherever they are (`d.o.o.`, `dr. med.`). */
const LOWER_ABBREVIATIONS = new Set([
	"d.o.o.",
	"d.o.o",
	"j.d.o.o.",
	"d.d.",
	"dr.",
	"med.",
	"dent.",
	"spec.",
	"prim.",
	"mr.",
	"doc.",
	"prof.",
	"ul.",
	"lok.",
	"dr.med.",
	"dr.med.dent.",
]);

/** Acronyms kept in capitals (dom zdravlja, poliklinika…) and Roman numerals. */
const ACRONYMS = new Set([
	"dz",
	"o.dz",
	"p.o",
	"zz",
	"kbc",
	"kb",
	"ob",
	"hzzo",
	"ii",
	"iii",
	"iv",
	"vi",
	"vii",
	"viii",
	"ix",
	"xi",
	"xii",
]);

/**
 * Words that are common nouns, adjectives and particles in institutions' names and streets,
 * written in small letters even where they also name a place (a village called `Dom` or `Polje`).
 */
const COMMON = new Set([
	"i",
	"u",
	"na",
	"za",
	"od",
	"do",
	"s",
	"sa",
	"pri",
	"kod",
	"dom",
	"zdravlja",
	"ordinacija",
	"ambulanta",
	"opce",
	"obiteljske",
	"medicine",
	"medicina",
	"dentalne",
	"dentalna",
	"zdravstvene",
	"zastite",
	"zena",
	"djece",
	"predskolske",
	"specijalisticka",
	"privatna",
	"praksa",
	"poliklinika",
	"ustanova",
	"bolnica",
	"bolnicki",
	"klinicki",
	"klinika",
	"centar",
	"specijalna",
	"opca",
	"zupanijska",
	"psihijatrijska",
	"ljeciliste",
	"njega",
	"njegu",
	"kuci",
	"zdravstvena",
	"zdravstvenu",
	"sestra",
	"laboratorij",
	"medicinsko",
	"biokemijski",
	"zavod",
	"javno",
	"zdravstvo",
	"zupanije",
	"zupanija",
	"grada",
	"ulica",
	"cesta",
	"trg",
	"put",
	"obala",
	"naselje",
	"polje",
	"brdo",
	"selo",
]);

const isOrdinal = (word: string) => /^\d+\.?$/.test(word);

/**
 * A street or an institution's name written in capitals, written the Croatian way: the first word
 * and proper names capitalised (`proper`: the folded words of the places' names and of the lists'
 * doctors, with their spelling: `bjelovar` → `Bjelovar`), every other word in small letters,
 * `d.o.o.`, `dr. med.` and the like in small letters, acronyms (`DZ`) and Roman numerals in
 * capitals. A text already written in small letters is kept as published.
 */
export function caseLabel(raw: string, proper: ReadonlyMap<string, string | null>): string {
	const text = raw.replace(/\s+/g, " ").trim();
	if (/\p{Ll}/u.test(text)) return text;
	let first = true;
	return text
		.split(" ")
		.map((token) =>
			token.replace(/[\p{L}\d][\p{L}\d.'’-]*/gu, (word) => {
				const lower = word.toLocaleLowerCase("hr");
				const folded = foldWord(word.replace(/\.+$/, ""));
				let result: string;
				if (LOWER_ABBREVIATIONS.has(lower) || /^(?:[a-zčćšžđ]\.){2,}$/.test(lower)) {
					result = lower;
				} else if (ACRONYMS.has(folded)) {
					result = word.toUpperCase();
				} else if (/\p{L}\.\p{L}/u.test(word)) {
					// Abbreviations run together (`MED.BIO.LAB.DZ`, `UST.ZA`): each part in small
					// letters, an acronym in capitals, the first word's first part capitalised.
					result = word
						.split(".")
						.map((part, index) => {
							const key = foldWord(part);
							if (ACRONYMS.has(key)) return part.toUpperCase();
							return first && index === 0 ? capitalise(part) : part.toLocaleLowerCase("hr");
						})
						.join(".");
				} else if (isOrdinal(word)) {
					result = word;
				} else if (first) {
					result = proper.get(folded) ?? capitalise(word);
				} else if (!COMMON.has(folded) && proper.has(folded)) {
					result = proper.get(folded) ?? capitalise(word);
				} else if (!COMMON.has(folded)) {
					// A street is named after a person or a place (`ANTUNA MIHANOVIĆA`, `BRAĆE RADIĆA`):
					// its words are proper names unless they are common ones.
					result = capitalise(word);
				} else {
					result = lower;
				}
				first = false;
				return result;
			}),
		)
		.join(" ");
}

/** A house number as the lists write it (`8`, `13A`, `BB`) the way addresses write it (`13a`, `bb`). */
export function houseNumber(raw: string | null): string | null {
	const text = (raw ?? "").replace(/\s+/g, "").replace(/\.0$/, "").trim();
	return text ? text.toLocaleLowerCase("hr") : null;
}
