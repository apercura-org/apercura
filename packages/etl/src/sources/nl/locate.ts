/**
 * Locating the Dutch places of care at their address: the Key Register of Addresses and
 * Buildings (Basisregistratie Adressen en Gebouwen, BAG, Kadaster, CC0 1.0), read through PDOK's
 * location server (Locatieserver, `free` API). An address is asked for by its postcode and house
 * number (`postcode:1431LA AND huisnummer:1`, type `adres`): the answer is the address's point
 * (address precision: a map pin), its municipality's CBS code (`0358`) and its town
 * (woonplaats). An address the register does not know (a typo, a new building) falls back to its
 * postcode (type `postcode`): the centre of the six-character postcode, a stretch of one street
 * (street precision), with the same municipality and town.
 *
 * Answers are cached in `directory.geocode_cache` (provider `pdok`, keyed `nl:1431LA:1`), so a
 * weekly run asks only for the addresses it has not seen: about 2,200 on the first run, a few
 * afterwards. An address found nowhere is cached too, and asked again after 30 days. One request
 * at a time per worker, four workers, each retried on a 429 or a server error.
 *
 * Offline (`--source-dir`), the answers are read from `pdok.json` (an array of the location
 * server's documents) and nothing is cached.
 */
import type { Sql } from "../../lib/db";
import { sleep, USER_AGENT } from "../../lib/files";

/** PDOK's location server, the `free` search (`ETL_NL_PDOK_URL`). */
export const DEFAULT_PDOK_URL = "https://api.pdok.nl/bzk/locatieserver/search/v3_1/free";

/** Requests in flight at once. */
const CONCURRENCY = 4;
/** An address found nowhere is asked again after this many days. */
const MISS_DAYS = 30;

/** An address to locate: its postcode (`1431 LA`) and house number. */
export type NlAddress = { postcode: string; houseNumber: number | null };

/** Where an address is. */
export type NlLocation = {
	longitude: number;
	latitude: number;
	/** `address`: the BAG address's point; `street`: its six-character postcode's centre. */
	precision: "address" | "street";
	/** The municipality's CBS code (`0358`), when the register gives it. */
	municipality: string | null;
	/** The town (woonplaats) as the register names it (`Aalsmeer`). */
	town: string | null;
};

/** A document of the location server, as far as it is read. */
export type PdokDoc = {
	type?: string;
	postcode?: string;
	huisnummer?: number;
	centroide_ll?: string;
	gemeentecode?: string;
	woonplaatsnaam?: string;
};

/** The cache key of an address (`nl:1431LA:1`, `nl:1431LA:` without a number). */
export function addressCacheKey(address: NlAddress): string {
	return `nl:${address.postcode.replace(/\s/g, "")}:${address.houseNumber ?? ""}`;
}

/** The point of a document (`POINT(4.751 52.266)`), inside the European Netherlands, or null. */
export function pointOf(wkt: string | undefined): { longitude: number; latitude: number } | null {
	const match = /^POINT\s*\(\s*(-?[\d.]+)\s+(-?[\d.]+)\s*\)$/i.exec((wkt ?? "").trim());
	if (!match) return null;
	const longitude = Number(match[1]);
	const latitude = Number(match[2]);
	const inside = longitude > 3.2 && longitude < 7.3 && latitude > 50.7 && latitude < 53.6;
	return inside ? { longitude, latitude } : null;
}

/** A document as a location, at the precision its type gives, or null without a point. */
export function locationOf(doc: PdokDoc | undefined): NlLocation | null {
	const point = pointOf(doc?.centroide_ll);
	if (!doc || !point) return null;
	return {
		...point,
		precision: doc.type === "adres" ? "address" : "street",
		municipality: /^\d{4}$/.test(doc.gemeentecode ?? "") ? (doc.gemeentecode ?? null) : null,
		town: doc.woonplaatsnaam?.trim() || null,
	};
}

/** Asks the location server for one address, then its postcode. */
export type NlLookup = (address: NlAddress) => Promise<NlLocation | null>;

/** The lookup of the live location server, retried on a 429 or a server error. */
export function pdokLookup(baseUrl: string, fetchFn: typeof fetch = fetch): NlLookup {
	const ask = async (query: string, type: string): Promise<PdokDoc | undefined> => {
		const url = new URL(baseUrl);
		url.searchParams.set("q", query);
		url.searchParams.set("fq", `type:${type}`);
		url.searchParams.set("rows", "1");
		url.searchParams.set("fl", "type,postcode,huisnummer,centroide_ll,gemeentecode,woonplaatsnaam");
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
				const body = (await response.json()) as { response?: { docs?: PdokDoc[] } };
				return body.response?.docs?.[0];
			}
			await response.body?.cancel();
			if ((response.status !== 429 && response.status < 500) || attempt >= attempts) {
				throw new Error(`PDOK's location server answered ${response.status} (${query})`);
			}
			await sleep(1_000 * 2 ** attempt);
		}
	};
	return async (address) => {
		const postcode = address.postcode.replace(/\s/g, "");
		if (address.houseNumber !== null) {
			const found = locationOf(
				await ask(`postcode:${postcode} AND huisnummer:${address.houseNumber}`, "adres"),
			);
			if (found) return found;
		}
		return locationOf(await ask(`postcode:${postcode}`, "postcode"));
	};
}

/** The lookup of a fixture: the location server's documents, read from `pdok.json`. */
export function fixtureLookup(docs: readonly PdokDoc[]): NlLookup {
	return async (address) => {
		const postcode = address.postcode.replace(/\s/g, "");
		const byAddress = docs.find(
			(doc) =>
				doc.type === "adres" &&
				doc.postcode === postcode &&
				address.houseNumber !== null &&
				doc.huisnummer === address.houseNumber,
		);
		return (
			locationOf(byAddress) ??
			locationOf(docs.find((doc) => doc.type === "postcode" && doc.postcode === postcode))
		);
	};
}

export type LocateStats = {
	addresses: number;
	cached: number;
	asked: number;
	atAddress: number;
	atPostcode: number;
	notFound: number;
};

type CacheRow = {
	key: string;
	latitude: number | null;
	longitude: number | null;
	precision: string | null;
	citycode: string | null;
	city: string | null;
	fresh: boolean;
};

/**
 * Locates every address once: from the cache where it holds the address (a miss younger than
 * 30 days included), else by `lookup`, whose answers are cached when `sql` is given.
 */
export async function locateAddresses(
	addresses: readonly NlAddress[],
	lookup: NlLookup,
	sql: Sql | null,
	log: (message: string) => void = () => {},
): Promise<{ locations: Map<string, NlLocation | null>; stats: LocateStats }> {
	const unique = new Map<string, NlAddress>();
	for (const address of addresses) unique.set(addressCacheKey(address), address);
	const locations = new Map<string, NlLocation | null>();
	const stats: LocateStats = {
		addresses: unique.size,
		cached: 0,
		asked: 0,
		atAddress: 0,
		atPostcode: 0,
		notFound: 0,
	};
	if (sql && unique.size > 0) {
		const rows = await sql<CacheRow[]>`
			SELECT address_key AS key, latitude, longitude, precision, result_citycode AS citycode,
				result_city AS city, (geocoded_at > now() - make_interval(days => ${MISS_DAYS})) AS fresh
			FROM directory.geocode_cache
			WHERE provider = 'pdok' AND address_key = ANY (${[...unique.keys()]}::text[])
		`;
		for (const row of rows) {
			if (row.latitude === null || row.longitude === null) {
				if (row.fresh) locations.set(row.key, null);
				continue;
			}
			locations.set(row.key, {
				longitude: row.longitude,
				latitude: row.latitude,
				precision: row.precision === "address" ? "address" : "street",
				municipality: row.citycode,
				town: row.city,
			});
		}
		stats.cached = locations.size;
	}
	const missing = [...unique].filter(([key]) => !locations.has(key));
	const answers: { key: string; location: NlLocation | null }[] = [];
	let next = 0;
	const worker = async () => {
		while (next < missing.length) {
			const entry = missing[next++];
			if (!entry) break;
			const [key, address] = entry;
			const location = await lookup(address);
			locations.set(key, location);
			answers.push({ key, location });
			stats.asked++;
			if (stats.asked % 250 === 0) log(`located ${stats.asked} of ${missing.length} addresses`);
		}
	};
	await Promise.all(Array.from({ length: Math.min(CONCURRENCY, missing.length) }, worker));
	if (sql && answers.length > 0) {
		const rows = answers.map(({ key, location }) => ({
			address_key: key,
			latitude: location?.latitude ?? null,
			longitude: location?.longitude ?? null,
			result_type: location ? (location.precision === "address" ? "adres" : "postcode") : null,
			result_citycode: location?.municipality ?? null,
			precision: location?.precision ?? null,
			result_city: location?.town ?? null,
		}));
		for (let index = 0; index < rows.length; index += 1_000) {
			await sql`
				INSERT INTO directory.geocode_cache AS c (
					address_key, latitude, longitude, result_type, result_citycode, precision, result_city,
					provider, geocoded_at
				)
				SELECT r.address_key, r.latitude, r.longitude, r.result_type, r.result_citycode,
					r.precision, r.result_city, 'pdok', now()
				FROM jsonb_to_recordset(${JSON.stringify(rows.slice(index, index + 1_000))}::text::jsonb) AS r (
					address_key text, latitude double precision, longitude double precision,
					result_type text, result_citycode text, precision text, result_city text
				)
				ON CONFLICT (address_key) DO UPDATE SET
					latitude = excluded.latitude,
					longitude = excluded.longitude,
					result_type = excluded.result_type,
					result_citycode = excluded.result_citycode,
					precision = excluded.precision,
					result_city = excluded.result_city,
					provider = excluded.provider,
					geocoded_at = excluded.geocoded_at
			`;
		}
	}
	for (const key of unique.keys()) {
		const location = locations.get(key);
		if (!location) stats.notFound++;
		else if (location.precision === "address") stats.atAddress++;
		else stats.atPostcode++;
	}
	return { locations, stats };
}
