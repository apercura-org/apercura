/**
 * The match that gives a practitioner the registry places nowhere Ameli's practice address
 * (#370, `AMELI_PRACTICE_VERDICTS_QUERY`), over hand-built temp tables: one case per rule, so an
 * address never goes to the wrong person.
 *
 * SYNTHETIC data only. Opt-in: runs when ETL_TEST_DATABASE_URL is set. Touches no permanent table.
 */
import postgres from "postgres";
import { afterAll, describe, expect, it } from "vitest";
import type { TransactionSql } from "../src/lib/db";
import { buildAmeliPracticeVerdicts } from "../src/merge-fr-ameli";

const url = process.env.ETL_TEST_DATABASE_URL;

type Person = {
	id: number;
	profession: string;
	slug: string | null;
	last: string;
	first: string;
	status?: string;
	placed?: boolean;
	suppressed?: boolean;
};

type Row = {
	last: string;
	first: string;
	specialty: string;
	place: number | null;
	address?: string | null;
};

/** Ameli specialties: GP (01, 22), cardiologist (03), biologist (38), dentist (19), nurse (24). */
const PROFESSIONS = [
	["01", "10"],
	["22", "10"],
	["03", "10"],
	["38", "10"],
	["19", "40"],
	["24", "60"],
];
const COMPATIBLE = [
	["01", "medecin-generaliste"],
	["01", "medecin"],
	["22", "medecin-generaliste"],
	["03", "cardiologue"],
	["38", "biologiste-medical"],
	["19", "chirurgien-dentiste"],
	["24", "infirmier"],
];

/** Rolls back whatever the body did: temp tables only. */
const rollback = Symbol("rollback");

describe.skipIf(!url)("Ameli practice addresses: the match (#370)", () => {
	const sql = postgres(url ?? "", { max: 1, onnotice: () => {} });

	/** The verdict of each candidate, by id, for these people and Ameli rows. */
	const verdicts = async (people: Person[], rows: Row[], professions = ["10", "40", "60"]) => {
		let result: Record<number, string> = {};
		try {
			await sql.begin(async (tx) => {
				await seed(tx as TransactionSql, people, rows);
				await buildAmeliPracticeVerdicts(tx as TransactionSql, professions);
				const found = await tx<{ practitioner_id: number; verdict: string }[]>`
					SELECT practitioner_id, verdict FROM ameli_practice_verdicts ORDER BY 1
				`;
				result = Object.fromEntries(found.map((row) => [row.practitioner_id, row.verdict]));
				throw rollback;
			});
		} catch (error) {
			if (error !== rollback) throw error;
		}
		return result;
	};

	const seed = async (tx: TransactionSql, people: Person[], rows: Row[]) => {
		await tx`
			CREATE TEMP TABLE ameli_address_people ON COMMIT DROP AS
			SELECT p.* FROM jsonb_to_recordset(${JSON.stringify(
				people.map((person) => ({
					id: person.id,
					profession_code: person.profession,
					listing_slug: person.slug,
					status: person.status ?? "active",
					last_key: person.last,
					first_key: person.first,
					placed: person.placed ?? false,
					suppressed: person.suppressed ?? false,
				})),
			)}::text::jsonb) AS p (
				id integer, profession_code text, listing_slug text, status text, last_key text,
				first_key text, placed boolean, suppressed boolean
			)
			-- As the import builds it: the practitioners the registry has not removed.
			WHERE status <> 'removed'
		`;
		await tx`
			CREATE TEMP TABLE run_ameli ON COMMIT DROP AS
			SELECT * FROM jsonb_to_recordset(${JSON.stringify(
				rows.map((row, index) => ({
					line_no: index + 1,
					last_key: row.last,
					first_key: row.first,
					specialty_code: row.specialty,
					place_id: row.place,
					address_line: row.address === undefined ? "1 Rue Exemple" : row.address,
				})),
			)}::text::jsonb) AS r (
				line_no integer, last_key text, first_key text, specialty_code text, place_id integer,
				address_line text
			)
		`;
		await tx`
			CREATE TEMP TABLE ameli_professions ON COMMIT DROP AS
			SELECT * FROM jsonb_to_recordset(${JSON.stringify(
				PROFESSIONS.map(([ameli_code, profession_code]) => ({ ameli_code, profession_code })),
			)}::text::jsonb) AS r (ameli_code text, profession_code text)
		`;
		await tx`
			CREATE TEMP TABLE ameli_compatible ON COMMIT DROP AS
			SELECT * FROM jsonb_to_recordset(${JSON.stringify(
				COMPATIBLE.map(([ameli_code, listing_slug]) => ({ ameli_code, listing_slug })),
			)}::text::jsonb) AS r (ameli_code text, listing_slug text)
		`;
	};

	const gp = (id: number, last: string, first: string, extra: Partial<Person> = {}): Person => ({
		id,
		profession: "10",
		slug: "medecin-generaliste",
		last,
		first,
		...extra,
	});
	const row = (last: string, first: string, extra: Partial<Row> = {}): Row => ({
		last,
		first,
		specialty: "01",
		place: 100,
		...extra,
	});

	afterAll(async () => {
		await sql.end();
	});

	it("publishes one practitioner whom one Ameli practitioner in one commune matches", async () => {
		expect(await verdicts([gp(1, "PRIGENT", "YANN")], [row("PRIGENT", "YANN")])).toEqual({
			1: "published",
		});
		// Several rows in one commune (two addresses, or two compatible specialty codes) are one
		// practitioner of Ameli's: still published.
		expect(
			await verdicts(
				[gp(1, "PRIGENT", "YANN")],
				[
					row("PRIGENT", "YANN"),
					row("PRIGENT", "YANN", { specialty: "22", address: "2 Place de la Mairie" }),
				],
			),
		).toEqual({ 1: "published" });
	});

	it("leaves out namesakes in the registry, placed or not", async () => {
		// Two GPs of the same names, neither placed: Ameli's row could be either's.
		expect(
			await verdicts([gp(1, "MARTIN", "JEAN"), gp(2, "MARTIN", "JEAN")], [row("MARTIN", "JEAN")]),
		).toEqual({ 1: "namesakes", 2: "namesakes" });
		// The namesake has a registry place: Ameli's row may well be his.
		expect(
			await verdicts(
				[gp(1, "MARTIN", "JEAN"), gp(2, "MARTIN", "JEAN", { placed: true })],
				[row("MARTIN", "JEAN")],
			),
		).toEqual({ 1: "namesakes" });
		// A namesake without a listing could be anyone of the profession.
		expect(
			await verdicts(
				[gp(1, "MARTIN", "JEAN"), gp(2, "MARTIN", "JEAN", { slug: null, placed: true })],
				[row("MARTIN", "JEAN")],
			),
		).toEqual({ 1: "namesakes" });
		// A namesake under a listing the row's specialty may also describe (Ameli's 01 is a GP's or a
		// doctor's without a specialty).
		expect(
			await verdicts(
				[gp(1, "MARTIN", "JEAN"), gp(2, "MARTIN", "JEAN", { slug: "medecin", placed: true })],
				[row("MARTIN", "JEAN")],
			),
		).toEqual({ 1: "namesakes" });
		// Dr Yann Prigent's case: a GP the registry places nowhere, and a biologist of the same names
		// placed in Brest, whom Ameli lists under his own specialty there. The GP row in Le Faouët
		// can only be the GP's.
		const prigent = [
			gp(1, "PRIGENT", "YANN"),
			gp(2, "PRIGENT", "YANN", { slug: "biologiste-medical", placed: true }),
		];
		expect(
			await verdicts(prigent, [
				row("PRIGENT", "YANN"),
				row("PRIGENT", "YANN", { specialty: "38", place: 200 }),
			]),
		).toEqual({ 1: "published" });
		expect(await verdicts(prigent, [row("PRIGENT", "YANN")])).toEqual({ 1: "published" });
		// Only the biologist's row: the GP is not in Ameli at all.
		expect(
			await verdicts(prigent, [row("PRIGENT", "YANN", { specialty: "38", place: 200 })]),
		).toEqual({});
		// A namesake of another profession does not count: Ameli's specialty tells them apart.
		expect(
			await verdicts(
				[
					gp(1, "MARTIN", "JEAN"),
					{ id: 2, profession: "60", slug: "infirmier", last: "MARTIN", first: "JEAN" },
				],
				[row("MARTIN", "JEAN")],
			),
		).toEqual({ 1: "published" });
	});

	it("leaves out a practitioner Ameli lists in several communes, or in none it can place", async () => {
		expect(
			await verdicts(
				[gp(1, "NOMADE", "LEON")],
				[row("NOMADE", "LEON"), row("NOMADE", "LEON", { place: 200 })],
			),
		).toEqual({ 1: "several_communes" });
		// A row whose postcode places it nowhere (a CEDEX) could be in another commune.
		expect(
			await verdicts(
				[gp(1, "NOMADE", "LEON")],
				[row("NOMADE", "LEON"), row("NOMADE", "LEON", { place: null })],
			),
		).toEqual({ 1: "unplaced" });
	});

	it("leaves out a practitioner of another specialty, or without a street address", async () => {
		// The registry has a cardiologist, Ameli a GP of the same names.
		expect(
			await verdicts([gp(1, "COEUR", "ANNE", { slug: "cardiologue" })], [row("COEUR", "ANNE")]),
		).toEqual({ 1: "specialty" });
		// One row of another specialty of the same profession, which no namesake explains, is enough
		// to leave it out: the GP may be that cardiologist too.
		expect(
			await verdicts(
				[gp(1, "COEUR", "ANNE")],
				[row("COEUR", "ANNE"), row("COEUR", "ANNE", { specialty: "03" })],
			),
		).toEqual({ 1: "specialty" });
		// A postal box only: no address.
		expect(
			await verdicts([gp(1, "BOITE", "PAUL")], [row("BOITE", "PAUL", { address: null })]),
		).toEqual({ 1: "no_address" });
	});

	it("only looks at active practitioners of the professions imported, without a registry place", async () => {
		const ameli = [
			row("PLACE", "ZOE"),
			row("RETIRE", "LUC"),
			row("OPPOSE", "EVE"),
			row("DENT", "ADA", { specialty: "19" }),
		];
		expect(
			await verdicts(
				[
					// Already placed by the registry: its address stays the registry's.
					gp(1, "PLACE", "ZOE", { placed: true }),
					// Removed from the registry.
					gp(2, "RETIRE", "LUC", { status: "removed" }),
					// Objected to the page.
					gp(3, "OPPOSE", "EVE", { suppressed: true }),
					// A dentist, out of the professions imported.
					{ id: 4, profession: "40", slug: "chirurgien-dentiste", last: "DENT", first: "ADA" },
					// No listing to match a specialty with.
					gp(5, "SANS", "LISTE", { slug: null }),
				],
				[...ameli, row("SANS", "LISTE")],
				["10", "60"],
			),
		).toEqual({});
		// Ameli rows of another profession's specialty are not this practitioner's.
		expect(
			await verdicts(
				[gp(1, "SOIN", "IDA")],
				[row("SOIN", "IDA", { specialty: "24", place: 300 }), row("SOIN", "IDA")],
			),
		).toEqual({ 1: "published" });
		// Nobody Ameli lists: no candidate at all.
		expect(await verdicts([gp(1, "INCONNU", "MAX")], [])).toEqual({});
	});
});
