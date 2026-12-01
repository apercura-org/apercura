/**
 * Names in RPWDL: what a page may print of an establishment's name when a natural person runs
 * it (docs/data-import.md, "Poland", "Personal data").
 *
 * A healthcare entity may be a natural person carrying on a business (a sole trader, form `0700`)
 * or a partnership of natural persons (civil, general, professional, limited partnerships,
 * forms `08xx`–`12xx`). A sole trader's business name must contain their first and last name,
 * and a partnership's usually names its partners, so the entity's name is a person's: it is never
 * read into a row. The establishment's own name is the page's name; when it repeats the name of
 * a person who runs it ("PRYWATNA PORADNIA STOMATOLOGICZNA ANNA PRZYKŁADOWA"), that name is taken
 * out ("PRYWATNA PORADNIA STOMATOLOGICZNA"), with the professional titles and initials left
 * dangling ("lek. stom.", "A.").
 *
 * The person's name is read from the entity's name, around its first names: a first name is a
 * word the register's natural persons use often and its companies and public bodies seldom
 * ("anna", "piotr"), and the person's surname is the word after it ("Anna Przykładowa"), else the
 * word before it ("Przykładowa Anna"), when that word is no business word either. A business
 * word is one the companies use as often as the natural persons do ("centrum", "szpital"), or
 * one built on the vocabulary of care and trade ("stomatologia", "fizjo", "med", "dent",
 * "gabinet", "usługi"), which covers most brands ("Przykładent", "Medprzykład"). An entity named
 * by a person's name alone (two or three such words) with no first name the register knows (a
 * foreign name) has every word taken out. A name the register writes otherwise (a surname alone, "Nowak i Partnerzy") is printed
 * as published, with the article 14 notice and removal on objection.
 */

/** Organisational and legal forms of natural persons and of their partnerships. */
export function isNaturalPersonForm(code: string | null | undefined): boolean {
	return /^(?:07|08|09|10|11|12)\d{2}$/.test((code ?? "").trim());
}

/**
 * Forms of public operators: independent public healthcare units (SP ZOZ), budget units,
 * research institutes, companies in which the State Treasury, a local government or a medical
 * university holds at least 51% of the capital.
 */
export function isPublicForm(code: string | null | undefined): boolean {
	return /^(?:01|02|03)\d{2}$|^1[34]1\d$/.test((code ?? "").trim());
}

const WORD = /[\p{L}]+(?:['’-][\p{L}]+)*/gu;

/** The words of a name, lowercased (`"KŁAPTOCZ GRAŻYNA"` → `kłaptocz`, `grażyna`). */
export function nameWords(name: string): string[] {
	return [...name.matchAll(WORD)].map((match) => match[0].toLocaleLowerCase("pl"));
}

/**
 * Stems of the vocabulary of care, trade and legal forms: a word that contains one of the
 * distinctive ones anywhere ("stomatologiczny", "Przykładent", "Medprzykład"), or begins with one
 * of the others ("gabinet", "usługi"), or is one of the short words that begin many surnames
 * ("dom", "nowa": never "Domański", "Nowak"), is a business word, whatever its count.
 */
const BUSINESS_INFIXES =
	/(?:med|dent|stom|fizjo|physio|rehab|terap|kinez|klinik|clinic|centr|center|logi|diagn|estet|aesth|implant|protet|derm|kardio|neuro|psych|ortod|ortop|vital|zdrow|lecz|lekar|opiek|pielęgn|szpital|hospic|spółk|aptek|farmac|laborat|uśmiech|beauty|wellness|health)/u;
const BUSINESS_PREFIXES =
	/^(?:zęb|osteo|manual|gabin|prakty|porad|przych|ambulat|pracow|ośrod|zakład|położ|orto|kosmet|okul|rentg|rtg|radio|pediatr|chirurg|usług|handl|firma|przedsięb|produk|cywiln|jawn|partner|komandyt|wspóln|nzoz|zoz|indywidual|specjal|prywat|niepubl|publiczn|rodzin|zesp|instytut|fundac|stowarz|polsk|optyk|wzrok|słuch|logop|diet|żywien|masaż|family|care|smile|studio|office|profil|szkol|dział|filia|oddzia|serwis|consult|kancel|biur|agenc|sport|kręgo|gine|dziec|nocn|dyżur|pogotow|ratown|transport|odnow|natur|homeo|akupunk|medical|centrum|podmiot|działaln|prowadz)/u;

/** Short words of care and trade that begin many surnames ("Domański", "Zieliński"): whole words only. */
const BUSINESS_WORDS = new Set([
	"dom",
	"domu",
	"oko",
	"oka",
	"uro",
	"spa",
	"fit",
	"body",
	"ruch",
	"stopa",
	"stopy",
	"lab",
	"grupa",
	"mama",
	"mamy",
	"ząb",
	"ząbek",
	"zęby",
	"kids",
	"baby",
	"vita",
	"skin",
	"sana",
	"salus",
	"piel",
	"nowy",
	"nowa",
	"nowe",
	"stary",
	"stara",
	"dobry",
	"dobra",
	"zielony",
	"zielona",
]);

/** Words that are never part of a name and never a business word: they join two names. */
const JOINERS = new Set(["i", "oraz", "&"]);

/**
 * Words that introduce a patron, whose name an establishment keeps ("Szpital im. dr. E.
 * Przykładowego", "Hospicjum pw. św. Wzorca"): the initialed name after them is not a person
 * who runs it.
 */
const PATRON_MARKS = new Set([
	"im",
	"imienia",
	"pw",
	"św",
	"bł",
	"świętego",
	"świętej",
	"błogosławionego",
	"błogosławionej",
]);

/** Marks the joint of two words hyphenated with spaces (`Nowak - Przykładowa`) while reading. */
const JOINT = "\uE001";

/** The next token that is not blank. */
const nextToken = (tokens: readonly string[], index: number) => {
	for (let next = index + 1; next < tokens.length; next++) {
		const token = (tokens[next] as string).trim();
		if (token) return token;
	}
	return null;
};

/**
 * The words the register's legal persons and natural persons use in their names (entities and
 * establishments), each with the number of names it appears in on each side: a word the legal
 * persons use as often as the natural persons do (at least a third as often, and in five names
 * or more) is a business word ("centrum", "szpital"), never a person's name; a first name is
 * rare among companies and common among sole traders.
 */
export class NameVocabulary {
	private readonly legal = new Map<string, number>();
	private readonly natural = new Map<string, number>();

	add(name: string, naturalPerson = false): void {
		const counts = naturalPerson ? this.natural : this.legal;
		for (const word of new Set(nameWords(name))) counts.set(word, (counts.get(word) ?? 0) + 1);
	}

	isBusinessWord(word: string): boolean {
		if (isBusinessStem(word)) return true;
		const legal = this.legal.get(word) ?? 0;
		return legal >= 5 && legal * 3 >= (this.natural.get(word) ?? 0);
	}

	/**
	 * A first name: in ten natural persons' names or more, and six times rarer among the others.
	 * Never an adjective (`protetyczna`, `rodzinny`), however often the sole traders write it.
	 */
	isFirstName(word: string): boolean {
		const natural = this.natural.get(word) ?? 0;
		return (
			word.length >= 3 &&
			natural >= 10 &&
			(this.legal.get(word) ?? 0) * 6 <= natural &&
			!ADJECTIVE_ENDING.test(word) &&
			!this.isBusinessWord(word)
		);
	}
}

/** Endings of adjectives (`protetyczna`, `rodzinny`), which no first name has. */
const ADJECTIVE_ENDING = /(?:[iy]czn[aeyi]|nny)$/u;

/** A word of the vocabulary of care, trade and legal forms, whatever the register's counts. */
function isBusinessStem(word: string): boolean {
	return BUSINESS_WORDS.has(word) || BUSINESS_INFIXES.test(word) || BUSINESS_PREFIXES.test(word);
}

/**
 * Initials that are no person's: the abbreviations of a trade (`F.H.U.`, `P.H.U.`) and of a
 * healthcare unit (`N.Z.O.Z.`); `p.w.` introduces a patron; `s.c.`, `sp.j.` are a partnership's
 * form, whose partners a company's name does not name by them.
 */
const TRADE_ABBREVIATIONS = new Set([
	"fh",
	"fhu",
	"fphu",
	"ph",
	"phu",
	"phup",
	"pphu",
	"puh",
	"ppuh",
	"nzoz",
	"zoz",
	"spzoz",
	"sa",
]);
const PARTNERSHIP_ABBREVIATIONS = new Set(["sc", "sj", "sp"]);

/** A partnership's legal form in its name (`spółka jawna`, `s.c.`, `sp. p.`). */
const PARTNERSHIP_FORM =
	/spółka\s+(?:jawna|partnerska|cywilna)|(?<!\p{L})s\.\s?c\.|(?<!\p{L})sp\.\s?[jp]\./iu;

/**
 * The words of the names of the persons an entity's name holds (`"Przychodnia „Przykład” Anna
 * Nowak"` → `anna`, `nowak`; `"S.C. Anna Nowak, Jan Kowalski"` → the four; `"Nowak Anna"` → the
 * two): each first name with the surname after it, else before it, within the runs of words of
 * letters that are no business words (quoted parts, a brand, apart; `i` and `oraz` join two names
 * in a run). A name of two or three such words and nothing else, without a known first name, is
 * a person's whole name. Empty when the name holds none.
 */
export function personNameWords(
	entityName: string,
	vocabulary: NameVocabulary,
	options: { initialedOnly?: boolean } = {},
): string[] {
	// A name the register wraps in quotes whole is no brand: its quotes are dropped.
	const unwrapped = entityName.trim().replace(/^[„"“«]([^„"“”«»]*)[”"»]$/u, "$1");
	// A quoted part is a brand ("„Przykład”", "\"Przykład\""): never a name.
	// A surname hyphenated with spaces ("Nowak - Przykładowa") is one word; the joint is marked
	// (`JOINT`) so that a business word joined to a name ("Stomatologiczna - Anna") parts again.
	const text = unwrapped
		.replace(/[„"“”«»][^„"“”«»]*[„"“”«»]/g, " , ")
		.replace(/(\p{L}{2,}) ?- ?(?=\p{L}{2,})/gu, (match: string, left: string) =>
			match === `${left}-` ? match : `${left}${JOINT}`,
		);
	const tokens = text.split(/(\s+|[,;:()/]+|\.)/u).flatMap((token) => {
		if (!token.includes(JOINT)) return [token];
		const parts = token.split(JOINT);
		// Only the vocabulary of care parts them: a double surname stays one.
		const business = parts.some((part) => isBusinessStem(part.toLocaleLowerCase("pl")));
		return business ? parts.flatMap((part) => [part, " "]) : [parts.join("-")];
	});
	const runs: string[][] = [];
	let run: string[] = [];
	let separate = 0;
	// Runs that only a joiner parts (`Nowak i Kowalski`, `Nowak & Kowalski`), by their indexes.
	const joined: [number, number][] = [];
	let joinerPending = false;
	// A word after an initial and its dot ("M. Nowak", "M.Nowak", "J.B. Nowak") is a surname,
	// unless the initial follows a patron's mark ("im. dr. E. Przykładowego"): the patron stays.
	const initialed = new Set<string>();
	let initial = false;
	let patron = false;
	let previousWord: string | null = null;
	const close = () => {
		if (run.length > 0) runs.push(run);
		run = [];
	};
	const interrupt = () => {
		joinerPending = false;
		close();
	};
	for (let index = 0; index < tokens.length; index++) {
		const token = (tokens[index] as string).trim();
		if (!token) continue;
		if (token === ".") continue;
		if (token === "&") {
			close();
			joinerPending = runs.length > 0;
			continue;
		}
		if (!/^[\p{L}]+(?:['’-][\p{L}]+)*$/u.test(token)) {
			if (/[\p{L}\p{N}]/u.test(token)) separate++;
			initial = false;
			previousWord = null;
			if (/[,;]/.test(token)) patron = false;
			interrupt();
			continue;
		}
		// A capital alone that is no one-letter Polish word (`a`, `i`, `o`, `u`, `w`, `z`) is an
		// initial without its dot (`J i M Przykładowi`).
		if (/^\p{Lu}$/u.test(token) && nextToken(tokens, index) !== "." && !/^[AIOUWZ]$/u.test(token)) {
			initial = true;
			interrupt();
			continue;
		}
		// Initials are single letters each followed by its dot (`M.`, `J.B.`, written together);
		// a capital alone is a word (`W`, `I`). Three letters or more spell an abbreviation
		// (`F.H.U.`), `p.w.` a patron's mark, `s.c.` a partnership's form.
		if (/^\p{L}$/u.test(token) && nextToken(tokens, index) === ".") {
			let letters = "";
			let end = index;
			for (let at = index; at < tokens.length; ) {
				const letter = tokens[at] as string;
				if (!/^\p{L}$/u.test(letter) || tokens[at + 1] !== ".") break;
				letters += letter.toLocaleLowerCase("pl");
				end = at;
				// The next letter follows the dot at once (`J.B.`), never after a space (`S.C. J.`).
				at += 2;
				while (at < tokens.length && tokens[at] === "") at++;
			}
			index = end;
			interrupt();
			if (letters === "pw") {
				patron = true;
				separate++;
			} else if (
				TRADE_ABBREVIATIONS.has(letters) ||
				(options.initialedOnly && PARTNERSHIP_ABBREVIATIONS.has(letters)) ||
				!/^\p{Lu}$/u.test(token)
			) {
				separate++;
			} else {
				initial = true;
			}
			continue;
		}
		const word = token.toLocaleLowerCase("pl");
		const afterInitial = initial;
		initial = false;
		const before = previousWord;
		previousWord = word;
		if (PATRON_MARKS.has(word)) {
			patron = true;
			separate++;
			interrupt();
			continue;
		}
		if (afterInitial && word.length >= 2 && !vocabulary.isBusinessWord(word)) {
			if (patron) {
				patron = false;
				interrupt();
				continue;
			}
			initialed.add(word);
			// A first name before the initial ("Anna M. Przykładowa") is the same person's.
			if (before && vocabulary.isFirstName(before)) initialed.add(before);
			if (options.initialedOnly) {
				interrupt();
				continue;
			}
			// The name is a run of its own, which an `i` may join to the next one ("S.C. Anna i
			// Jan Przykładowie").
			close();
			if (joinerPending) joined.push([runs.length - 1, runs.length]);
			joinerPending = false;
			runs.push([word]);
			continue;
		}
		if (options.initialedOnly) {
			interrupt();
			continue;
		}
		if (JOINERS.has(word)) {
			close();
			joinerPending = runs.length > 0;
			continue;
		}
		if (word.length < 2 || vocabulary.isBusinessWord(word)) {
			separate++;
			interrupt();
			continue;
		}
		if (run.length === 0 && joinerPending) joined.push([runs.length - 1, runs.length]);
		joinerPending = false;
		run.push(word);
	}
	close();
	const words = new Set<string>(initialed);
	// A partnership named after its partners' surnames alone ("Nowak i Kowalski Spółka Jawna",
	// "Nowak & Kowalski s.c."): both words are surnames.
	if (PARTNERSHIP_FORM.test(unwrapped)) {
		for (const [left, right] of joined) {
			const before = runs[left] ?? [];
			const after = runs[right] ?? [];
			if (before.length <= 2 && after.length <= 2) {
				words.add(before.at(-1) as string);
				words.add(after[0] as string);
			}
		}
	}
	for (const words_ of runs) {
		for (let index = 0; index < words_.length; index++) {
			const word = words_[index] as string;
			if (!vocabulary.isFirstName(word)) continue;
			words.add(word);
			// Further first names ("Anna Maria Przykładowa"), then the surname after them.
			let next = index + 1;
			while (next < words_.length && vocabulary.isFirstName(words_[next] as string)) {
				words.add(words_[next] as string);
				next++;
			}
			const after = words_[next];
			const before = words_[index - 1];
			if (after !== undefined) words.add(after);
			else if (before !== undefined && !vocabulary.isFirstName(before)) words.add(before);
			index = next;
		}
	}
	// A family's surname written twice names each of them ("Anna Przykład i Thair Przykład": the
	// whole of each short run that holds it), and a short run an `i` joins to a person's name is
	// another person's ("Anna i Jan Przykładowie", "Anna, Jan i Piotr Przykładowie").
	const runsOf = new Map<string, number>();
	for (const run_ of runs)
		for (const word of new Set(run_)) runsOf.set(word, (runsOf.get(word) ?? 0) + 1);
	const isFamily = (run_: readonly string[]) =>
		run_.some((word) => words.has(word) && (runsOf.get(word) ?? 0) >= 2);
	const isName = (run_: readonly string[]) => run_.some((word) => words.has(word));
	let grown = true;
	while (grown) {
		grown = false;
		const add = (run_: readonly string[]) => {
			for (const word of run_) {
				if (!words.has(word)) {
					words.add(word);
					grown = true;
				}
			}
		};
		for (const run_ of runs) if (run_.length <= 2 && isFamily(run_)) add(run_);
		for (const [left, right] of joined) {
			const before = runs[left] ?? [];
			const after = runs[right] ?? [];
			if (isName(before) && after.length <= 2) add(after);
			if (isName(after) && before.length <= 2) add(before);
		}
	}
	// No first name the register knows, but nothing but a name ("Simon Example"): every word of it.
	const only = runs[0];
	if (words.size === 0 && separate === 0 && runs.length === 1 && only && only.length >= 2) {
		if (only.length <= 3) for (const word of only) words.add(word);
	}
	return [...words];
}

/**
 * Professional titles and degrees printed before a name (`lek. stom.`, `dr n. med.`, `mgr`), and
 * initials (`A.`), when they stand right before a word taken out (`MARKER`).
 */
const TITLE_BEFORE =
	/(?<![\p{L}\p{N}-])(?:dr\.?\s*(?:hab\.?\s*)?(?:(?:n\.\s*)?(?:med|o\s*zdr|farm)\.?\s*)?|lek\.\s*(?:med\.|dent\.|stom\.)?|lek\s|mgr\.?|prof\.?|inż\.|piel\.|poł\.|fizjoter\.|\p{Lu}\.)\s*(?=\uE000)/giu;

/** Where a word was taken out, while the name is tidied. */
const MARKER = "\uE000";

/** Two or more words taken out with only joiners and commas between them. */
const GAPS = /\uE000(?:(?:\s*[,&]\s*|\s+(?:i|oraz)\s+|\s+)\uE000)+/giu;

/** An initial right after a word taken out (`Nowak J.`). */
const INITIAL_AFTER = /(?<=\uE000)\s*\p{Lu}\.(?=[\s,;]|$)/gu;

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * The plural a couple or a family is named by (`Anna i Jan Kowalscy`, `Nowakowie`): an
 * adjectival surname's (`-ski`, `-cki`, `-dzki` and their feminine forms: `-scy`, `-ccy`,
 * `-dzcy`; `-ny`, `-na`: `-ni`), and a noun surname's (`-owie`).
 */
export function pluralsOf(surname: string): string[] {
	const word = surname.toLocaleLowerCase("pl");
	if (word.length < 3 || word.includes("-")) return [];
	const adjectival = /^(.+?)(dzk|sk|ck)[ia]$/u.exec(word);
	if (adjectival) {
		const [, stem, suffix] = adjectival as unknown as [string, string, string];
		return [`${stem}${{ dzk: "dzcy", sk: "scy", ck: "ccy" }[suffix]}`];
	}
	if (/^.+n[ya]$/u.test(word)) return [`${word.slice(0, -1)}i`];
	if (/[aeiouyąęó]$/u.test(word)) return [];
	return [`${word}owie`];
}

/**
 * The inside of each pair of quotes without the spaces it starts with, nor the spaces, joiners,
 * dashes and commas it ends with: what a name taken out of a brand leaves (`" Centrum - Anna"` →
 * `"Centrum"`, `„Przykład & Nowak”` → `„Przykład”`). A straight quote opens or closes by its rank
 * (`"`), `„` and `«` open, `”`, `“` and `»` close.
 */
function tidyQuotes(text: string): string {
	let out = "";
	let inside = false;
	let opened = false;
	for (const char of text) {
		const closing = char === "”" || char === "“" || char === "»" || (char === '"' && inside);
		const opening = char === "„" || char === "«" || (char === '"' && !inside);
		if (opened && /\s/u.test(char)) continue;
		opened = false;
		if (closing) out = out.replace(/(?:\s+(?:i|oraz|&)|\s*[-–,])*\s*$/iu, "");
		if (char === '"') inside = !inside;
		if (opening) opened = true;
		out += char;
	}
	return out;
}

/**
 * An establishment's name without the words of a person's name and the titles and initials
 * left with them, with the punctuation it leaves tidied (`"STOMATOLOGIA „PRZYKŁAD” lek. stom.
 * ANNA NOWAK"` → `"STOMATOLOGIA „PRZYKŁAD”"`). Unchanged when none of the words is in it.
 */
export function withoutPersonName(name: string, words: readonly string[]): string {
	const original = name.replace(/\s+/g, " ").trim();
	let text = original;
	let found = false;
	// A double surname the register hyphenates (`Grabek-Baj`) is spelled from its two words.
	const pairs = words.flatMap((first) =>
		words.filter((second) => second !== first).map((second) => `${first}-${second}`),
	);
	const spellings = new Set([...pairs, ...words.flatMap((word) => [word, ...pluralsOf(word)])]);
	for (const word of [...spellings].sort((a, b) => b.length - a.length)) {
		// A word ends at a space, a punctuation mark or a hyphen before a space (`Nowak- Med`).
		const spelled = escapeRegExp(word).replace(/-/g, "\\s*-\\s*");
		const pattern = new RegExp(
			`(?<![\\p{L}\\p{N}'’]|\\p{L}-)${spelled}(?![\\p{L}\\p{N}'’]|-\\p{L})`,
			"giu",
		);
		if (pattern.test(text)) {
			found = true;
			text = text.replace(pattern, "\uE000");
		}
	}
	if (!found) return original;
	let previous = "";
	while (previous !== text) {
		previous = text;
		text = text
			.replace(TITLE_BEFORE, "")
			.replace(INITIAL_AFTER, "")
			// Two names taken out with what joined them (`Anna Nowak i Jan Kowalski`) are one gap.
			.replace(GAPS, MARKER);
	}
	// Joiners, dashes and spaces left inside quotes (`„Przykład &”`, `" Centrum - "`).
	text = tidyQuotes(text.replace(/\uE000-?/g, " ").replace(/\s*,[\s,]*/g, ", "))
		.replace(/\(\s*\)|„\s*”|"\s*"|''\s*''/g, " ")
		.replace(/\s+/g, " ")
		.replace(/\s*[-–](?:\s*[-–])+/g, " -")
		// A dash and a comma left side by side (`Przychodnia -, - Spółka`) are one dash.
		.replace(/(?:\s*[,–-]\s*){2,}/g, (gap) => (/[–-]/.test(gap) ? " - " : ", "))
		.replace(/\s+\.(?=\s|$)/g, "");
	// What a name taken out leaves at the end: joiners and initials (`NZOZ A. &`), until none.
	previous = "";
	while (previous !== text) {
		previous = text;
		text = text
			.replace(/(?:\s+(?:i|oraz|&|-|–))+\s*$/iu, "")
			.replace(/(?<=\s)\p{Lu}\.\s*$/u, "")
			.replace(/[\s,;:–-]+$/g, "");
	}
	return text
		.replace(/^[\s,;:.–-]+/g, "")
		.replace(/^(?:(?:i|oraz|&)\s+)+/iu, "")
		.replace(/^[\s,;:.–-]+|[\s,;:–-]+$/g, "")
		.trim();
}

/** True when a name still says something: a word of two letters or more. */
export function hasWords(name: string): boolean {
	return nameWords(name).some((word) => word.length >= 2);
}
