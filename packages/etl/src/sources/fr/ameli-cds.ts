/**
 * Ameli's list of health centres (`liste-cds`, Cnam, Licence Ouverte 2.0, #323): `;`-separated
 * CSV, UTF-8 with BOM, quoted fields, one row per centre and specialty it offers, keyed by the
 * centre's FINESS ET number (`etab_finess`). It gives what FINESS+ often lacks: the centre's
 * phone and the care it offers. The merge uses a row only for a health centre of FINESS+ with the
 * same number and the same postcode (`matchAmeliCds`); its name and street are not read.
 */
import { toE164Fr } from "@apercura/core";
import { type CopyValue, openCopy } from "../../lib/copy";
import type { Sql } from "../../lib/db";
import type { Quarantine } from "../../lib/load";
import { mapColumns, nullIfEmpty, readQuotedRecords } from "../../lib/text";

export const AMELI_CDS_COLUMNS = {
	finessEt: "etab_finess",
	specialtyCode: "specialite_code",
	typeCode: "type_etab_code",
	phone: "coordonnees_num_tel",
	postcode: "coordonnees_code_postal",
} as const;

export const STG_AMELI_CDS_COLUMNS = [
	"line_no",
	"finess_et",
	"specialty_code",
	"phone",
	"postcode",
	"type_code",
] as const;

type Index = Record<keyof typeof AMELI_CDS_COLUMNS, number>;

/** A FINESS number: nine digits, or `2A`/`2B` and seven digits in Corsica. */
const FINESS = /^(?:\d{9}|2[AB]\d{7})$/;

/** Maps one row of the list, or "invalid" when its FINESS number or postcode is not one. */
export function ameliCdsRow(
	fields: string[],
	index: Index,
	lineNo: number,
): CopyValue[] | "invalid" {
	const finessEt = nullIfEmpty(fields[index.finessEt])?.toUpperCase() ?? null;
	const postcode = nullIfEmpty(fields[index.postcode]);
	if (!finessEt || !FINESS.test(finessEt) || (postcode !== null && !/^\d{5}$/.test(postcode))) {
		return "invalid";
	}
	return [
		lineNo,
		finessEt,
		nullIfEmpty(fields[index.specialtyCode]),
		toE164Fr(fields[index.phone]),
		postcode,
		nullIfEmpty(fields[index.typeCode]),
	];
}

export async function loadAmeliCds(
	sql: Sql,
	path: string,
	quarantine: Quarantine,
): Promise<{ lines: number; rows: number; invalid: number; centres: number }> {
	const writer = await openCopy(sql, "directory.stg_ameli_cds", STG_AMELI_CDS_COLUMNS);
	let index: Index | null = null;
	let lines = 0;
	let rows = 0;
	let invalid = 0;
	const centres = new Set<string>();
	try {
		for await (const { lineNo, fields } of readQuotedRecords(path, ";")) {
			if (index === null) {
				index = mapColumns("ameliCds", fields, AMELI_CDS_COLUMNS);
				continue;
			}
			lines++;
			const row = ameliCdsRow(fields, index, lineNo);
			if (row === "invalid") {
				invalid++;
				await quarantine.add("ameliCds", lineNo, "invalid_ameli_cds_row", fields.join(";"));
				continue;
			}
			centres.add(String(row[1]));
			await writer.write(row);
			rows++;
		}
	} finally {
		await writer.end();
	}
	return { lines, rows, invalid, centres: centres.size };
}
