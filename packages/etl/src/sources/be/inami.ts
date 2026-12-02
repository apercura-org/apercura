/**
 * INAMI/RIZIV's list of the maisons médicales paid by the forfait ("Lijst van de medische huizen /
 * Liste des maisons médicales"), the workbook linked from INAMI's page "Soins dans les maisons
 * médicales" ("Vous trouverez ici les adresses de toutes les maisons médicales (paiement
 * forfaitaire)"). INAMI's disclaimer: "Sauf mention contraire, les informations que vous trouvez
 * sur le site web de l'INAMI sont libres de droit. Les informations peuvent être utilisées
 * gratuitement mais moyennant mention de la source." (https://www.inami.fgov.be/fr/disclaimer).
 *
 * One worksheet, a header row in both languages (`Nr - N°`, `Nr - N°`, `Naam - Nom`, `Adres -
 * Adresse`, `Postnummer - Code postal`, `Gemeente - Commune`), then one row per centre: its INAMI
 * number (eight digits, an institution's), the three digits that say which care the forfait
 * covers (general practice, physiotherapy, nursing: `111`, `101`…), its name, street, postcode and
 * town; notes in both languages follow, in the second column only. No phone, no point and no
 * person's name or number: none is read. The workbook's document properties (who saved it) are
 * never read either.
 *
 * Read: every centre whose forfait covers general practice (its first digit `1`), the community
 * health centres of the three regions (wijkgezondheidscentra, maisons médicales). A row whose
 * forfait covers nursing only (`001`) is no general practice and is left out; so is a centre whose
 * name names a doctor by title (`Cabinet Médical Dr …`): Belgian pages never name a practitioner
 * who has not signed up (ADR 0002). Names and streets the list writes in capitals are printed in
 * mixed case.
 */
import { normalizeBePostcode } from "@apercura/core";
import { BE_COMMUNITY_HEALTH_CENTRE } from "@apercura/core/taxonomy";
import { xlsxRows } from "../../lib/xlsx";
import { type BeFacility, clean, emptyResult, type ParseResult, quarantine, skip } from "./types";
import { walloonStreet } from "./wallonia";

/** The workbook INAMI links from its page on the maisons médicales (about 30 kB, 286 centres). */
export const DEFAULT_BE_INAMI_URL =
	"https://www.inami.fgov.be/SiteCollectionDocuments/lijst_liste_medische_huizen_maison_medicale.xlsx";

/** Lower case, without accents or punctuation, words one space apart. */
export function plainText(value: string): string {
	return clean(value)
		.normalize("NFKD")
		.replace(/\p{M}/gu, "")
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, " ")
		.trim();
}

/** A name naming a doctor by title: `Dr Massoz`, `DR RIZZO`, `Dokter …`, `Docteur …`. */
const DOCTOR = /(?:^|[\s.(])(?:dr|dre|docteur|dokter|doctor|prof)\.?(?=\s|$)/i;

/** True when a centre's name names a doctor by title. */
export function namesADoctor(name: string): boolean {
	return DOCTOR.test(clean(name));
}

/** Words the sector writes as abbreviations, kept in capitals. */
const ACRONYMS = new Set(["WGC", "VZW", "ASBL", "MM", "MD", "SOS", "CSSI", "CPAS", "OCMW", "GVHV"]);

/** Words of a French name a list in capitals writes without their accents. */
const ACCENTED: Readonly<Record<string, string>> = {
	medical: "médical",
	medicale: "médicale",
	medicales: "médicales",
	medicaux: "médicaux",
	medecine: "médecine",
	sante: "santé",
	generale: "générale",
	integre: "intégré",
	integree: "intégrée",
	esperance: "espérance",
	foret: "forêt",
	chenee: "chênée",
	repere: "repère",
	etangs: "étangs",
	phenix: "phénix",
	galilee: "galilée",
	jubile: "jubilé",
	poudriere: "poudrière",
	clementine: "clémentine",
	celeste: "céleste",
	eglise: "église",
	chaussee: "chaussée",
	general: "général",
	pere: "père",
	riviere: "rivière",
};

/** Little words of a French name, in lower case inside it. */
const FRENCH_SMALL = new Set([
	"de",
	"du",
	"des",
	"et",
	"à",
	"au",
	"aux",
	"sur",
	"en",
	"pour",
	"bte",
]);

/**
 * French articles: in lower case after a preposition (`Maison Médicale de la Thyle`), else the
 * first word of a name (`Maison Médicale Le Colibri`).
 */
const FRENCH_ARTICLES = new Set(["la", "le", "les"]);

/** Little words of a Dutch or German name, in lower case inside it (`De` stays a name's). */
const DUTCH_SMALL = new Set([
	"en",
	"van",
	"der",
	"den",
	"op",
	"aan",
	"ter",
	"ten",
	"voor",
	"bus",
	"für",
	"und",
]);

/** Words that tell a name or a street is French. */
const FRENCH_CUES =
	/\b(?:maison|centre|cabinet|sante|espace|collectif|medecine|medicale?|repere|passerelle|rue|avenue|chaussee|place|boulevard|chemin|route|quai|square|clos|allee|impasse|cite|residence)\b/;

/**
 * One word in mixed case: its first letter in capitals, and each part of a hyphenated word but a
 * little word (`HEIST-OP-DEN-BERG` → `Heist-op-den-Berg`).
 */
function capitalise(word: string, small: ReadonlySet<string>): string {
	return word
		.split("-")
		.map((part, index) =>
			index > 0 && small.has(part)
				? part
				: part.replace(
						/(^|[(/])(\p{L})/u,
						(_, before: string, letter: string) => `${before}${letter.toUpperCase()}`,
					),
		)
		.join("-");
}

/** True when every word of a text without digits is in capitals (`AVENUE ALBERT 1er 131`). */
function inCapitals(text: string): boolean {
	const words = text.split(" ").filter((word) => !/\d/.test(word) && /\p{L}/u.test(word));
	return words.length > 0 && words.every((word) => word === word.toUpperCase());
}

/**
 * A name or street the list writes in capitals as a page prints it (`MAISON MEDICALE DU MIDI` →
 * `Maison Médicale du Midi`, `WIJKGEZONDHEIDSCENTRUM 'T VLOT` → `Wijkgezondheidscentrum 't Vlot`,
 * `KORTE KLARENSTRAAT 9A` → `Korte Klarenstraat 9A`); one already in mixed case is kept, its first
 * letter in capitals (`rue du Midi 165` → `Rue du Midi 165`).
 */
export function displayCase(value: string): string {
	const text = clean(value);
	if (!text) return text;
	if (!inCapitals(text)) return text.charAt(0).toUpperCase() + text.slice(1);
	const french = FRENCH_CUES.test(plainText(text));
	const small = french ? FRENCH_SMALL : DUTCH_SMALL;
	const words = text.split(" ");
	return words
		.map((word, index) => {
			if (ACRONYMS.has(word) || /\d/.test(word) || /^(?:\p{Lu}\.)+\p{Lu}?\.?$/u.test(word)) {
				return word;
			}
			const lower = word.toLowerCase();
			// `'T` is Dutch's `het`: `'t Vlot`, `'t Rondpunt`.
			if (lower === "'t" || lower === "’t") return lower;
			if (index > 0 && small.has(lower)) return lower;
			const previous = (words[index - 1] ?? "").toLowerCase();
			if (french && index > 0 && FRENCH_ARTICLES.has(lower) && FRENCH_SMALL.has(previous)) {
				return lower;
			}
			// `D'ANGLEUR`, `L'ALIZE`: the article in lower case inside a name, the word after it capitalised.
			const elided = /^([dl])['’](.+)$/.exec(lower);
			if (elided?.[1] && elided[2] && french) {
				const rest = capitalise(ACCENTED[elided[2]] ?? elided[2], small);
				return `${index > 0 ? elided[1] : elided[1].toUpperCase()}'${rest}`;
			}
			// `SAMBR'SANTE` → `Sambr'Santé`.
			return lower
				.split("'")
				.map((part) => capitalise(french ? (ACCENTED[part] ?? part) : part, small))
				.join("'");
		})
		.join(" ");
}

/** The street and number as Belgian addresses write them (`Rue de l'Eglise, 55` → `Rue de l'Eglise 55`). */
export function inamiStreet(value: unknown): string {
	return displayCase(walloonStreet(value).replace(/\s+\/\s+/g, " / "));
}

/** The columns of the workbook, found by their header (French or Dutch half). */
type Columns = {
	number: number;
	forfait: number;
	name: number;
	street: number;
	postcode: number;
	town: number;
};

function columnsOf(header: readonly string[]): Columns | null {
	const find = (pattern: RegExp, from = 0) =>
		header.findIndex((cell, index) => index >= from && pattern.test(plainText(cell)));
	const number = find(/^(?:nr|n)\b/);
	const forfait = number < 0 ? -1 : find(/^(?:nr|n)\b/, number + 1);
	const columns = {
		number,
		forfait,
		name: find(/\b(?:naam|nom)\b/),
		street: find(/\b(?:adres|adresse)\b/),
		postcode: find(/\b(?:postnummer|code postal)\b/),
		town: find(/\b(?:gemeente|commune)\b/),
	};
	return Object.values(columns).every((index) => index >= 0) ? columns : null;
}

/**
 * Reads the workbook. Throws when it is not the list (no worksheet, no header with the number,
 * name, address, postcode and town columns, or no centre).
 */
export async function parseInami(data: Buffer): Promise<ParseResult> {
	const result = emptyResult("inami");
	let columns: Columns | null = null;
	const seen = new Set<string>();
	for await (const { rowNo, cells } of xlsxRows(data)) {
		if (!columns) {
			columns = columnsOf(cells);
			if (!columns && rowNo > 5) break;
			continue;
		}
		const cell = (index: number) => clean(cells[index]);
		const rawNumber = cell(columns.number);
		const rawName = cell(columns.name);
		const rawStreet = cell(columns.street);
		// The notes under the list: text in one column, no number, no address.
		if (!rawNumber && !rawStreet && !cell(columns.postcode)) continue;
		result.lines++;
		const number = /^\d{8}$/.exec(rawNumber.replace(/[\s.-]/g, ""))?.[0];
		if (!number) {
			quarantine(result, rowNo, "no INAMI number", rawNumber || String(rowNo));
			continue;
		}
		const forfait = cell(columns.forfait);
		if (!/^1\d\d$/.test(forfait)) {
			skip(
				result,
				/^0\d\d$/.test(forfait) ? "no general practice in the forfait" : "forfait not read",
			);
			continue;
		}
		if (seen.has(number)) {
			skip(result, "same centre");
			continue;
		}
		const name = displayCase(rawName);
		const street = inamiStreet(rawStreet);
		const postcode = normalizeBePostcode(cell(columns.postcode));
		if (!name || !street || !postcode) {
			quarantine(result, rowNo, name ? "no address" : "no name", number);
			continue;
		}
		if (namesADoctor(name)) {
			skip(result, "named after a doctor");
			continue;
		}
		seen.add(number);
		const row: BeFacility = {
			source: "inami",
			lineNo: rowNo,
			idScheme: "BE-RIZIV",
			nationalId: number,
			professionCode: BE_COMMUNITY_HEALTH_CENTRE,
			name,
			street,
			postcode,
			municipalityCode: null,
			town: cell(columns.town) || null,
			longitude: null,
			latitude: null,
			phone: null,
		};
		result.rows.push(row);
		result.counters.kinds[row.professionCode] =
			(result.counters.kinds[row.professionCode] ?? 0) + 1;
	}
	if (!columns) throw new Error("not INAMI's list of maisons médicales: no header");
	if (result.lines === 0) throw new Error("not INAMI's list of maisons médicales: no centre");
	return result;
}
