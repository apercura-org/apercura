/**
 * The self-governing regions' eVÚC registers on ArcGIS Online (`./types.ts`, `SK_SOURCES`): a
 * layer is fetched whole, page by page (`resultOffset`), into one JSON file beside its
 * description (for its last edit) and its item (for its licence, which must still be open), then
 * parsed into one row per facility or pharmacy. Pure parsing here; the run fetches, places and
 * merges (`../../run-sk.ts`).
 *
 * What a page does not need, or must not show, is never read into a row:
 * - the professional representative (`ODBORNY_ZASTUPCA`, `F_Odborný_zástupca_`), a person;
 * - mobile numbers (`Kontakt_Mobil`, `F_Mobil_`, `F_mobil_`, and a mobile number written in the
 *   phone field), a person's line as often as a place's;
 * - e-mail addresses (`Kontakt_E_mail`, `F_Email_`, `F_email_`), often a doctor's own;
 * - the operator's name, number and address, the insurers, the opening hours, the notes, the
 *   stand-ins (`F_Zastupovanie_`), the search words.
 *
 * Left out on purpose (`skipped`): a kind of facility that is not a place a patient goes to (an
 * ambulance base, a mobile sampling point, a tissue bank: `isSkLeftOutKind`), and a facility
 * whose notice says it was closed (`zrušené`, `ukončená činnosť`, `mimo prevádzky`).
 */
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { isSkMobile, normalizeSkPostcode, phonesSk } from "@apercura/core";
import {
	isSkLeftOutKind,
	skProfessionOfFacilityKind,
	skProfessionOfPharmacyType,
} from "@apercura/core/taxonomy";
import { sleep, USER_AGENT } from "../../lib/files";
import {
	clean,
	emptyResult,
	type ParseResult,
	quarantine,
	SK_REFUSED_LICENCE,
	SK_SOURCES,
	type SkRow,
	type SkSourceId,
	skip,
} from "./types";

/** Features per page: below every layer's `maxRecordCount` (1,000 for Trnava's, 2,000 for BBSK's). */
const PAGE_SIZE = 1_000;

/** A layer of more features than this is not the register (BBSK's facilities: 3,256 in 2026). */
const MAX_FEATURES = 50_000;

/** Thrown when a layer's item no longer names the licence the import relies on. */
export class LicenceChangedError extends Error {
	constructor(detail: string) {
		super(`licence changed: ${detail}`);
	}
}

/** What a layer's item and description say: its licence, its last change and last edit. */
export type SkLayerInfo = {
	/** The item's `licenseInfo`, its tags removed (`CC BY`). */
	licence: string;
	/** The item's last change (ISO 8601). */
	modified: string | null;
	/** The layer's last data edit (`editingInfo.lastEditDate`, ISO 8601). */
	lastEdit: string | null;
};

const isoOfMillis = (value: unknown): string | null =>
	typeof value === "number" && Number.isFinite(value) && value > 0
		? new Date(value).toISOString()
		: null;

/**
 * Reads a layer's item and description: the item's `licenseInfo` must still name the layer's
 * licence (`SK_SOURCES[source].licence`), never a share-alike, non-commercial or no-derivatives
 * one. Throws `LicenceChangedError` otherwise.
 */
export function checkSkLayer(source: SkSourceId, itemJson: string, layerJson: string): SkLayerInfo {
	let item: { licenseInfo?: unknown; modified?: unknown; error?: unknown };
	try {
		item = JSON.parse(itemJson) as typeof item;
	} catch {
		throw new LicenceChangedError("the layer's item is not JSON");
	}
	const licence =
		typeof item.licenseInfo === "string"
			? item.licenseInfo
					.replace(/<[^>]*>/g, " ")
					.replace(/\s+/g, " ")
					.trim()
			: "";
	if (!SK_SOURCES[source].licence.test(licence) || SK_REFUSED_LICENCE.test(licence)) {
		throw new LicenceChangedError(`the item of ${source} names "${licence.slice(0, 80)}"`);
	}
	let layer: { editingInfo?: { lastEditDate?: unknown } } = {};
	try {
		layer = JSON.parse(layerJson) as typeof layer;
	} catch {
		// The description only dates the layer: its absence is no reason to stop.
	}
	return {
		licence,
		modified: isoOfMillis(item.modified),
		lastEdit: isoOfMillis(layer.editingInfo?.lastEditDate),
	};
}

/** The URL of a layer's query, one page of its features, in WGS 84. */
export function skQueryUrl(layer: string, offset: number): string {
	const params = new URLSearchParams({
		where: "1=1",
		outFields: "*",
		outSR: "4326",
		returnGeometry: "true",
		resultOffset: String(offset),
		resultRecordCount: String(PAGE_SIZE),
		f: "json",
	});
	return `${encodeURI(layer)}/query?${params}`;
}

async function getJson(url: string): Promise<unknown> {
	let lastError: unknown;
	for (let attempt = 1; attempt <= 3; attempt++) {
		try {
			const response = await fetch(url, {
				headers: { accept: "application/json", "user-agent": USER_AGENT },
				signal: AbortSignal.timeout(60_000),
			});
			if (!response.ok) throw new Error(`GET ${url} answered ${response.status}`);
			const body = (await response.json()) as { error?: { message?: string } };
			if (body && typeof body === "object" && body.error) {
				throw new Error(`ArcGIS error: ${body.error.message ?? "unknown"}`);
			}
			return body;
		} catch (error) {
			lastError = error;
			if (attempt < 3) await sleep(1_000 * attempt);
		}
	}
	throw new Error(`GET ${url} failed after 3 attempts`, { cause: lastError });
}

/**
 * Downloads a layer into `dir`: its item (`*.item.json`), its description (`*.layer.json`) and
 * every feature, page by page, one request at a time, into one file (`{ "features": […] }`), in
 * the layer's order. Throws when a page fails or the layer never ends.
 */
export async function fetchSkLayer(
	source: SkSourceId,
	dir: string,
	layerUrl: string = SK_SOURCES[source].layer,
): Promise<void> {
	const config = SK_SOURCES[source];
	await mkdir(dir, { recursive: true });
	const item = await getJson(`${config.item}?f=json`);
	await writeFile(join(dir, config.files.item), JSON.stringify(item));
	const layer = await getJson(`${encodeURI(layerUrl)}?f=json`);
	await writeFile(join(dir, config.files.layer), JSON.stringify(layer));
	const features: unknown[] = [];
	for (let offset = 0; offset < MAX_FEATURES; ) {
		const page = (await getJson(skQueryUrl(layerUrl, offset))) as {
			features?: unknown[];
			exceededTransferLimit?: boolean;
		};
		const got = Array.isArray(page.features) ? page.features : [];
		features.push(...got);
		if (got.length === 0 || !page.exceededTransferLimit) {
			await writeFile(join(dir, config.files.features), JSON.stringify({ features }));
			return;
		}
		offset += got.length;
		await sleep(300);
	}
	throw new Error(`${source}: more than ${MAX_FEATURES} features`);
}

/** Reads a layer's saved files: its item and description as text, its features. */
export async function readSkLayerFiles(
	source: SkSourceId,
	dir: string,
): Promise<{ item: string; layer: string; features: string }> {
	const files = SK_SOURCES[source].files;
	const [item, layer, features] = await Promise.all([
		readFile(join(dir, files.item), "utf8"),
		readFile(join(dir, files.layer), "utf8").catch(() => "{}"),
		readFile(join(dir, files.features), "utf8"),
	]);
	return { item, layer, features };
}

type Feature = {
	attributes?: Record<string, unknown> | null;
	geometry?: { x?: unknown; y?: unknown } | null;
};

/** Slovakia's extent, with a margin: a point outside it is not the facility's. */
const inSlovakia = (longitude: number, latitude: number) =>
	longitude > 16.7 && longitude < 22.7 && latitude > 47.6 && latitude < 49.7;

/** A notice saying the facility is closed (`Zariadenie bolo zrušené`, `MOM je zrušená`). */
const CLOSED = /zru[sš]en|ukon[cč]en[aáé]\s+(?:[cč]innos|prev[aá]dzk)|mimo\s+prev[aá]dzk/i;
/** Unless it says the opposite (`nebola zrušená`). */
const NOT_CLOSED = /\bnebol[aoi]?\s+zru[sš]en/i;

/** True when a notice of the register says the facility is closed. */
export function skNoticeSaysClosed(...notices: unknown[]): boolean {
	const text = notices.map(clean).join(" ");
	return CLOSED.test(text) && !NOT_CLOSED.test(text);
}

/** A doctor's or another health professional's title in a name (`MUDr.`, `MDDr.`, `PhDr.`). */
const DOCTOR_TITLE = /\b(?:MUDr|MDDr|PhDr|PaedDr|Mgr)\b\.?/;

/**
 * An address as the layers write it (`Kpt.Nálepku 643/10, 96212 Detva, Slovenská republika`):
 * the street part (`Kpt.Nálepku 643/10`; none when it is only a `0` or the town again, `0,
 * Brodské`, `Banská Bystrica 0`), the postcode (`962 12`) and the post town (`Detva`).
 */
export function parseSkAddress(raw: unknown): {
	street: string | null;
	postcode: string | null;
	postTown: string | null;
} {
	const parts = clean(raw)
		.split(",")
		.map((part) => part.trim())
		.filter(Boolean);
	if (parts.length > 0 && /^slovensk[aá] republika$/i.test(parts[parts.length - 1] ?? "")) {
		parts.pop();
	}
	let postcode: string | null = null;
	let postTown: string | null = null;
	const last = parts[parts.length - 1] ?? "";
	const town = /^(\d{3}\s?\d{2})\s+(.+)$/.exec(last);
	if (town) {
		postcode = normalizeSkPostcode(town[1]);
		postTown = town[2]?.trim() || null;
		parts.pop();
	} else if (parts.length > 1 && !/\d/.test(last)) {
		postTown = last;
		parts.pop();
	}
	let street: string | null = parts.join(", ").trim() || null;
	if (street) {
		const bare = street.replace(/\s+0$/, "").trim();
		if (/^0?$/.test(bare) || (postTown && bare.toLowerCase() === postTown.toLowerCase())) {
			street = null;
		}
	}
	return { street, postcode, postTown };
}

/** The first fixed line of a phone field; a mobile number is never read (`mobiles`, the count left out). */
function fixedLine(raw: unknown): { phone: string | null; mobiles: number } {
	const numbers = phonesSk(clean(raw));
	const fixed = numbers.find((number) => !isSkMobile(number));
	return { phone: fixed ?? null, mobiles: numbers.filter(isSkMobile).length };
}

const pointOf = (longitude: unknown, latitude: unknown) => {
	const x = typeof longitude === "number" ? longitude : Number(clean(longitude));
	const y = typeof latitude === "number" ? latitude : Number(clean(latitude));
	return Number.isFinite(x) && Number.isFinite(y) && inSlovakia(x, y)
		? { longitude: Math.round(x * 1e6) / 1e6, latitude: Math.round(y * 1e6) / 1e6 }
		: { longitude: null, latitude: null };
};

/**
 * The key of a Banská Bystrica facility, whose layer numbers its providers but not its
 * facilities: ten hexadecimal digits of a hash of its provider's number, its kind, its name and
 * its address, as the layer writes them (case, accents and spaces folded). The register's rows of
 * one facility (one per contract or licence, `Ambulancia zubného lekárstva, Banská Bystrica,
 * (ANADENTAL s.r.o.)` three times at one address) share it, and are one page.
 */
export function bbskFacilityKey(
	providerId: string,
	kind: string,
	name: string,
	address: string,
): string {
	const fold = (value: string) =>
		value
			.normalize("NFD")
			.replace(/\p{Diacritic}/gu, "")
			.toLowerCase()
			.replace(/\s+/g, " ")
			.trim();
	return createHash("sha256")
		.update([providerId, kind, name, address].map(fold).join("|"))
		.digest("hex")
		.slice(0, 10);
}

function countKind(result: ParseResult, professionCode: string) {
	result.counters.kinds[professionCode] = (result.counters.kinds[professionCode] ?? 0) + 1;
}

/** Parses a layer's saved features (`{ "features": […] }`) into rows, as its source reads them. */
export function parseSkLayer(source: SkSourceId, json: string): ParseResult {
	const result = emptyResult(source);
	const data = JSON.parse(json) as { features?: Feature[] };
	if (!data || !Array.isArray(data.features)) throw new Error(`${source}: no features`);
	const features = data.features;
	result.lines = features.length;
	const seen = new Map<string, SkRow>();
	let rowsDate: number | null = null;
	for (const [index, feature] of features.entries()) {
		const lineNo = index + 1;
		const a = feature.attributes ?? {};
		const row = PARSERS[source](a, feature.geometry ?? null, lineNo, result);
		if (!row) continue;
		if (source === "ttsk-zariadenia" && typeof a.F_Dátum_aktualizácie_ === "number") {
			rowsDate = Math.max(rowsDate ?? 0, a.F_Dátum_aktualizácie_);
		}
		const key = `${row.idScheme}:${row.nationalId}`;
		const first = seen.get(key);
		if (first) {
			// Another row of the same facility (another contract at the same address): one page.
			if (!first.phone && row.phone) first.phone = row.phone;
			if (first.longitude === null && row.longitude !== null) {
				first.longitude = row.longitude;
				first.latitude = row.latitude;
			}
			skip(result, "same facility");
			continue;
		}
		seen.set(key, row);
		if (DOCTOR_TITLE.test(row.name)) result.counters.namedAfterDoctor++;
		countKind(result, row.professionCode);
		result.rows.push(row);
	}
	result.rowsDate = rowsDate === null ? null : new Date(rowsDate).toISOString().slice(0, 10);
	return result;
}

type Parser = (
	a: Record<string, unknown>,
	geometry: Feature["geometry"],
	lineNo: number,
	result: ParseResult,
) => SkRow | null;

/** A facility's kind read, or the row left out (`skipped`) or quarantined; null for both. */
function facilityProfession(
	result: ParseResult,
	lineNo: number,
	id: string,
	kind: string,
	name: string,
	searchWords: unknown,
): string | null {
	if (!kind) {
		quarantine(result, lineNo, "no kind", id);
		return null;
	}
	if (isSkLeftOutKind(kind)) {
		skip(result, "not a place patients go to");
		return null;
	}
	const profession = skProfessionOfFacilityKind(kind, name, clean(searchWords));
	if (!profession) quarantine(result, lineNo, "unknown kind", id);
	return profession;
}

const PARSERS: Readonly<Record<SkSourceId, Parser>> = {
	"bbsk-zariadenia": (a, geometry, lineNo, result) => {
		const providerId = clean(a.ProviderID);
		const name = clean(a.NAZOV_ZARIADENIA);
		const kind = clean(a.DRUH_ZARIADENIA);
		const addressLine = clean(a.AddressLine);
		const id = `${providerId}#${clean(a.OBJECTID)}`;
		if (!providerId || !name) {
			quarantine(result, lineNo, "no provider or name", id);
			return null;
		}
		if (skNoticeSaysClosed(a.UPOZORNENIE, a.POZNAMKA_NA_WEB)) {
			skip(result, "closed");
			return null;
		}
		const professionCode = facilityProfession(result, lineNo, id, kind, name, a.VYHLADAVANIE);
		if (!professionCode) return null;
		const municipality = clean(a.Municipality);
		const code = clean(a.MunicipalityCode);
		if (!municipality) {
			quarantine(result, lineNo, "no municipality", id);
			return null;
		}
		const address = parseSkAddress(addressLine);
		const { phone, mobiles } = fixedLine(a.Kontakt_Telefón);
		result.counters.mobilesLeftOut += mobiles;
		return {
			source: "bbsk-zariadenia",
			lineNo,
			idScheme: "SK-BBSK",
			nationalId: bbskFacilityKey(providerId, kind, name, addressLine),
			professionCode,
			kind,
			name,
			street: address.street,
			postcode: address.postcode ?? normalizeSkPostcode(clean(a.PostalCode)),
			postTown: address.postTown,
			municipality,
			municipalityCode: /\d{6}$/.exec(code)?.[0] ?? null,
			district: clean(a.County),
			...pointOf(geometry?.x, geometry?.y),
			phone,
		};
	},
	"bbsk-lekarne": (a, geometry, lineNo, result) => {
		const id = clean(a.LekarenID);
		const name = clean(a.NAZOV);
		const type = clean(a.TYP_LEKARNE);
		if (!/^[1-9]\d{0,8}$/.test(id) || !name) {
			quarantine(result, lineNo, "no number or name", `${id}#${clean(a.OBJECTID)}`);
			return null;
		}
		const professionCode = skProfessionOfPharmacyType(type);
		if (!professionCode) {
			quarantine(result, lineNo, "unknown type", id);
			return null;
		}
		const address = parseSkAddress(a.AddressLine);
		const { phone, mobiles } = fixedLine(a.Kontakt_Telefón);
		result.counters.mobilesLeftOut += mobiles;
		return {
			source: "bbsk-lekarne",
			lineNo,
			idScheme: "SK-BBSK-LEK",
			nationalId: id,
			professionCode,
			kind: type,
			name,
			street: address.street,
			postcode: address.postcode ?? normalizeSkPostcode(clean(a.PostalCode)),
			postTown: address.postTown,
			municipality: clean(a.Municipality),
			municipalityCode: null,
			district: clean(a.County),
			...pointOf(geometry?.x, geometry?.y),
			phone,
		};
	},
	"ttsk-zariadenia": (a, _geometry, lineNo, result) => {
		const id = clean(a.F_ID_ambulancie_);
		const name = clean(a.F_Názov_);
		const kind = clean(a.F_Druh_zariadenia_);
		if (!/^[1-9]\d{0,8}$/.test(id) || !name) {
			quarantine(result, lineNo, "no number or name", `${id}#${clean(a.ObjectId)}`);
			return null;
		}
		if (skNoticeSaysClosed(a.F_Upozornenie_, a.F_Poznámka_)) {
			skip(result, "closed");
			return null;
		}
		const professionCode = facilityProfession(result, lineNo, id, kind, name, null);
		if (!professionCode) return null;
		const address = parseSkAddress(a.F_Adresa_);
		const { phone, mobiles } = fixedLine(a.F_Telefón_);
		result.counters.mobilesLeftOut += mobiles;
		return {
			source: "ttsk-zariadenia",
			lineNo,
			idScheme: "SK-TTSK",
			nationalId: id,
			professionCode,
			kind,
			name,
			street: address.street,
			postcode: address.postcode,
			postTown: address.postTown,
			municipality: clean(a.F_Obec_mesto_),
			municipalityCode: null,
			district: clean(a.F_Okres_),
			...pointOf(a.F_Zemepisná_dĺžka_, a.F_Zemepisná_šírka_),
			phone,
		};
	},
	"ttsk-lekarne": (a, _geometry, lineNo, result) => {
		const id = clean(a.F_ID_lekárne_);
		const name = clean(a.F_názov_);
		const type = clean(a.F_typ_lekárne_);
		if (!/^[1-9]\d{0,8}$/.test(id) || !name) {
			quarantine(result, lineNo, "no number or name", `${id}#${clean(a.ObjectId)}`);
			return null;
		}
		const professionCode = skProfessionOfPharmacyType(type);
		if (!professionCode) {
			quarantine(result, lineNo, "unknown type", id);
			return null;
		}
		const address = parseSkAddress(a.F_adresa_);
		const { phone, mobiles } = fixedLine(a.F_telefón_);
		result.counters.mobilesLeftOut += mobiles;
		return {
			source: "ttsk-lekarne",
			lineNo,
			idScheme: "SK-TTSK-LEK",
			nationalId: id,
			professionCode,
			kind: type,
			name,
			street: address.street,
			postcode: address.postcode,
			postTown: address.postTown,
			municipality: clean(a.F_obec_),
			municipalityCode: null,
			district: clean(a.F_okres_),
			...pointOf(a.F_poloha_dĺžka_, a.F_poloha_šírka_),
			phone,
		};
	},
};
