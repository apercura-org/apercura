/**
 * The shape the Belgian sources are parsed into: one row per place of care (a site of Flanders'
 * recognised care facilities, a care home of Wallonia's establishments for older people, a
 * community health centre of INAMI's list of the maisons médicales), ready to be placed (`./places.ts`) and merged (`../../merge-be.ts`).
 */
import type { BeIdScheme } from "@apercura/core";
import {
	BE_CARE_HOME,
	BE_COMMUNITY_HEALTH_CENTRE,
	BE_HOME_NURSING,
	BE_HOSPITAL,
	BE_MENTAL_HEALTH_CENTRE,
	BE_PSYCHIATRIC_CARE_HOME,
	BE_PSYCHIATRIC_HOSPITAL,
} from "@apercura/core/taxonomy";

/**
 * The sources read, as named in `stats.sources` and the guards: Flanders' care facilities
 * (`vlaanderen`), Wallonia's establishments for older people (`wallonie`) and INAMI's list of
 * the maisons médicales paid by the forfait (`inami`), read after the regional lists, whose
 * places it is matched against.
 */
export const BE_SOURCE_IDS = ["vlaanderen", "wallonie", "inami"] as const;

export type BeSourceId = (typeof BE_SOURCE_IDS)[number];

/** Per source: its site source (the registry id), its scheme and the kinds it gives. */
export const BE_SOURCES: Readonly<
	Record<BeSourceId, { siteSource: string; scheme: BeIdScheme; kinds: readonly string[] }>
> = {
	vlaanderen: {
		siteSource: "be-vazg-zorg",
		scheme: "BE-VAZG",
		kinds: [
			BE_HOSPITAL,
			BE_PSYCHIATRIC_HOSPITAL,
			BE_CARE_HOME,
			BE_PSYCHIATRIC_CARE_HOME,
			BE_MENTAL_HEALTH_CENTRE,
			BE_HOME_NURSING,
		],
	},
	wallonie: { siteSource: "be-aviq-aines", scheme: "BE-AVIQ", kinds: [BE_CARE_HOME] },
	inami: {
		siteSource: "be-inami-mm",
		scheme: "BE-RIZIV",
		kinds: [BE_COMMUNITY_HEALTH_CENTRE],
	},
};

/** The lists that give no point: their places are at their municipality's centre, by design. */
export const BE_SOURCES_WITHOUT_POINTS: ReadonlySet<BeSourceId> = new Set(["inami"]);

/** File names in `--source-dir` (fixtures, offline runs) and the work directory. */
export const BE_FILES: Readonly<Record<BeSourceId, string>> = {
	vlaanderen: "vazg-zorgvoorzieningen.json",
	wallonie: "spw-etab-aines.csv",
	inami: "inami-maisons-medicales.xlsx",
};

export type BeFacility = {
	source: BeSourceId;
	/** Feature or record of the file, from 1. */
	lineNo: number;
	idScheme: BeIdScheme;
	/** The key in its scheme. */
	nationalId: string;
	professionCode: string;
	/** The name a page prints. */
	name: string;
	/** The street, number and box as the list writes them (`Groenebriel 1`, `Rue du Paradis, 3`). */
	street: string;
	/** The postcode, four digits. */
	postcode: string;
	/** The municipality's NIS code the list gives, when it gives one (Wallonia's). */
	municipalityCode: string | null;
	/**
	 * The town the list writes after the postcode, when it gives one (INAMI's: `Couillet`,
	 * `BRUXELLES`): it tells apart the municipalities that share a postcode.
	 */
	town?: string | null;
	/** The point the list gives (WGS84), when it gives one inside Belgium. */
	longitude: number | null;
	latitude: number | null;
	/** The place's landline (E.164), when the list gives one; a mobile is never kept. */
	phone: string | null;
};

export type QuarantinedLine = { lineNo: number; reason: string; sample: string };

export type ParseResult = {
	source: BeSourceId;
	/** Features or records of the file. */
	lines: number;
	rows: BeFacility[];
	quarantined: QuarantinedLine[];
	/** Rows left out on purpose, by reason (a kind not listed, a second row of one site…). */
	skipped: Record<string, number>;
	/**
	 * Places of an earlier edition that are now another place's page, by key: a Walloon home's
	 * site at the home's own address (`skipped["site at its home's address"]`). Their pages are
	 * removed at once and redirect to the place they were merged into (`markBeMerged`).
	 */
	mergedInto: { nationalId: string; into: string }[];
	/**
	 * The date the list's records are of (`YYYY-MM-DD`), when the list dates them: Wallonia's
	 * extraction date (`DATE_TRANS`), which the data page prints.
	 */
	listDate: string | null;
	counters: {
		/** Rows of each kind listed, by profession code. */
		kinds: Record<string, number>;
		/** Rows with a point inside Belgium. */
		withPoint: number;
	};
};

export const emptyResult = (source: BeSourceId): ParseResult => ({
	source,
	lines: 0,
	rows: [],
	quarantined: [],
	skipped: {},
	mergedInto: [],
	listDate: null,
	counters: { kinds: {}, withPoint: 0 },
});

export const skip = (result: ParseResult, reason: string, count = 1) => {
	result.skipped[reason] = (result.skipped[reason] ?? 0) + count;
};

/** A row that cannot be read. Its sample keeps the row's key only, never a name. */
export const quarantine = (result: ParseResult, lineNo: number, reason: string, id: string) => {
	result.quarantined.push({ lineNo, reason, sample: id.slice(0, 24) });
};

/** Belgium's bounding box, a little wider: a point outside it is a mistake, never kept. */
export function isInBelgium(longitude: number, latitude: number): boolean {
	return longitude >= 2.5 && longitude <= 6.45 && latitude >= 49.45 && latitude <= 51.55;
}

/** Whitespace collapsed and trimmed; null and undefined read as empty. */
export function clean(value: unknown): string {
	return (value === null || value === undefined ? "" : String(value)).replace(/\s+/g, " ").trim();
}
