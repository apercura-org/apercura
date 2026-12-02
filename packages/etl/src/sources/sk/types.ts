/**
 * The Slovak layers read by `etl:sk` and the shape they are parsed into: one row per health
 * facility or pharmacy of a self-governing region's eVÚC register, ready to be placed
 * (`./places.ts`) and merged (`../../merge-sk.ts`).
 *
 * The layers, as named in `--sources`, `stats.sources`, the run's `files` and the guards, each an
 * ArcGIS Online feature layer whose item must still name its open licence (checked on every run):
 * - `bbsk-zariadenia`: the Banská Bystrica region's health facilities ("Zdravotnícke zariadenia",
 *   refreshed every night), `licenseInfo` "CC BY";
 * - `bbsk-lekarne`: the Banská Bystrica region's pharmacies and medical-device outlets ("Lekárne",
 *   every night), "CC BY";
 * - `ttsk-zariadenia`: the Trnava region's health facilities ("Zdravotnícke zariadenia v TTSK",
 *   last edited in July 2025, every row updated on 3 August 2023), "Creative Commons Attribution
 *   4.0 International (CC BY 4.0), eVUC";
 * - `ttsk-lekarne`: the Trnava region's pharmacies ("EVUC Lekárne TTSK (aktualizované)", last
 *   edited in December 2024), the same licence.
 *
 * A layer that cannot be fetched, read or checked is left out and keeps its pages (exit code 3).
 */
import type { SkIdScheme } from "@apercura/core";

export const SK_SOURCE_IDS = [
	"bbsk-zariadenia",
	"bbsk-lekarne",
	"ttsk-zariadenia",
	"ttsk-lekarne",
] as const;

export type SkSourceId = (typeof SK_SOURCE_IDS)[number];

/** The self-governing region a layer is the register of (its NUTS 3 code). */
export type SkRegionCode = "SK032" | "SK021";

const ARCGIS_ITEM = "https://www.arcgis.com/sharing/rest/content/items";

export type SkSourceConfig = {
	/** The layer's REST endpoint (overridden by `ETL_SK_<ID>_URL`, e.g. `ETL_SK_BBSK_LEKARNE_URL`). */
	layer: string;
	/** The ArcGIS item describing the layer: its licence, read on every run. */
	item: string;
	/** The licence the item must still name. */
	licence: RegExp;
	/** The layer's features (`{ "features": […] }`), its description and its item in `--source-dir`. */
	files: { features: string; layer: string; item: string };
	/** The region whose register it is. */
	region: SkRegionCode;
	idScheme: SkIdScheme;
	/** The activities' and sites' source, also the registry id of its credit. */
	registry: string;
	/** Pharmacies (Register humánnej farmácie) or health facilities (Register zdravotníctva). */
	kind: "facilities" | "pharmacies";
};

/** "CC BY" as the Banská Bystrica region writes it (`<p>CC BY</p>`), or the licence spelled out. */
const CC_BY = /\bCC[\s-]?BY\b|creative commons attribution/i;

/** Licences the import never relies on: share-alike, non-commercial, no derivatives. */
export const SK_REFUSED_LICENCE =
	/\bCC[\s-]?BY[\s-]+(?:SA|NC|ND)\b|share ?alike|non-?commercial|no ?deriv/i;

/** CC BY 4.0, as the Trnava region names it. */
const CC_BY_4 = /creative commons attribution 4\.0|\bCC BY 4\.0\b/i;

export const SK_SOURCES: Readonly<Record<SkSourceId, SkSourceConfig>> = {
	"bbsk-zariadenia": {
		layer:
			"https://services-eu1.arcgis.com/ODrCBoJHlKVMl3Cg/arcgis/rest/services/Zdravotnícke_zariadenia_II/FeatureServer/0",
		item: `${ARCGIS_ITEM}/d15b09a04fb74996bfb0dcd9d9a64e3e`,
		licence: CC_BY,
		files: {
			features: "sk-bbsk-zariadenia.json",
			layer: "sk-bbsk-zariadenia.layer.json",
			item: "sk-bbsk-zariadenia.item.json",
		},
		region: "SK032",
		idScheme: "SK-BBSK",
		registry: "sk-bbsk-zariadenia",
		kind: "facilities",
	},
	"bbsk-lekarne": {
		layer:
			"https://services-eu1.arcgis.com/ODrCBoJHlKVMl3Cg/arcgis/rest/services/RHF_Lekárne_view/FeatureServer/0",
		item: `${ARCGIS_ITEM}/a82de9e420844bab862dcf968a0abc57`,
		licence: CC_BY,
		files: {
			features: "sk-bbsk-lekarne.json",
			layer: "sk-bbsk-lekarne.layer.json",
			item: "sk-bbsk-lekarne.item.json",
		},
		region: "SK032",
		idScheme: "SK-BBSK-LEK",
		registry: "sk-bbsk-lekarne",
		kind: "pharmacies",
	},
	"ttsk-zariadenia": {
		layer:
			"https://services-eu1.arcgis.com/WhQc2QZAmyA40edq/arcgis/rest/services/Evuc_ambulancie_TTSK/FeatureServer/0",
		item: `${ARCGIS_ITEM}/217f47baebc64d4398db32cd4a281cca`,
		licence: CC_BY_4,
		files: {
			features: "sk-ttsk-zariadenia.json",
			layer: "sk-ttsk-zariadenia.layer.json",
			item: "sk-ttsk-zariadenia.item.json",
		},
		region: "SK021",
		idScheme: "SK-TTSK",
		registry: "sk-ttsk-zariadenia",
		kind: "facilities",
	},
	"ttsk-lekarne": {
		layer:
			"https://services-eu1.arcgis.com/WhQc2QZAmyA40edq/arcgis/rest/services/EVUC_Lekárne_TTSK_(aktualizované)/FeatureServer/0",
		item: `${ARCGIS_ITEM}/7b5f88d39eb94da292f6e957d8245845`,
		licence: CC_BY_4,
		files: {
			features: "sk-ttsk-lekarne.json",
			layer: "sk-ttsk-lekarne.layer.json",
			item: "sk-ttsk-lekarne.item.json",
		},
		region: "SK021",
		idScheme: "SK-TTSK-LEK",
		registry: "sk-ttsk-lekarne",
		kind: "pharmacies",
	},
};

/** `directory.sites.source` of every Slovak place: one source, a site per facility. */
export const SK_SITE_SOURCE = "sk-evuc";

/** The run's `files` key of a layer (its registry id). */
export const skFileKey = (source: SkSourceId): string => SK_SOURCES[source].registry;

/** A facility or a pharmacy as one of the four layers gives it, before it is placed. */
export type SkRow = {
	source: SkSourceId;
	/** Feature of the layer, from 1, in the layer's order. */
	lineNo: number;
	idScheme: SkIdScheme;
	/** The page's key under its scheme (`3fa9c01b2e`, `14019`). */
	nationalId: string;
	professionCode: string;
	/** The register's kind, as written (`chirurgická ambulancia`, `verejná lekáreň`). */
	kind: string;
	/**
	 * The name as the register gives it, spaces collapsed (`Chirurgická ambulancia, Detva,
	 * (1.HILARION s.r.o.)`, `Lekáreň PRI STANICI`), never shortened.
	 */
	name: string;
	/** The street and number (`Kpt.Nálepku 643/10`), or null when the layer gives none. */
	street: string | null;
	/** The postcode in its written form (`962 12`), or null. */
	postcode: string | null;
	/** The post town of the address (`Detva`): the town after the postcode. */
	postTown: string | null;
	/** The municipality as the layer names it (`Detva`, `Banská Bystrica`). */
	municipality: string;
	/** The municipality's six-digit code, when the layer gives it (BBSK's facilities). */
	municipalityCode: string | null;
	/** The district as the layer names it (`Detva`, `Dunajská Streda`). */
	district: string;
	/** The layer's point (WGS 84), or null. */
	longitude: number | null;
	latitude: number | null;
	/** A fixed line of the place, E.164 (`+421455459074`); never a mobile number. */
	phone: string | null;
};

export type QuarantinedLine = { lineNo: number; reason: string; sample: string };

export type ParseResult = {
	source: SkSourceId;
	/** Features of the layer. */
	lines: number;
	rows: SkRow[];
	quarantined: QuarantinedLine[];
	/** Features left out on purpose, by reason (an ambulance base, a closed facility…). */
	skipped: Record<string, number>;
	counters: {
		/** Rows listed by profession code. */
		kinds: Record<string, number>;
		/** Rows whose name carries a doctor's title (`MUDr.`, `MDDr.`): named after a person. */
		namedAfterDoctor: number;
		/** Mobile numbers left out of the phone field. */
		mobilesLeftOut: number;
	};
	/** The newest date the layer's rows carry (TTSK's `F_Dátum_aktualizácie_`), `YYYY-MM-DD`. */
	rowsDate: string | null;
};

export const emptyResult = (source: SkSourceId): ParseResult => ({
	source,
	lines: 0,
	rows: [],
	quarantined: [],
	skipped: {},
	counters: { kinds: {}, namedAfterDoctor: 0, mobilesLeftOut: 0 },
	rowsDate: null,
});

export const skip = (result: ParseResult, reason: string, count = 1) => {
	result.skipped[reason] = (result.skipped[reason] ?? 0) + count;
};

/** A feature that cannot be read. Its sample keeps the feature's numbers only, never a name. */
export const quarantine = (result: ParseResult, lineNo: number, reason: string, id: string) => {
	result.quarantined.push({ lineNo, reason, sample: id.slice(0, 24) });
};

/** Whitespace collapsed and trimmed; null and undefined read as empty. */
export function clean(value: unknown): string {
	return (value === null || value === undefined ? "" : String(value)).replace(/\s+/g, " ").trim();
}
