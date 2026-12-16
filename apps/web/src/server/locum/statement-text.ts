/*
 * The words of the printed statements, fee notes and exports. Always French, whatever language the
 * page is read in: they are accounting documents of a French practice, read by its accountant and
 * the tax office. They are kept here rather than in the catalogs because a document already issued
 * must read the same when it is downloaded again: change one only with care for those.
 */
import type { DayPart, LocumParty, StatementStatus } from "@apercura/core/locum";
import { FULL_SHARE_BPS } from "@apercura/core/retrocession";
import type { VatGround } from "~/lib/locum-statement-schema";

const NBSP = "\u00a0";

const decimals = (cents: number) => {
	const absolute = Math.abs(cents);
	return {
		sign: cents < 0 ? "-" : "",
		units: String(Math.floor(absolute / 100)),
		rest: String(absolute % 100).padStart(2, "0"),
	};
};

/** "1 234,50 €", without the thin spaces `Intl` would write. */
export function euros(cents: number): string {
	const { sign, units, rest } = decimals(cents);
	return `${sign}${units.replace(/\B(?=(\d{3})+$)/g, NBSP)},${rest}${NBSP}€`;
}

/** "1234,50", as a French spreadsheet reads a number. */
export function decimalComma(cents: number): string {
	const { sign, units, rest } = decimals(cents);
	return `${sign}${units},${rest}`;
}

/** "72,5 %". */
export function percent(bps: number): string {
	return `${String((bps * 100) / FULL_SHARE_BPS).replace(".", ",")}${NBSP}%`;
}

const longDate = new Intl.DateTimeFormat("fr-FR", { timeZone: "UTC", dateStyle: "long" });
const weekday = new Intl.DateTimeFormat("fr-FR", { timeZone: "UTC", weekday: "long" });
const at = (date: string) => new Date(`${date}T12:00:00Z`);

export const frenchDate = (date: string) => longDate.format(at(date));
export const frenchDay = (date: string) => `${weekday.format(at(date))} ${frenchDate(date)}`;
/** "03/11/2026". */
export const shortDate = (date: string) => date.split("-").reverse().join("/");
export const frenchPeriod = (from: string, to: string) =>
	from === to ? `Le ${frenchDate(from)}` : `Du ${frenchDate(from)} au ${frenchDate(to)}`;

export const PARTY: Record<LocumParty, string> = {
	locum: "Remplaçant",
	practice: "Praticien remplacé",
};

export const PART: Record<DayPart, string> = {
	full: "Journée",
	morning: "Matin",
	afternoon: "Après-midi",
};

export const STATUS: Record<Exclude<StatementStatus, "draft">, string> = {
	sent: "Envoyé, en attente de réponse",
	contested: "Contesté",
	accepted: "Accepté par les deux parties",
	superseded: "Remplacé par un relevé corrigé",
};

/** What a document of the series is. */
export const DOCUMENT = { note: "Note d’honoraires", credit: "Avoir" } as const;

/** Why no VAT is charged, as the issuer stated it. */
export const VAT: Record<VatGround, string> = {
	care: "Exonéré de TVA : article 261, 4, 1° du code général des impôts.",
	occasional:
		"Non soumis à la TVA : remplacement occasionnel, déclaré comme tel par l’émetteur (BOI-TVA-CHAMP-30-10-20-10, § 240).",
};

export const NO_PATIENT_DATA = "Ce document ne contient aucune donnée de patient.";
export const pageLabel = (page: number, pages: number) => `Page ${page} sur ${pages}`;
