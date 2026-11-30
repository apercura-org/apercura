/**
 * The shape the health insurer's lists are parsed into: one row per contracted doctor and
 * practice, ready for the locator (`./locate.ts`) and the merge (`../../merge-hr.ts`).
 */

/** HZZO's lists of contracted doctors, as named in `--sources` and `ETL_HR_SOURCES`. */
export const HR_SOURCE_IDS = ["opca", "ped", "gin", "dent"] as const;

export type HrSourceId = (typeof HR_SOURCE_IDS)[number];

/** `directory.activities.source` of each list (the adapter's registry id). */
export const HR_LIST_SOURCE: Readonly<Record<HrSourceId, string>> = {
	opca: "hr-hzzo-opca",
	ped: "hr-hzzo-ped",
	gin: "hr-hzzo-gin",
	dent: "hr-hzzo-dent",
};

/** `directory.sites.source` of every practice: an institution's address is one place whatever its list. */
export const HR_SITE_SOURCE = "hr-hzzo";

export type HrRow = {
	source: HrSourceId;
	/** Row of the worksheet, from 1. */
	lineNo: number;
	/** The insurer's code of the doctor (`Šifra`, seven digits, leading zeros kept). */
	nationalId: string;
	/** `Prezime` as published (` BURIĆ`), trimmed. */
	lastNameSource: string;
	/** `Ime` as published (`MILAN `), trimmed. */
	firstNameSource: string;
	/** The insurer's regional office (`PU Bjelovar`): the counties the practice is in. */
	office: string;
	/** The institution's code (`DZ / Koncesionari`, `Šifra`, nine digits). */
	institutionCode: string;
	/** The institution's name as published (`O.DZ Bjel.-Bilog.žup. lok.Daruvar-om.`). */
	institutionName: string;
	/** `Naselje`: the settlement of the practice (`VELIKI ZDENCI`). */
	settlement: string | null;
	/** `Ulica` as published (`ANTUNA MIHANOVIĆA`), or null. */
	street: string | null;
	/** `Br.`: the house number (`8`, `13A`), or null. */
	number: string | null;
	/** `Grad/ općina/ gradska četvrt Grada Zagreba` (`GRUBIŠNO POLJE`, `DONJI GRAD`). */
	municipality: string | null;
};

export type QuarantinedLine = { lineNo: number; reason: string; sample: string };

export type HrParseResult = {
	source: HrSourceId;
	/** Data lines of the worksheet (rows naming an institution or a doctor, or failing to). */
	lines: number;
	rows: HrRow[];
	quarantined: QuarantinedLine[];
	/** Lines left out on purpose, by reason (a team without a named doctor…). */
	skipped: Record<string, number>;
};

export const skip = (result: HrParseResult, reason: string) => {
	result.skipped[reason] = (result.skipped[reason] ?? 0) + 1;
};

/**
 * Quarantines a line. Its sample holds the line's codes only (institution, doctor): never a name,
 * so a stored sample names nobody, and a suppressed doctor's code drops it (`SuppressedLines`).
 */
export const quarantine = (
	result: HrParseResult,
	lineNo: number,
	reason: string,
	codes: readonly string[],
) => {
	result.quarantined.push({ lineNo, reason, sample: JSON.stringify(codes).slice(0, 300) });
};
