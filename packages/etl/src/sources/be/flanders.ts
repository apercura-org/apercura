/**
 * Flanders' care facilities recognised by the Department of Care ("Zorgvoorzieningen erkend door
 * het Departement Zorg (gezondheidszorg en woonzorg)"), published by Digitaal Vlaanderen as points
 * of interest through its OGC API (`collections/POI/items`, `PRODUCT = 'GezondheidszorgEnWoonzorg'`),
 * monthly, under the Modellicentie voor gratis hergebruik with the credit "Bron: VAZG": one feature
 * per site and kind of care, with its WGS84 point, its name (`NAAM`) and its facility's
 * (`ALTNAAM`), its address (`STRAAT`, `HUISNUMMER`, `BUSNUMMER`, `POSTCODE`, `GEMEENTE`), its kind
 * (`POITYPE_NAAM`) and the link to its facility's record in CoBRHA, the federal database of care
 * providers (`LINK2`, `…/Cobrha/hcoid/WVG_VAZG10265`).
 *
 * Read: the general and psychiatric hospitals, care homes, psychiatric care homes, mental-health
 * centres and home nursing services (`KINDS`); the other kinds (a hospital's services, scanners and
 * emergency departments, which are its campuses' features, not places of their own; short-stay,
 * day-care and local service centres, assisted living, family care…) are counted and left out.
 * The list gives no phone, e-mail or person's name: none is read. A site is keyed by its
 * facility's CoBRHA number, with a key derived from its kind and address where the facility has
 * several sites of the kinds read (`siteKey`).
 */
import { createHash } from "node:crypto";
import { normalizeBePostcode } from "@apercura/core";
import {
	BE_CARE_HOME,
	BE_HOME_NURSING,
	BE_HOSPITAL,
	BE_MENTAL_HEALTH_CENTRE,
	BE_PSYCHIATRIC_CARE_HOME,
	BE_PSYCHIATRIC_HOSPITAL,
} from "@apercura/core/taxonomy";
import {
	type BeFacility,
	clean,
	emptyResult,
	isInBelgium,
	type ParseResult,
	quarantine,
	skip,
} from "./types";

/** The Department of Care's kinds read (`POITYPE_NAAM`), and the market's kind of each. */
export const KINDS: Readonly<Record<string, string>> = {
	AlgemeenZiekenhuis: BE_HOSPITAL,
	PsychiatrischZiekenhuis: BE_PSYCHIATRIC_HOSPITAL,
	Woonzorgcentrum: BE_CARE_HOME,
	PsychiatrischVerzorgingstehuis: BE_PSYCHIATRIC_CARE_HOME,
	CentrumGeestelijkeGezondheidszorg: BE_MENTAL_HEALTH_CENTRE,
	DienstThuisverpleging: BE_HOME_NURSING,
};

/** The OGC API's items of the product, all at once (about 5,500 features). */
export const DEFAULT_BE_VLAANDEREN_URL =
	"https://geo.api.vlaanderen.be/POI/ogc/features/collections/POI/items?f=application%2Fjson&limit=10000&filter=PRODUCT=%27GezondheidszorgEnWoonzorg%27";

type Feature = {
	geometry?: { type?: string; coordinates?: unknown } | null;
	properties?: Record<string, unknown> | null;
};

/** The facility's number in CoBRHA from its record's link (`…/hcoid/WVG_VAZG10265` → `10265`). */
export function cobrhaNumber(link: unknown): string | null {
	return /\/hcoid\/WVG_VAZG([1-9]\d{3,6})\b/.exec(clean(link))?.[1] ?? null;
}

/** Words an all-capitals name keeps in capitals: the sector's abbreviations. */
const ACRONYMS = new Set([
	"AZ",
	"AZH",
	"UZ",
	"ZNA",
	"GZA",
	"PZ",
	"PC",
	"WZC",
	"RVT",
	"PVT",
	"CGG",
	"TV",
	"DTV",
	"DVT",
	"OCMW",
	"VZW",
	"BV",
	"NV",
	"CV",
]);

/** Little words a Flemish name keeps in lowercase inside it (`Huis van Vrede`). */
const LOWERCASE = new Set(["en", "van", "der", "den", "op", "aan", "ter", "ten", "voor", "het"]);

/**
 * A name the list writes in capitals as a page prints it (`WZC DE POPULIER GERAARDSBERGEN` →
 * `WZC De Populier Geraardsbergen`, `AZH SINT-DIMPNA` → `AZH Sint-Dimpna`), its abbreviations
 * kept; a name already in mixed case is kept.
 */
export function displayCase(value: string): string {
	const text = clean(value);
	if (!/\p{Lu}/u.test(text) || text !== text.toUpperCase()) return text;
	return text
		.split(" ")
		.map((word, index) => {
			if (ACRONYMS.has(word)) return word;
			const lower = word.toLowerCase();
			if (index > 0 && LOWERCASE.has(lower)) return lower;
			return lower.replace(/(^|[-'’(])(\p{L})/gu, (_, before: string, letter: string) =>
				before === "'" || before === "’"
					? `${before}${letter}`
					: `${before}${letter.toUpperCase()}`,
			);
		})
		.join(" ");
}

/** Names that only say the kind of place, which the facility's name tells apart. */
const GENERIC =
	/^(?:centrum voor geestelijke gezondheidszorg|cgg|woonzorgcentrum|wzc|thuisverpleging)$/i;

/**
 * The name a site's page prints: its own (`WZC Acropolys`), else its facility's when its own only
 * says its kind (`Centrum voor Geestelijke Gezondheidszorg` → `CGG Zuid-Oost-Vlaanderen`); a campus
 * is named after its facility (`Campus Elim` → `Psychiatrisch Ziekenhuis Bethanië, Campus Elim`).
 */
export function siteName(own: string, facility: string): string {
	const name = displayCase(own);
	const parent = displayCase(facility);
	if (!name) return parent;
	if (GENERIC.test(name) && parent) return parent;
	if (/^campus\b/i.test(name) && parent && !name.toLowerCase().includes(parent.toLowerCase())) {
		return `${parent}, ${name.replace(/^campus/i, "Campus")}`;
	}
	return name;
}

/**
 * The key of one site of a facility with several: `s` and six hexadecimal digits of a hash of its
 * kind and address (`s3fa9c0`), so a run over the same list keeps every page.
 */
export function siteKey(kind: string, postcode: string, street: string): string {
	const address = street
		.normalize("NFD")
		.replace(/\p{Mark}/gu, "")
		.toLowerCase()
		.replace(/[^\p{L}\p{N}]+/gu, " ")
		.trim();
	return `s${createHash("sha256").update(`${kind}|${postcode}|${address}`).digest("hex").slice(0, 6)}`;
}

/** The street, number and box (`Groenebriel 1`, `Kerkstraat 12 bus 3`). */
function streetOf(properties: Record<string, unknown>): string {
	const box = clean(properties.BUSNUMMER);
	return clean(
		`${clean(properties.STRAAT)} ${clean(properties.HUISNUMMER)}${box ? ` bus ${box}` : ""}`,
	);
}

/** Reads the OGC API's answer. Throws when it is not the list (no features). */
export function parseFlanders(data: Buffer | string): ParseResult {
	const result = emptyResult("vlaanderen");
	const json = JSON.parse(typeof data === "string" ? data : data.toString("utf8")) as {
		type?: string;
		features?: Feature[];
	};
	if (json?.type !== "FeatureCollection" || !Array.isArray(json.features)) {
		throw new Error("not Flanders' list of care facilities: no feature collection");
	}
	type Draft = BeFacility & { facility: string };
	const drafts: Draft[] = [];
	const seen = new Set<string>();
	json.features.forEach((feature, index) => {
		const lineNo = index + 1;
		result.lines++;
		const properties = feature.properties ?? {};
		const kind = KINDS[clean(properties.POITYPE_NAAM)];
		if (!kind) {
			skip(result, "kind not listed");
			return;
		}
		if (clean(properties.EINDDATUM)) {
			skip(result, "closed");
			return;
		}
		const facility = cobrhaNumber(properties.LINK2);
		if (!facility) {
			quarantine(result, lineNo, "no CoBRHA number", clean(properties.POID) || String(lineNo));
			return;
		}
		const name = siteName(clean(properties.NAAM), clean(properties.ALTNAAM));
		const street = streetOf(properties);
		const postcode = normalizeBePostcode(clean(properties.POSTCODE));
		if (!name || !street || !postcode) {
			quarantine(result, lineNo, name ? "no address" : "no name", facility);
			return;
		}
		const address = `${facility}|${kind}|${postcode}|${street.toLowerCase()}`;
		if (seen.has(address)) {
			skip(result, "same site");
			return;
		}
		seen.add(address);
		const coordinates = feature.geometry?.coordinates;
		const [longitude, latitude] = Array.isArray(coordinates)
			? (coordinates as unknown[]).map(Number)
			: [Number.NaN, Number.NaN];
		const point =
			Number.isFinite(longitude) &&
			Number.isFinite(latitude) &&
			isInBelgium(longitude as number, latitude as number);
		drafts.push({
			source: "vlaanderen",
			lineNo,
			idScheme: "BE-VAZG",
			nationalId: facility,
			professionCode: kind,
			name,
			street,
			postcode,
			municipalityCode: null,
			longitude: point ? (longitude as number) : null,
			latitude: point ? (latitude as number) : null,
			phone: null,
			facility,
		});
	});
	// A facility with several sites keys each one apart.
	const sites = new Map<string, number>();
	for (const draft of drafts) sites.set(draft.facility, (sites.get(draft.facility) ?? 0) + 1);
	for (const { facility, ...row } of drafts) {
		if ((sites.get(facility) ?? 0) > 1) {
			row.nationalId = `${facility}${siteKey(row.professionCode, row.postcode, row.street)}`;
		}
		result.rows.push(row);
		result.counters.kinds[row.professionCode] =
			(result.counters.kinds[row.professionCode] ?? 0) + 1;
		if (row.longitude !== null) result.counters.withPoint++;
	}
	if (result.lines === 0) throw new Error("not Flanders' list of care facilities: no feature");
	return result;
}
