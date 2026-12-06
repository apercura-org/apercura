/**
 * The shape the Italian lists are parsed into: one row per place (a pharmacy, a parapharmacy, a
 * hospital, an accredited private clinic, and the regional lists' outpatient clinics, nursing
 * homes, consultori…), ready for the merge (`../../merge-it.ts`), and the phones and points the
 * regional lists give the ministry's places (`./enrich.ts`).
 */
import type { ItIdScheme } from "@apercura/core";
import {
	IT_ADDICTION,
	IT_CLINIC,
	IT_FAMILY_COUNSELLING,
	IT_HOSPICE,
	IT_HOSPITAL,
	IT_LAB,
	IT_MENTAL_HEALTH,
	IT_NURSING_HOME,
	IT_OUT_OF_HOURS,
	IT_OUTPATIENT,
	IT_PARAPHARMACY,
	IT_PHARMACY,
	IT_REHABILITATION,
} from "@apercura/core/taxonomy";

/**
 * The ministry's three lists: pharmacies, parapharmacies (both published daily,
 * `FRM_FARMA_5_<date>.csv` and `FRM_PFARMA_7_<date>.csv`) and the yearly hospital bed counts per
 * facility.
 */
export const IT_MINISTRY_SOURCE_IDS = ["farmacie", "parafarmacie", "posti-letto"] as const;

/**
 * The regional lists (#331): Piemonte's public structures and private residences, Bolzano's
 * health layers, Trento's structures and Calabria's accredited private facilities give places of
 * their own; Lombardy's hospitals and Tuscany's pharmacies give phones to the ministry's.
 */
export const IT_REGIONAL_SOURCE_IDS = [
	"piemonte-strutture",
	"piemonte-residenze",
	"bolzano",
	"trento",
	"lombardia-ricoveri",
	"toscana-farmacie",
	"calabria",
] as const;

/** Every list read, as named in `stats.sources` and the guards. */
/** The same Lombardy dataset through its public Socrata query API, if the CSV export fails. */
export const LOMBARDIA_QUERY_LIMIT = 10_000;
export const LOMBARDIA_RICOVERI_FALLBACK = `https://www.dati.lombardia.it/resource/bxt2-8ckt.csv?$limit=${LOMBARDIA_QUERY_LIMIT}`;

export const IT_SOURCE_IDS = [...IT_MINISTRY_SOURCE_IDS, ...IT_REGIONAL_SOURCE_IDS] as const;

export type ItSourceId = (typeof IT_SOURCE_IDS)[number];
export type ItMinistrySourceId = (typeof IT_MINISTRY_SOURCE_IDS)[number];

export const isItMinistrySource = (source: ItSourceId): source is ItMinistrySourceId =>
	(IT_MINISTRY_SOURCE_IDS as readonly string[]).includes(source);

/**
 * Per list: where its file is (a ministry dataset's slug, or a regional list's address), file
 * name, the registry it is credited as, and for a list that gives places of its own their id
 * scheme, site source and kinds (null for a list that only completes the ministry's places).
 */
export const IT_SOURCES: Readonly<
	Record<
		ItSourceId,
		{
			/** The dataset's slug on dati.salute.gov.it (the hospitals' takes the year after it). */
			dataset: string | null;
			/** A regional list's address (its publisher's download), else null. */
			url: string | null;
			/** File name in `--source-dir` and the work directory. */
			file: string;
			/** The registry (`italy.registries`) a page built or completed from the list credits. */
			registry: string;
			idScheme: ItIdScheme | null;
			siteSource: string | null;
			professions: readonly string[];
		}
	>
> = {
	farmacie: {
		dataset: "farmacie",
		url: null,
		file: "farmacie.csv",
		registry: "it-farmacie",
		idScheme: "IT-FARM",
		siteSource: "it-farmacie",
		professions: [IT_PHARMACY],
	},
	parafarmacie: {
		dataset: "parafarmacie",
		url: null,
		file: "parafarmacie.csv",
		registry: "it-parafarmacie",
		idScheme: "IT-PFARM",
		siteSource: "it-parafarmacie",
		professions: [IT_PARAPHARMACY],
	},
	"posti-letto": {
		dataset: "posti-letto-struttura-ospedaliera",
		url: null,
		file: "posti-letto.csv",
		registry: "it-posti-letto",
		idScheme: "IT-HSP",
		siteSource: "it-posti-letto",
		professions: [IT_HOSPITAL, IT_CLINIC],
	},
	"piemonte-strutture": {
		dataset: null,
		url: "https://api.smartdatanet.it/api/Sanita_arpe_strutture_pubbliche_22166/download/22166/all",
		file: "piemonte-strutture.csv",
		registry: "it-piemonte-strutture",
		idScheme: "IT-PIE-STS",
		siteSource: "it-piemonte-strutture",
		professions: [
			IT_OUTPATIENT,
			IT_LAB,
			IT_NURSING_HOME,
			IT_FAMILY_COUNSELLING,
			IT_MENTAL_HEALTH,
			IT_ADDICTION,
			IT_OUT_OF_HOURS,
			IT_REHABILITATION,
			IT_HOSPICE,
		],
	},
	"piemonte-residenze": {
		dataset: null,
		url: "https://api.smartdatanet.it/api/Sanita_arpe_up_private_non_ospedaliere_22122/download/22122/all",
		file: "piemonte-residenze.csv",
		registry: "it-piemonte-residenze",
		idScheme: "IT-PIE-UP",
		siteSource: "it-piemonte-residenze",
		professions: [IT_NURSING_HOME],
	},
	bolzano: {
		dataset: null,
		url: "https://geoservices1.civis.bz.it/geoserver/p_bz-Health/ows?service=WFS&version=1.1.0&request=GetFeature&typeName=p_bz-Health:RestHomes,p_bz-Health:FamilyCounselingCenters,p_bz-Health:AmbulatoryHealthCareCenter,p_bz-Health:Hospitals,p_bz-Health:Pharmacies&outputFormat=application/json",
		file: "bolzano.json",
		registry: "it-bolzano",
		idScheme: "IT-BZ",
		siteSource: "it-bolzano",
		professions: [IT_NURSING_HOME, IT_FAMILY_COUNSELLING, IT_OUTPATIENT],
	},
	trento: {
		dataset: null,
		url: "https://servizi.apss.tn.it/opendata/SANSTRUT001.csv",
		file: "trento.csv",
		registry: "it-trento",
		idScheme: "IT-TN",
		siteSource: "it-trento",
		professions: [
			IT_OUTPATIENT,
			IT_LAB,
			IT_NURSING_HOME,
			IT_FAMILY_COUNSELLING,
			IT_MENTAL_HEALTH,
			IT_ADDICTION,
			IT_REHABILITATION,
			IT_HOSPICE,
		],
	},
	"lombardia-ricoveri": {
		dataset: null,
		url: "https://www.dati.lombardia.it/api/views/bxt2-8ckt/rows.csv?accessType=DOWNLOAD",
		file: "lombardia-ricoveri.csv",
		registry: "it-lombardia-ricoveri",
		idScheme: null,
		siteSource: null,
		professions: [],
	},
	"toscana-farmacie": {
		dataset: null,
		url: "http://www301.regione.toscana.it/bancadati/farmacie/index.csv",
		file: "toscana-farmacie.csv",
		registry: "it-toscana-farmacie",
		idScheme: null,
		siteSource: null,
		professions: [],
	},
	calabria: {
		dataset: null,
		url: "https://dati.regione.calabria.it/opendata/dataset/4bb51a09-ad4a-4a38-a50c-804b454cb4bb/resource/4ce50cbc-c3e7-4c50-ad19-3f54e0828a3b/download/dataset_registro_delle_strutture_sanitarie_private_accreditate.csv",
		file: "calabria.csv",
		registry: "it-calabria",
		idScheme: "IT-CAL",
		siteSource: "it-calabria",
		professions: [IT_OUTPATIENT, IT_LAB, IT_NURSING_HOME, IT_REHABILITATION, IT_HOSPICE],
	},
};

/** The `directory.practitioner_qualifications.source` of a pharmacy's type. */
export const IT_PHARMACY_TYPE_SOURCE = "tipologia";
/** The `directory.practitioner_qualifications.source` of a hospital's facility type. */
export const IT_FACILITY_TYPE_SOURCE = "tipo-struttura";
/** The `directory.practitioner_qualifications.source` of a hospital's areas of inpatient care. */
export const IT_CARE_AREA_SOURCE = "disciplina";
/**
 * The `directory.practitioner_qualifications.source` of a list a page credits beside its own (its
 * code: the registry id, `it-toscana-farmacie`): a regional list that gave it its phone or point.
 */
export const IT_CREDIT_SOURCE = "fonte";

export type ItPlace = {
	source: ItSourceId;
	/** Line of the file, from 1 (the header is line 1). */
	lineNo: number;
	idScheme: ItIdScheme;
	/** The ministry's code of the place: the page's and the site's key. */
	nationalId: string;
	professionCode: string;
	/** The name a page prints (`pharmacyNameIt`…). */
	name: string;
	/** Qualifications shown on the page (pharmacy type, facility type, areas of care). */
	qualifications: { source: string; code: string; label: string }[];
	/** `Via del Corso, 10`, or null. */
	street: string | null;
	/** Five digits, or null. */
	postcode: string | null;
	/** Municipality as the ministry writes it, cased (`Roma`, `Reggio nell'Emilia`). */
	city: string;
	/** A hamlet (frazione), when the pharmacies' list gives one. */
	hamlet: string | null;
	/** ISTAT municipality code, six digits (`058091`): the place's code. */
	municipalityCode: string;
	/** Province abbreviation (`RM`): places a site whose municipality ISTAT no longer lists. */
	provinceAbbreviation: string | null;
	/** ISTAT region code (`12`). */
	regionCode: string | null;
	/**
	 * WGS 84 point of the place: an open regional list's (Bolzano, Trento), or the ministry's own
	 * only when the run uses the register's coordinates.
	 */
	latitude: number | null;
	longitude: number | null;
	/** The place's phone (E.164), from its list or a regional list that completes it; else null. */
	phone: string | null;
	/** The registries (`it-toscana-farmacie`) that completed the place: credited on its page. */
	credits: string[];
	/**
	 * A list that may give the place its phone was left out of the run: its site keeps the phone
	 * it has.
	 */
	keepPhone: boolean;
};

export type QuarantinedLine = { lineNo: number; reason: string; sample: string };

/**
 * A regional line about a place of the ministry's lists: its phone or its point, given to the
 * ministry's place it strictly matches (`./enrich.ts`), never to another.
 */
export type ItEnrichment = {
	source: ItSourceId;
	lineNo: number;
	/** The ministry's list of the place it is about. */
	target: "farmacie" | "posti-letto";
	/** The code both lists share (a hospital's HSP.11 code), when they share one. */
	code: string | null;
	/** The place's name in the regional list. */
	name: string;
	/** Street and house number as the regional list writes them. */
	street: string | null;
	/** ISTAT municipality code (`021008`), or null when the list names the municipality only. */
	municipalityCode: string | null;
	/** The municipality's name, as the list writes it. */
	city: string;
	/** ISTAT region code (`09`). */
	regionCode: string;
	phone: string | null;
	latitude: number | null;
	longitude: number | null;
};

export type ParseResult = {
	source: ItSourceId;
	/** Data lines of the file (the header excluded), current and past. */
	lines: number;
	rows: ItPlace[];
	/** A regional list's lines about the ministry's places (phones, points). */
	enrichments: ItEnrichment[];
	quarantined: QuarantinedLine[];
	/** Lines left out on purpose, by reason (closed, duplicate…). */
	skipped: Record<string, number>;
	/** Minimisation and quality counters (`stats.sources.<id>.counters`). */
	counters: {
		/** Places whose published name lost an owner's title or a company form (and what followed). */
		namesShortened: number;
		/** Places with coordinates in the list (used only with `--register-coordinates`). */
		withPoint: number;
		/** Places whose postcode is not an Italian one: not stored. */
		invalidPostcodes: number;
		/** Hospitals whose name fills its 40-character field: its last word completed or left out. */
		namesCut: number;
		/** Places with a phone (a regional list's; mobile numbers are never read). */
		withPhone: number;
	};
};

export const emptyResult = (source: ItSourceId): ParseResult => ({
	source,
	lines: 0,
	rows: [],
	enrichments: [],
	quarantined: [],
	skipped: {},
	counters: { namesShortened: 0, withPoint: 0, invalidPostcodes: 0, namesCut: 0, withPhone: 0 },
});

export const skip = (result: ParseResult, reason: string) => {
	result.skipped[reason] = (result.skipped[reason] ?? 0) + 1;
};

/**
 * A line that cannot be read. Its sample keeps the ministry's code only, never a name: a
 * pharmacy's company name can name its pharmacists.
 */
export const quarantine = (result: ParseResult, lineNo: number, reason: string, id: string) => {
	result.quarantined.push({ lineNo, reason, sample: id.slice(0, 12) });
};
