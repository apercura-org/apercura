/**
 * Catalonia's register of social entities, services and establishments (Registre d'entitats,
 * serveis i establiments socials, RESES; Generalitat de Catalunya, Departament de Drets Socials i
 * Inclusió), "serveis socials bàsics i especialitzats", published weekly on
 * analisi.transparenciacatalunya.cat (`ivft-vegh`, #374). The dataset names no licence of its own
 * ("See Terms of Use", a link to the Generalitat's licences page): recorded as not stated, under
 * review (docs/data-import.md, "Spain").
 *
 * One row is one registered service, with its number (`Registre`, `S04784`), name, typology,
 * address, municipality, postcode, phone and whether a public body or a private one runs it. Only
 * the care homes for older people are read: the assisted residences ("Servei de residència
 * assistida per a gent gran") and the residential homes ("Servei de llar residència per a gent
 * gran"), which REGCESS, a register of health centres, does not hold. Every other service is left
 * out, among them homes for people at risk of exclusion, with HIV or in a crisis, whose addresses
 * must never be published. The holder's name (`Titular`), tax number (`NIF`), capacity,
 * registration date and district are never read, so they cannot be stored.
 */
import { normalizeEsPostcode, toE164Es } from "@apercura/core";
import { ES_PROVINCE_COMMUNITIES } from "@apercura/core/country";
import { ES_CARE_HOME } from "@apercura/core/taxonomy";
import { readQuotedRecords } from "../../lib/text";
import { esHouseNumber } from "./cartociudad";
import {
	ES_SOURCES,
	emptyResult,
	MAX_PHONE_ROWS,
	type ParseResult,
	quarantine,
	skip,
} from "./types";

/** The columns read, by header. */
export const RESES_COLUMNS = [
	"Registre",
	"Nom",
	"Tipologia",
	"Adreça",
	"Municipi",
	"CP",
	"Telèfon",
	"Qualificació",
] as const;

/**
 * The typologies imported, as the register words them (followed by "de caràcter temporal o
 * permanent"), and the type code a row keeps: an assisted residence (`RA`) or a residential home
 * (`LR`) for older people.
 */
export const RESES_CARE_HOMES: readonly { prefix: string; type: string }[] = [
	{ prefix: "servei de residencia assistida per a gent gran", type: "RA" },
	{ prefix: "servei de llar residencia per a gent gran", type: "LR" },
];

/** The register's abbreviated types of way (`C.`, `Pça.`) and the word they stand for. */
const WAY_TYPES: Readonly<Record<string, string>> = {
	"C.": "Carrer",
	"AV.": "Avinguda",
	"PÇA.": "Plaça",
	"CTR.": "Carretera",
	"PSG.": "Passeig",
	"PG.": "Passeig",
	"RBL.": "Rambla",
	"PGE.": "Passatge",
	"RDA.": "Ronda",
	"URB.": "Urbanització",
	"TRV.": "Travessera",
	"V.": "Via",
};

const text = (value: string | undefined) => (value ?? "").replace(/\s+/g, " ").trim();

/** Lower case without accents, for comparing typologies. */
const plain = (value: string) =>
	value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();

/** The type code of a care home's typology (`RA`, `LR`), or null for any other service. */
export function resesCareHomeType(typology: string): string | null {
	const value = plain(typology);
	return RESES_CARE_HOMES.find((entry) => value.startsWith(entry.prefix))?.type ?? null;
}

/**
 * A RESES address (`C.  Bonavista, 10-14`, `Pça.Doctor Robert, 6`) as printed, the type of way
 * spelt out (`Carrer Bonavista, 10-14`), and the way's name and house number for the geocoder
 * (null without a street).
 */
export function resesAddress(raw: string): {
	street: string | null;
	way: { type: string; name: string; number: number | null } | null;
} {
	const value = text(raw);
	if (!value) return { street: null, way: null };
	const match = /^([^\s.]+\.)\s*(.*)$/u.exec(value);
	const type = match?.[1] ? WAY_TYPES[match[1].toUpperCase()] : undefined;
	const rest = type && match?.[2] ? match[2] : value;
	const street = type ? `${type} ${rest}` : value;
	const [name = "", after = ""] = rest.split(",", 2).map((part) => part.trim());
	return {
		street,
		way: name
			? { type: "", name: type ? `${type} ${name}` : name, number: esHouseNumber(after) }
			: null,
	};
}

/** Public or private, from who runs the service (`Entitat d'iniciativa pública`), or null. */
export function resesDependency(raw: string): { code: "PUBLIC" | "PRIVATE"; label: string } | null {
	const value = plain(raw);
	if (value.startsWith("entitat d'iniciativa publica")) return { code: "PUBLIC", label: "Público" };
	if (value.startsWith("entitat privada")) return { code: "PRIVATE", label: "Privado" };
	return null;
}

/** The INE code of a Catalan municipality named as the register names it, within a province. */
export type MunicipalityOf = (name: string, province: string) => string | null;

/**
 * Parses the register's CSV. Throws when the header is not the register's (another file, a
 * changed format): the run then leaves the list out and its care homes keep their pages.
 * `municipalityOf` places a home by its municipality's name, in the province of its postcode.
 */
export async function parseReses(
	path: string,
	municipalityOf: MunicipalityOf,
): Promise<ParseResult> {
	const source = "es-cat-reses" as const;
	const result = emptyResult(source);
	let index: Map<string, number> | null = null;
	const lines: { lineNo: number; fields: string[] }[] = [];
	const phoneLines = new Map<string, number>();
	for await (const { lineNo, fields } of readQuotedRecords(path, ",")) {
		if (!index) {
			const names = fields.map((name) => name.replace(/^﻿/, "").trim());
			const missing = RESES_COLUMNS.filter((name) => !names.includes(name));
			if (missing.length > 0) throw new Error(`not RESES's list: no column ${missing.join(", ")}`);
			index = new Map(RESES_COLUMNS.map((name) => [name, names.indexOf(name)]));
			continue;
		}
		if (fields.every((field) => field.trim() === "")) continue;
		lines.push({ lineNo, fields });
		const phone = toE164Es(fields[index.get("Telèfon") ?? -1]);
		if (phone) phoneLines.set(phone, (phoneLines.get(phone) ?? 0) + 1);
	}
	if (!index) throw new Error("not RESES's list: no header");
	const columns = index;
	const seen = new Set<string>();
	for (const { lineNo, fields } of lines) {
		result.lines++;
		const get = (name: (typeof RESES_COLUMNS)[number]) => text(fields[columns.get(name) ?? -1]);
		const id = get("Registre").toUpperCase();
		const type = resesCareHomeType(get("Tipologia"));
		if (!type) {
			skip(result, "not a care home for older people");
			continue;
		}
		if (!/^S\d{5}$/.test(id)) {
			quarantine(result, lineNo, "invalid service number", id);
			continue;
		}
		const name = get("Nom");
		if (!name) {
			quarantine(result, lineNo, "no name", id);
			continue;
		}
		const postcode = normalizeEsPostcode(get("CP"));
		const province = postcode?.slice(0, 2) ?? "";
		if (ES_PROVINCE_COMMUNITIES[province] !== "09") {
			quarantine(result, lineNo, "postcode not in Catalonia", id);
			continue;
		}
		const city = get("Municipi");
		const municipality = city ? municipalityOf(city, province) : null;
		if (!municipality) {
			quarantine(result, lineNo, "unknown municipality", id);
			continue;
		}
		if (seen.has(id)) {
			skip(result, "duplicate service number");
			continue;
		}
		seen.add(id);
		const rawPhone = get("Telèfon");
		let phone = toE164Es(rawPhone);
		if (rawPhone && !phone) result.counters.invalidPhones++;
		if (phone && (phoneLines.get(phone) ?? 0) > MAX_PHONE_ROWS) {
			result.counters.sharedPhones++;
			phone = null;
		}
		const address = resesAddress(get("Adreça"));
		result.rows.push({
			source,
			lineNo,
			nationalId: id,
			idScheme: ES_SOURCES[source].idScheme,
			professionCode: ES_CARE_HOME,
			typeCode: type,
			name,
			units: [],
			specialtyCode: null,
			street: address.street,
			way: address.way,
			regionalCode: null,
			postcode,
			city,
			municipalityCode: municipality,
			provinceCode: province,
			communityCode: "09",
			phone,
			dependency: resesDependency(get("Qualificació")),
		});
	}
	return result;
}
