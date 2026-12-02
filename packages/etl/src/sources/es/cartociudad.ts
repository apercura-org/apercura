/**
 * Locating Spanish centres at their address with CartoCiudad's geocoder (IGN, CNIG; "CC BY 4.0
 * www.scne.es/productos.html#CartoCiudad", free for any legitimate use, commercial included, with
 * that credit: https://www.cartociudad.es/web/portal/faq). It is the fallback for the centres no
 * regional list places (`./points.ts`).
 *
 * An address is the register's own: its INE municipality, type of way, name, number and
 * postcode. Its candidates (`/geocoder/api/geocoder/candidates`) are asked for up to three
 * times, stopping at the first exact answer:
 * 1. `<type> <name> <number>, <town>` (`Avenida Madariaga 7, Bilbao`);
 * 2. `<name> <number>, <town>`, without the type, which the local language may write otherwise
 *    (`Etorbidea Madariaga`, `Rúa Bolivia`);
 * 3. `<name> <number>` within the postcode (`cod_postal_filter`).
 * Only a building entrance (`portal`) of the register's own municipality (`muniCode`) on the
 * same street is accepted: its own number at address precision, else the nearest number on the
 * same side of the street (ten numbers at most) at street precision. A candidate in another
 * municipality is never taken, so a page never moves out of the municipality the register
 * states: such an answer is counted (`otherMunicipality`) and the centre keeps its
 * municipality's point. Without a number (`S/N`, a road's kilometre) an address is not asked
 * for: a street's middle is no address.
 *
 * Answers are cached in `directory.geocode_cache` (provider `cartociudad`, keyed
 * `es:<INE>|<type>|<name>|<number>|<postcode>`) as they come, a few hundred at a time, so a run
 * that is stopped (a redeploy, a timeout) loses at most the last batch and the next run goes on
 * from there; a weekly run asks only for the addresses it has not seen. An address found nowhere
 * is cached too and asked again after 90 days. Four requests in flight at once (the service
 * publishes no rate limit), each retried on a 429 or a server error; after ten failed addresses
 * in a row the service is taken as down and the run stops asking.
 *
 * Offline (`--source-dir` with `cartociudad.json`), the answers are read from that file (the
 * candidates of each query) and nothing is cached.
 */
import type { Sql } from "../../lib/db";
import { sleep, USER_AGENT } from "../../lib/files";
import { ES_WAY_TYPES, esTownName } from "./names";

/** CartoCiudad's geocoder (`ETL_ES_CARTOCIUDAD_URL`). */
export const DEFAULT_CARTOCIUDAD_URL = "https://www.cartociudad.es/geocoder/api/geocoder";

/** The cache's provider. */
export const CARTOCIUDAD_PROVIDER = "cartociudad";

/** Requests in flight at once. */
export const CARTOCIUDAD_CONCURRENCY = 4;
/** An address found nowhere is asked again after this many days. */
const MISS_DAYS = 90;
/** Answers written to the cache at once, as they come. */
const FLUSH_EVERY = 200;
/** Addresses in a row whose lookup failed (after its retries) before the service is taken as down. */
const MAX_FAILURES_IN_A_ROW = 10;
/** How far the nearest number may be from the register's, on the same side of the street. */
const MAX_NUMBER_GAP = 10;

/** An address of the register to locate. */
export type EsAddress = {
	/** INE municipality code, five digits (`48020`). */
	municipality: string;
	/** The municipality as the register writes it (`Rozas de Madrid, Las`). */
	city: string;
	postcode: string | null;
	/** The register's type of way (`AVDA`). */
	wayType: string;
	/** The way's name as the register writes it (`MADARIAGA`). */
	wayName: string;
	/** The house number, or null (`S/N`, a kilometre). */
	number: number | null;
};

/** Where an address is. */
export type EsLocation = {
	longitude: number;
	latitude: number;
	/** `address`: its own entrance; `street`: the nearest number on the same side. */
	precision: "address" | "street";
	/** The municipality of the answer (`muniCode`): always the register's. */
	municipality: string;
	/** CartoCiudad's address of the entrance (`CALLE PONENT 15, Bon Any (Mutxamel)`). */
	label: string | null;
};

/** A candidate of the geocoder, as far as it is read. */
export type CartoCandidate = {
	type?: string;
	address?: string;
	muniCode?: string;
	portalNumber?: number | null;
	lat?: number;
	lng?: number;
};

/** The answer for one address: a location, or why there is none. */
export type EsLookupResult =
	| { location: EsLocation; otherMunicipality: false }
	| { location: null; otherMunicipality: boolean };

/** Asks the geocoder for one query's candidates. */
export type CandidatesFetcher = (
	query: string,
	postcode: string | null,
) => Promise<readonly CartoCandidate[]>;

/** Spain's extent with the Canary Islands, Ceuta and Melilla. */
const BOUNDS = { minLat: 27.4, maxLat: 44.0, minLng: -18.3, maxLng: 4.5 };

export const insideSpain = (longitude: number, latitude: number) =>
	Number.isFinite(longitude) &&
	Number.isFinite(latitude) &&
	latitude > BOUNDS.minLat &&
	latitude < BOUNDS.maxLat &&
	longitude > BOUNDS.minLng &&
	longitude < BOUNDS.maxLng;

/** Words of a street name that say nothing of which street it is. */
const STOP_WORDS = new Set([
	"DE",
	"DEL",
	"LA",
	"LAS",
	"LOS",
	"EL",
	"Y",
	"E",
	"I",
	"A",
	"O",
	"OS",
	"AS",
	"DO",
	"DA",
	"DOS",
	"DAS",
	"D",
	"L",
	"LES",
	"ELS",
	"SA",
	"SES",
	"ES",
	"EN",
	"AL",
]);

/** Abbreviations of the register's street names, spelled out as the geocoder writes them. */
const ABBREVIATIONS: Readonly<Record<string, string>> = {
	DR: "DOCTOR",
	DRA: "DOCTORA",
	PO: "PASEO",
	MA: "MARIA",
	STA: "SANTA",
	STO: "SANTO",
	SN: "SAN",
	AVDA: "AVENIDA",
	AV: "AVENIDA",
	PZA: "PLAZA",
	CL: "CALLE",
	CTRA: "CARRETERA",
	GRAL: "GENERAL",
	PROF: "PROFESOR",
	NTRA: "NUESTRA",
	SRA: "SENORA",
};

/** Every type of way, as words: dropped when comparing two street names. */
const WAY_WORDS = new Set([
	...Object.keys(ES_WAY_TYPES),
	...Object.values(ES_WAY_TYPES).flatMap((label) => fold(label).split(" ")),
	"CARRER",
	"RUA",
	"KALEA",
	"ETORBIDEA",
	"AVINGUDA",
	"PLACA",
	"PASSEIG",
	"TRAVESSERA",
	"CAMI",
	"ESTRADA",
	"PLAZUELA",
	"TRAVESSIA",
	"ENPARANTZA",
	"BIDEA",
	"PASALEKUA",
]);

/**
 * A text in capitals without accents, punctuation as spaces; an ordinal's sign is dropped after
 * a digit (`1º`) and read as its letter after one (`Pº`, `Mª`: `PO`, `MA`, then spelled out).
 */
export function fold(value: string): string {
	return repairMojibake(value)
		.replace(/(\d)[ºª°]/g, "$1")
		.replace(/[º°]/g, "O")
		.replace(/ª/g, "A")
		.normalize("NFD")
		.replace(/\p{M}/gu, "")
		.toUpperCase()
		.replace(/[^A-Z0-9]+/g, " ")
		.trim();
}

/** UTF-8 read as Latin-1 (`UHAGÃ³N`), as some rows of the register are: decoded back. */
export function repairMojibake(value: string): string {
	if (!/[ÃÂ][\u0080-ÿ]/.test(value)) return value;
	const repaired = Buffer.from(value, "latin1").toString("utf8");
	return repaired.includes("�") ? value : repaired;
}

/** A way's name as asked for: abbreviations spelled out, a trailing qualifier dropped. */
export function queryName(wayName: string): string {
	// `ALCALDE FELIPE UHAGON , CALLE/KALEA`, `SAN MARTIN ( KL/CL )`: the name before them.
	const head = repairMojibake(wayName)
		.split(/\s,\s|\(\s*[A-Z]{1,3}\s*\/\s*[A-Z]{1,3}\s*\)/i)[0]
		?.trim();
	const words = fold(head ?? "")
		.split(" ")
		.filter(Boolean)
		.map((word) => ABBREVIATIONS[word] ?? word);
	return words.join(" ");
}

/** The words that tell a street from another (no type of way, no particle, no number). */
export function streetWords(name: string): Set<string> {
	return new Set(
		fold(name)
			.split(" ")
			.map((word) => ABBREVIATIONS[word] ?? word)
			.filter(
				(word) => word && !STOP_WORDS.has(word) && !WAY_WORDS.has(word) && !/^\d+$/.test(word),
			),
	);
}

/**
 * The street of a candidate's address, without its town and its number: `CALLE ALCALA 10,
 * Madrid`, `KALEA ARIZNABARRA 3 (Vitoria-Gasteiz)` and `CALLEJA, CALLEJON ENMEDIO 19, Castelló`
 * give `CALLE ALCALA`, `KALEA ARIZNABARRA` and `CALLEJA CALLEJON ENMEDIO`.
 */
export function candidateStreet(address: string): string {
	let text = address.trim();
	// A town in brackets at the end (` (Vitoria-Gasteiz)`).
	const open = text.endsWith(")") ? text.lastIndexOf("(") : -1;
	if (open > 0) text = text.slice(0, open).trim();
	// The number is the last number: what follows it is the town (`, Madrid`).
	const words = text.split(" ").filter(Boolean);
	let number = -1;
	for (let index = words.length - 1; index > 0; index--) {
		if (/^\d+,?$/.test(words[index] ?? "")) {
			number = index;
			break;
		}
	}
	const street = number > 0 ? words.slice(0, number).join(" ") : (text.split(",")[0] ?? "");
	return street.replaceAll(",", " ").trim();
}

/**
 * The street and number a health service's place name gives in brackets (`CLINICA DENTAL
 * LLORENTE [CALLE ENMEDIO 91], Castelló de la Plana`), or null.
 */
export function bracketAddress(address: string): { street: string; number: number } | null {
	const open = address.indexOf("[");
	const close = open >= 0 ? address.indexOf("]", open) : -1;
	if (close < 0) return null;
	const words = address
		.slice(open + 1, close)
		.split(" ")
		.filter(Boolean);
	let last = words.length - 1;
	// A letter after the number (`91 B`).
	if (last > 0 && /^[A-Z]$/i.test(words[last] ?? "")) last--;
	const number = words[last] ?? "";
	if (last < 1 || !/^\d{1,5}$/.test(number)) return null;
	return { street: words.slice(0, last).join(" "), number: Number(number) };
}

/**
 * How well a candidate's street (`CALLE ALCALA DE GUADAIRA 10, Madrid`) names the register's
 * (`ALCALA`): every word of the register's name must be in it; then the share of words in
 * common (Jaccard), 1 for the same street. 0 when a word is missing.
 */
export function streetScore(registerName: string, candidateAddress: string): number {
	const wanted = streetWords(registerName);
	// The candidate's street, without its town (`, Madrid`, ` (Vitoria-Gasteiz)`) and its number.
	const street = candidateStreet(candidateAddress);
	// A bilingual name (`PONENT / PONIENTE`) matches either half.
	const halves = street.split("/").map((half) => streetWords(half));
	const all = streetWords(street.replace(/\//g, " "));
	let best = 0;
	for (const words of [all, ...halves]) {
		if (wanted.size === 0 || words.size === 0) continue;
		if (![...wanted].every((word) => words.has(word))) continue;
		const union = new Set([...wanted, ...words]).size;
		best = Math.max(best, wanted.size / union);
	}
	return best;
}

/** The house number of the register's `Número Vía` (`15`, `15-17`, `15 B`), or null (`S/N`, `KM 3`, `0`). */
export function esHouseNumber(raw: string): number | null {
	const value = raw.trim();
	if (/^K/i.test(value)) return null;
	const match = /^(\d{1,5})/.exec(value);
	const number = match ? Number(match[1]) : 0;
	return number > 0 ? number : null;
}

/** Whether an address can be asked for: a number and a street name. */
export const geocodable = (address: EsAddress) =>
	address.number !== null && queryName(address.wayName) !== "";

/** The cache key of an address. */
export function esAddressKey(address: EsAddress): string {
	return [
		`es:${address.municipality}`,
		fold(address.wayType),
		queryName(address.wayName),
		address.number ?? "",
		address.postcode ?? "",
	].join("|");
}

/** The queries of an address, in the order they are asked. */
export function esQueries(address: EsAddress): { query: string; postcode: string | null }[] {
	if (address.number === null) return [];
	const name = queryName(address.wayName);
	if (!name) return [];
	const town = esTownName(address.city);
	const type = ES_WAY_TYPES[address.wayType.trim().toUpperCase()];
	const typed = type && !name.startsWith(`${fold(type)} `) ? `${fold(type)} ${name}` : name;
	const queries: { query: string; postcode: string | null }[] = [
		{ query: `${typed} ${address.number}, ${town}`, postcode: null },
	];
	if (typed !== name) queries.push({ query: `${name} ${address.number}, ${town}`, postcode: null });
	if (address.postcode)
		queries.push({ query: `${name} ${address.number}`, postcode: address.postcode });
	return queries;
}

/** The best entrance of one query's candidates for an address, exact or nearest, or null. */
export function pickCandidate(
	address: EsAddress,
	candidates: readonly CartoCandidate[],
): { location: EsLocation | null; otherMunicipality: boolean } {
	let exact: { candidate: CartoCandidate; score: number } | null = null;
	let near: { candidate: CartoCandidate; gap: number; score: number } | null = null;
	let otherMunicipality = false;
	const number = address.number;
	if (number === null) return { location: null, otherMunicipality };
	for (const candidate of candidates) {
		if (typeof candidate.lat !== "number" || typeof candidate.lng !== "number") continue;
		if (!insideSpain(candidate.lng, candidate.lat)) continue;
		// An entrance (`portal`), or a health service's place name that gives its entrance in
		// brackets (the IGN's own point of a registered centre).
		const bracket = candidate.type === "toponimo" ? bracketAddress(candidate.address ?? "") : null;
		if (candidate.type !== "portal" && !bracket) continue;
		const score = bracket
			? streetScore(address.wayName, bracket.street)
			: streetScore(address.wayName, candidate.address ?? "");
		if (score < 0.5) continue;
		const portal = bracket ? bracket.number : (candidate.portalNumber ?? null);
		if (portal === null) continue;
		if (candidate.muniCode !== address.municipality) {
			if (portal === number) otherMunicipality = true;
			continue;
		}
		if (portal === number) {
			if (!exact || score > exact.score) exact = { candidate, score };
			continue;
		}
		const gap = Math.abs(portal - number);
		if (gap % 2 !== 0 || gap > MAX_NUMBER_GAP) continue;
		if (!near || score > near.score || (score === near.score && gap < near.gap)) {
			near = { candidate, gap, score };
		}
	}
	const chosen = exact?.candidate ?? near?.candidate;
	if (!chosen || typeof chosen.lat !== "number" || typeof chosen.lng !== "number") {
		return { location: null, otherMunicipality };
	}
	return {
		location: {
			longitude: chosen.lng,
			latitude: chosen.lat,
			precision: exact ? "address" : "street",
			municipality: address.municipality,
			label: chosen.address ?? null,
		},
		otherMunicipality: false,
	};
}

/** Locates one address with `fetchCandidates`: the first exact answer, else the nearest number. */
export async function lookupEsAddress(
	address: EsAddress,
	fetchCandidates: CandidatesFetcher,
): Promise<EsLookupResult> {
	let nearest: EsLocation | null = null;
	let otherMunicipality = false;
	for (const { query, postcode } of esQueries(address)) {
		const picked = pickCandidate(address, await fetchCandidates(query, postcode));
		if (picked.location?.precision === "address") {
			return { location: picked.location, otherMunicipality: false };
		}
		nearest ??= picked.location;
		otherMunicipality ||= picked.otherMunicipality;
	}
	return nearest
		? { location: nearest, otherMunicipality: false }
		: { location: null, otherMunicipality };
}

/** A GET of the geocoder, retried on a 429, a server error or a network error; null when empty. */
async function cartociudadGet(url: URL, fetchFn: typeof fetch): Promise<unknown> {
	const attempts = 4;
	for (let attempt = 1; ; attempt++) {
		let response: Response;
		try {
			response = await fetchFn(url, {
				headers: { "user-agent": USER_AGENT, accept: "application/json" },
				signal: AbortSignal.timeout(30_000),
			});
		} catch (error) {
			if (attempt >= attempts) throw error;
			await sleep(1_000 * 2 ** attempt);
			continue;
		}
		if (response.ok) {
			const text = (await response.text()).trim();
			return text ? (JSON.parse(text) as unknown) : null;
		}
		await response.body?.cancel();
		if ((response.status !== 429 && response.status < 500) || attempt >= attempts) {
			throw new Error(`CartoCiudad answered ${response.status}`);
		}
		await sleep(1_000 * 2 ** attempt);
	}
}

/** A base address without its trailing slashes (a loop: no regular expression on a setting). */
function withoutTrailingSlashes(url: string): string {
	let end = url.length;
	while (end > 0 && url[end - 1] === "/") end--;
	return url.slice(0, end);
}

/** The candidates of the live geocoder. */
export function cartociudadFetcher(
	baseUrl: string,
	fetchFn: typeof fetch = fetch,
): CandidatesFetcher {
	return async (query, postcode) => {
		const url = new URL(`${withoutTrailingSlashes(baseUrl)}/candidates`);
		url.searchParams.set("q", query);
		url.searchParams.set("limit", "10");
		if (postcode) url.searchParams.set("cod_postal_filter", postcode);
		const body = await cartociudadGet(url, fetchFn);
		return Array.isArray(body) ? (body as CartoCandidate[]) : [];
	};
}

/** The municipality (INE code) of the entrance nearest a point, or null when there is none. */
export type ReverseFetcher = (longitude: number, latitude: number) => Promise<string | null>;

/** The live geocoder's reverse lookup (`reverseGeocode`): the nearest entrance's `muniCode`. */
export function cartociudadReverse(baseUrl: string, fetchFn: typeof fetch = fetch): ReverseFetcher {
	return async (longitude, latitude) => {
		const url = new URL(`${withoutTrailingSlashes(baseUrl)}/reverseGeocode`);
		url.searchParams.set("lon", longitude.toFixed(6));
		url.searchParams.set("lat", latitude.toFixed(6));
		const body = (await cartociudadGet(url, fetchFn)) as { muniCode?: unknown } | null;
		return typeof body?.muniCode === "string" && /^\d{5}$/.test(body.muniCode)
			? body.muniCode
			: null;
	};
}

/** The answers of the fixture `cartociudad.json`. */
export type CartoFixture = {
	/** Candidates by `<query>|<postcode>` (a query it does not hold has none). */
	candidates?: Readonly<Record<string, readonly CartoCandidate[]>>;
	/** The municipality of the nearest entrance by `<longitude>,<latitude>` (six decimals). */
	reverse?: Readonly<Record<string, string | null>>;
};

/** The fixture's candidates. */
export function fixtureFetcher(fixture: CartoFixture): CandidatesFetcher {
	return async (query, postcode) => fixture.candidates?.[`${query}|${postcode ?? ""}`] ?? [];
}

/** The fixture's reverse lookups. */
export function fixtureReverse(fixture: CartoFixture): ReverseFetcher {
	return async (longitude, latitude) =>
		fixture.reverse?.[`${longitude.toFixed(6)},${latitude.toFixed(6)}`] ?? null;
}

/** The cache's provider of the reverse lookups. */
export const CARTOCIUDAD_REVERSE_PROVIDER = "cartociudad-reverse";

/**
 * The municipality of the entrance nearest each point (by `<longitude>,<latitude>` at six
 * decimals): from the cache (a point's answer does not age), else asked, one request at a time
 * per worker. A point whose lookup failed is absent.
 */
export async function reverseMunicipalities(
	points: readonly { longitude: number; latitude: number }[],
	fetchReverse: ReverseFetcher,
	sql: Sql | null,
	concurrency = CARTOCIUDAD_CONCURRENCY,
): Promise<{ municipalities: Map<string, string | null>; asked: number; failed: number }> {
	const key = (point: { longitude: number; latitude: number }) =>
		`${point.longitude.toFixed(6)},${point.latitude.toFixed(6)}`;
	const unique = new Map(points.map((point) => [key(point), point]));
	const municipalities = new Map<string, string | null>();
	if (sql && unique.size > 0) {
		const rows = await sql<{ key: string; citycode: string | null }[]>`
			SELECT substr(address_key, 8) AS key, result_citycode AS citycode
			FROM directory.geocode_cache
			WHERE provider = ${CARTOCIUDAD_REVERSE_PROVIDER}
				AND address_key = ANY (${[...unique.keys()].map((point) => `es-rev:${point}`)}::text[])
		`;
		for (const row of rows) municipalities.set(row.key, row.citycode);
	}
	const missing = [...unique].filter(([point]) => !municipalities.has(point));
	const answers: { address_key: string; result_citycode: string | null }[] = [];
	let failed = 0;
	let next = 0;
	const worker = async () => {
		while (next < missing.length) {
			const entry = missing[next++];
			if (!entry) break;
			const [point, { longitude, latitude }] = entry;
			try {
				const code = await fetchReverse(longitude, latitude);
				municipalities.set(point, code);
				answers.push({ address_key: `es-rev:${point}`, result_citycode: code });
			} catch {
				failed++;
			}
		}
	};
	await Promise.all(Array.from({ length: Math.min(concurrency, missing.length) }, worker));
	if (sql && answers.length > 0) {
		await sql`
			INSERT INTO directory.geocode_cache AS c (address_key, result_citycode, provider, geocoded_at)
			SELECT r.address_key, r.result_citycode, ${CARTOCIUDAD_REVERSE_PROVIDER}, now()
			FROM jsonb_to_recordset(${JSON.stringify(answers)}::text::jsonb) AS r (
				address_key text, result_citycode text
			)
			ON CONFLICT (address_key) DO UPDATE SET
				result_citycode = excluded.result_citycode,
				provider = excluded.provider,
				geocoded_at = excluded.geocoded_at
		`;
	}
	return { municipalities, asked: answers.length, failed };
}

export type GeocodeStats = {
	/** Distinct addresses to locate (with a number). */
	addresses: number;
	/** Of which answered from the cache (a recent miss included). */
	cached: number;
	/** Asked in this run. */
	asked: number;
	/** Left for a later run: over `--geocode-limit`, or the service was down. */
	pending: number;
	atAddress: number;
	atStreet: number;
	notFound: number;
	/** Found only in another municipality: not used, the centre stays in the register's. */
	otherMunicipality: number;
	/** Seconds spent asking. */
	seconds: number;
};

type CacheRow = {
	key: string;
	latitude: number | null;
	longitude: number | null;
	precision: string | null;
	citycode: string | null;
	label: string | null;
	resultType: string | null;
	fresh: boolean;
};

/** What a cache row says of an address: a location, a miss (and whether elsewhere), or nothing. */
function fromCache(row: CacheRow): EsLookupResult | undefined {
	if (row.latitude === null || row.longitude === null) {
		if (!row.fresh) return undefined;
		return { location: null, otherMunicipality: row.resultType === "other-municipality" };
	}
	return {
		location: {
			longitude: row.longitude,
			latitude: row.latitude,
			precision: row.precision === "address" ? "address" : "street",
			municipality: row.citycode ?? "",
			label: row.label,
		},
		otherMunicipality: false,
	};
}

/**
 * Locates every address once: from the cache where it holds the address (a miss younger than
 * 90 days included), else with `fetchCandidates`, in the order of their keys (municipality
 * first), at most `limit` of them; answers are written to the cache as they come when `sql` is
 * given. An address left unasked (the limit, the service down) is absent from the result.
 */
export async function geocodeEsAddresses(
	addresses: readonly EsAddress[],
	fetchCandidates: CandidatesFetcher,
	sql: Sql | null,
	{
		limit = null,
		concurrency = CARTOCIUDAD_CONCURRENCY,
		log = () => {},
	}: { limit?: number | null; concurrency?: number; log?: (message: string) => void } = {},
): Promise<{
	results: Map<string, EsLookupResult>;
	stats: GeocodeStats;
	unavailable: string | null;
}> {
	const unique = new Map<string, EsAddress>();
	for (const address of addresses) {
		if (geocodable(address)) unique.set(esAddressKey(address), address);
	}
	const results = new Map<string, EsLookupResult>();
	const stats: GeocodeStats = {
		addresses: unique.size,
		cached: 0,
		asked: 0,
		pending: 0,
		atAddress: 0,
		atStreet: 0,
		notFound: 0,
		otherMunicipality: 0,
		seconds: 0,
	};
	if (sql && unique.size > 0) {
		const keys = [...unique.keys()];
		for (let index = 0; index < keys.length; index += 10_000) {
			const rows = await sql<CacheRow[]>`
				SELECT address_key AS key, latitude, longitude, precision, result_citycode AS citycode,
					result_label AS label, result_type AS "resultType",
					(geocoded_at > now() - make_interval(days => ${MISS_DAYS})) AS fresh
				FROM directory.geocode_cache
				WHERE provider = ${CARTOCIUDAD_PROVIDER}
					AND address_key = ANY (${keys.slice(index, index + 10_000)}::text[])
			`;
			for (const row of rows) {
				const result = fromCache(row);
				if (result) results.set(row.key, result);
			}
		}
		stats.cached = results.size;
	}
	const missing = [...unique]
		.filter(([key]) => !results.has(key))
		.sort(([a], [b]) => (a < b ? -1 : 1));
	const toAsk = limit === null ? missing : missing.slice(0, Math.max(0, limit));
	const pending: { key: string; result: EsLookupResult }[] = [];
	const flush = async () => {
		if (!sql || pending.length === 0) return;
		const rows = pending.splice(0).map(({ key, result }) => ({
			address_key: key,
			latitude: result.location?.latitude ?? null,
			longitude: result.location?.longitude ?? null,
			result_type: result.location
				? "portal"
				: result.otherMunicipality
					? "other-municipality"
					: null,
			result_citycode: result.location?.municipality ?? null,
			precision: result.location?.precision ?? null,
			result_label: result.location?.label ?? null,
		}));
		await sql`
			INSERT INTO directory.geocode_cache AS c (
				address_key, latitude, longitude, result_type, result_citycode, precision, result_label,
				provider, geocoded_at
			)
			SELECT r.address_key, r.latitude, r.longitude, r.result_type, r.result_citycode,
				r.precision, r.result_label, ${CARTOCIUDAD_PROVIDER}, now()
			FROM jsonb_to_recordset(${JSON.stringify(rows)}::text::jsonb) AS r (
				address_key text, latitude double precision, longitude double precision,
				result_type text, result_citycode text, precision text, result_label text
			)
			ON CONFLICT (address_key) DO UPDATE SET
				latitude = excluded.latitude,
				longitude = excluded.longitude,
				result_type = excluded.result_type,
				result_citycode = excluded.result_citycode,
				precision = excluded.precision,
				result_label = excluded.result_label,
				provider = excluded.provider,
				geocoded_at = excluded.geocoded_at
		`;
	};
	let next = 0;
	let failuresInARow = 0;
	let unavailable: string | null = null;
	let flushing: Promise<void> = Promise.resolve();
	const started = performance.now();
	const worker = async () => {
		while (next < toAsk.length && unavailable === null) {
			const entry = toAsk[next++];
			if (!entry) break;
			const [key, address] = entry;
			let result: EsLookupResult;
			try {
				result = await lookupEsAddress(address, fetchCandidates);
				failuresInARow = 0;
			} catch (error) {
				failuresInARow++;
				if (failuresInARow >= MAX_FAILURES_IN_A_ROW) {
					unavailable = error instanceof Error ? error.message : String(error);
				}
				continue;
			}
			results.set(key, result);
			pending.push({ key, result });
			stats.asked++;
			if (pending.length >= FLUSH_EVERY) {
				flushing = flushing.then(flush);
				await flushing;
			}
			if (stats.asked % 1_000 === 0) {
				const seconds = (performance.now() - started) / 1000;
				log(
					`CartoCiudad: ${stats.asked} of ${toAsk.length} addresses asked (${(stats.asked / seconds).toFixed(1)} a second)`,
				);
			}
		}
	};
	await Promise.all(Array.from({ length: Math.min(concurrency, toAsk.length) }, worker));
	await flushing;
	await flush();
	stats.seconds = Math.round((performance.now() - started) / 1000);
	for (const key of unique.keys()) {
		const result = results.get(key);
		if (!result) stats.pending++;
		else if (result.location?.precision === "address") stats.atAddress++;
		else if (result.location) stats.atStreet++;
		else if (result.otherMunicipality) stats.otherMunicipality++;
		else stats.notFound++;
	}
	return { results, stats, unavailable };
}
