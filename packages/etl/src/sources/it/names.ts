/**
 * The names of the Ministry of Health's lists as a page prints them. The lists give a
 * pharmacy's company name (`ragione sociale`, "FARMACIA SAN CARLO S.N.C. DEI DOTT.RI ROSSI MARIO
 * E BIANCHI ANNA"), a parapharmacy's shop name and a hospital's name, often in capitals, padded,
 * with the accents written as apostrophes ("UNIVERSITA'"). A page shows the place's own name:
 * the company form and what follows it, and a pharmacist's title and the name after it, are left
 * out, so the owners named in a company name are not printed. A pharmacy whose name does not say
 * it is one ("SAN CARLO") reads "Farmacia San Carlo", as Italians call it.
 */

/** Words of a name written in lower case unless they begin it (prepositions and conjunctions). */
const PARTICLES: ReadonlySet<string> = new Set([
	"a",
	"ad",
	"ai",
	"al",
	"alla",
	"alle",
	"allo",
	"agli",
	"con",
	"d",
	"da",
	"dai",
	"dal",
	"dalla",
	"dalle",
	"dallo",
	"de",
	"degli",
	"dei",
	"del",
	"dell",
	"della",
	"delle",
	"dello",
	"di",
	"e",
	"ed",
	"in",
	"nel",
	"nella",
	"per",
	"sul",
	"sulla",
	"tra",
	"fra",
]);

/** Abbreviations kept in capitals (`IRCCS`, `ASST`, Roman numerals). */
const ACRONYMS: ReadonlySet<string> = new Set([
	"aied",
	"anffas",
	"anmic",
	"ao",
	"aou",
	"aoup",
	"apsp",
	"cdc",
	"cdi",
	"lac",
	"npi",
	"raa",
	"raf",
	"rsa",
	"rsao",
	"serd",
	"sert",
	"uonpi",
	"asl",
	"asp",
	"asst",
	"ats",
	"aress",
	"ausl",
	"cnr",
	"cto",
	"ics",
	"idi",
	"ieo",
	"inrca",
	"irccs",
	"ismett",
	"po",
	"pta",
	"spdc",
	"uls",
	"ulss",
	"usl",
	"ii",
	"iii",
	"iv",
	"vi",
	"vii",
	"viii",
	"ix",
	"xi",
	"xii",
	"xiii",
	"xxiii",
]);

const GRAVE: Readonly<Record<string, string>> = {
	a: "à",
	e: "è",
	i: "ì",
	o: "ò",
	u: "ù",
	A: "À",
	E: "È",
	I: "Ì",
	O: "Ò",
	U: "Ù",
};

/**
 * Accents written as an apostrophe or a backquote after a vowel ("UNIVERSITA'", "GESU`",
 * "COLLOVA'") become the accented letter; an elision ("SANT'ANNA", "D'ANNUNZIO") follows a
 * consonant and stays. A backquote glued to the next word is a separator too.
 */
function restoreAccents(value: string): string {
	return (
		value
			// A quoted name ("PO AVEZZANO 'S. FILIPPO E NICOLA'") keeps its quotes, as quotation marks.
			.replace(
				/(^|\s)['`]\s*([^'`]+?)\s*['`](?=\s|$)/gu,
				(_match, space: string, quoted: string) => `${space}“${quoted}”`,
			)
			.replace(/"\s*([^"]+?)\s*"/g, "“$1”")
			// A closing quotation mark glued to the next word ("“TUMORI”MILANO").
			.replace(/”(?=\p{L})/gu, "” ")
			// An elision written with a backquote ("SANT`ANNA", "D`ARAGONA").
			.replace(/(?<=[^\sAEIOUaeiou])`(?=\p{L})/gu, "'")
			.replace(
				/([AEIOUaeiou])[`´](?=\p{L})/gu,
				(_match, vowel: string) => `${GRAVE[vowel] ?? vowel} `,
			)
			// "CA'" alone is the elided "casa" of the north ("CA' GRANDA", "CA' FONCELLO"): it
			// keeps its apostrophe.
			.replace(
				/([AEIOUaeiou])['`´’](?!\p{L})/gu,
				(_match, vowel: string, offset: number, whole: string) =>
					/^(?:^|[\s"“(-])[Cc]$/u.test(whole.slice(Math.max(0, offset - 2), offset)) &&
					/[Aa]/.test(vowel)
						? `${vowel}'`
						: (GRAVE[vowel] ?? vowel),
			)
			// A word in capitals ending with a lower-case accented vowel ("LIBERTà", repaired
			// text) is a word in capitals.
			.replace(/(?<=\p{Lu})[àèéìòù](?!\p{L})/gu, (vowel) => vowel.toUpperCase())
	);
}

/**
 * A preposition with its article, or a conjunction, written with a capital inside a name
 * ("Delle", "Al", "In", "Ed"), which Italian writes in lower case there.
 */
const CAPITALISED_PARTICLE =
	/^(?:Del|Dello|Della|Dei|Degli|Delle|Al|Allo|Alla|Ai|Agli|Alle|Nel|Nello|Nella|Nei|Negli|Nelle|Sul|Sullo|Sulla|Sui|Sugli|Sulle|In|E|Ed)$/u;

/** A word in title case; letters after an apostrophe or a dot are words of their own. */
function casedWord(word: string, first: boolean): string {
	const lower = word.toLowerCase();
	const bare = lower.replace(/[^\p{L}\d]/gu, "");
	if (bare && ACRONYMS.has(bare)) return word.toUpperCase();
	// A code with digits (`AST3`, `ULSS9`) and a word without vowels (`CRT`, `PS`) are
	// abbreviations, kept in capitals.
	if (/^\p{L}{2,5}\d+$/u.test(bare)) return word.toUpperCase();
	if (bare.length > 1 && !/[aeiouàèéìòù\d]/.test(bare)) return word.toUpperCase();
	if (!first && PARTICLES.has(bare) && !/\.$/.test(word)) return lower;
	// Elided particles keep their apostrophe in lower case: "dell'Annunziata", "d'Ascoli".
	const elided = /^(dell|dall|nell|sull|all|d)['’](\p{L}.*)$/u.exec(lower);
	if (elided && !first) return `${elided[1]}'${capitalizeRuns(elided[2] ?? "")}`;
	return capitalizeRuns(lower);
}

/** Capitalizes each run of letters (`sant'andrea` → `Sant'Andrea`, `g.tatarella` → `G.Tatarella`). */
function capitalizeRuns(lower: string): string {
	return lower.replace(/\p{L}+/gu, (run) => run.charAt(0).toUpperCase() + run.slice(1));
}

/**
 * A name in title case, Italian style ("OSPEDALE DI CHIAVENNA" → "Ospedale di Chiavenna",
 * "SANT'ANDREA" → "Sant'Andrea", "UNIVERSITA' GIORDA" → "Università Giorda"). A name that
 * already mixes cases is kept as written, accents restored; one written all in lower case is
 * cased too.
 */
export function titleCaseIt(raw: string): string {
	const value = restoreAccents(raw.replace(/\s+/g, " ").trim());
	if (!value) return "";
	const hasUpper = /\p{Lu}/u.test(value);
	const hasLower = /\p{Ll}/u.test(value);
	if (hasUpper && hasLower) {
		// Mixed case: the words written in capitals are cased ("Parafarmacia IL SORRISO"), and a
		// preposition with its article or a conjunction a name capitalises with its other words
		// is in lower case, as in a name written in capitals ("Farmacia Delle Pelagie" → "Farmacia
		// delle Pelagie", #356). "Di", "De", "Da" and "Dal…" stay: they begin surnames ("Di
		// Stefano", "Via C. A. Dalla Chiesa").
		const mixed = value
			.split(" ")
			.map((word, index) =>
				index > 0 && CAPITALISED_PARTICLE.test(word)
					? word.toLowerCase()
					: /\p{Ll}/u.test(word) || !/[AEIOUÀÈÉÌÒÙ]/u.test(word)
						? word
						: casedWord(word, index === 0),
			)
			.join(" ");
		return mixed.charAt(0).toUpperCase() + mixed.slice(1);
	}
	return value
		.split(" ")
		.map((word, index) => casedWord(word, index === 0))
		.join(" ");
}

/** Company forms (`S.N.C.`, `SRL`, `& C.`, `SOC. COOP.`): the name ends before them. */
const COMPANY_FORM =
	/(?:^|\s|(?<=\p{L}))(?:&\s*C\b\.?|S\.?\s?N\.?\s?C\b\.?|S\.?\s?A\.?\s?S\b\.?|S\.?\s?R\.?\s?L\.?\s?S?\b\.?|S\.?\s?P\.?\s?A\b\.?|SAPA\b|SOC\.?\s*COOP\b\.?|SOCIETA['`’]?\s+COOPERATIVA\b|S\.?C\.?A\.?R\.?L\b\.?|S\.C\.R\.L\b\.?|SCRL\b|O\.?H\.?G\b\.?|K\.?G\b\.?|G\.?M\.?B\.?H\b\.?)/iu;

/** A company form written with dots and glued to the name before it ("PEDROCCHIS.R.L"). */
const GLUED_FORM = /(?<=\p{L})(?:S\.N\.C|S\.A\.S|S\.R\.L|S\.P\.A)\.?(?=\s|$|\.)/iu;

/** A pharmacist's or doctor's title: what follows it is a person's name. */
const TITLE =
	/^(?:dott(?:\.|ori|ore|oressa|oresse|or)?|dr|dr\.|dr\.ssa|drssa|dott\.ssa|dottssa|dott\.ri|dr\.i|dott\.i|dott\.sse|dr\.sse|prof\.?(?:ssa)?)(?=\.|$|\p{L})/iu;

/** Words joining a place's name and its owner's ("DI", "DELLA DR.SSA"). */
const CONNECTORS: ReadonlySet<string> = new Set([
	"di",
	"del",
	"della",
	"dello",
	"dei",
	"delle",
	"degli",
	"des",
	"der",
]);

export type CleanName = {
	/** The name a page prints. */
	name: string;
	/** True when an owner's title or a company form (and what followed it) was left out. */
	stripped: boolean;
};

/**
 * A place's name without its owners: the text before a company form, and before a title
 * ("DR.", "DOTT.SSA") with the connector and surname just before it ("DI GALLO DOTT. MARIO").
 * A name that would be left empty keeps its words without the titles. Without `owners` (a
 * hospital's name), only the company form goes: a hospital named after a person keeps the name
 * ("Casa di Cura Prof. Petrucciani"), and so does a "di" ("Casa di Cura Villa dei Gerani").
 */
export function placeNameIt(raw: string, owners = true): CleanName {
	let value = raw.replace(/\s+/g, " ").trim();
	let stripped = false;
	const glued = GLUED_FORM.exec(value);
	if (glued) {
		value = `${value.slice(0, glued.index)} ${value.slice(glued.index)}`;
	}
	const form = COMPANY_FORM.exec(value);
	if (form && form.index > 0) {
		value = value.slice(0, form.index).trim();
		stripped = true;
		// "BOSIO DI GPHARMA1", "PERISSINOTTI DI GIOVANNI PERSINOTTI": a shop's owner after its
		// last "di", one word with digits or two to four words (a person's names, a company).
		const owner = owners ? /^(.*\S)\s+di\s+(\S+(?:\s+\S+){0,3})$/i.exec(value) : null;
		if (owner?.[1] && owner[2]) {
			const count = owner[2].split(" ").length;
			if (count >= 2 || /\d/.test(owner[2])) value = owner[1];
		}
	}
	const words = value.split(" ");
	const title = owners ? words.findIndex((word) => TITLE.test(word)) : -1;
	if (title >= 0) {
		let cut = title;
		for (let back = title - 1; back >= Math.max(1, title - 3); back--) {
			if (CONNECTORS.has((words[back] ?? "").toLowerCase())) {
				cut = back;
				break;
			}
		}
		const kept = words
			.slice(0, cut)
			.join(" ")
			.replace(/[\s,.;:–-]+$/, "");
		stripped = true;
		value =
			kept ||
			words
				.filter((word) => !TITLE.test(word))
				.join(" ")
				.trim();
	}
	return { name: value.replace(/[\s,;:–-]+$/, "").trim(), stripped };
}

/** "FARMACIA", "FARMACIE", "FARMA…", "APOTHEKE": the name already says it is a pharmacy. */
const PHARMACY_WORD = /farma|pharm|apothek/i;
/** "PARAFARMACIA", "PARA FARMACIA": the name already says it is a parapharmacy. */
const PARAPHARMACY_WORD = /para\s?-?farmac|parapharm/i;

/**
 * The name a pharmacy's page prints: its own name, in title case, after "Farmacia" when the
 * name does not say it ("SAN CARLO S.N.C." → "Farmacia San Carlo").
 */
export function pharmacyNameIt(raw: string): CleanName {
	const clean = placeNameIt(raw);
	const name = titleCaseIt(clean.name);
	if (!name) return { name: "Farmacia", stripped: clean.stripped };
	return {
		name: PHARMACY_WORD.test(name) ? name : `Farmacia ${lowerFirstParticle(name)}`,
		stripped: clean.stripped,
	};
}

/** The name a parapharmacy's page prints, after "Parafarmacia" when the name does not say it. */
export function parapharmacyNameIt(raw: string): CleanName {
	const clean = placeNameIt(raw);
	const name = titleCaseIt(clean.name);
	if (!name) return { name: "Parafarmacia", stripped: clean.stripped };
	return {
		name: PARAPHARMACY_WORD.test(name) ? name : `Parafarmacia ${lowerFirstParticle(name)}`,
		stripped: clean.stripped,
	};
}

/**
 * The width of a hospital's name in the ministry's files: the HSP.11 model holds it in 40
 * characters, and every dataset that names a hospital (beds per facility or per site, the
 * local health units' hospitals, the hospital trusts) cuts it there. A name that fills the
 * field may have lost its end ("FONDAZ.IRCCS CA' GRANDA - OSPEDALE MAGGI").
 */
export const IT_HOSPITAL_NAME_WIDTH = 40;

/**
 * Words a cut hospital name most often ends in, completed from their first letters when no
 * other name of the file or municipality does it ("OSPEDALE MAGGI" → "Ospedale Maggiore").
 */
const HOSPITAL_WORDS: readonly string[] = [
	"AZIENDA",
	"CASA",
	"CENTRO",
	"CLINICA",
	"CLINICO",
	"CURA",
	"FONDAZIONE",
	"HOSPITAL",
	"INSTITUTE",
	"INTEGRATO",
	"ISTITUTO",
	"MAGGIORE",
	"NUOVO",
	"OSPEDALE",
	"OSPEDALIERA",
	"OSPEDALIERO",
	"POLICLINICO",
	"POLISPECIALISTICA",
	"POLISPECIALISTICO",
	"PRESIDIO",
	"PRIVATA",
	"PRIVATO",
	"REGIONALE",
	"RIABILITAZIONE",
	"RIABILITATIVO",
	"RIUNITI",
	"SANITARIA",
	"SCIENTIFICO",
	"TERMALE",
	"UNIVERSITARIA",
	"UNIVERSITARIO",
];

/**
 * Abbreviations of the hospitals' names, written out: "FONDAZ.IRCCS" → "FONDAZIONE IRCCS",
 * "IST.NAZ." → "ISTITUTO NAZIONALE", "AZ. OSPEDALIERO" → "AZIENDA OSPEDALIERO". "OSP." is a
 * hospital ("OSP. S.RAFFAELE"), or the adjective after a trust ("AZIENDA OSP." →
 * "OSPEDALIERA") or a presidio ("PRESIDIO OSP." → "OSPEDALIERO"). A saint's "S." stays: it may
 * be San, Santo or Santa.
 */
const HOSPITAL_ABBREVIATIONS: readonly [RegExp, string][] = [
	[/\bFONDAZ\.\s*/giu, "FONDAZIONE "],
	[/\bFOND\.\s*/giu, "FONDAZIONE "],
	[/\bF\.\s*(?=DON\b)/giu, "FONDAZIONE "],
	[/\bIST\.\s*/giu, "ISTITUTO "],
	[/\bISTIT\.\s*/giu, "ISTITUTO "],
	[/\bNAZ\.LE\b/giu, "NAZIONALE"],
	[/\bNAZ\.\s*/giu, "NAZIONALE "],
	[/\bNEUROL\.\s*/giu, "NEUROLOGICO "],
	[/\bORT\.\s*/giu, "ORTOPEDICO "],
	[/\bC\.TRO\b\s*/giu, "CENTRO "],
	[/\bOO\.\s?RR\.\s*/giu, "OSPEDALI RIUNITI "],
	[/\bARCANG\.\s*/giu, "ARCANGELO "],
	[/\bA\.\s?O\.\s?U\.\s*/giu, "AZIENDA OSPEDALIERO-UNIVERSITARIA "],
	// "A.O.R.N." (di rilievo nazionale) and "A.O.R" stay as they are.
	[/(^|\s)A\.\s?O\.(?!\s?\p{L}(?:\.|\b))\s*/giu, "$1AZIENDA OSPEDALIERA "],
	[/(^|\s)P\.\s?O\.\s*/giu, "$1PRESIDIO OSPEDALIERO "],
	[/(^|\s)P\.\s+(?=OSPEDALIERO\b)/giu, "$1PRESIDIO "],
	[/\bAZ\.\s*/giu, "AZIENDA "],
	[/\b(AZIENDA\s+)OSP(?:ED|EDAL)?\.\s*/giu, "$1OSPEDALIERA "],
	[/\b(PRESIDIO\s+)OSP(?:ED|EDAL)?\.\s*/giu, "$1OSPEDALIERO "],
	[/\b(STABILIMENTO\s+)OSP(?:ED|EDAL)?\.\s*/giu, "$1OSPEDALIERO "],
	[/\b(PRESIDI\s+)OSP(?:ED|EDAL)?\.\s*/giu, "$1OSPEDALIERI "],
	[/\b(OSPEDALIERA\s+)UNIV\.\s*/giu, "$1UNIVERSITARIA "],
	[/\bOSP(?:ED)?\.\s*(?=RIUNITI\b)/giu, "OSPEDALI "],
	[/\bOSP\.LE\b\s*/giu, "OSPEDALE "],
	[/\bOSPED\.\s*/giu, "OSPEDALE "],
	[/\bOSP\.\s*/giu, "OSPEDALE "],
	[/\bCIV\.\s*/giu, "CIVILE "],
	[/(^|\s)C\.\s+(?=DI\s+CURA\b)/giu, "$1CASA "],
	[/\bCEN\.\s*/giu, "CENTRO "],
	[/\bCLIN\.\s*/giu, "CLINICO "],
	[/\bPRIV\.\s*/giu, "PRIVATA "],
	[/\bPOLISPEC\.\s*/giu, "POLISPECIALISTICA "],
	[/\bSCIENT\.\s*/giu, "SCIENTIFICI "],
	[/\bRIAB\.\s*/giu, "RIABILITAZIONE "],
];

/** A hospital's name with its abbreviations written out (`HOSPITAL_ABBREVIATIONS`). */
export function expandHospitalName(raw: string): string {
	let value = raw;
	for (const [pattern, replacement] of HOSPITAL_ABBREVIATIONS) {
		value = value.replace(pattern, replacement);
	}
	return value.replace(/\s+/g, " ").replace(/\(\s+/g, "(").replace(/\s+\)/g, ")").trim();
}

/** The upper-case words of a text, as a vocabulary counts them. */
export function hospitalNameWords(value: string): string[] {
	return value.toUpperCase().match(/\p{L}+/gu) ?? [];
}

/** What a cut name can be completed from. */
export type HospitalNameContext = {
	/** The municipality of the hospital, as the file writes it ("MILANO"). */
	city: string;
	/**
	 * The words of the file's names that were not cut, with how many times each is read: a cut
	 * word is completed by the most frequent word it begins.
	 */
	vocabulary: ReadonlyMap<string, number>;
};

/** Particles a cut name cannot end with ("… DI", "… DEGLI", "… D'"). */
const TRAILING_PARTICLE =
	/\s+(?:DI|DA|DEL|DELLA|DELLO|DEI|DEGLI|DELLE|E|ED|A|AL|ALLA|IN|C\/O|D|DELL|NELL|SULL|ALL)['`’]?$/iu;

/**
 * The end of a cut name that begins the hospital's municipality, as a position in `value`: the
 * longest run of its last words ("SAN VITO AL TAGLIAM" in San Vito al Tagliamento, "BESTA-M"'s
 * "M" in Milano), else -1.
 */
function municipalityTail(value: string, city: string): number {
	const upper = value.toUpperCase();
	for (let start = 0; start < upper.length; start++) {
		if (start > 0 && !/[\s\-–(/'’`"]/u.test(upper.charAt(start - 1))) continue;
		const tail = upper.slice(start);
		// After a capitalised particle in a mixed-case name ("Gennaro Di Ro"), a surname begins.
		if (/(?:^|\s)(?:Di|De|Del|Da|La|Lo)\s+$/u.test(value.slice(0, start))) continue;
		if (tail && /^\p{L}/u.test(tail) && city.length > tail.length && city.startsWith(tail)) {
			return start;
		}
	}
	return -1;
}

/** "PRIVA" after "OSPEDALE" is "PRIVATO", after "CASA DI CURA" "PRIVATA": the word before agrees. */
function agreeing(candidates: readonly string[], head: string): string | null {
	if (candidates.length === 1) return candidates[0] ?? null;
	const ending = /([AEIO])[^\p{L}]*$/u.exec(head.toUpperCase().replace(/\s+$/, ""))?.[1];
	if (!ending) return null;
	const wanted = ending === "A" ? "A" : "O";
	const matching = candidates.filter((candidate) => candidate.endsWith(wanted));
	return matching.length === 1 ? (matching[0] ?? null) : null;
}

/**
 * A name cut at the end of its field, its last word completed or left out:
 * - by the hospital's municipality when the name's last words begin it ("ISTITUTO ORTOPEDICO
 *   GAETANO PINI - MILAN" in Milano → "… - MILANO");
 * - by an earlier word of the name it begins ("MICHELE FERRERO E PIETRO FERRER" → "… FERRERO");
 * - by the word of `HOSPITAL_WORDS` it begins, agreeing with the word before ("OSPEDALE MAGGI" →
 *   "OSPEDALE MAGGIORE", "OSPEDALE PRIVA" → "OSPEDALE PRIVATO");
 * - by the most frequent word of the file it begins, read at least twice ("S.LUIG" → "S.LUIGI").
 *
 * A cut word of three letters or more that none of them completes is kept as it is: it is often
 * whole ("VILLA LAURA", "SAN GERARDO DEI TINTORI"). One of one or two letters ("DEGLI A",
 * "CASTEL S. P") goes, with the separators and particles before it, so a page prints less of
 * the name, never a lone letter. An unclosed bracket or quotation mark goes too.
 */
export function completeCutName(raw: string, context: HospitalNameContext): string {
	let value = raw.replace(/\s+$/, "");
	const city = context.city.replace(/\s+/g, " ").trim().toUpperCase();
	const fragment = /(\p{L}+)$/u.exec(value)?.[1] ?? "";
	if (fragment) {
		const head = value.slice(0, value.length - fragment.length);
		const word = fragment.toUpperCase();
		const tail = city ? municipalityTail(value, city) : -1;
		const own = hospitalNameWords(head).filter(
			(candidate) => candidate.length > word.length && candidate.startsWith(word),
		);
		const known = HOSPITAL_WORDS.filter(
			(candidate) => candidate.length > word.length && candidate.startsWith(word),
		);
		let frequent: [string, number] | null = null;
		if (word.length >= 4) {
			for (const [candidate, count] of context.vocabulary) {
				if (candidate.length <= word.length || !candidate.startsWith(word) || count < 2) continue;
				if (!frequent || count > frequent[1]) frequent = [candidate, count];
			}
		}
		const isWord =
			word.length >= 3 &&
			((context.vocabulary.get(word) ?? 0) > 0 || HOSPITAL_WORDS.includes(word));
		const agreed = word.length >= 3 ? agreeing(known, head) : null;
		if (tail >= 0) value = `${value.slice(0, tail)}${city}`;
		else if (isWord) value = `${head}${fragment}`;
		else if (agreed) value = `${head}${agreed}`;
		else if (word.length >= 3 && own.length > 0 && own[0]) value = `${head}${own[0]}`;
		else if (frequent) value = `${head}${frequent[0]}`;
		// A letter of a dotted abbreviation ("S.P.A") is not a cut word.
		else if (word.length <= 2 && !/\.$/.test(head)) value = head;
	}
	// The separators, lone initials and particles left at the end ("CASTEL S.", "DI", "D'").
	for (;;) {
		const trimmed = value
			.replace(/[\s\-–,;:/(]+$/u, "")
			.replace(/(?<=\s)\p{L}\.$/u, "")
			.replace(TRAILING_PARTICLE, "");
		if (trimmed === value) break;
		value = trimmed;
	}
	const open = value.lastIndexOf("(");
	if (open >= 0 && value.indexOf(")", open) < 0) value = value.slice(0, open).trimEnd();
	// An opening quotation mark never closed ("OSPEDALE PRIVATO "SAN PIER DAMIANO HOSPI").
	if ((value.split('"').length - 1) % 2 === 1) {
		const last = value.lastIndexOf('"');
		value = `${value.slice(0, last)}${value.slice(last + 1)}`;
	}
	const opening = value.search(/(?:^|\s)'(?=\s*\p{L})(?!.*\p{L}'(?:\s|$))/u);
	if (opening >= 0) {
		value = `${value.slice(0, opening)} ${value.slice(opening).replace(/^\s*'\s*/u, "")}`;
	}
	return value
		.replace(/[\s\-–,;:/(]+$/u, "")
		.replace(/\s+/g, " ")
		.trim();
}

/**
 * The name a hospital's page prints ("CASA DI CURA VILLA BIANCA S.R.L." → "Casa di Cura Villa
 * Bianca"), its abbreviations written out ("FOND.IRCCS IST.NAZ.NEUROLOGICO C.BESTA-M" →
 * "Fondazione IRCCS Istituto Nazionale Neurologico C.Besta-Milano"). With a `context`, the name
 * filled its field and was cut: its last word is completed or left out (`completeCutName`).
 */
export function hospitalNameIt(raw: string, context?: HospitalNameContext): CleanName {
	const whole = context ? completeCutName(raw, context) : raw;
	const clean = placeNameIt(expandHospitalName(whole), false);
	return { name: titleCaseIt(clean.name), stripped: clean.stripped };
}

/** "Del Monumento" after "Farmacia" reads "Farmacia del Monumento". */
function lowerFirstParticle(name: string): string {
	const [first, ...rest] = name.split(" ");
	if (rest.length > 0 && first && PARTICLES.has(first.toLowerCase())) {
		return [first.toLowerCase(), ...rest].join(" ");
	}
	return name;
}

/** A street as published ("VIA BRIGATA CAGLIARI 39 ", "Via Buggianese, 108"), cased like a name. */
export function streetIt(raw: string): string | null {
	const value = raw.replace(/\s+/g, " ").trim();
	if (!value || value === "-") return null;
	return titleCaseIt(value);
}

/**
 * Abbreviations of the regional lists' names (Piemonte's and Trento's structures), written out:
 * "CONS.FAM.PED." → "CONSULTORIO FAMILIARE PEDIATRICO", "AMB." → "AMBULATORIO", "DIP. PREV." →
 * "DIPARTIMENTO PREVENZIONE", "C.D.R." → "CASA DI RIPOSO"; "SER.D.", "C.S.M.", "R.S.A." and
 * "R.A.F." lose their dots.
 */
const REGIONAL_ABBREVIATIONS: readonly [RegExp, string][] = [
	[/\bCONS\.\s*FAM\.\s*/giu, "CONSULTORIO FAMILIARE "],
	[/\bCONS\.\s*/giu, "CONSULTORIO "],
	[/\bFAM\.\s*/giu, "FAMILIARE "],
	[/\bPED\.\s*/giu, "PEDIATRICO "],
	[/\bPOLIAMBULAT\.\s*/giu, "POLIAMBULATORIO "],
	[/\bAMB\.\s*/giu, "AMBULATORIO "],
	[/\bDIP\.\s*/giu, "DIPARTIMENTO "],
	[/\bPREV\.\s*/giu, "PREVENZIONE "],
	[/(^|\s)M\.\s?I\.\s*/giu, "$1MATERNO INFANTILE "],
	[/\bSER\.\s?D\b\.?/giu, "SERD"],
	[/\bSER\.\s?T\b\.?/giu, "SERT"],
	[/(^|\s)C\.\s?S\.\s?M\b\.?/giu, "$1CSM"],
	[/(^|\s)N\.\s?P\.\s?I\b\.?/giu, "$1NPI"],
	[/(^|\s)R\.\s?S\.\s?A\b\.?/giu, "$1RSA"],
	[/(^|\s)R\.\s?A\.\s?F\b\.?/giu, "$1RAF"],
	[/(^|\s)C\.\s?D\.\s?R\b\.?/giu, "$1CASA DI RIPOSO"],
	[/\bRES\.\s*/giu, "RESIDENZA "],
	[/\bRIAB\.\s*/giu, "RIABILITAZIONE "],
	[/\bAPP\.TO\b\s*/giu, "APPARTAMENTO "],
	[/\bC\.SO\s+/giu, "CORSO "],
];

/** A regional list's name with its abbreviations and the hospitals' written out. */
export function expandRegionalName(raw: string): string {
	let value = raw.replace(/\s+/g, " ").trim();
	for (const [pattern, replacement] of REGIONAL_ABBREVIATIONS) {
		value = value.replace(pattern, replacement);
	}
	return expandHospitalName(value);
}

/**
 * A regional list's name of a structure as a page prints it ("CONS.FAM.PED. - CASTELLETTO T." →
 * "Consultorio Familiare Pediatrico - Castelletto T."): the abbreviations written out, the
 * hospitals' too, cased. With `owners` (a private facility: Calabria's labs and practices), a
 * title and the person after it are left out as from a pharmacy's name ("Laboratorio Analisi
 * Cliniche Dr. Rossi Mario s.r.l." → "Laboratorio Analisi Cliniche"); a public structure or a
 * home named after a person ("Casa di Riposo Mons. Craveri") keeps the name.
 */
export function regionalNameIt(raw: string, owners: boolean): CleanName {
	const clean = placeNameIt(expandRegionalName(raw), owners);
	return {
		name: titleCaseIt(clean.name.replace(/[\s,;:–-]+$/, "")),
		stripped: clean.stripped,
	};
}
