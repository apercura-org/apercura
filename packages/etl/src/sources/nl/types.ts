/**
 * The shape the Dutch sources are parsed into: one row per place of care (a pharmacy site of the
 * IGJ register, a hospital location of RIVM's list, a GP out-of-hours post of RIVM's map), ready to be located (`./locate.ts`), placed
 * (`./places.ts`) and merged (`../../merge-nl.ts`).
 */
import type { NlIdScheme } from "@apercura/core";
import {
	NL_HOSPITAL,
	NL_OUT_OF_HOURS_POST,
	NL_OUTPATIENT_CLINIC,
	NL_PHARMACY,
} from "@apercura/core/taxonomy";

/**
 * The sources read, as named in `stats.sources` and the guards: the IGJ register of established
 * pharmacists (`apotheken`), RIVM's hospital locations (`ziekenhuizen`) and RIVM's GP
 * out-of-hours posts (`huisartsenposten`).
 */
export const NL_SOURCE_IDS = ["apotheken", "ziekenhuizen", "huisartsenposten"] as const;

export type NlSourceId = (typeof NL_SOURCE_IDS)[number];

/** Per source: its site source (the registry id) and the kinds (profession codes) it gives. */
export const NL_SOURCES: Readonly<
	Record<
		NlSourceId,
		{ siteSource: string; schemes: readonly NlIdScheme[]; kinds: readonly string[] }
	>
> = {
	apotheken: {
		siteSource: "nl-igj-apotheken",
		schemes: ["NL-KVK", "NL-IGJ"],
		kinds: [NL_PHARMACY],
	},
	ziekenhuizen: {
		siteSource: "nl-rivm-ziekenhuizen",
		schemes: ["NL-RIVM"],
		kinds: [NL_HOSPITAL, NL_OUTPATIENT_CLINIC],
	},
	huisartsenposten: {
		siteSource: "nl-rivm-huisartsenposten",
		schemes: ["NL-HAP"],
		kinds: [NL_OUT_OF_HOURS_POST],
	},
};

/** File names in `--source-dir` (fixtures, offline runs) and the work directory. */
export const NL_FILES: Readonly<Record<NlSourceId, string>> = {
	apotheken: "apothekersregister.csv",
	ziekenhuizen: "ziekenhuislocaties.xlsx",
	// RIVM's map, its table and its points in one file (`sources/nl/huisartsenposten.ts`).
	huisartsenposten: "huisartsenposten.json",
};

/** RIVM's kinds of hospital location (`Type`), as its list writes them. */
export const NL_HOSPITAL_TYPES = [
	"Algemeen ziekenhuis",
	"Academisch ziekenhuis",
	"Kinderziekenhuis",
	"Buitenpolikliniek",
] as const;

export type NlHospitalType = (typeof NL_HOSPITAL_TYPES)[number];

export type NlFacility = {
	source: NlSourceId;
	/** Record of the file, from 1 (the header is line 1). */
	lineNo: number;
	idScheme: NlIdScheme;
	/** The key in its scheme. */
	nationalId: string;
	professionCode: string;
	/** The name a page prints: the register's official name, RIVM's location name. */
	name: string;
	/** The name as the list writes it, when the page prints another (`Nijmegen` for a post). */
	listName?: string;
	/** The street and number as the list writes them (`Drie Kolommenplein 1 A`); empty for a post. */
	street: string;
	/** The house number the address is located by (`1`), when the street gives one. */
	houseNumber: number | null;
	/** The postcode, written `1431 LA`; empty for a post, which RIVM's map gives a point instead. */
	postcode: string;
	/**
	 * The point the list gives (RIVM's map of the posts, converted from the Dutch national grid):
	 * the place is located by it, and placed by the municipality the BAG gives there.
	 */
	point?: { longitude: number; latitude: number } | null;
	/** The town the list names, as a page prints it (`Aalsmeer`, `'s-Gravenhage`). */
	town: string;
	/** RIVM's kind of hospital location; null for a pharmacy or a post. */
	hospitalType: NlHospitalType | null;
};

export type QuarantinedLine = { lineNo: number; reason: string; sample: string };

export type ParseResult = {
	source: NlSourceId;
	/** Data lines of the file. */
	lines: number;
	rows: NlFacility[];
	quarantined: QuarantinedLine[];
	/** Rows left out on purpose, by reason (a second pharmacist of one pharmacy…). */
	skipped: Record<string, number>;
	counters: {
		/** Lines of a pharmacist without a pharmacy (the register's empty rows). */
		emptyLines: number;
	};
};

export const emptyResult = (source: NlSourceId): ParseResult => ({
	source,
	lines: 0,
	rows: [],
	quarantined: [],
	skipped: {},
	counters: { emptyLines: 0 },
});

export const skip = (result: ParseResult, reason: string, count = 1) => {
	result.skipped[reason] = (result.skipped[reason] ?? 0) + count;
};

/** A row that cannot be read. Its sample keeps the row's key only, never a name. */
export const quarantine = (result: ParseResult, lineNo: number, reason: string, id: string) => {
	result.quarantined.push({ lineNo, reason, sample: id.slice(0, 16) });
};
