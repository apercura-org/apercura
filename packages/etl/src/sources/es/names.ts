/**
 * Names and addresses of the Spanish register as printed on the pages.
 *
 * REGCESS writes every name and street in capitals, mostly without accents (`CLINICA DENTAL
 * SONRISA`, `CENTRO DE SALUD DE ALBATERA`): `titleCaseEs` gives them the case Spanish writes
 * names in (`Clinica Dental Sonrisa`, `Centro de Salud de Albatera`), with the particles in
 * lowercase (`de`, `del`, `la`, `y`, Catalan `i`, `d'`, `l'`), company forms, initials and
 * Roman numerals in capitals (`S.L.`, `SLU`, `C.S.`, `II`) and the titles cased (`Dr.`,
 * `Dra.`). No accent is added: what the register does not write is not guessed. A name already
 * in mixed case is kept as published.
 *
 * A street is the register's type of way (`CALLE`, `AVDA`, `CTRA`…), name and number, written
 * `Calle Alcala, 10`, `Avenida de America, s/n`.
 */

/** Words printed in lowercase inside a name, except at its start. */
const LOWERCASE = new Set([
	"de",
	"del",
	"la",
	"las",
	"los",
	"el",
	"y",
	"e",
	"en",
	"a",
	"al",
	"i",
	"o",
	"u",
	"con",
	"por",
	"para",
	"sin",
	"sobre",
	"da",
	"das",
	"do",
	"dos",
	"les",
	"els",
	"per",
]);

/**
 * Articles that begin a proper name after the words naming a kind of centre, and are written with
 * a capital there (`Hospital Universitario La Paz`, `Clínica La Luz`, `CAP Les Corts`, #356).
 * Elsewhere they stay in lowercase: after a preposition (`Farmacia de la Plaza`), inside a
 * person's or a place's name (`Isabel la Católica`, `Fuente la Higuera`).
 */
const ARTICLES = new Set(["el", "la", "los", "las", "els", "les"]);

/** The words naming a kind of centre, unaccented, after which an article begins a name. */
const KIND_WORDS = new Set([
	"hospital",
	"hospitalario",
	"universitario",
	"comarcal",
	"general",
	"clinica",
	"policlinica",
	"policlinico",
	"centro",
	"centre",
	"salud",
	"salut",
	"cap",
	"c.s.",
	"sanatorio",
	"residencia",
	"farmacia",
	"consultorio",
	"ambulatorio",
	"optica",
	"laboratorio",
	"medico",
	"dental",
	"instituto",
	"complejo",
	"unidad",
]);

/** Words kept in capitals: company forms, acronyms of the health services, Roman numerals. */
const UPPERCASE = new Set([
	"SL",
	"SLU",
	"SLL",
	"SLP",
	"SA",
	"SAU",
	"SC",
	"SCP",
	"CB",
	"SCOOP",
	"UTE",
	"AIE",
	"ONG",
	"ONCE",
	"SAS",
	"SERMAS",
	"SESCAM",
	"SACYL",
	"SERGAS",
	"OSAKIDETZA",
	"ICS",
	"IB",
	"CAP",
	"CUAP",
	"CAR",
	"CAD",
	"CEP",
	"CS",
	"CSM",
	"CL",
	"PAC",
	"SUAP",
	"SUE",
	"UVI",
	"UCI",
	"UBS",
	"ORL",
	"ATS",
	"DUE",
	"FIV",
	"TAC",
	"RM",
	"RX",
	"II",
	"III",
	"IV",
	"VI",
	"VII",
	"VIII",
	"IX",
	"XI",
	"XII",
	"XIII",
	"XIV",
	"XV",
	"XX",
	"XXI",
]);

/** Abbreviated titles and their written forms. */
const TITLES: Readonly<Record<string, string>> = {
	"DR.": "Dr.",
	"DRA.": "Dra.",
	DR: "Dr.",
	DRA: "Dra.",
	"DRES.": "Dres.",
	"DRAS.": "Dras.",
	"STA.": "Sta.",
	"STO.": "Sto.",
	SAN: "San",
	"NTRA.": "Ntra.",
	"SRA.": "Sra.",
	"SR.": "Sr.",
};

/** Mojibake of the register's export (`NÃ?Âº`, `NÂº`) for the ordinal sign. */
const MOJIBAKE = /Ã\??Â[º°]|Â[º°]/g;

const capitalise = (word: string) =>
	word.length === 0 ? word : word.charAt(0).toLocaleUpperCase("es") + word.slice(1);

/** One word of a name in capitals, cased; `previous` is the word before it, as cased. */
function caseWord(word: string, first: boolean, previous = ""): string {
	if (word === "") return word;
	const upper = word.toLocaleUpperCase("es");
	const title = TITLES[upper];
	if (title) return title;
	const bare = upper.replace(/[.,;:()"«»]/g, "");
	// Initials and dotted abbreviations (`S.L.`, `C.S.`, `U.B.`): kept.
	if (/^(?:[A-ZÑÇ]\.){1,4}[A-ZÑÇ]?\.?$/.test(upper) && bare.length <= 4) return upper;
	if (UPPERCASE.has(bare)) return upper;
	// Elisions: `D'ALBA` → `d'Alba`, `L'HOSPITALET` → `l'Hospitalet` (`L'` first: `L'Hospitalet`).
	const elision = /^([DLdl])['’](.+)$/.exec(word);
	if (elision) {
		const article = (elision[1] ?? "").toLocaleLowerCase("es");
		const rest = caseWord(elision[2] ?? "", false);
		return `${first ? article.toLocaleUpperCase("es") : article}'${capitalise(rest)}`;
	}
	const lower = word.toLocaleLowerCase("es");
	if (
		!first &&
		ARTICLES.has(lower) &&
		KIND_WORDS.has(
			previous
				.normalize("NFD")
				.replace(/\p{Mark}/gu, "")
				.toLocaleLowerCase("es"),
		)
	) {
		return capitalise(lower);
	}
	if (!first && LOWERCASE.has(lower)) return lower;
	// Hyphenated (`ALICANTE-VALENCIA`) and slashed (`PAMPLONA/IRUÑA`) words: each part cased.
	if (/[-/]/.test(word)) {
		return word
			.split(/([-/])/)
			.map((part, index) => (part === "-" || part === "/" ? part : caseWord(part, index === 0)))
			.join("");
	}
	// A word with digits (`2ª`, `12B`, `C.NAL.`) keeps its letters lower after the first.
	return capitalise(lower);
}

/**
 * A name of the register in the case Spanish writes it. Mixed-case input is returned as
 * published (whitespace collapsed).
 */
export function titleCaseEs(value: string): string {
	const text = value.replace(MOJIBAKE, "º").replace(/\s+/g, " ").trim();
	if (!text) return text;
	if (text !== text.toLocaleUpperCase("es")) return text;
	const cased: string[] = [];
	for (const [index, word] of text.split(" ").entries()) {
		cased.push(caseWord(word, index === 0, cased[index - 1] ?? ""));
	}
	return cased.join(" ");
}

/** A text folded for comparing: no case, no accents. */
const foldEs = (value: string) =>
	value
		.normalize("NFD")
		.replace(/\p{Mark}/gu, "")
		.toLocaleLowerCase("es");

/**
 * A name with its municipality's name written as the register writes the municipality, accents
 * and articles included, where the name writes it otherwise (`Centro de Salud de Cangas de Onis`
 * in Cangas de Onís → `Centro de Salud de Cangas de Onís`, `Consultorio de Fuente La Higuera` in
 * Fuente la Higuera → `… Fuente la Higuera`, #356): the register's names often drop the accents
 * its municipalities keep. Only whole words, and only a municipality of four letters or more
 * whose name has an accent or several words; any other name is returned as it is.
 */
export function withTownSpelling(name: string, city: string): string {
	const town = esTownName(city);
	const plain = foldEs(town) === town.toLocaleLowerCase("es") && !town.includes(" ");
	if (town.length < 4 || plain) return name;
	const folded = foldEs(name);
	const wanted = foldEs(town);
	let at = folded.indexOf(wanted);
	let result = name;
	while (at >= 0) {
		const before = at === 0 ? "" : (folded[at - 1] ?? "");
		const after = folded[at + wanted.length] ?? "";
		if (!/[\p{L}\d]/u.test(before) && !/[\p{L}\d]/u.test(after)) {
			// NFD folding keeps the length of a name in its composed form (one letter per letter).
			result = `${result.slice(0, at)}${town}${result.slice(at + wanted.length)}`;
		}
		at = folded.indexOf(wanted, at + wanted.length);
	}
	return result;
}

/** The register's types of way (`Código Tipo Vía`) and how they are written. */
export const ES_WAY_TYPES: Readonly<Record<string, string>> = {
	CALLE: "Calle",
	CL: "Calle",
	C: "Calle",
	AVDA: "Avenida",
	AV: "Avenida",
	PLAZA: "Plaza",
	PZA: "Plaza",
	PASEO: "Paseo",
	CTRA: "Carretera",
	POLIG: "Polígono",
	RONDA: "Ronda",
	LUGAR: "Lugar",
	CMNO: "Camino",
	RBLA: "Rambla",
	BARRO: "Barrio",
	PSAJE: "Pasaje",
	TRVA: "Travesía",
	VIA: "Vía",
	GV: "Gran Vía",
	URB: "Urbanización",
	ALAM: "Alameda",
	PQUE: "Parque",
	GTA: "Glorieta",
	TRVAL: "Transversal",
	PRAJE: "Paraje",
	SECT: "Sector",
	CUSTA: "Cuesta",
	BARDA: "Barriada",
	PRAZA: "Praza",
	GRUPO: "Grupo",
	PTDA: "Partida",
	PBDO: "Poblado",
	BULEV: "Bulevar",
	RBRA: "Ribera",
	BLQUE: "Bloque",
	ARRAL: "Arrabal",
	ALDEA: "Aldea",
	CLLON: "Callejón",
	PROL: "Prolongación",
	PLCET: "Placeta",
	CRRIL: "Carril",
	BJADA: "Bajada",
	CRA: "Carrera",
	JDIN: "Jardín",
	CSRIO: "Caserío",
	CLLJA: "Calleja",
	FINCA: "Finca",
	VREDA: "Vereda",
	PLZLA: "Plazuela",
	TRRNT: "Torrente",
	TRAS: "Trasera",
	CZADA: "Calzada",
	ACCES: "Acceso",
	ESTDA: "Estrada",
	PNTE: "Puente",
	SENDA: "Senda",
	ANDAD: "Andador",
	MUELL: "Muelle",
	BRANC: "Barranco",
	RCDA: "Rinconada",
	SBIDA: "Subida",
	PZTA: "Plazoleta",
};

/**
 * The address line of a centre: the type of way, its name and the number (`Calle Alcala, 10`,
 * `Plaza Mayor, s/n`). An unknown type of way is left out rather than guessed; a name that
 * already starts with its type (`CALLE MAYOR`) is not doubled.
 */
export function esStreet(wayType: string, name: string, number: string): string | null {
	const parts = esStreetParts(wayType, name, number);
	if (!parts) return null;
	return parts.number ? `${parts.line}, ${parts.number}` : parts.line;
}

/** The address line of a centre in two parts: the way (`Calle Alcala`) and its number (`10`). */
function esStreetParts(
	wayType: string,
	name: string,
	number: string,
): { line: string; number: string | null } | null {
	const street = titleCaseEs(name);
	if (!street) return null;
	const type = ES_WAY_TYPES[wayType.trim().toUpperCase()] ?? null;
	const startsWithType = type
		? street.toLocaleLowerCase("es").startsWith(`${type.toLocaleLowerCase("es")} `)
		: false;
	// After its type, a name's leading particle is lowercase (`Avenida de la Prueba`), not an
	// article that begins it (`Calle La Cárcel`).
	const [head = "", ...rest] = street.split(" ");
	const leading = head.toLocaleLowerCase("es");
	const inner =
		LOWERCASE.has(leading) && !ARTICLES.has(leading)
			? [head.toLocaleLowerCase("es"), ...rest].join(" ")
			: street;
	const line = type && !startsWithType ? `${type} ${inner}` : street;
	const cleaned = number
		.replace(MOJIBAKE, "º")
		.replace(/\s+/g, " ")
		.replace(/^[\s,-]+|[\s,-]+$/g, "")
		// A second field left at zero, joined to the number (`23 0`, `S/N 0`).
		.replace(/\s+0+$/, "")
		.trim();
	// Zero is no number.
	if (!cleaned || /^0+$/.test(cleaned)) return { line, number: null };
	// Without a number (`S/N`, `SN`, `S/Nº`), and what the register writes after it (`S/N BAJO`).
	const noNumber = /^(?:S\s?\/\s?N|SN(?![\p{L}\d]))[º°.]?[\s,.-]*(.*)$/iu.exec(cleaned);
	if (noNumber) {
		const rest = (noNumber[1] ?? "").trim();
		return { line, number: rest ? `s/n, ${titleCaseEs(rest)}` : "s/n" };
	}
	return { line, number: titleCaseEs(cleaned) };
}

/**
 * A municipality as a name reads it: the register writes the article last (`Rozas de Madrid,
 * Las`, `Escorial, El`, `Hospitalet de Llobregat, L'`), a name puts it first (`Las Rozas de
 * Madrid`, `L'Hospitalet de Llobregat`).
 */
export function esTownName(city: string): string {
	const value = city.replace(/\s+/g, " ").trim();
	const match = /^(.+),\s*(El|La|Los|Las|L'|Els|Les|Es|Sa|Ses|O|A|Os|As)$/iu.exec(value);
	if (!match?.[1] || !match[2]) return value;
	const article = capitalise(match[2].toLocaleLowerCase("es"));
	return article.endsWith("'") ? `${article}${match[1]}` : `${article} ${match[1]}`;
}

/**
 * The name of a pharmacy the register names by a number only. The Comunidad de Madrid's rows
 * give its own pharmacy number (`1000`) as the centre's name and no other: the page is named
 * after where the pharmacy is (`Farmacia Avenida de Oporto 15, Madrid`), as no owner's name is
 * published that the register does not give as the name. Null when the register's name is a
 * real one (it has a letter), or when no street is given.
 */
export function esNumberedPharmacyName(
	rawName: string,
	wayType: string,
	wayName: string,
	number: string,
	city: string,
): string | null {
	if (/\p{L}/u.test(rawName)) return null;
	const parts = esStreetParts(wayType, wayName, number);
	if (!parts) return null;
	const street = parts.number ? `${parts.line} ${parts.number}` : parts.line;
	const town = esTownName(city);
	return town ? `Farmacia ${street}, ${town}` : `Farmacia ${street}`;
}
