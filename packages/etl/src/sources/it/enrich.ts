/**
 * The phones and points the regional lists give the ministry's places (#331), on a strict match
 * only, never to another place:
 * - by the code both lists share where they share one (Lombardy's hospital sites carry the HSP.11
 *   code of the ministry's hospital): a hospital with one site takes its phone; a hospital with
 *   several takes the phone of the site at its own address, else none;
 * - else by name and address, one to one: a regional line and a ministry place of the same region
 *   and municipality, whose streets give the same words and house number and whose names share a
 *   word of their own (the municipality's name, "Farmacia", "Ospedale" and the like do not
 *   count); a line that matches several places, or a place that several lines match, gives
 *   nothing.
 *
 * A matched place takes the line's phone when it has none and the line's point when it has none,
 * and credits the line's list on its page. Every list is counted: lines, matches by code and by
 * name and address, lines that match no place, lines and places matched more than once, phones
 * and points given (`stats.enrichment`).
 */
import { itMatchText } from "./regional";
import {
	IT_SOURCES,
	type ItEnrichment,
	type ItPlace,
	type ItSourceId,
	type ParseResult,
} from "./types";

/** Words of a street that say what kind of street it is, and its particles. */
const STREET_WORDS: ReadonlySet<string> = new Set(
	(
		"VIA V VLE VIALE VIALETTO PIAZZA P PZA PZZA ZZA PIAZZALE PLE PIAZZETTA CORSO C SO CSO LARGO L GO " +
		"LGO VICOLO VIC VICO STRADA STR STRADALE STATALE PROVINCIALE COMUNALE NAZIONALE REGIONALE SS SP SR " +
		"LOCALITA LOC FRAZIONE FRAZ FR BORGO BGO CONTRADA CDA C DA SALITA SCESA VIUZZO LUNGARNO LUNGOMARE " +
		"LUNGOLAGO GALLERIA PASSAGGIO RIONE CALLE QUARTIERE TRAVERSA TRAV ZONA SNC SN CIV CIVICO N NR NUM " +
		"KM CENTRO COMMERCIALE CC DEL DELLA DELLE DEI DEGLI DELL DELLO DI DA D DE LA LE LO GLI IL I L E ED " +
		"AL ALLA ALLE AI AGLI ALL S SAN SANTA SANTO STA SS F LLI FRATELLI"
	).split(" "),
);

/** The house numbers of a street ("262-266", "57/A", "15R") and its own words. */
export function streetKey(raw: string | null): { numbers: Set<string>; words: Set<string> } {
	const tokens = itMatchText(raw ?? "")
		.split(" ")
		.filter(Boolean);
	const numbers = new Set<string>();
	const words = new Set<string>();
	for (const token of tokens) {
		const number = /^(\d+)[A-Z]{0,3}$/.exec(token);
		if (number?.[1]) {
			numbers.add(String(Number(number[1])));
			continue;
		}
		if (STREET_WORDS.has(token) || token.length < 2) continue;
		words.add(token);
	}
	return { numbers, words };
}

const subset = (a: ReadonlySet<string>, b: ReadonlySet<string>) =>
	[...a].every((item) => b.has(item));

/**
 * True when two streets are one: the words of one are all the other's, and they share a house
 * number (or neither gives one). "Via del Bisenzio, 262/266" is "VIA BISENZIO, 262-266"; "Via
 * Montalese, 621" is not "VIA MONTALESE 615".
 */
export function sameStreet(a: string | null, b: string | null): boolean {
	const one = streetKey(a);
	const other = streetKey(b);
	if (one.words.size === 0 || other.words.size === 0) return false;
	if (!subset(one.words, other.words) && !subset(other.words, one.words)) return false;
	if (one.numbers.size === 0 && other.numbers.size === 0) return true;
	return [...one.numbers].some((number) => other.numbers.has(number));
}

/** Words of a place's name that say what kind of place it is, its company form or a title. */
const NAME_WORDS: ReadonlySet<string> = new Set(
	(
		"FARMACIA FARMACIE FARM F CIA FCIA DISPENSARIO DISPENSARI FARMACEUTICO STAGIONALE ANNUALE " +
		"SUCCURSALE COMUNALE APOTHEKE PHARMACY PARAFARMACIA OSPEDALE OSPEDALI OSPEDALIERO OSPEDALIERA PRESIDIO " +
		"STABILIMENTO BASE AZIENDALE CIVILE GENERALE CENTRALE PROVINCIALE REGIONALE KRANKENHAUS CASA " +
		"CURA CLINICA CLINIC KLINIK CENTRO ISTITUTO AZIENDA SANITARIA PRIVATA PRIVATO ACCREDITATA " +
		"SNC SAS SRL SPA SRLS " +
		"UNIPERSONALE SOCIETA SOC COOP COOPERATIVA ONLUS IMPRESA SOCIALE GMBH DOTT DOTTSSA DOTTORESSA " +
		"DOTTOR DOTTORI DR DRSSA SSA PROF RL C N NR DEL DELLA DELLE DEI DEGLI DELL DELLO DI DA E ED " +
		"LA LE LO IL I L D AL ALLA S SAN SANTA SANTO"
	).split(" "),
);

/** The words of a place's own name, without its kind, company form, titles or town. */
export function nameKey(raw: string, city: string): Set<string> {
	const town = new Set(itMatchText(city).split(" "));
	return new Set(
		itMatchText(raw)
			.split(" ")
			.filter(
				(word) =>
					word && !NAME_WORDS.has(word) && !town.has(word) && (word.length > 2 || /\d/.test(word)),
			),
	);
}

/**
 * True when two names may name one place: they share a word of their own ("FARMACIA COMUNALE
 * N.16", "Comunale N. 16"), or one says no more than its kind and town ("Ospedale Silandro",
 * "Lagundo", "DISPENSARIO FARMACEUTICO"), which only its address can then tell. Two names with
 * words of their own and none in common ("FARMACIA FEDELI", "Dr. Max Pisa Crispi": the pharmacy
 * changed hands) are two places.
 */
export function sameName(a: string, b: string, city: string): boolean {
	const one = nameKey(a, city);
	const other = nameKey(b, city);
	if (one.size === 0 || other.size === 0) return true;
	return [...one].some((word) => other.has(word));
}

export type EnrichmentStats = {
	/** Lines about the ministry's places. */
	lines: number;
	/** Lines with a phone (mobiles never read). */
	withPhone: number;
	/** Lines matched to one place by a shared code. */
	byCode: number;
	/** Lines matched to one place by name and address. */
	byNameAndAddress: number;
	/** Lines no place of the ministry matches (another address, another name). */
	unmatched: number;
	/** Lines that match several places, or a place other lines match too: left unused. */
	ambiguous: number;
	/** Places given a phone, and places given a point. */
	phones: number;
	points: number;
};

const emptyStats = (): EnrichmentStats => ({
	lines: 0,
	withPhone: 0,
	byCode: 0,
	byNameAndAddress: 0,
	unmatched: 0,
	ambiguous: 0,
	phones: 0,
	points: 0,
});

/** A municipality's key: its ISTAT code, or its name in its region. */
const townKey = (region: string | null, code: string | null, city: string) =>
	code ? `code:${code.padStart(6, "0")}` : `name:${region ?? ""}:${itMatchText(city)}`;

/** The places of a ministry list a line may be about: those of its municipality. */
function placesByTown(rows: readonly ItPlace[]) {
	const byTown = new Map<string, ItPlace[]>();
	for (const row of rows) {
		for (const key of [
			townKey(row.regionCode, row.municipalityCode, row.city),
			townKey(row.regionCode, null, row.city),
		]) {
			const list = byTown.get(key) ?? [];
			list.push(row);
			byTown.set(key, list);
		}
	}
	return byTown;
}

/**
 * The places each line matches: by code where it has one, else by name and address in its
 * municipality.
 */
function candidatesOf(
	lines: readonly ItEnrichment[],
	rows: readonly ItPlace[],
): Map<ItEnrichment, { place: ItPlace; byCode: boolean }[]> {
	const byCode = new Map(rows.map((row) => [row.nationalId, row]));
	const byTown = placesByTown(rows);
	const candidates = new Map<ItEnrichment, { place: ItPlace; byCode: boolean }[]>();
	// The lines of each code: a hospital of several sites takes the one at its own address.
	const linesOfCode = new Map<string, ItEnrichment[]>();
	for (const line of lines) {
		if (!line.code) continue;
		const list = linesOfCode.get(line.code) ?? [];
		list.push(line);
		linesOfCode.set(line.code, list);
	}
	for (const line of lines) {
		if (line.code) {
			const place = byCode.get(line.code);
			const siblings = linesOfCode.get(line.code) ?? [];
			const atAddress =
				place !== undefined &&
				(siblings.length === 1 || sameStreet(line.street, place.street)) &&
				(!line.municipalityCode ||
					!place.municipalityCode ||
					line.municipalityCode.padStart(6, "0") === place.municipalityCode);
			candidates.set(line, place && atAddress ? [{ place, byCode: true }] : []);
			continue;
		}
		const town = byTown.get(townKey(line.regionCode, line.municipalityCode, line.city)) ?? [];
		const matches = town
			.filter((place) => place.regionCode === line.regionCode)
			.filter(
				(place) =>
					sameStreet(line.street, place.street) &&
					sameName(line.name, place.name, place.city || line.city),
			);
		candidates.set(
			line,
			[...new Set(matches)].map((place) => ({ place, byCode: false })),
		);
	}
	return candidates;
}

/**
 * Gives the ministry's places the phones and points of the regional lines that strictly match
 * them, and credits the lines' lists on them. `leftOut`: the regional lists that could not be read
 * this run; `phoned`: the ministry's places whose site has a phone today (`farmacie:9000016`). A
 * place of those a left-out list would complete keeps its phone (`keepPhone`) and credits the list
 * it came from, so a list's failure changes no page.
 */
export function enrichItPlaces(
	results: readonly ParseResult[],
	leftOut: readonly ItSourceId[] = [],
	phoned: ReadonlySet<string> = new Set(),
): Record<string, EnrichmentStats> {
	const stats: Record<string, EnrichmentStats> = {};
	const targets = {
		farmacie: results.find((result) => result.source === "farmacie")?.rows ?? [],
		"posti-letto": results.find((result) => result.source === "posti-letto")?.rows ?? [],
	};
	for (const result of results) {
		if (result.enrichments.length === 0) continue;
		const current = emptyStats();
		stats[result.source] = current;
		const registry = IT_SOURCES[result.source].registry;
		for (const target of ["farmacie", "posti-letto"] as const) {
			const lines = result.enrichments.filter((line) => line.target === target);
			if (lines.length === 0) continue;
			const candidates = candidatesOf(lines, targets[target]);
			// How many lines match each place: a place two lines match is no one's.
			const claims = new Map<ItPlace, number>();
			for (const matches of candidates.values()) {
				for (const { place } of matches) claims.set(place, (claims.get(place) ?? 0) + 1);
			}
			for (const line of lines) {
				current.lines++;
				if (line.phone) current.withPhone++;
				const matches = candidates.get(line) ?? [];
				if (matches.length === 0) {
					current.unmatched++;
					continue;
				}
				const [match] = matches;
				if (!match || matches.length > 1 || (claims.get(match.place) ?? 0) > 1) {
					current.ambiguous++;
					continue;
				}
				if (match.byCode) current.byCode++;
				else current.byNameAndAddress++;
				const { place } = match;
				let gave = false;
				if (line.phone && !place.phone) {
					place.phone = line.phone;
					current.phones++;
					gave = true;
				}
				if (line.latitude !== null && line.longitude !== null && place.latitude === null) {
					place.latitude = line.latitude;
					place.longitude = line.longitude;
					current.points++;
					gave = true;
				}
				if (gave && !place.credits.includes(registry)) place.credits.push(registry);
			}
		}
	}
	keepPhonesOf(results, leftOut, phoned);
	return stats;
}

/**
 * The places of the ministry's lists a regional list left out of the run would give a phone to:
 * Lombardy's and Calabria's hospitals, Tuscany's pharmacies, Trento's hospitals. Those with a phone
 * (from that list: no other gives one in the region) keep it, and credit the list.
 */
const PHONES_OF: Partial<
	Record<ItSourceId, { target: "farmacie" | "posti-letto"; region: string }>
> = {
	"lombardia-ricoveri": { target: "posti-letto", region: "03" },
	"toscana-farmacie": { target: "farmacie", region: "09" },
	trento: { target: "posti-letto", region: "04" },
	calabria: { target: "posti-letto", region: "18" },
};

function keepPhonesOf(
	results: readonly ParseResult[],
	leftOut: readonly ItSourceId[],
	phoned: ReadonlySet<string>,
) {
	for (const source of leftOut) {
		const kept = PHONES_OF[source];
		if (!kept) continue;
		const rows = results.find((result) => result.source === kept.target)?.rows ?? [];
		for (const row of rows) {
			if (row.regionCode !== kept.region || row.phone) continue;
			if (!phoned.has(`${kept.target}:${row.nationalId}`)) continue;
			row.keepPhone = true;
			const registry = IT_SOURCES[source].registry;
			if (!row.credits.includes(registry)) row.credits.push(registry);
		}
	}
}
