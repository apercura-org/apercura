/**
 * Hospitals of the Finnish Service Catalogue, one page each.
 *
 * The catalogue describes a hospital ward by ward and clinic by clinic: Tays Keskussairaala in
 * Tampere is 117 service locations ("Endokrinologian poliklinikka, Tays Keskussairaala",
 * "Kriisiosasto, Tays Keskussairaala"…) and no location for the hospital itself; Lapin
 * keskussairaala is a location of its own and 50 more ("Lapin keskussairaalan
 * äitiyspoliklinikka"…). Listed one by one, a city's hospital listing is a list of wards and the
 * hospital is not there under its name. So the locations of the hospital kind are grouped
 * under the hospital they belong to (`groupHospitalUnits`), as their names say (`hospitalOf`):
 *
 * - a location named after a hospital alone ("Lapin keskussairaala", "Jorvin sairaala") is the
 *   hospital;
 * - a ward or a clinic names its hospital after a comma or a colon ("Kirurgian osasto 3ABD,
 *   Ahveniston sairaala", "Tyks Orto poliklinikka, Tyks Orto Kirurginen sairaala, Turku"), or
 *   first, in the genitive ("Lapin keskussairaalan kirurgian poliklinikka", "OYSin
 *   Dialyysiyksikkö", "Espoon sairaala Geriatrian poliklinikka");
 * - a ward that names no hospital ("Kirurgian osasto 2") belongs to the one hospital at its
 *   street address, if there is exactly one.
 *
 * One page per hospital (its name and municipality): the hospital's own location when the
 * catalogue has one, else, for two units or more, the unit with the lowest id at the address
 * most of its units share, named after the hospital, with no phone (a ward's number is not the
 * hospital's); a lone unit stays as it is. The health services of every unit are the page's. A unit grouped under its hospital has no page of its
 * own (`skipped["hospital unit"]`); a hospital location with no hospital to belong to stays as
 * it is.
 */
import { FI_HOSPITAL } from "@apercura/core/taxonomy";
import { FI_QUALIFICATION_SOURCES, type FiLocation, type ParseResult, skip } from "./types";

/**
 * A part of a name that is a hospital: it ends with `sairaala` or `sjukhus`, not a day hospital
 * (`päiväsairaala`, a hospital's day ward), or it is `Sairaala` and a name ("Sairaala Nova",
 * Central Finland's central hospital, whose units write "Patologian osasto, Sairaala Nova").
 */
const HOSPITAL_PART = /(?:(?<!päivä)(?:sairaala|sjukhus(?:et)?)|^sairaala\s+\p{Lu}[\p{L}-]*)$/iu;

/** A university hospital's abbreviation, which names it alone or with its site ("Tays Hatanpää"). */
const HOSPITAL_ABBREVIATION = /^(?:tays|tyks|oys|kys|åucs)\b/iu;

/**
 * A name starting with its hospital, then the unit: "Lapin keskussairaalan äitiyspoliklinikka"
 * (the genitive), "Espoon sairaala Geriatrian poliklinikka", "OYSin Dialyysiyksikkö".
 */
const LEADING_HOSPITAL = /^(.+?(?<!päivä)(?:sairaala|sjukhus))(?:n|ets)?\s+\S/iu;
/** "Sairaala Novan äidinmaitokeskus": a hospital named `Sairaala` and a name, in the genitive. */
const LEADING_NAMED_HOSPITAL = /^(sairaala\s+\p{Lu}[\p{L}-]*?)n\s+\S/iu;
const LEADING_ABBREVIATION = /^(tays|tyks|oys|kys|åucs)(?:in|n|:n)?\s+\S/iu;

/** The parts of a name, split on commas and colons, its parenthesised asides removed. */
const partsOf = (name: string) =>
	name
		.replace(/\([^)]*\)/gu, " ")
		.split(/[,:]/u)
		.map((part) => part.replace(/\s+/gu, " ").trim())
		.filter(Boolean);

const isHospitalPart = (part: string) =>
	HOSPITAL_PART.test(part) || HOSPITAL_ABBREVIATION.test(part);

const fold = (text: string) => text.toLocaleLowerCase("fi").replace(/\s+/gu, " ").trim();

/**
 * The hospital a location of the hospital kind is or belongs to, as its name says, and whether
 * it is the hospital itself; null when its name names no hospital. A hospital named first, in
 * the genitive ("Lapin keskussairaalan…"), is one only when `known` holds its name in the
 * nominative (a hospital the catalogue names elsewhere) or it is a university hospital's
 * abbreviation: "Uuden lastensairaalan magneetti" does not make an "Uuden lastensairaala".
 */
export function hospitalOf(
	name: string,
	known: ReadonlySet<string> = new Set(),
): { hospital: string; itself: boolean } | null {
	const parts = partsOf(name);
	const [first] = parts;
	if (!first) return null;
	if (parts.length === 1 && HOSPITAL_PART.test(first)) return { hospital: first, itself: true };
	// The last part naming a hospital; an abbreviation alone only last ("Seksitautien
	// poliklinikka, Tyks"): "Psykoosityöryhmä, Tyks, Salo" is Tyks's team in Salo, not at Tyks.
	const rest = parts.slice(1);
	for (const [index, part] of [...rest.entries()].reverse()) {
		if (HOSPITAL_PART.test(part)) return { hospital: part, itself: false };
		if (HOSPITAL_ABBREVIATION.test(part) && index === rest.length - 1) {
			return { hospital: part, itself: false };
		}
	}
	const abbreviation = LEADING_ABBREVIATION.exec(first)?.[1];
	if (abbreviation) return { hospital: abbreviation, itself: false };
	for (const pattern of [LEADING_NAMED_HOSPITAL, LEADING_HOSPITAL]) {
		const leading = pattern.exec(first)?.[1];
		if (leading && known.has(fold(leading))) return { hospital: leading, itself: false };
	}
	if (parts.length > 1 && isHospitalPart(first)) return { hospital: first, itself: false };
	return null;
}

const addressOf = (row: FiLocation) =>
	row.street ? `${row.municipality}|${fold(row.street)}` : null;

type Group = { hospital: string; own: FiLocation[]; units: FiLocation[] };

/** The most frequent value, the first seen on a tie. */
function mostFrequent<T>(values: readonly T[]): T | undefined {
	const counts = new Map<T, number>();
	for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
	let best: T | undefined;
	let top = 0;
	for (const [value, count] of counts) {
		if (count > top) {
			best = value;
			top = count;
		}
	}
	return best;
}

/** The page of a hospital: its own location, else one of its units named after it. */
function hospitalPage(group: Group): FiLocation {
	const members = [...group.own, ...group.units];
	const byId = (a: FiLocation, b: FiLocation) => a.nationalId.localeCompare(b.nationalId);
	const own = [...group.own].sort(byId)[0];
	const [lone] = group.units;
	// A lone unit of a hospital the catalogue does not describe keeps its own name.
	if (!own && lone && group.units.length === 1) return lone;
	let page: FiLocation;
	if (own) page = { ...own };
	else {
		const address = mostFrequent(group.units.map((unit) => addressOf(unit) ?? ""));
		const base = [...group.units].sort(byId).find((unit) => (addressOf(unit) ?? "") === address);
		page = { ...(base as FiLocation), name: group.hospital, phone: null };
	}
	const services = new Map<string, FiLocation["qualifications"][number]>();
	let organiser: FiLocation["qualifications"][number] | undefined;
	for (const member of [page, ...members.sort(byId)]) {
		for (const item of member.qualifications) {
			if (item.source === FI_QUALIFICATION_SOURCES.organiser) organiser ??= item;
			else if (!services.has(fold(item.label))) services.set(fold(item.label), item);
		}
	}
	page.qualifications = [...services.values(), ...(organiser ? [organiser] : [])];
	return page;
}

/**
 * The locations with each hospital's units grouped under one page (the module's comment),
 * in their order; the units grouped are counted in `skipped["hospital unit"]`.
 */
export function groupHospitalUnits(rows: readonly FiLocation[], result: ParseResult): FiLocation[] {
	const hospitals = rows.filter((row) => row.professionCode === FI_HOSPITAL);
	// The hospitals the catalogue names in the nominative, alone or after a unit's name.
	const known = new Set<string>();
	// A hospital's abbreviation it gives itself ("Oulun yliopistollinen sairaala (OYS)"): its
	// units written "OYSin …" are its.
	const aliases = new Map<string, string>();
	for (const row of hospitals) {
		const found = hospitalOf(row.name);
		if (!found) continue;
		known.add(fold(found.hospital));
		const abbreviation = /\(([^)]+)\)/u.exec(row.name)?.[1]?.trim();
		if (found.itself && abbreviation && HOSPITAL_ABBREVIATION.test(abbreviation)) {
			aliases.set(`${row.municipality}|${fold(abbreviation)}`, fold(found.hospital));
		}
	}
	const groups = new Map<string, Group>();
	const groupOf = new Map<FiLocation, Group>();
	const unplaced: FiLocation[] = [];
	for (const row of hospitals) {
		const found = hospitalOf(row.name, known);
		if (!found) {
			unplaced.push(row);
			continue;
		}
		// One hospital per name and municipality: the organiser may describe it under a
		// sub-organisation too (Tyks under Varsinais-Suomi's county).
		const name = `${row.municipality}|${fold(found.hospital)}`;
		const key = aliases.has(name) ? `${row.municipality}|${aliases.get(name)}` : name;
		const group = groups.get(key) ?? { hospital: found.hospital, own: [], units: [] };
		groups.set(key, group);
		(found.itself ? group.own : group.units).push(row);
		groupOf.set(row, group);
	}
	// A ward naming no hospital: the one hospital at its address, if any.
	const atAddress = new Map<string, Set<Group>>();
	for (const [row, group] of groupOf) {
		const address = addressOf(row);
		if (!address) continue;
		const set = atAddress.get(address) ?? new Set<Group>();
		set.add(group);
		atAddress.set(address, set);
	}
	for (const row of unplaced) {
		const address = addressOf(row);
		const candidates = address ? atAddress.get(address) : undefined;
		if (candidates?.size !== 1) continue;
		const [group] = [...candidates] as [Group];
		group.units.push(row);
		groupOf.set(row, group);
	}
	// A hospital's name as its units write it most (`Tays Keskussairaala`, not `Tays keskussairaala`).
	for (const group of groups.values()) {
		if (group.own.length > 0) continue;
		const spellings = group.units
			.map((unit) => hospitalOf(unit.name, known)?.hospital)
			.filter((name): name is string => Boolean(name));
		group.hospital = mostFrequent(spellings) ?? group.hospital;
	}
	const pages = new Map<Group, FiLocation>();
	for (const group of groups.values()) pages.set(group, hospitalPage(group));
	const out: FiLocation[] = [];
	const emitted = new Set<Group>();
	for (const row of rows) {
		const group = groupOf.get(row);
		if (!group) {
			out.push(row);
			continue;
		}
		if (emitted.has(group)) continue;
		emitted.add(group);
		out.push(pages.get(group) as FiLocation);
	}
	const grouped = groupOf.size - groups.size;
	if (grouped > 0) skip(result, "hospital unit", grouped);
	return out;
}
