/**
 * The shape of a rota of pharmacies on duty, whatever its market: a source fetches its files and
 * maps the columns it reads (`fetch`), then turns their rows into slots (`normalize`), which the
 * runner (`./run-duty.ts`) matches to the pharmacies' pages, places, checks and stores in
 * `directory.pharmacy_duty`. A source maps only the columns it reads: a column it does not name
 * (a pharmacist's name, a home telephone number) is never read.
 */
import type { CountryCode } from "@apercura/core/country";
import type { DutySlot, DutyWindow } from "@apercura/core/duty";
import type { Sql } from "../lib/db";
import type { SourceFile } from "../lib/files";

export type DutyLogger = (message: string) => void;

export type DutyFetchOptions = {
	/** No network: the files are read from `sourceDir`. */
	offline: boolean;
	/** A directory holding the source's files (fixtures, offline runs), or null to download. */
	sourceDir: string | null;
	/** Where downloads go. */
	workDir: string;
	env: NodeJS.ProcessEnv;
	log: DutyLogger;
};

/** A row of a rota: the columns read, by the source's own names, and where it comes from. */
export type DutyRecord = {
	/** The key of the file (`lefkosia`). */
	file: string;
	/** Record of the file, from 1 (the header is line 1). */
	lineNo: number;
	fields: Readonly<Record<string, string>>;
};

export type DutyFetch = {
	files: SourceFile[];
	/** Every data row of the files, blank separator rows left out. */
	records: DutyRecord[];
	/** Files that could not be fetched or read, by key: the run keeps the stored slots. */
	errors: Record<string, string>;
};

/** A slot as the source gives it, before it is matched to a page and placed. */
export type DutySlotRow = DutySlot & {
	file: string;
	lineNo: number;
	/** The pharmacy in the source: its official number, else a key of its address. */
	sourceKey: string;
	/** The pharmacy's official number in `DutySource.idScheme`, when the rota gives one. */
	officialId: string | null;
	/** As a page prints it, built from the rota's address (never a person's name). */
	name: string;
	/** The street and number, compared with the pages' addresses. */
	street: string | null;
	/** The town or community the rota names. */
	town: string | null;
	/** The district or region the rota (or its file) names. */
	district: string | null;
	/**
	 * The code of the place the slot is in (an INE municipality), when the rota, or a list it is
	 * read with, gives one: the place resolution tries it before the town's name.
	 */
	placeCode?: string | null;
	/** The address as a page prints it. */
	address: string | null;
	/** The pharmacy's own telephone number, E.164; never a home or mobile number. */
	phone: string | null;
};

export type DutyQuarantined = { file: string; lineNo: number; reason: string; sample: string };

export type DutyNormalized = {
	/** Data lines read. */
	lines: number;
	/** The slots that start in the window. */
	slots: DutySlotRow[];
	quarantined: DutyQuarantined[];
	/** Rows left out on purpose, by reason (outside the window, a duplicate…). */
	skipped: Record<string, number>;
	counters: Record<string, number>;
};

/** Resolves the place of a slot that matched no page: a place id of the market, or null. */
export type DutyPlaceResolver = (slot: DutySlotRow) => number | null;

/** A rota of pharmacies on duty. */
export interface DutySource {
	/** `directory.pharmacy_duty.source`, and the registry's id (`RegistrySource.id`). */
	readonly id: string;
	/** `directory.etl_runs.source` of its runs (`duty-<id>`). */
	readonly runSource: string;
	readonly country: CountryCode;
	/** The rota's time zone: its dates and hours are local. */
	readonly timeZone: string;
	/** The licence of the rota, as its registry names it. */
	readonly licence: string;
	/** The scheme of the official numbers it gives (`CY-FARM`), or null. */
	readonly idScheme: string | null;
	/** The profession codes of the pages a slot may be matched to (`CY_PHARMACY`). */
	readonly professionCodes: readonly string[];
	/** Fetches the files and maps the columns read. */
	fetch(window: DutyWindow, options: DutyFetchOptions): Promise<DutyFetch>;
	/** Turns the rows into slots, keeping those that start in the window. */
	normalize(fetched: DutyFetch, window: DutyWindow): DutyNormalized;
	/** The place of a slot that matched no page (the market's own place resolution). */
	placeResolver(sql: Sql): Promise<DutyPlaceResolver>;
	/**
	 * The key a slot's street and a page's address are compared by (`dutyAddressKey` when absent):
	 * a market whose rotas abbreviate the type of way (`CL`, `Avda.`) gives its own.
	 */
	readonly addressKey?: (street: string) => string;
	/**
	 * What a run replaces: the source's slots that start in the whole window (`window`, the
	 * default: a rota published ahead, every day of it), or only on the local days its slots start
	 * on, from the first to the last (`days`: a rota that gives today, or a few days, at a time,
	 * whose earlier slots must stay until they end).
	 */
	readonly replaces?: "window" | "days";
}
