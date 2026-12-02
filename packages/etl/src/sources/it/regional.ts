/**
 * The regional lists (#331), each under an open licence its publisher states (CC BY 4.0 or CC0):
 * - Piemonte, "Strutture sanitarie pubbliche" (STS.11 and HSP.11, `;`, UTF-8): the region's public
 *   structures, one line each, keyed by its structure code; the hospitals are the ministry's, the
 *   outpatient clinics, labs, Case della Comunità, consultori, mental health and addiction
 *   services, guardia medica and hospices are pages of their own;
 * - Piemonte, "Unità Produttive sanitarie private - Strutture non ospedaliere": one line per
 *   production unit (an activity at a site of a structure); the structures with a residence for
 *   the elderly (RSA, RAF, residenze assistenziali) are nursing homes;
 * - Provincia autonoma di Bolzano, the `p_bz-Health` WFS layers (GeoJSON, ETRS89 / UTM 32N): rest
 *   homes, family counselling centres and health districts are pages; the pharmacies' and
 *   hospitals' points go to the ministry's places;
 * - Trento's APSS, "Strutture sanitarie pubbliche e accreditate" (`,`): one line per structure and
 *   kind of care, with phone and point; its hospitals' phones go to the ministry's;
 * - Lombardy, "Elenco Strutture di Ricovero (RIC)": the phone of each hospital site, given to the
 *   ministry's hospital of the same HSP.11 code;
 * - Tuscany, "Farmacie" (`|`): the phone of each pharmacy, given to the ministry's pharmacy of the
 *   same name and address;
 * - Calabria, "Registro delle strutture sanitarie private accreditate" (`;`, Windows-1252): one
 *   line per accredited facility and kind; its case di cura's phones go to the ministry's.
 *
 * Only what a page needs is read. Never read: the managers and operators (`SOGGETTO_GESTORE`), the
 * certified e-mail addresses (`PEC`), Trento's e-mail addresses (which name staff), VAT and tax
 * codes (`PARTITA_IVA`, `CF_EG`, `PIVA_EG`), Lombardy's e-mail addresses. A mobile number (`3…`)
 * is never kept: it may be a person's. Residences whose residents are vulnerable people (minors'
 * communities, psychiatric residences and group flats, disability homes, therapeutic communities
 * for addiction) are left out: their address is no patient's way in.
 */
import { createHash } from "node:crypto";
import { isValidItSourceId, normalizeItPostcode, toE164It } from "@apercura/core";
import {
	IT_ADDICTION,
	IT_FAMILY_COUNSELLING,
	IT_HOSPICE,
	IT_LAB,
	IT_MENTAL_HEALTH,
	IT_NURSING_HOME,
	IT_OUT_OF_HOURS,
	IT_OUTPATIENT,
	IT_REHABILITATION,
} from "@apercura/core/taxonomy";
import { utmToLonLat } from "../../lib/utm";
import {
	decodeLines,
	delimitedRecords,
	italianPoint,
	type ParseOptions,
	parseItSource,
	present,
	readHeader,
	text,
} from "./ministry";
import type { CleanName } from "./names";
import { expandRegionalName, regionalNameIt, streetIt, titleCaseIt } from "./names";
import {
	emptyResult,
	IT_FACILITY_TYPE_SOURCE,
	IT_SOURCES,
	type ItPlace,
	type ItSourceId,
	isItMinistrySource,
	type ParseResult,
	quarantine,
	skip,
} from "./types";

/**
 * Upper case, without accents or punctuation, one space between words: names compared. A German
 * umlaut is written out as Bolzano's lists do one way or the other ("Böhler", "Boehler").
 */
export function itMatchText(value: string): string {
	return value
		.replace(/[äÄ]/g, "AE")
		.replace(/[öÖ]/g, "OE")
		.replace(/[üÜ]/g, "UE")
		.replace(/ß/g, "SS")
		.normalize("NFKD")
		.replace(/\p{M}/gu, "")
		.toUpperCase()
		.replace(/[^A-Z0-9]+/g, " ")
		.trim();
}

/**
 * A regional list's phone in E.164, or null: an Italian fixed line, toll-free or shared-cost
 * number. A mobile number (`3…`) is never kept, as a person's may be.
 */
export function regionalPhone(raw: string | null | undefined): string | null {
	const value = raw?.trim();
	if (!value || /^null$/i.test(value)) return null;
	const phone = toE164It(value);
	if (!phone?.startsWith("+39")) return null;
	return phone.startsWith("+393") ? null : phone;
}

/** A kind of place and the type its page names (`tipo-struttura`), or null when out of scope. */
type Kind = { profession: string; type: string };

type RegionalFields = {
	name: CleanName;
	kind: Kind;
	street: string | null;
	postcode: string | null;
	/** ISTAT municipality code, six digits, or null when the list names the municipality only. */
	municipalityCode: string | null;
	city: string;
	hamlet: string | null;
	/** ISTAT region code (`01`). */
	regionCode: string;
	/** Province abbreviation (`CS`), placing a site whose municipality is not found by name. */
	province?: string | null;
	point: { latitude: number; longitude: number } | null;
	phone: string | null;
};

/** A regional list's place, or null (quarantined) when its key, name or town cannot be read. */
function regionalPlace(
	result: ParseResult,
	lineNo: number,
	source: ItSourceId,
	id: string,
	fields: RegionalFields,
): ItPlace | null {
	const { idScheme } = IT_SOURCES[source];
	if (!idScheme || !isValidItSourceId(idScheme, id)) {
		quarantine(result, lineNo, "invalid code", id);
		return null;
	}
	if (!fields.name.name) {
		quarantine(result, lineNo, "no name", id);
		return null;
	}
	const municipality = fields.municipalityCode?.padStart(6, "0") ?? null;
	if (municipality !== null && (!/^\d{6}$/.test(municipality) || municipality === "000000")) {
		quarantine(result, lineNo, "invalid municipality code", id);
		return null;
	}
	// A list that gives the municipality's code only (Bolzano's consultori): ISTAT names it.
	const city = titleCaseIt(fields.city);
	if (!city && municipality === null) {
		quarantine(result, lineNo, "no municipality", id);
		return null;
	}
	if (fields.name.stripped) result.counters.namesShortened++;
	if (fields.point) result.counters.withPoint++;
	if (fields.phone) result.counters.withPhone++;
	const hamlet = fields.hamlet ? titleCaseIt(fields.hamlet) : null;
	return {
		source,
		lineNo,
		idScheme,
		nationalId: id,
		professionCode: fields.kind.profession,
		name: fields.name.name,
		qualifications: [
			{ source: IT_FACILITY_TYPE_SOURCE, code: fields.kind.type, label: fields.kind.type },
		],
		street: fields.street,
		postcode: fields.postcode,
		city,
		hamlet: hamlet && hamlet.toLowerCase() !== city.toLowerCase() ? hamlet : null,
		municipalityCode: municipality ?? "",
		provinceAbbreviation: fields.province ?? null,
		regionCode: fields.regionCode,
		latitude: fields.point?.latitude ?? null,
		longitude: fields.point?.longitude ?? null,
		phone: fields.phone,
		credits: [],
		keepPhone: false,
	};
}

/** A street and its house number written apart ("VIA BERTERO", "5"), as one line. */
function streetWithNumber(street: string, number: string): string | null {
	// "0" and "SNC" (senza numero civico) say the street has no number there.
	const house = /^(?:0+|snc|s\.?n\.?c?\.?)$/i.test(number.trim()) ? "" : present(number);
	const value = [present(street), house].filter(Boolean).join(" ");
	return streetIt(value);
}

// ---------------------------------------------------------------------------
// Kinds of place from the regional lists' types and names
// ---------------------------------------------------------------------------

/**
 * Structures that are no place a patient goes to, or whose residents must not be located: offices
 * and operations centres, veterinary and prevention services, forensic medicine, prisons, the
 * emergency department of a hospital (the hospital's page), and the homes of vulnerable people.
 */
const OUT_OF_SCOPE =
	/\b(?:VETERINAR\w*|VET|ANIMAL\w*|CANIN\w*|ZOOTECN\w*|ALLEVAMENT\w*|SIAN|SPRESAL|SISP|S I S P|S I A N|IGIENE|PREVENZIONE|EPIDEMIOLOGIA|MEDICINA LEGALE|MED LEGALE|MEDICO COMPETENTE|118|112|EMERGENZA|CENTRALE|COT|EDIFICIO|MAGAZZIN\w*|UFFICI\w*|AMMINISTRA\w*|DIREZIONE|FORMATIV\w*|PRONTO SOCCORSO|CARCER\w*|CIRCONDARIALE|PENITENZIAR\w*|PENALE|MINORILE|GRUPPO APPARTAMENTO|GRUPPI APPARTAMENTO|APPARTAMENT\w*|COMUNITA ALLOGGIO|ALLOGGIO|SRP\w*|COMUNITA PROTETTA|COMUNITA TERAPEUTICA|COMUNITA RIABILITATIVA|RESIDENZA PSICHIATRICA|STRUTTURA RESIDENZIALE PSICHIATRICA|DISABILI|DISABILE|CURE DOMICILIARI|DOMICILIARE|ADI|SCREENING|MEDICINA DELLO SPORT|MEDICINA SPORTIVA|VACCINA\w*|VACCINI|COVID\w*|METADONE|PUNTO AST|DISTRIBUZIONE)\b/;

const HOSPICE = /\bHOSPICE\b/;
const FAMILY_COUNSELLING = /\bCONSULTORI\w*\b|\bCONS FAM\w*/;
const ADDICTION = /\b(?:SERD|SERT|DIPENDENZ\w*|TOSSICODIPENDEN\w*|ALCOLOG\w*|NOA)\b/;
const OUT_OF_HOURS = /\b(?:GUARDIA MEDICA|GUARDIE MEDICHE|CONTINUITA ASSISTENZIALE)\b/;
const MENTAL_HEALTH =
	/\b(?:CSM|SALUTE MENTALE|PSICHIATR\w*|PSI|NEUROPSICHIATRI\w*|NPI|UONPI|PSICOLOGI\w*|DSM)\b/;

/** A name as the kinds are read from: abbreviations written out, upper case, no accents. */
const kindText = (raw: string) => itMatchText(expandRegionalName(raw));
const COMMUNITY_HOUSE = /\bCASA (?:DELLA|DI) COMUNITA\b|\bCDC\b/;
const HEALTH_HOUSE = /\bCASA (?:DELLA|PER LA) SALUTE\b/;
const LAB = /\b(?:LABORATORI\w*|LAB|PRELIEV\w*|ANALISI)\b/;
const DIALYSIS = /\bDIALISI\b/;
const ELDERLY_HOME =
	/\b(?:RSA|RAF|R S A|RESIDENZA SANITARIA|CASA DI RIPOSO|CASA PROTETTA|ANZIANI|SENIOR\w*)\b/;
const REHABILITATION = /\b(?:RIABILITA\w*|FKT|FISIOKINESI\w*|RECUPERO E RIEDUCAZIONE)\b/;
const OUTPATIENT = /\b(?:POLIAMBULATOR\w*|AMBULATOR\w*|DISTRETTO|DISTRETTUALE|CENTRO SALUTE)\b/;

/** The types a page names, as Italians call them. */
export const IT_REGIONAL_TYPES = {
	outpatient: "Ambulatorio",
	polyclinic: "Poliambulatorio",
	communityHouse: "Casa della Comunità",
	healthHouse: "Casa della Salute",
	district: "Distretto sanitario",
	dialysis: "Centro dialisi",
	specialist: "Struttura di specialistica ambulatoriale",
	lab: "Laboratorio di analisi",
	nursingHome: "Residenza sanitaria assistenziale (RSA)",
	restHome: "Residenza per anziani",
	familyCounselling: "Consultorio familiare",
	mentalHealth: "Centro di salute mentale",
	mentalHealthDay: "Centro diurno di salute mentale",
	childNeuropsychiatry: "Neuropsichiatria infantile",
	psychology: "Servizio di psicologia",
	addiction: "Servizio per le dipendenze (SerD)",
	outOfHours: "Guardia medica",
	rehabilitation: "Centro di riabilitazione",
	hospice: "Hospice",
} as const;

const T = IT_REGIONAL_TYPES;

function mentalHealthKind(name: string, dayCentre: boolean): Kind {
	if (/\b(?:NEUROPSICHIATRI\w*|NPI|UONPI)\b/.test(name)) {
		return { profession: IT_MENTAL_HEALTH, type: T.childNeuropsychiatry };
	}
	if (/\bPSICOLOGI\w*\b/.test(name) && !/\b(?:CSM|SALUTE MENTALE|PSICHIATR\w*)\b/.test(name)) {
		return { profession: IT_MENTAL_HEALTH, type: T.psychology };
	}
	return { profession: IT_MENTAL_HEALTH, type: dayCentre ? T.mentalHealthDay : T.mentalHealth };
}

/**
 * The kind of a public structure of Piemonte, from its STS.11 type (`desc_tipo_struttura`) and
 * its name, or null: a structure of no kind listed (an office, a prevention service), a residence
 * other than a nursing home, a day centre other than mental health's.
 */
export function piemontePublicKind(rawName: string, rawType: string): Kind | null {
	const name = kindText(rawName);
	const type = itMatchText(rawType);
	if (type.startsWith("CASA DELLA COMUNITA")) {
		return { profession: IT_OUTPATIENT, type: T.communityHouse };
	}
	if (OUT_OF_SCOPE.test(name)) return null;
	if (HOSPICE.test(name)) return { profession: IT_HOSPICE, type: T.hospice };
	if (FAMILY_COUNSELLING.test(name)) {
		return { profession: IT_FAMILY_COUNSELLING, type: T.familyCounselling };
	}
	if (ADDICTION.test(name)) return { profession: IT_ADDICTION, type: T.addiction };
	if (OUT_OF_HOURS.test(name)) return { profession: IT_OUT_OF_HOURS, type: T.outOfHours };
	if (type === "RESIDENZIALE") {
		return ELDERLY_HOME.test(name) ? { profession: IT_NURSING_HOME, type: T.nursingHome } : null;
	}
	if (MENTAL_HEALTH.test(name)) return mentalHealthKind(name, type === "SEMIRESIDENZIALE");
	if (type === "SEMIRESIDENZIALE") return null;
	if (COMMUNITY_HOUSE.test(name)) return { profession: IT_OUTPATIENT, type: T.communityHouse };
	if (HEALTH_HOUSE.test(name)) return { profession: IT_OUTPATIENT, type: T.healthHouse };
	if (DIALYSIS.test(name)) return { profession: IT_OUTPATIENT, type: T.dialysis };
	if (type.startsWith("AMBULATORIO")) {
		if (LAB.test(name) && !OUTPATIENT.test(name)) return { profession: IT_LAB, type: T.lab };
		return {
			profession: IT_OUTPATIENT,
			type: /\bPOLIAMBULATOR\w*\b/.test(name) ? T.polyclinic : T.outpatient,
		};
	}
	if (/\bPOLIAMBULATOR\w*\b/.test(name)) return { profession: IT_OUTPATIENT, type: T.polyclinic };
	if (/\bAMBULATOR\w*\b|\bCENTRO MEDICO\b/.test(name)) {
		return { profession: IT_OUTPATIENT, type: T.outpatient };
	}
	if (/\bPRELIEV\w*\b/.test(name)) return { profession: IT_LAB, type: T.lab };
	if (REHABILITATION.test(name)) return { profession: IT_REHABILITATION, type: T.rehabilitation };
	return null;
}

// ---------------------------------------------------------------------------
// Piemonte: public structures
// ---------------------------------------------------------------------------

const PIEMONTE_PUBLIC_COLUMNS = [
	"cod_struttura",
	"denom_struttura",
	"tipo_struttura",
	"desc_tipo_struttura",
	"desc_ramo",
	"cod_istat",
	"desc_comune",
	"indirizzo",
	"numero_civico",
] as const;

/** Piemonte's region code. */
const PIEMONTE = "01";

export function parsePiemonteStrutture(data: Buffer | string): ParseResult {
	const source: ItSourceId = "piemonte-strutture";
	const result = emptyResult(source);
	const content = typeof data === "string" ? data : decodeLines(data);
	const records = delimitedRecords(content, ";");
	const { index, width } = readHeader(records, PIEMONTE_PUBLIC_COLUMNS, "public structures");
	const seen = new Set<string>();
	for (const { lineNo, fields } of records) {
		result.lines++;
		const get = (name: (typeof PIEMONTE_PUBLIC_COLUMNS)[number]) => text(fields[index[name]]);
		const id = get("cod_struttura");
		if (fields.length !== width) {
			quarantine(result, lineNo, `${fields.length} columns instead of ${width}`, id);
			continue;
		}
		// The hospitals (HSP.11, `010019-01`) are the ministry's places.
		if (get("tipo_struttura") === "OSPEDALIERA" || /OSPEDALIER/.test(get("desc_ramo"))) {
			skip(result, "hospital");
			continue;
		}
		const kind = piemontePublicKind(get("denom_struttura"), get("desc_tipo_struttura"));
		if (!kind) {
			skip(result, "out of scope");
			continue;
		}
		if (seen.has(id)) {
			skip(result, "duplicate");
			continue;
		}
		seen.add(id);
		const row = regionalPlace(result, lineNo, source, id, {
			name: regionalNameIt(get("denom_struttura"), false),
			kind,
			street: streetWithNumber(get("indirizzo"), get("numero_civico")),
			postcode: null,
			municipalityCode: get("cod_istat"),
			city: get("desc_comune"),
			hamlet: null,
			regionCode: PIEMONTE,
			point: null,
			phone: null,
		});
		if (row) result.rows.push(row);
	}
	return result;
}

// ---------------------------------------------------------------------------
// Piemonte: private residences
// ---------------------------------------------------------------------------

const PIEMONTE_PRIVATE_COLUMNS = [
	"desc_attivita",
	"cod_struttura",
	"denom_struttura",
	"id_sede",
	"cod_istat",
	"desc_comune",
	"indirizzo",
	"numero_civico",
] as const;

/**
 * A nursing home's activity: residential care of the dependent elderly ("ASS. RES. A FAVORE DI
 * ANZIANI NON AUTOSUFFICIENTI (RSA, RAF...)"); not home care ("RSA APERTA"), day centres, nor a
 * disability home's RAF.
 */
const NURSING_ACTIVITY = /^ASS RES A FAVORE DI ANZIANI NON AUTOSUFF/;
/**
 * A rest home's: the residenze assistenziali for the elderly (R.A., R.A.A., R.A.B.) and the small
 * homes for the self-sufficient elderly.
 */
const REST_ACTIVITY =
	/^(?:R A RESIDENZA ASSISTENZIALE|R A A RESIDENZA ASSISTENZIALE|RAB RESIDENZA ASSISTENZIALE|PICCOLA RESIDENZA PER ANZIANI)/;

/** A residence's name without its list's prefix ("ANZ - ", "(ANZ) "). */
function residenceName(raw: string): string {
	return raw.replace(/^\s*(?:\(ANZ\)|ANZ\.?)\s*-?\s*/i, "");
}

export function parsePiemonteResidenze(data: Buffer | string): ParseResult {
	const source: ItSourceId = "piemonte-residenze";
	const result = emptyResult(source);
	const content = typeof data === "string" ? data : decodeLines(data);
	const records = delimitedRecords(content, ";");
	const { index, width } = readHeader(records, PIEMONTE_PRIVATE_COLUMNS, "private structures");
	type Unit = { lineNo: number; fields: string[]; nursing: boolean };
	const structures = new Map<string, Unit[]>();
	for (const { lineNo, fields } of records) {
		result.lines++;
		const id = text(fields[index.cod_struttura]);
		if (fields.length !== width) {
			quarantine(result, lineNo, `${fields.length} columns instead of ${width}`, id);
			continue;
		}
		const activity = itMatchText(text(fields[index.desc_attivita]));
		const nursing = NURSING_ACTIVITY.test(activity);
		if (!nursing && !REST_ACTIVITY.test(activity)) {
			skip(result, "out of scope");
			continue;
		}
		const units = structures.get(id) ?? [];
		units.push({ lineNo, fields, nursing });
		structures.set(id, units);
	}
	for (const [id, units] of structures) {
		// The structure's site: the one most of its units are at.
		const sites = new Map<string, number>();
		for (const unit of units) {
			const site = text(unit.fields[index.id_sede]);
			sites.set(site, (sites.get(site) ?? 0) + 1);
		}
		const site = [...sites.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
		const unit = units.find((candidate) => text(candidate.fields[index.id_sede]) === site);
		if (!unit) continue;
		if (units.length > 1) {
			for (let extra = 1; extra < units.length; extra++) skip(result, "unit of a structure");
		}
		const get = (name: (typeof PIEMONTE_PRIVATE_COLUMNS)[number]) => text(unit.fields[index[name]]);
		const row = regionalPlace(result, unit.lineNo, source, id, {
			name: regionalNameIt(residenceName(get("denom_struttura")), false),
			kind: {
				profession: IT_NURSING_HOME,
				type: units.some((candidate) => candidate.nursing) ? T.nursingHome : T.restHome,
			},
			street: streetWithNumber(get("indirizzo"), get("numero_civico")),
			postcode: null,
			municipalityCode: get("cod_istat"),
			city: get("desc_comune"),
			hamlet: null,
			regionCode: PIEMONTE,
			point: null,
			phone: null,
		});
		if (row) result.rows.push(row);
	}
	result.rows.sort((a, b) => a.lineNo - b.lineNo);
	return result;
}

// ---------------------------------------------------------------------------
// Bolzano: the p_bz-Health layers
// ---------------------------------------------------------------------------

/** Trentino-Alto Adige/Südtirol's region code (Bolzano's and Trento's provinces). */
const TRENTINO_ALTO_ADIGE = "04";

type Feature = {
	id?: string;
	geometry?: { type?: string; coordinates?: number[] } | null;
	properties?: Record<string, string | number | null>;
};

/** A layer's point (ETRS89 / UTM 32N, EPSG:25832) in WGS 84, or null. */
function utm32Point(feature: Feature): { latitude: number; longitude: number } | null {
	const [x, y] = feature.geometry?.coordinates ?? [];
	if (typeof x !== "number" || typeof y !== "number") return null;
	const { longitude, latitude } = utmToLonLat(x, y, 32);
	return italianPoint(String(latitude), String(longitude));
}

/** A municipality as the layers write it ("Comune di Appiano Sulla Strada Del Vino", "LAGUNDO"). */
function bolzanoCity(raw: string): string {
	return raw.replace(/^\s*comune di\s+/i, "").trim();
}

export function parseBolzano(data: Buffer | string): ParseResult {
	const source: ItSourceId = "bolzano";
	const result = emptyResult(source);
	const content = typeof data === "string" ? data : new TextDecoder("utf-8").decode(data);
	let collection: { features?: Feature[] };
	try {
		collection = JSON.parse(content) as { features?: Feature[] };
	} catch {
		throw new Error("not the province's GeoJSON layers");
	}
	if (!Array.isArray(collection.features)) throw new Error("not the province's GeoJSON layers");
	for (const [position, feature] of collection.features.entries()) {
		result.lines++;
		// A feature's place in the collection, from 1, as a line's number.
		const lineNo = position + 1;
		const layer = (feature.id ?? "").split(".")[0] ?? "";
		const p = feature.properties ?? {};
		const value = (key: string) =>
			text(p[key] === null || p[key] === undefined ? "" : String(p[key]));
		if (layer === "FamilyCounselingCenters") {
			const code = value("COD_STRU").toLowerCase();
			const point = italianPoint(value("COORD_LAT"), value("COORD_LONG")) ?? utm32Point(feature);
			const row = regionalPlace(result, lineNo, source, `c${code}`, {
				name: regionalNameIt(value("STRU_DENOM"), false),
				kind: { profession: IT_FAMILY_COUNSELLING, type: T.familyCounselling },
				street: streetIt(value("ADDR_IT")),
				postcode: normalizeItPostcode(value("POSTAL_CODE")),
				municipalityCode: value("COD_MUNIC"),
				city: "",
				hamlet: null,
				regionCode: TRENTINO_ALTO_ADIGE,
				province: "BZ",
				point,
				phone: regionalPhone(`${value("TEL_PREFIX")}${value("TEL_NUM")}`),
			});
			if (row) result.rows.push(row);
			continue;
		}
		const street = streetWithNumber(value("STREET_IT"), value("ADDRESS_NR"));
		const city = bolzanoCity(value("MUNICIP_IT"));
		const municipalityCode = value("ISTAT") ? value("ISTAT").padStart(6, "0") : null;
		const point = utm32Point(feature);
		if (layer === "Pharmacies" || layer === "Hospitals") {
			result.enrichments.push({
				source,
				lineNo,
				target: layer === "Pharmacies" ? "farmacie" : "posti-letto",
				code: null,
				name: value("NAME_IT"),
				street,
				municipalityCode,
				city,
				regionCode: TRENTINO_ALTO_ADIGE,
				phone: null,
				latitude: point?.latitude ?? null,
				longitude: point?.longitude ?? null,
			});
			continue;
		}
		const kind: Kind | null =
			layer === "RestHomes"
				? { profession: IT_NURSING_HOME, type: T.restHome }
				: layer === "AmbulatoryHealthCareCenter"
					? { profession: IT_OUTPATIENT, type: T.district }
					: null;
		if (!kind) {
			skip(result, "other layer");
			continue;
		}
		const letter = layer === "RestHomes" ? "r" : "d";
		const row = regionalPlace(result, lineNo, source, `${letter}${value("ID")}`, {
			name: regionalNameIt(value("NAME_IT"), false),
			kind,
			street,
			postcode: normalizeItPostcode(value("ZIP_CODE")),
			municipalityCode,
			city,
			hamlet: value("FRACT_IT") || null,
			regionCode: TRENTINO_ALTO_ADIGE,
			province: "BZ",
			point,
			phone: null,
		});
		if (row) result.rows.push(row);
	}
	return result;
}

// ---------------------------------------------------------------------------
// Trento: public and accredited structures
// ---------------------------------------------------------------------------

const TRENTO_COLUMNS = [
	"COD_STRUTTURA",
	"STRUTTURA",
	"COD_COMUNE",
	"COMUNE",
	"INDIRIZZO",
	"CAP",
	"TELEFONO",
	"COD_TIPO_ASSISTENZA",
	"TIPO_STRUTTURA",
	"LATITUDINE_P",
	"LONGITUDINE_P",
] as const;

/** A hospital or a casa di cura of the ministry's list (its outpatient services' line). */
const HOSPITAL_NAME = /^(?:PRESIDIO OSPEDALIERO|OSPEDALE)\b|\bCASA DI CURA\b/;

/** The province's public service companies for the elderly ("AZIENDA PUBBLICA SERVIZI ALLA PERSONA - "). */
/**
 * The province's municipalities merged since its list was written (ISTAT codes of 2021 and
 * before), by the code of the municipality they are part of: Fondo in Borgo d'Anaunia (2020),
 * Pozza di Fassa and Vigo di Fassa in San Giovanni di Fassa-Sèn Jan (2018).
 */
const TRENTO_MERGED: Readonly<Record<string, string>> = {
	"022088": "022252",
	"022145": "022250",
	"022217": "022250",
};

const TRENTO_OPERATOR_PREFIX =
	/^\s*(?:AZIENDA PUBBLICA (?:DI )?SERVIZI ALLA PERSONA|A\.?P\.?S\.?P\.?)\s*-?\s*/i;

/**
 * The kind of one of Trento's structures, from its kinds of care (`COD_TIPO_ASSISTENZA`: S01
 * clinical, S02 diagnostic imaging, S03 laboratory, S04 consultorio, S05 psychiatric, S06
 * addiction, S07 and S11 disability, S08 spa, S09 elderly, S10 terminally ill, S12 AIDS), its
 * type and its name; null for the homes of vulnerable people and the spas.
 */
export function trentoKind(
	rawName: string,
	rawType: string,
	codes: ReadonlySet<string>,
): Kind | null {
	const name = kindText(rawName);
	const residential =
		itMatchText(rawType).includes("RESIDENZIALE") && !itMatchText(rawType).includes("SEMI");
	const dayCentre = itMatchText(rawType).includes("SEMIRESIDENZIALE");
	if (codes.has("S10") || HOSPICE.test(name)) return { profession: IT_HOSPICE, type: T.hospice };
	if (codes.has("S09")) {
		return residential ? { profession: IT_NURSING_HOME, type: T.nursingHome } : null;
	}
	if (codes.has("S04")) return { profession: IT_FAMILY_COUNSELLING, type: T.familyCounselling };
	if (codes.has("S06")) return residential ? null : { profession: IT_ADDICTION, type: T.addiction };
	if (codes.has("S05")) return residential ? null : mentalHealthKind(name, dayCentre);
	if (residential || dayCentre) return null;
	if (["S07", "S08", "S11", "S12"].some((code) => codes.has(code))) return null;
	if (MENTAL_HEALTH.test(name)) return mentalHealthKind(name, false);
	if (REHABILITATION.test(name)) return { profession: IT_REHABILITATION, type: T.rehabilitation };
	if (DIALYSIS.test(name)) return { profession: IT_OUTPATIENT, type: T.dialysis };
	if (HEALTH_HOUSE.test(name)) return { profession: IT_OUTPATIENT, type: T.healthHouse };
	if (codes.has("S03") && !codes.has("S01") && !codes.has("S02")) {
		return { profession: IT_LAB, type: T.lab };
	}
	if (codes.has("S01") || codes.has("S02") || codes.has("S03")) {
		return {
			profession: IT_OUTPATIENT,
			type: /\bPOLIAMBULATOR\w*\b/.test(name) ? T.polyclinic : T.outpatient,
		};
	}
	return null;
}

export function parseTrento(data: Buffer | string): ParseResult {
	const source: ItSourceId = "trento";
	const result = emptyResult(source);
	const content = typeof data === "string" ? data : decodeLines(data);
	const records = delimitedRecords(content, ",");
	const { index, width } = readHeader(records, TRENTO_COLUMNS, "province's structures");
	type Line = { lineNo: number; fields: string[] };
	const structures = new Map<string, Line[]>();
	for (const { lineNo, fields } of records) {
		result.lines++;
		const id = text(fields[index.COD_STRUTTURA]);
		if (fields.length !== width) {
			quarantine(result, lineNo, `${fields.length} columns instead of ${width}`, id);
			continue;
		}
		const lines = structures.get(id) ?? [];
		lines.push({ lineNo, fields });
		structures.set(id, lines);
	}
	for (const [id, lines] of structures) {
		const first = lines[0];
		if (!first) continue;
		for (let extra = 1; extra < lines.length; extra++) skip(result, "kind of care of a structure");
		const get = (name: (typeof TRENTO_COLUMNS)[number]) => text(first.fields[index[name]]);
		const rawName = get("STRUTTURA");
		const street = streetIt(get("INDIRIZZO"));
		const point = italianPoint(get("LATITUDINE_P"), get("LONGITUDINE_P"));
		const phone = regionalPhone(get("TELEFONO"));
		if (HOSPITAL_NAME.test(itMatchText(rawName))) {
			result.enrichments.push({
				source,
				lineNo: first.lineNo,
				target: "posti-letto",
				code: null,
				name: rawName,
				street,
				municipalityCode: get("COD_COMUNE"),
				city: get("COMUNE"),
				regionCode: TRENTINO_ALTO_ADIGE,
				phone,
				latitude: point?.latitude ?? null,
				longitude: point?.longitude ?? null,
			});
			continue;
		}
		const codes = new Set(lines.map((line) => text(line.fields[index.COD_TIPO_ASSISTENZA])));
		const kind = trentoKind(rawName, get("TIPO_STRUTTURA"), codes);
		if (!kind) {
			skip(result, "out of scope");
			continue;
		}
		// A municipality merged since the list was written is placed in the one it is part of; its
		// name stays on the page as the hamlet it now is.
		const merged = TRENTO_MERGED[get("COD_COMUNE")];
		const row = regionalPlace(result, first.lineNo, source, id, {
			name: regionalNameIt(rawName.replace(TRENTO_OPERATOR_PREFIX, ""), false),
			kind,
			street,
			postcode: normalizeItPostcode(get("CAP")),
			municipalityCode: merged ?? get("COD_COMUNE"),
			city: merged ? "" : get("COMUNE"),
			hamlet: merged ? get("COMUNE") : null,
			regionCode: TRENTINO_ALTO_ADIGE,
			province: "TN",
			point,
			phone,
		});
		if (row) result.rows.push(row);
	}
	result.rows.sort((a, b) => a.lineNo - b.lineNo);
	return result;
}

// ---------------------------------------------------------------------------
// Lombardy: hospital sites' phones
// ---------------------------------------------------------------------------

const LOMBARDIA_COLUMNS = [
	"COD_STRUTTURA",
	"COD_SUB",
	"DENOM_STRUTTURA",
	"DATA_CHIUSURA",
	"INDIRIZZO",
	"CODICE_COMUNE_STRUTTURA_RICOVERO",
	"LOCALITA",
	"TELEFONO",
] as const;

export function parseLombardiaRicoveri(data: Buffer | string): ParseResult {
	const source: ItSourceId = "lombardia-ricoveri";
	const result = emptyResult(source);
	const content = typeof data === "string" ? data : decodeLines(data);
	const records = delimitedRecords(content, ",");
	const { index, width } = readHeader(records, LOMBARDIA_COLUMNS, "hospital sites");
	for (const { lineNo, fields } of records) {
		result.lines++;
		const get = (name: (typeof LOMBARDIA_COLUMNS)[number]) => text(fields[index[name]]);
		const code = get("COD_STRUTTURA");
		if (fields.length !== width) {
			quarantine(result, lineNo, `${fields.length} columns instead of ${width}`, code);
			continue;
		}
		if (!/^\d{6}$/.test(code)) {
			quarantine(result, lineNo, "invalid code", code);
			continue;
		}
		if (get("DATA_CHIUSURA")) {
			skip(result, "closed");
			continue;
		}
		const phone = regionalPhone(get("TELEFONO"));
		if (phone) result.counters.withPhone++;
		result.enrichments.push({
			source,
			lineNo,
			target: "posti-letto",
			code,
			name: get("DENOM_STRUTTURA"),
			street: get("INDIRIZZO"),
			municipalityCode: get("CODICE_COMUNE_STRUTTURA_RICOVERO") || null,
			city: get("LOCALITA"),
			regionCode: "03",
			phone,
			latitude: null,
			longitude: null,
		});
	}
	return result;
}

// ---------------------------------------------------------------------------
// Tuscany: pharmacies' phones
// ---------------------------------------------------------------------------

const TOSCANA_COLUMNS = ["DENOMINAZIONE", "VIA", "DESCR_COMUNE", "TELEFONO"] as const;

export function parseToscanaFarmacie(data: Buffer | string): ParseResult {
	const source: ItSourceId = "toscana-farmacie";
	const result = emptyResult(source);
	const content = typeof data === "string" ? data : decodeLines(data);
	const records = delimitedRecords(content, "|");
	const { index, width } = readHeader(records, TOSCANA_COLUMNS, "region's pharmacies");
	for (const { lineNo, fields } of records) {
		result.lines++;
		const get = (name: (typeof TOSCANA_COLUMNS)[number]) => {
			const value = text(fields[index[name]]);
			return /^null$/i.test(value) ? "" : value;
		};
		if (fields.length !== width) {
			quarantine(result, lineNo, `${fields.length} columns instead of ${width}`, String(lineNo));
			continue;
		}
		const phone = regionalPhone(get("TELEFONO"));
		if (phone) result.counters.withPhone++;
		result.enrichments.push({
			source,
			lineNo,
			target: "farmacie",
			code: null,
			name: get("DENOMINAZIONE"),
			street: get("VIA"),
			municipalityCode: null,
			city: get("DESCR_COMUNE"),
			regionCode: "09",
			phone,
			latitude: null,
			longitude: null,
		});
	}
	return result;
}

// ---------------------------------------------------------------------------
// Calabria: accredited private facilities
// ---------------------------------------------------------------------------

const CALABRIA_COLUMNS = [
	"TIPOLOGIA_STRUTTURA",
	"DENOMINAZIONE_STRUTTURA",
	"INDIRIZZO_SEDE_OPERATIVA",
	"CITTA'",
	"NUMERO_TELEFONO",
	"ASP",
] as const;

/** Calabria's region code. */
const CALABRIA = "18";

/**
 * The kind of one of Calabria's accredited facilities, from its type (`TIPOLOGIA_STRUTTURA`);
 * null for a casa di cura (the ministry's place), home care, spas and the residences of
 * vulnerable people (psychiatric, disability, addiction, HIV).
 */
export function calabriaKind(rawType: string, rawName: string): Kind | "clinic" | null {
	const type = itMatchText(rawType);
	const name = itMatchText(rawName);
	if (type === "CASA DI CURA") return "clinic";
	if (/^HOSPICE\b/.test(type)) return { profession: IT_HOSPICE, type: T.hospice };
	if (type === "RETE LAC") return { profession: IT_LAB, type: T.lab };
	if (type.startsWith("STRUTTURA DI SPECIALISTICA AMBULATORIALE")) {
		if (LAB.test(name) && !OUTPATIENT.test(name) && !/DIAGNOSTIC|RADIOLOG/.test(name)) {
			return { profession: IT_LAB, type: T.lab };
		}
		return { profession: IT_OUTPATIENT, type: T.specialist };
	}
	if (type.startsWith("CENTRO DI RIABILITAZIONE")) {
		return { profession: IT_REHABILITATION, type: T.rehabilitation };
	}
	if (/ANZIANI|MEDICALIZZATA/.test(type) && !/DISABILI/.test(type)) {
		return { profession: IT_NURSING_HOME, type: T.nursingHome };
	}
	return null;
}

/** The order in which a facility listed under several types takes its kind. */
const CALABRIA_PRIORITY = [IT_HOSPICE, IT_NURSING_HOME, IT_REHABILITATION, IT_OUTPATIENT, IT_LAB];

/**
 * The key of a Calabrian facility (no code published): ten hexadecimal digits of the SHA-1 of its
 * name, address and town as the register writes them, so the key stays while they do.
 */
export function calabriaKey(name: string, street: string, city: string): string {
	return createHash("sha1")
		.update([name, street, city].map(itMatchText).join("|"))
		.digest("hex")
		.slice(0, 10);
}

/**
 * The register's spellings of Calabria's municipalities that are not ISTAT's, by their text as
 * compared (`itMatchText`): a shortened "S." or "C.le", the "J" of "Jonio", a hamlet named for
 * the municipality it belongs to ("Cariati Marina", "Montauro Scalo"). A hamlet keeps its name
 * on the page.
 */
const CALABRIA_TOWNS: Readonly<Record<string, { city: string; hamlet?: string }>> = {
	"REGGIO CALABRIA": { city: "Reggio di Calabria" },
	"CASSANO ALLO JONIO": { city: "Cassano all'Ionio" },
	"GIOIOSA JONICA": { city: "Gioiosa Ionica" },
	"ROCCELLA JONICA": { city: "Roccella Ionica" },
	IONADI: { city: "Jonadi" },
	"ISOLA CAPO RIZZUTO": { city: "Isola di Capo Rizzuto" },
	"MELITO PORTO SALVO": { city: "Melito di Porto Salvo" },
	"CHIARAVALLE C LE": { city: "Chiaravalle Centrale" },
	"LAMEZIA T": { city: "Lamezia Terme" },
	"MONTEROSSO C": { city: "Monterosso Calabro" },
	"PATERNO C": { city: "Paterno Calabro" },
	"MOTTA S GIOVANNI": { city: "Motta San Giovanni" },
	"VILLA S GIOVANNI": { city: "Villa San Giovanni" },
	"S GIOVANNI IN FIORE": { city: "San Giovanni in Fiore" },
	"S MARCO ARGENTANO": { city: "San Marco Argentano" },
	"S DEMETRIO CORONE": { city: "San Demetrio Corone" },
	"S SOSTENE": { city: "San Sostene" },
	"S VITO SULLO JONIO": { city: "San Vito sullo Ionio" },
	"S ANDREA DELLO JONIO": { city: "Sant'Andrea Apostolo dello Ionio" },
	"S CATERINA SULLO JONIO": { city: "Santa Caterina dello Ionio" },
	"S EUFEMIA D ASPROMONTE": { city: "Sant'Eufemia d'Aspromonte" },
	"S ALESSIO D ASPROMONTE": { city: "Sant'Alessio in Aspromonte" },
	"S STEFANO D ASPROMONTE": { city: "Santo Stefano in Aspromonte" },
	"S STEFANO DI ROGLIANO": { city: "Santo Stefano di Rogliano" },
	"CARIATI MARINA": { city: "Cariati", hamlet: "Marina di Cariati" },
	"CAULONIA MARINA": { city: "Caulonia", hamlet: "Caulonia Marina" },
	"CROPANI MARINA": { city: "Cropani", hamlet: "Cropani Marina" },
	"CROPANI M NA": { city: "Cropani", hamlet: "Cropani Marina" },
	"FUSCALDO MARINA": { city: "Fuscaldo", hamlet: "Fuscaldo Marina" },
	"MONTAURO SCALO": { city: "Montauro", hamlet: "Montauro Scalo" },
	"TORRE MELISSA": { city: "Melissa", hamlet: "Torre Melissa" },
	"CIRELLA DI DIAMANTE": { city: "Diamante", hamlet: "Cirella" },
	"PIANO LAGO MANGONE": { city: "Mangone", hamlet: "Piano Lago" },
	"VADUE DI CAROLEI": { city: "Carolei", hamlet: "Vadue" },
	"LAUROPOLI CASSANO ALLO JONIO": { city: "Cassano all'Ionio", hamlet: "Lauropoli" },
	"CATONA REGGIO CALABRIA": { city: "Reggio di Calabria", hamlet: "Catona" },
	"ROSALI REGGIO CALABRIA": { city: "Reggio di Calabria", hamlet: "Rosalì" },
	"SAMBATELLO REGGIO CALABRIA": { city: "Reggio di Calabria", hamlet: "Sambatello" },
};

/**
 * A town as the register writes it ("Gallico, Reggio Calabria", "Cariati Marina"): the
 * municipality as ISTAT names it, and its hamlet.
 */
export function calabriaTown(raw: string): { city: string; hamlet: string | null } {
	const known = CALABRIA_TOWNS[itMatchText(raw)];
	if (known) return { city: known.city, hamlet: known.hamlet ?? null };
	const parts = raw
		.split(",")
		.map((part) => part.trim())
		.filter(Boolean);
	if (parts.length < 2) return { city: parts[0] ?? "", hamlet: null };
	const city = parts.at(-1) ?? "";
	return {
		city: CALABRIA_TOWNS[itMatchText(city)]?.city ?? city,
		hamlet: parts[0] ?? null,
	};
}

export function parseCalabria(data: Buffer | string): ParseResult {
	const source: ItSourceId = "calabria";
	const result = emptyResult(source);
	const content = typeof data === "string" ? data : decodeLines(data);
	const records = delimitedRecords(content, ";");
	const { index, width } = readHeader(
		records,
		CALABRIA_COLUMNS,
		"register of accredited facilities",
	);
	const places = new Map<string, ItPlace>();
	for (const { lineNo, fields } of records) {
		result.lines++;
		const get = (name: (typeof CALABRIA_COLUMNS)[number]) => text(fields[index[name]]);
		if (fields.length !== width) {
			quarantine(result, lineNo, `${fields.length} columns instead of ${width}`, String(lineNo));
			continue;
		}
		const rawName = get("DENOMINAZIONE_STRUTTURA");
		// A second address on a line of its own is the facility's other door: the first is kept.
		const rawStreet = (fields[index.INDIRIZZO_SEDE_OPERATIVA] ?? "").split(/\r?\n/)[0] ?? "";
		const street = text(rawStreet);
		const town = calabriaTown(get("CITTA'"));
		const phone = regionalPhone(get("NUMERO_TELEFONO"));
		const kind = calabriaKind(get("TIPOLOGIA_STRUTTURA"), rawName);
		if (kind === "clinic") {
			result.enrichments.push({
				source,
				lineNo,
				target: "posti-letto",
				code: null,
				name: rawName,
				street,
				municipalityCode: null,
				city: town.city,
				regionCode: CALABRIA,
				phone,
				latitude: null,
				longitude: null,
			});
			continue;
		}
		if (!kind) {
			skip(result, "out of scope");
			continue;
		}
		const id = calabriaKey(rawName, street, get("CITTA'"));
		const known = places.get(id);
		if (known) {
			skip(result, "duplicate");
			if (
				CALABRIA_PRIORITY.indexOf(kind.profession) < CALABRIA_PRIORITY.indexOf(known.professionCode)
			) {
				known.professionCode = kind.profession;
				known.qualifications = [
					{ source: IT_FACILITY_TYPE_SOURCE, code: kind.type, label: kind.type },
				];
			}
			continue;
		}
		const row = regionalPlace(result, lineNo, source, id, {
			name: regionalNameIt(rawName, true),
			kind,
			street: streetIt(street),
			postcode: null,
			municipalityCode: null,
			city: town.city,
			hamlet: town.hamlet,
			regionCode: CALABRIA,
			// The local health unit is the province's (`ASP` of Cosenza: `CS`).
			province: /^[A-Z]{2}$/.test(get("ASP")) ? get("ASP") : null,
			point: null,
			phone,
		});
		if (row) {
			places.set(id, row);
			result.rows.push(row);
		}
	}
	return result;
}

/**
 * Parses one list, the ministry's or a region's. Throws when its header is not the expected one:
 * the run then leaves it out.
 */
export function parseItList(
	source: ItSourceId,
	data: Buffer | string,
	options: ParseOptions,
): ParseResult & { year?: number | null } {
	if (isItMinistrySource(source)) return parseItSource(source, data, options);
	switch (source) {
		case "piemonte-strutture":
			return parsePiemonteStrutture(data);
		case "piemonte-residenze":
			return parsePiemonteResidenze(data);
		case "bolzano":
			return parseBolzano(data);
		case "trento":
			return parseTrento(data);
		case "lombardia-ricoveri":
			return parseLombardiaRicoveri(data);
		case "toscana-farmacie":
			return parseToscanaFarmacie(data);
		case "calabria":
			return parseCalabria(data);
	}
}
