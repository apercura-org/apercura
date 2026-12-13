/**
 * What Italy's rotas of pharmacies on duty share (`./it-fvg.ts`, `./it-firenze.ts`): their
 * streets, read as the ministry's list of pharmacies writes them; their municipalities, by ISTAT
 * code; their telephone numbers; their slots, in Rome's time.
 *
 * Every rota gives its own hours, read from the data (never a rule of thumb). Neither reads a
 * name: a pharmacy's sign or company name, which may be its pharmacist's, is never mapped; a slot
 * is named after where the pharmacy is.
 */
import { type LocalDate, toE164It } from "@apercura/core";
import { italy } from "@apercura/core/country";
import {
	type DutySlot,
	dutyKindOf,
	IT_DUTY_TIME_ZONE,
	localDutySlot,
	MAX_DUTY_HOURS,
} from "@apercura/core/duty";
import type { Sql } from "../lib/db";
import { streetKey } from "../sources/it/enrich";
import { streetIt } from "../sources/it/names";

/**
 * A street without what follows its house number: the hamlet or the town a rota or the ministry's
 * list adds (`Viale Capricorno 10 - Grado (Pineta)`, `Via Martiri Garibaldini, 3, Caneva di
 * Sacile`).
 */
function streetOnly(raw: string): string {
	return raw.replace(/(\d[\dA-Za-z/]*)\s*(?:\s-|,)\s*\p{L}.*$/u, "$1").trim();
}

/**
 * The key a rota's street and a page's address are compared by: the words that name the street
 * (no type of way, abbreviated or not, no particle), sorted, then the first house number, without
 * its letter or Florence's red `R` (`Via della Prova 17R`, `Via della Prova, 17/r` and `VIA PROVA
 * 17` give `PROVA|17`). Empty without a number or a word: such an address is never compared.
 */
export function itDutyStreetKey(street: string): string {
	const { numbers, words } = streetKey(streetOnly(street));
	const [number] = numbers;
	if (!number || words.size === 0) return "";
	return `${[...words].sort().join(" ")}|${number}`;
}

/** A rota's street as a page prints it (`Via Pisana 79R`), cased like the ministry's. */
export function itDutyStreet(raw: string): string | null {
	return streetIt(streetOnly(raw.replace(/^Via\.(?=\S)/i, "Via ")));
}

/** A pharmacy a rota names, after where it is (never after a pharmacist). */
export function itDutyName(street: string, town: string): string {
	return `Farmacia ${[street.replace(/,\s*/g, " "), town].filter(Boolean).join(", ")}`;
}

/** A rota's address as a page prints it: the street, then the municipality. */
export function itDutyAddress(street: string, town: string): string {
	return italy.address.lines({ street, postcode: null, city: town }).join(", ");
}

/**
 * The pharmacy's telephone number as a rota gives it, E.164, and what was left out: a mobile
 * number (`3…`), more often a person's than a pharmacy's line, is not kept, nor one that is no
 * Italian number. Of two numbers, the first (`toE164It`).
 */
export function itDutyPhone(raw: string): {
	phone: string | null;
	left: "mobile" | "invalid" | null;
} {
	const text = raw.trim();
	if (!text) return { phone: null, left: null };
	const phone = toE164It(text);
	if (!phone) return { phone: null, left: "invalid" };
	if (/^\+393/.test(phone)) return { phone: null, left: "mobile" };
	return { phone, left: null };
}

/**
 * The slot of a local date from a rota's start and end (minutes after that date's midnight): an
 * end at or before the start is the next day's. Its kind follows the day and the hours
 * (`dutyKindOf`). Null when it would run longer than any duty does.
 */
export function itDutySlot(date: LocalDate, start: number, end: number): DutySlot | null {
	if (start < 0 || start >= 24 * 60 || end > 48 * 60) return null;
	const until = end <= start ? end + 24 * 60 : end;
	if (until - start > MAX_DUTY_HOURS * 60) return null;
	return localDutySlot(date, start, until, dutyKindOf(date, until), IT_DUTY_TIME_ZONE);
}

/** The municipalities (ISTAT codes, six digits) a rota covers, to their places' ids. */
export async function loadItDutyPlaces(
	sql: Sql,
	departments: readonly string[],
): Promise<ReadonlyMap<string, number>> {
	const places = await sql<{ id: number; code: string }[]>`
		SELECT id, code FROM directory.places
		WHERE country = 'IT' AND kind = 'commune' AND removed_at IS NULL
			AND department_code = ANY (${[...departments]}::text[])
	`;
	return new Map(places.map((place) => [place.code, place.id]));
}
