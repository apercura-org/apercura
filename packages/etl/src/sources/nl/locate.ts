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
 * A place its list gives a point for instead of an address (RIVM's GP out-of-hours posts) is asked
 * the other way round: the BAG address nearest its point (the location server's `reverse` search,
 * within a kilometre) gives its municipality and town, never its address: the nearest door of a
 * hospital campus is not the post's.
 *
 * Answers are cached in `directory.geocode_cache` (provider `pdok`, keyed `nl:1431LA:1`, or
 * `nl:pt:5.12345,52.12345` for a point), so a weekly run asks only for the addresses it has not
 * seen: about 2,200 on the first run, a few afterwards. An address found nowhere is cached too, and asked again after 30 days. One request
 * at a time per worker, four workers, each retried on a 429 or a server error.
 *
 * Offline (`--source-dir`), the answers are read from `pdok.json` (an array of the location
 * server's documents) and nothing is cached.
 */
import type { Sql } from "../../lib/db";
import { sleep, USER_AGENT } from "../../lib/files";

/** PDOK's location server, the `free` search (`ETL_NL_PDOK_URL`). */
export const DEFAULT_PDOK_URL = "https://api.pdok.nl/bzk/locatieserver/search/v3_1/free";

/** The location server's `reverse` search, beside its `free` search. */
export const reverseUrlOf = (freeUrl: string) => freeUrl.replace(/\/free\/?$/, "/reverse");

/** The nearest BAG address farther than this from a point tells nothing about it. */
export const MAX_REVERSE_METRES = 1_000;

/** Requests in flight at once. */
const CONCURRENCY = 4;
/** An address found nowhere is asked again after this many days. */
const MISS_DAYS = 30;

/** An address to locate: its postcode (`1431 LA`) and house number, or the point a list gives. */
export type NlAddress = {
	postcode: string;
	houseNumber: number | null;
	point?: { longitude: number; latitude: number } | null;
};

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

/**
 * The cache key of an address (`nl:1431LA:1`, `nl:1431LA:` without a number), or of a point
 * (`nl:pt:5.12345,52.12345`, about a metre).
 */
export function addressCacheKey(address: NlAddress): string {
	if (address.point) {
		const { longitude, latitude } = address.point;
		return `nl:pt:${longitude.toFixed(5)},${latitude.toFixed(5)}`;
	}
	return `nl:${address.postcode.replace(/\s/g, "")}:${address.houseNumber ?? ""}`;
}

/** Metres between two points (haversine, on a sphere of the Earth's mean radius). */
export function metresBetween(
	a: { longitude: number; latitude: number },
	b: { longitude: number; latitude: number },
): number {
	const rad = Math.PI / 180;
	const dLat = (b.latitude - a.latitude) * rad;
	const dLon = (b.longitude - a.longitude) * rad;
	const h =
		Math.sin(dLat / 2) ** 2 +
		Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) * Math.sin(dLon / 2) ** 2;
	return 2 * 6_371_008.8 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * A point of the Dutch national grid (Rijksdriehoeksmeting, RD New, EPSG:28992) in WGS84
 * longitude and latitude: the approximation of Schreutelkamp and Strang van Hees (2001), within a
 * metre or so over the European Netherlands. Null outside the grid's Dutch range or the country.
 */
export function rdToWgs84(x: number, y: number): { longitude: number; latitude: number } | null {
	if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
	if (x < 0 || x > 300_000 || y < 290_000 || y > 630_000) return null;
	const dX = (x - 155_000) * 1e-5;
	const dY = (y - 463_000) * 1e-5;
	const phi =
		3235.65389 * dY -
		32.58297 * dX ** 2 -
		0.2475 * dY ** 2 -
		0.84978 * dX ** 2 * dY -
		0.0655 * dY ** 3 -
		0.01709 * dX ** 2 * dY ** 2 -
		0.00738 * dX +
		0.0053 * dX ** 4 -
		0.00039 * dX ** 2 * dY ** 3 +
		0.00033 * dX ** 4 * dY -
		0.00012 * dX * dY;
	const lambda =
		5260.52916 * dX +
		105.94684 * dX * dY +
		2.45656 * dX * dY ** 2 -
		0.81885 * dX ** 3 +
		0.05594 * dX * dY ** 3 -
		0.05607 * dX ** 3 * dY +
		0.01199 * dY -
		0.00256 * dX ** 3 * dY ** 2 +
		0.00128 * dX * dY ** 4 +
		0.00022 * dY ** 2 -
		0.00022 * dX ** 2 +
		0.00026 * dX ** 5;
	const latitude = 52.1551744 + phi / 3600;
	const longitude = 5.38720621 + lambda / 3600;
	return pointOf(`POINT(${longitude.toFixed(7)} ${latitude.toFixed(7)})`);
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

/**
 * The BAG address nearest a point, as a location (its municipality and town), when it lies within
 * `MAX_REVERSE_METRES`; null otherwise.
 */
export function nearestLocation(
	doc: PdokDoc | undefined,
	point: { longitude: number; latitude: number },
): NlLocation | null {
	const found = locationOf(doc);
	if (found?.precision !== "address") return null;
	return metresBetween(found, point) <= MAX_REVERSE_METRES ? found : null;
}

type Point = { longitude: number; latitude: number };

/** The lookup of the live location server, retried on a 429 or a server error. */
export function pdokLookup(baseUrl: string, fetchFn: typeof fetch = fetch): NlLookup {
	const ask = async (query: string | Point, type: string): Promise<PdokDoc | undefined> => {
		const reverse = typeof query !== "string";
		const url = new URL(reverse ? reverseUrlOf(baseUrl) : baseUrl);
		if (reverse) {
			url.searchParams.set("lon", String(query.longitude));
			url.searchParams.set("lat", String(query.latitude));
			url.searchParams.set("type", type);
		} else {
			url.searchParams.set("q", query);
			url.searchParams.set("fq", `type:${type}`);
		}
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
				const asked = reverse ? `${query.longitude} ${query.latitude}` : query;
				throw new Error(`PDOK's location server answered ${response.status} (${asked})`);
			}
			await sleep(1_000 * 2 ** attempt);
		}
	};
	return async (address) => {
		if (address.point) return nearestLocation(await ask(address.point, "adres"), address.point);
		const postcode = address.postcode.replace(/\s/g, "");
		if (!postcode) return null;
		if (address.houseNumber !== null) {
			const found = locationOf(
				await ask(`postcode:${postcode} AND huisnummer:${address.houseNumber}`, "adres"),
			);
			if (found) return found;
		}
		return locationOf(await ask(`postcode:${postcode}`, "postcode"));
	};
}

/**
 * The lookup of a fixture: the location server's documents, read from `pdok.json`; a point is
 * answered by the nearest address among them, as the `reverse` search does.
 */
export function fixtureLookup(docs: readonly PdokDoc[]): NlLookup {
	return async (address) => {
		const { point } = address;
		if (point) {
			let nearest: PdokDoc | undefined;
			let best = Number.POSITIVE_INFINITY;
			for (const doc of docs) {
				const at = doc.type === "adres" ? pointOf(doc.centroide_ll) : null;
				const distance = at ? metresBetween(at, point) : Number.POSITIVE_INFINITY;
				if (distance < best) {
					best = distance;
					nearest = doc;
				}
			}
			return nearestLocation(nearest, point);
		}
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
