/**
 * The shape the Danish Medicines Agency's list is parsed into: one row per unit that dispenses
 * prescriptions and that people walk into (a pharmacy or one of its branches), ready to be placed
 * (`./places.ts`) and merged (`../../merge-dk.ts`).
 */
import type { DkIdScheme } from "@apercura/core";

/** The one source, as named in `stats.sources` and the guards. */
export const DK_SOURCE = "apoteker";

export type DkSourceId = typeof DK_SOURCE;

/** The site source (the registry id) and the scheme of the list's units. */
export const DK_SITE_SOURCE = "dk-lmst-apoteker";
export const DK_SCHEME: DkIdScheme = "DK-LMST";

/** File names in `--source-dir` (fixtures, offline runs) and the work directory. */
export const DK_FILES = {
	/** The Medicines Agency's page on pharmacies, which links the list and dates it. */
	page: "lmst-apoteker.html",
	/** The list itself (XLSX). */
	list: "lmst-receptekspederende-enheder.xlsx",
} as const;

export type DkPharmacy = {
	/** Row of the worksheet, from 1. */
	lineNo: number;
	/** The key: the pharmacy's number, and the branch's after `f` (`3`, `3f1`). */
	nationalId: string;
	/** `DK_PHARMACY` or `DK_PHARMACY_BRANCH`. */
	professionCode: string;
	/** The name a page prints, as the list writes it (`Viborg Svane Apotek`). */
	name: string;
	/** The street and number as the list writes them, spaces collapsed. */
	street: string;
	/** The postcode, four digits. */
	postcode: string;
	/** The postal district the list writes after the postcode (`Viborg`, `Århus C`). */
	town: string;
};

export type QuarantinedLine = { lineNo: number; reason: string; sample: string };

export type ParseResult = {
	source: DkSourceId;
	/** Data rows of the worksheet (below its header). */
	lines: number;
	rows: DkPharmacy[];
	quarantined: QuarantinedLine[];
	/** Rows left out on purpose, by reason (an online-only pharmacy, an empty row…). */
	skipped: Record<string, number>;
	counters: {
		/** Rows listed by profession code. */
		kinds: Record<string, number>;
		/** Rows by the list's role (`Enhedsrolle Navn`), listed or not. */
		roles: Record<string, number>;
	};
};

export const emptyResult = (): ParseResult => ({
	source: DK_SOURCE,
	lines: 0,
	rows: [],
	quarantined: [],
	skipped: {},
	counters: { kinds: {}, roles: {} },
});

export const skip = (result: ParseResult, reason: string, count = 1) => {
	result.skipped[reason] = (result.skipped[reason] ?? 0) + count;
};

/** A row that cannot be read. Its sample keeps the row's numbers only, never a name. */
export const quarantine = (result: ParseResult, lineNo: number, reason: string, id: string) => {
	result.quarantined.push({ lineNo, reason, sample: id.slice(0, 24) });
};

/** Whitespace collapsed and trimmed; null and undefined read as empty. */
export function clean(value: unknown): string {
	return (value === null || value === undefined ? "" : String(value)).replace(/\s+/g, " ").trim();
}
