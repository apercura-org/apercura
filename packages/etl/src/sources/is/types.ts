/**
 * The shape the Icelandic Medicines Agency's two lists are parsed into: one row per place people
 * walk into (a pharmacy, a pharmacy branch or a medical centre), ready to be placed
 * (`./places.ts`) and merged (`../../merge-is.ts`).
 */
import type { IsIdScheme } from "@apercura/core";

/** The two sources, as named in `stats.sources` and the guards. */
export const IS_SOURCES = ["apotek", "laeknastodvar"] as const;

export type IsSourceId = (typeof IS_SOURCES)[number] | "mapped";

/** The site source (the registry id) of each list. */
export const IS_SITE_SOURCES: Readonly<Record<IsSourceId, string>> = {
	apotek: "is-lyfjastofnun-apotek",
	laeknastodvar: "is-lyfjastofnun-laeknastodvar",
	mapped: "is-osm",
};

/** File names in `--source-dir` (fixtures, offline runs) and the work directory. */
export const IS_FILES: Readonly<Record<IsSourceId, string>> = {
	/** Every pharmacy, with its branches (`utibu`), as the API gives them (JSON). */
	apotek: "lyfjastofnun-lyfjabudir.json",
	/** The medical centres the agency supervises (JSON). */
	laeknastodvar: "lyfjastofnun-laeknastodvar.json",
	mapped: "reviewed-osm-nodes.json",
};

export type IsPlace = {
	/** Its place in the list, from 1 (a branch after its pharmacy). */
	lineNo: number;
	source: IsSourceId;
	idScheme: IsIdScheme;
	/** The key: ten hexadecimal digits derived from its kind and name. */
	nationalId: string;
	/** `IS_PHARMACY`, `IS_PHARMACY_BRANCH` or `IS_MEDICAL_CENTRE`. */
	professionCode: string;
	/** The name a page prints (`Lyfja Hafnarstræti`, `Corpus Medica`). */
	name: string;
	/** The street and number as the list writes them, spaces collapsed. */
	street: string;
	/** The postcode, three digits. */
	postcode: string;
	/** The post town, in the nominative (`Kópavogur`, `Höfn í Hornafirði`). */
	town: string;
	/** The phone in E.164 (`+3545343080`), or null. */
	phone: string | null;
	mappedPoint?: { latitude: number; longitude: number };
};

export type QuarantinedLine = { lineNo: number; reason: string; sample: string };

export type ParseResult = {
	source: IsSourceId;
	/** Entries of the list (a pharmacy and each of its branches count one). */
	lines: number;
	rows: IsPlace[];
	quarantined: QuarantinedLine[];
	/** Entries left out on purpose, by reason (a duplicate…). */
	skipped: Record<string, number>;
	counters: {
		/** Rows listed by profession code. */
		kinds: Record<string, number>;
		/** Branches by the class the list gives them (`Lyfjaútibú A`, `B`, `C`). */
		classes: Record<string, number>;
	};
};

export const emptyResult = (source: IsSourceId): ParseResult => ({
	source,
	lines: 0,
	rows: [],
	quarantined: [],
	skipped: {},
	counters: { kinds: {}, classes: {} },
});

export const skip = (result: ParseResult, reason: string, count = 1) => {
	result.skipped[reason] = (result.skipped[reason] ?? 0) + count;
};

/** An entry that cannot be read. Its sample keeps its key only, never a name. */
export const quarantine = (result: ParseResult, lineNo: number, reason: string, id: string) => {
	result.quarantined.push({ lineNo, reason, sample: id.slice(0, 24) });
};

/** Whitespace collapsed and trimmed; null and undefined read as empty. */
export function clean(value: unknown): string {
	return (value === null || value === undefined ? "" : String(value)).replace(/\s+/g, " ").trim();
}
