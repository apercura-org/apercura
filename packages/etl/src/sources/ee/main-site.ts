/**
 * The main place of a provider with several places of activity: the one its page names first,
 * whose town gives the page its title, breadcrumb and JSON-LD address.
 *
 * The register lists a provider's places licence by licence, in no meaningful order: the first
 * place written is often a branch (Viljandi Haigla's office in Tartu, Raplamaa Haigla's nursing
 * ward in Järvakandi, Ahtme Haigla's outpatient office in Jõhvi). The places are ordered instead,
 * each test deciding only between places the ones before it left tied:
 *
 * 1. the place at the provider's legal address, as the register writes it (Kuressaare Haigla,
 *    Aia tn 25, not Põik tn 1);
 * 2. a place in the legal address's building (`Tiigi tn 8/1` for a place at `Tiigi tn 8`, a flat
 *    `Pae tn 25-12` for a place at `Pae tn 25`);
 * 3. a place in a town the provider's name names (`Viljandi Haigla`, `Tallinna Lastehaigla`,
 *    `Raplamaa Haigla`);
 * 4. the place more of its licences name (a hospital's campus holds most of them);
 * 5. a place in the legal address's town: after the licences, as a sole trader's legal address is
 *    often their home (a family doctor living in Tartu, practising in Mustvee);
 * 6. the place with more services;
 * 7. the register's order.
 *
 * Measured on the register of 30 November 2026, 341 providers with several places: the legal
 * address is one of them for 209 (the register's first for only 97), its building for 20; the
 * main place of 161 changes, the town of 124. What told the main place from the next one: the
 * legal address 209, its building 20, the name's town 3, licences 22, the seat's town 35,
 * services 10, nothing (a tie, the register's order kept) 42.
 *
 * The legal address is read to compare only: it is never stored nor printed.
 */
import { addressKey, addressParts, firstAddress, nameKey, settlementKind } from "./names";

/** A place of activity, as the ordering weighs it. */
export type PlaceWeight = {
	address: string;
	/** How many of the provider's licences name the place. */
	licences: number;
	/** How many distinct services the licences give there. */
	services: number;
};

/**
 * What told the main place from the next one: the first of the module comment's tests that set
 * them apart (`register`: none did, or the provider has one place).
 */
export type MainReason =
	| "legal address"
	| "building"
	| "named town"
	| "licences"
	| "seat town"
	| "services"
	| "register";

/**
 * The legal address the register writes (`…, Aia tn 25, 93815`, or `…, null` without a
 * postcode), compared as a place's address is: its first part, no postcode.
 */
export function legalAddressKey(raw: string): string | null {
	const address = firstAddress(raw.replace(/,\s*null\s*$/i, ""));
	return addressParts(address) ? addressKey(address) : null;
}

/**
 * The building of an address: its last part without a flat (`Pae tn 25-12` → `Pae tn 25`) or a
 * sub-number (`Tiigi tn 8/1` → `Tiigi tn 8`). A letter is part of the house number (`Aia tn 25a`
 * is another house than `Aia tn 25`).
 */
function buildingKey(key: string): string {
	const parts = key.split(", ");
	const last = parts.pop() ?? "";
	return [...parts, last.replace(/^(.*?\d+[a-zõäöü]?)(?:\s*[-/].*)$/u, "$1")].join(", ");
}

/**
 * The town of an address: its county, municipality and the settlements it names (`Tartu
 * maakond, Tartu linn, Tartu linn`), or its county and municipality when it names none.
 */
function townKey(key: string): string {
	const parts = key.split(", ");
	let end = 2;
	parts.forEach((part, index) => {
		if (index >= 2 && settlementKind(part)) end = index + 1;
	});
	return parts.slice(0, end).join(", ");
}

/** A town's name as a provider's name would write it: no kind word (`Viljandi linn` → `viljandi`). */
const townStem = (name: string) =>
	nameKey(
		(name.split("/")[0] ?? "").trim().replace(/ (linn|alev|alevik|küla|linnaosa|vald)$/i, ""),
	);

/** The towns an address lies in, as stems: its municipality and the settlements it names. */
function townStems(address: string): Set<string> {
	const parts = addressParts(address);
	if (!parts) return new Set();
	const stems = new Set([townStem(parts.municipality)]);
	for (const part of parts.rest) if (settlementKind(part)) stems.add(townStem(part));
	stems.delete("");
	return stems;
}

/**
 * True when a word of the name names the town: as written, in the genitive (`Tallinna`) or as
 * its county's name (`Raplamaa` for Rapla).
 */
function namesTown(nameWords: readonly string[], stems: ReadonlySet<string>): boolean {
	return nameWords.some(
		(word) =>
			stems.has(word) ||
			(word.endsWith("a") && stems.has(word.slice(0, -1))) ||
			(word.endsWith("maa") && stems.has(word.slice(0, -3))),
	);
}

/** How strongly the provider's own data names a place its seat: 0 (legal address) to 3 (nothing). */
function rankOf(place: PlaceWeight, nameWords: readonly string[], legal: string | null): number {
	const key = addressKey(place.address);
	if (legal && key === legal) return 0;
	if (legal && buildingKey(key) === buildingKey(legal)) return 1;
	if (namesTown(nameWords, townStems(place.address))) return 2;
	return 3;
}

const RANK_REASONS: readonly MainReason[] = ["legal address", "building", "named town"];

type Ranked<T> = { place: T; index: number; rank: number; seatTown: boolean };

/**
 * The tests, in order, with what each says of two places (negative: `a` first). The first is the
 * rank (`rankOf`): legal address, building or town of the name.
 */
const TESTS: readonly [
	MainReason | "rank",
	(a: Ranked<PlaceWeight>, b: Ranked<PlaceWeight>) => number,
][] = [
	["rank", (a, b) => a.rank - b.rank],
	["licences", (a, b) => b.place.licences - a.place.licences],
	["seat town", (a, b) => Number(b.seatTown) - Number(a.seatTown)],
	["services", (a, b) => b.place.services - a.place.services],
	["register", (a, b) => a.index - b.index],
];

/**
 * The provider's places, the main one first (see the module's comment), with what told it from
 * the next one. The others follow in the same order. A provider with one place keeps it.
 */
export function orderPlaces<T extends PlaceWeight>(
	places: readonly T[],
	name: string,
	legalAddress: string | null,
): { places: T[]; reason: MainReason } {
	const legal = legalAddress ? legalAddressKey(legalAddress) : null;
	const nameWords = name
		.split(/\s+/)
		.map((word) => nameKey(word))
		.filter((word) => word.length >= 3);
	const ranked: Ranked<T>[] = places.map((place, index) => ({
		place,
		index,
		rank: rankOf(place, nameWords, legal),
		seatTown: legal !== null && townKey(addressKey(place.address)) === townKey(legal),
	}));
	const compare = (a: Ranked<T>, b: Ranked<T>) => {
		for (const [, test] of TESTS) {
			const order = test(a, b);
			if (order !== 0) return order;
		}
		return 0;
	};
	ranked.sort(compare);
	const [first, second] = ranked;
	let reason: MainReason = "register";
	if (first && second) {
		const decisive = TESTS.find(([, test]) => test(first, second) !== 0)?.[0] ?? "register";
		reason = decisive === "rank" ? (RANK_REASONS[first.rank] ?? "register") : decisive;
	}
	return { places: ranked.map((item) => item.place), reason };
}
