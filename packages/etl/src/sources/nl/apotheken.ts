/**
 * The Health and Youth Care Inspectorate's register of established pharmacists (IGJ, "Register
 * van gevestigde apothekers", CC0 1.0 "tenzij anders vermeld"), downloaded as CSV from its
 * document page every week: one row per pharmacist established at a pharmacy, semicolon
 * separated, with the pharmacy's Chamber of Commerce number and establishment number (`KvKnr`,
 * `Vestigingsnummer`), its official name, visiting address, postcode and town, then the
 * pharmacist's BIG registration number, initials, prefix and surname.
 *
 * Only the pharmacy is read: its establishment number, name, address, postcode and town. The
 * pharmacist's BIG number and name are personal data and are never read (their columns are not
 * even mapped), nor is the Chamber of Commerce number of the business (a sole trader's names the
 * person). A pharmacy is one page however many pharmacists the register lists there: rows of one
 * establishment number, or of one name at one address when the register gives none (hospital
 * pharmacies), are one pharmacy. Rows of a pharmacist without a pharmacy (all columns empty but
 * the pharmacist's) are skipped, and so are the pharmacies of the Caribbean Netherlands, which
 * have no Dutch postcode: the market is the European Netherlands.
 */
import { createHash } from "node:crypto";
import { normalizeNlPostcode } from "@apercura/core";
import { NL_PHARMACY } from "@apercura/core/taxonomy";
import {
	clean,
	columnsOf,
	csvRecords,
	houseNumberOf,
	nameKey,
	townName,
	withoutCompanyForm,
} from "./text";
import { emptyResult, type NlFacility, type ParseResult, quarantine, skip } from "./types";

/**
 * The columns read, by the register's headers. The pharmacist's BIG number, initials, prefix and
 * surname (`BIGregistratienr`, `Vrl`, `Tussenvg.`, `Achternaam`) are deliberately absent: they
 * are never read.
 */
const COLUMNS = {
	establishment: ["Vestigingsnummer"],
	name: ["Officiëlenaam", "Officiële naam", "Naam"],
	street: ["Bezoekadres", "Adres"],
	postcode: ["Postcode"],
	town: ["Plaats", "Woonplaats"],
} as const;

/**
 * The key of a pharmacy the register gives no establishment number: ten hexadecimal digits of a
 * hash of its postcode, street and name (`3fa9c01b2e`), so a run over the same register keeps
 * every page.
 */
export function pharmacyKey(postcode: string, street: string, name: string): string {
	return createHash("sha256")
		.update(`${postcode}|${nameKey(street)}|${nameKey(name)}`)
		.digest("hex")
		.slice(0, 10);
}

/** A name that says it is a pharmacy (`Apotheek`, `Farmacie`, `Pharmacy`, `ApoUnited`). */
const PHARMACY_WORD = /apothe|apoth|farma|pharma|\bapo\b|\bapo[A-Z]/iu;

/**
 * A name that says it is a hospital or a care group running one (`Ziekenhuis Gelderse Vallei`,
 * `Isala Klinieken`, `Erasmus MC`, `Meander Medisch Centrum`, `Treant Zorggroep`).
 */
const HOSPITAL_WORD =
	/ziekenhuis|klinie?k|medisch centrum|\b(?:U?MC|UMCG|ZGT)\b|gasthuis|diakonessenhuis|zorggroep|ziekenhuisgroep/iu;

/** `Stichting` (a foundation) as a word of a name, with the comma that may come before it. */
const FOUNDATION = /,?\s*\bStichting\b\s*/giu;

/**
 * The name a pharmacy's page prints, from the register's official name, which is the business's
 * (#357):
 * - the name it trades under, written after `h.o.d.n.` or `h/o` (`Apothekersgroep Dongen V.O.F.
 *   h/o Apotheek Racamy` → `Apotheek Racamy`), after a `|` when that part names a pharmacy (`Apo
 *   LPK B.V. | Lopikse Apotheek`), or after `locatie` when that names one (`Apotheek Steyl B.V.,
 *   locatie Apotheek de Goede`);
 * - without its company forms (`Apotheek Vaals B.V.` → `Apotheek Vaals`);
 * - without `Stichting`, and a hospital pharmacy the register names after the foundation that
 *   runs the hospital is the hospital's pharmacy: `Stichting Ziekenhuis Gelderse Vallei` →
 *   `Apotheek Ziekenhuis Gelderse Vallei`, `Erasmus MC` → `Apotheek Erasmus MC`, as the register
 *   names most of them (`Apotheek Jeroen Bosch Ziekenhuis`).
 * The page's key never comes from this name (`pharmacyKey` reads the register's).
 */
export function pharmacyName(official: string): string {
	let name = clean(official);
	const trading = /\s(?:h\.\s?o\.\s?d\.\s?n\.|h\/o)\s+(.+)$/iu.exec(name)?.[1];
	if (trading && PHARMACY_WORD.test(trading)) name = trading;
	const piped = name.split(/\s*\|\s*/);
	if (piped.length === 2 && piped[1] && PHARMACY_WORD.test(piped[1])) name = piped[1];
	else if (piped.length === 2 && piped[0]) name = piped[0];
	const location = /,?\s+locatie\s+((?:Apotheek|Apotheken)\b.+)$/iu.exec(name)?.[1];
	if (location) name = location;
	const foundation = FOUNDATION.test(name);
	FOUNDATION.lastIndex = 0;
	name = withoutCompanyForm(name.replace(FOUNDATION, " ").trim());
	if (!name) return clean(official);
	if (!PHARMACY_WORD.test(name) && (foundation || HOSPITAL_WORD.test(name))) {
		name = `Apotheek ${name}`;
	}
	return name.charAt(0).toUpperCase() + name.slice(1);
}

/** Reads the register. Throws when it is not the register (a missing column, no row). */
export function parsePharmacies(data: Buffer): ParseResult {
	const result = emptyResult("apotheken");
	const [header, ...records] = csvRecords(data, ";");
	if (!header) throw new Error("not the register of established pharmacists: empty file");
	const columns = columnsOf(header.fields, COLUMNS, "register of established pharmacists");
	const read = (fields: string[], key: keyof typeof COLUMNS) => clean(fields[columns[key]]);
	const seen = new Set<string>();
	for (const { lineNo, fields } of records) {
		result.lines++;
		const name = read(fields, "name");
		const street = read(fields, "street");
		const establishment = read(fields, "establishment");
		if (!name && !street && !establishment) {
			// A pharmacist the register lists without a pharmacy.
			result.counters.emptyLines++;
			continue;
		}
		const rawPostcode = read(fields, "postcode");
		const postcode = normalizeNlPostcode(rawPostcode);
		if (!postcode) {
			if (!rawPostcode || !/\d/.test(rawPostcode)) {
				// Bonaire, Sint Eustatius and Saba: no Dutch postcode, outside the market.
				skip(result, "caribbean netherlands");
			} else {
				quarantine(result, lineNo, "no postcode", establishment || String(lineNo));
			}
			continue;
		}
		if (!name || !street) {
			quarantine(result, lineNo, name ? "no address" : "no name", establishment || postcode);
			continue;
		}
		if (establishment && !/^\d{12}$/.test(establishment)) {
			quarantine(result, lineNo, "malformed establishment number", establishment);
			continue;
		}
		const idScheme = establishment ? "NL-KVK" : "NL-IGJ";
		const nationalId = establishment || pharmacyKey(postcode, street, name);
		const key = `${idScheme}:${nationalId}`;
		if (seen.has(key)) {
			skip(result, "same pharmacy");
			continue;
		}
		seen.add(key);
		const row: NlFacility = {
			source: "apotheken",
			lineNo,
			idScheme,
			nationalId,
			professionCode: NL_PHARMACY,
			name: pharmacyName(name),
			street,
			houseNumber: houseNumberOf(street),
			postcode,
			town: townName(read(fields, "town")),
			hospitalType: null,
		};
		result.rows.push(row);
	}
	if (result.lines === 0) throw new Error("not the register of established pharmacists: no row");
	return result;
}

/**
 * The address of the register's CSV on its document page (`apothekersregister20261126.csv`): the
 * file is renamed every week, so the page is read for it. Null when the page links to none.
 */
export function registerCsvUrl(html: string, pageUrl: string): string | null {
	const href = /href="([^"]*apothekersregister[^"]*\.csv)"/i.exec(html)?.[1];
	return href ? new URL(href.replace(/&amp;/g, "&"), pageUrl).toString() : null;
}
