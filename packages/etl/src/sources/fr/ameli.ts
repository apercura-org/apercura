/**
 * Annuaire santé Ameli (Cnam): `;`-separated CSV, UTF-8 with BOM, quoted
 * fields. It has no RPPS, so rows are matched to practitioners strictly in SQL
 * (normalized names + same commune + compatible specialty, unique 1:1 only).
 * Its phone and street line give the phone of a practice the registry publishes
 * none for, at the same street address (#290), and the practice address of a
 * practitioner the registry places nowhere, matched without any doubt (#370,
 * `merge-fr-ameli.ts`).
 */
import { formatStreetText, toE164Fr } from "@apercura/core";
import { FR_AMELI_SPECIALTY_SLUGS } from "@apercura/core/taxonomy";
import { type CopyValue, openCopy } from "../../lib/copy";
import type { Sql } from "../../lib/db";
import type { Quarantine } from "../../lib/load";
import { mapColumns, nullIfEmpty, readQuotedRecords } from "../../lib/text";

export const AMELI_COLUMNS = {
	lastName: "ps_activite_nom",
	firstName: "ps_activite_prenom",
	carteVitale: "ps_activite_carte_vitale",
	apcv: "ps_activite_apcv",
	specialtyCode: "specialite_code",
	postcode: "coordonnees_code_postal",
	city: "coordonnees_ville",
	optionCode: "option_tarifaire_code",
	billingSector: "secteur_conventionnel_code",
	phone: "coordonnees_num_tel",
	street: "coordonnees_voie",
	complement: "coordonnees_complement",
	locality: "coordonnees_lieu_dit",
	company: "ps_activite_raison_sociale",
} as const;

export const STG_AMELI_COLUMNS = [
	"line_no",
	"last_name",
	"first_name",
	"specialty_code",
	"postcode",
	"city",
	"carte_vitale",
	"apcv",
	"billing_sector",
	"option_code",
	"phone",
	"street",
	"address_line",
	"address_complement",
] as const;

/** A postal box or a sorting code (`BP 132`, `CS 30001`, `TSA 10001`): not where anyone goes. */
const POSTAL_BOX = /^(?:BP|B\.P\.|CS|TSA|CP)\s*\d/i;

/**
 * On-call regulation, which Ameli lists as a GP's activity like a practice: the permanence des
 * soins ambulatoires (`PDSA`), the SAMU's call centre (`centre 15`, `régulation`). Patients call
 * the 15 there, nobody goes; the registry classes these activities as closed to patients too.
 */
const REGULATION = /\b(?:PDSA|SAMU|CENTRE 15|REGULATION)\b/;

/**
 * The practice's street line and complement as people read them (#370), in the case of a street
 * name (`104 RUE DE SAINT FIACRE` -> `104 Rue de Saint Fiacre`): the street (`coordonnees_voie`),
 * else the lieu-dit, which then is not repeated as the complement. A postal box is no address,
 * nor is a row of on-call regulation (`REGULATION`, in any of its fields or its company name).
 */
export function ameliAddress(
	street: string | undefined,
	complement: string | undefined,
	locality: string | undefined,
	company?: string,
): { line: string | null; complement: string | null } {
	const regulation = [street, complement, locality, company].some((value) =>
		REGULATION.test((value ?? "").normalize("NFD").replace(/\p{M}/gu, "").toUpperCase()),
	);
	if (regulation) return { line: null, complement: null };
	const clean = (value: string | undefined) => {
		const text = nullIfEmpty(value);
		return text && !POSTAL_BOX.test(text) ? formatStreetText(text) || null : null;
	};
	const streetLine = clean(street);
	const place = clean(locality);
	const line = streetLine ?? place;
	const rest = [clean(complement), streetLine ? place : null].filter(Boolean).join(", ");
	return { line, complement: line && rest ? rest : null };
}

type Index = Record<keyof typeof AMELI_COLUMNS, number>;

/** Maps one Ameli record, or null when its specialty is out of scope. */
export function ameliRow(
	fields: string[],
	index: Index,
	lineNo: number,
): CopyValue[] | "invalid" | null {
	const specialtyCode = nullIfEmpty(fields[index.specialtyCode]);
	if (!specialtyCode || !FR_AMELI_SPECIALTY_SLUGS[specialtyCode]) return null;
	const lastName = nullIfEmpty(fields[index.lastName]);
	const firstName = nullIfEmpty(fields[index.firstName]);
	const postcode = nullIfEmpty(fields[index.postcode]);
	if (!lastName || !firstName || !postcode || !/^\d{5}$/.test(postcode)) return "invalid";
	const billingSector = nullIfEmpty(fields[index.billingSector]);
	const optionCode = nullIfEmpty(fields[index.optionCode]);
	const address = ameliAddress(
		fields[index.street],
		fields[index.complement],
		fields[index.locality],
		fields[index.company],
	);
	return [
		lineNo,
		lastName,
		firstName,
		specialtyCode,
		postcode,
		nullIfEmpty(fields[index.city]),
		nullIfEmpty(fields[index.carteVitale]),
		nullIfEmpty(fields[index.apcv]),
		billingSector && /^[0-3]$/.test(billingSector) ? billingSector : null,
		optionCode && /^[34]$/.test(optionCode) ? optionCode : null,
		toE164Fr(fields[index.phone]),
		nullIfEmpty(fields[index.street]),
		address.line,
		address.complement,
	];
}

export async function loadAmeli(
	sql: Sql,
	path: string,
	quarantine: Quarantine,
): Promise<{ lines: number; rows: number; invalid: number }> {
	const writer = await openCopy(sql, "directory.stg_ameli", STG_AMELI_COLUMNS);
	let index: Index | null = null;
	let lines = 0;
	let rows = 0;
	let invalid = 0;
	try {
		for await (const { lineNo, fields } of readQuotedRecords(path, ";")) {
			if (index === null) {
				index = mapColumns("ameli", fields, AMELI_COLUMNS);
				continue;
			}
			lines++;
			const row = ameliRow(fields, index, lineNo);
			if (row === null) continue;
			if (row === "invalid") {
				invalid++;
				await quarantine.add("ameli", lineNo, "invalid_ameli_row", fields.join(";"));
				continue;
			}
			await writer.write(row);
			rows++;
		}
	} finally {
		await writer.end();
	}
	return { lines, rows, invalid };
}
