import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cyDutySlot, dutyWindow } from "@apercura/core/duty";
import { describe, expect, it } from "vitest";
import { CY_PHARMACIST, cyDutyRows, writeCyDutyFixtures } from "../../fixtures/generate-cy";
import { buildDutyOptions } from "../config";
import { checkDutyFeed, verdict } from "../guards";
import { buildCyPlaceIndex } from "../sources/cy/places";
import {
	CY_DUTY_DISTRICTS,
	cyDutySource,
	cyDutyUrls,
	normalizeCyDuty,
	parseCyDutyDate,
	placeCyDutyTown,
	readCyDutyFile,
} from "./cy";
import { buildDutyMatcher, type DutyCandidate } from "./match";
import { dutyExitCode } from "./run-duty";
import { parseDutySources } from "./sources";
import type { DutyRecord, DutySlotRow } from "./types";

const HEADER =
	"Date,Day,Reg. No.,Surmame,Name,Address,Additional Address Info,Muniuciplity / Community,Pharmacy Tel. No.,House Tel. No.";
const csv = (...rows: string[]) => Buffer.from(`﻿${[HEADER, ...rows].join("\r\n")}\r\n`);
/** 14 December 2026 in Nicosia: the window runs from the 13th to the 28th. */
const WINDOW = dutyWindow(Date.parse("2026-12-14T10:00:00Z"), "Europe/Nicosia");

const record = (fields: Record<string, string>, lineNo = 2, file = "lefkosia"): DutyRecord => ({
	file,
	lineNo,
	fields: {
		date: "14/12/26",
		day: "Δευτέρα",
		number: "101",
		street: "Οδός Παραδείγματος 12",
		town: "Λευκωσία",
		phone: "22000101",
		...fields,
	},
});

describe("Cyprus's rota: reading a district's file", () => {
	it("reads the columns it maps, and never the pharmacist's nor their house telephone", () => {
		const records = readCyDutyFile(
			"larnaka",
			csv(
				'14/12/26,Δευτέρα,103,Δοκιμαστής,Δοκιμή,"Οδός Παραδείγματος 51Γ,\nΣυνοικία Παραδείγματος",Δίπλα από το κατάστημα Δοκιμή,Λάρνακα,24000103,99000001',
				",,          ,,,,,,,",
				"15/12/26,Τρίτη,204,Δοκιμαστής,Δοκιμή,Οδός Υποδείγματος 103,,Λάρνακα,24002003,99000001",
			),
		);
		// The blank separator row is no row.
		expect(records).toHaveLength(2);
		expect(records[0]).toEqual({
			file: "larnaka",
			lineNo: 2,
			fields: {
				date: "14/12/26",
				day: "Δευτέρα",
				number: "103",
				street: "Οδός Παραδείγματος 51Γ, Συνοικία Παραδείγματος",
				town: "Λάρνακα",
				phone: "24000103",
			},
		});
		const text = JSON.stringify(records);
		for (const value of Object.values(CY_PHARMACIST)) expect(text).not.toContain(value);
		expect(records[1]?.lineNo).toBe(5);
	});

	it("refuses a file that is not the rota", () => {
		expect(() => readCyDutyFile("pafos", Buffer.from("District,S/N\r\nΠάφος,1\r\n"))).toThrow(
			/no column Date/,
		);
		expect(() => readCyDutyFile("pafos", Buffer.from(""))).toThrow(/empty file/);
	});

	it("reads both date formats the files use, and nothing else", () => {
		expect(parseCyDutyDate("01/10/26")?.toString()).toBe("2026-10-01");
		expect(parseCyDutyDate("30/04/2027")?.toString()).toBe("2027-04-30");
		expect(parseCyDutyDate("1/5/27")?.toString()).toBe("2027-05-01");
		expect(parseCyDutyDate("31/02/27")).toBeNull();
		expect(parseCyDutyDate("2026-12-14")).toBeNull();
		expect(parseCyDutyDate("")).toBeNull();
	});

	it("finds each district's file in the dataset's description, never another resource", () => {
		const distribution = (title: string, url: string, format = "csv") => ({
			"dct:title": title,
			"dct:format": { "dct:MediaTypeOrExtent": { "rdf:value": format } },
			"dcat:downloadURL": { "@rdf:resource": url },
		});
		const urls = cyDutyUrls({
			"dcat:Distribution": [
				distribution("Κατάλογος Ιδιωτικών Φαρμακείων (Παγκύπρια)", "https://x/all.csv"),
				distribution("Λευκωσία", "https://x/lefkosia.csv"),
				// The portal pads a title with a space.
				distribution("Λάρνακα ", "https://x/larnaka.csv"),
				distribution("Πάφος", "https://x/pafos.xlsx", "xlsx"),
				distribution("Πάφος", "https://x/pafos.csv"),
				distribution("ΛΕΜΕΣΟΣ", "https://x/lemesos.csv"),
			],
		});
		expect(urls).toEqual({
			lefkosia: "https://x/lefkosia.csv",
			larnaka: "https://x/larnaka.csv",
			pafos: "https://x/pafos.csv",
			lemesos: "https://x/lemesos.csv",
		});
		expect(CY_DUTY_DISTRICTS.map((district) => district.key)).toEqual([
			"lefkosia",
			"lemesos",
			"larnaka",
			"pafos",
			"ammochostos",
		]);
	});
});

describe("Cyprus's rota: slots", () => {
	it("gives each date the decree's hours, named after the address", () => {
		const result = normalizeCyDuty({ records: [record({})] }, WINDOW);
		expect(result.quarantined).toEqual([]);
		expect(result.slots).toEqual([
			{
				...cyDutySlot("2026-12-14"),
				file: "lefkosia",
				lineNo: 2,
				sourceKey: "101",
				officialId: "101",
				name: "Φαρμακείο, Οδός Παραδείγματος 12, Λευκωσία",
				street: "Οδός Παραδείγματος 12",
				town: "Λευκωσία",
				district: "Λευκωσία",
				address: "Οδός Παραδείγματος 12, Λευκωσία",
				phone: "+35722000101",
			},
		]);
	});

	it("quarantines what it cannot read, keeping the number only", () => {
		const result = normalizeCyDuty(
			{
				records: [
					record({ date: "14/13/26" }, 2),
					// 14 December 2026 is a Monday: a date read the wrong way round never passes.
					record({ day: "Τρίτη" }, 3),
					record({ number: "" }, 4),
					record({ street: "" }, 5),
					record({ town: "" }, 6),
				],
			},
			WINDOW,
		);
		expect(result.lines).toBe(5);
		expect(result.slots).toEqual([]);
		expect(result.quarantined.map((line) => [line.lineNo, line.reason, line.sample])).toEqual([
			[2, "no date", "101"],
			[3, "weekday does not match the date", "101"],
			[4, "no registration number", ""],
			[5, "no address", "101"],
			[6, "no town", "101"],
		]);
	});

	it("keeps the window's slots once, and no mobile number", () => {
		const result = normalizeCyDuty(
			{
				records: [
					record({ date: "12/12/26", day: "Σάββατο" }, 2),
					record({ date: "29/12/26", day: "Τρίτη" }, 3),
					record({}, 4),
					record({}, 5),
					record({ number: "107", phone: "99000107" }, 6),
					record({ number: "108", phone: "12" }, 7),
				],
			},
			WINDOW,
		);
		expect(result.skipped).toEqual({ "outside the window": 2, duplicate: 1 });
		expect(result.slots.map((slot) => [slot.sourceKey, slot.phone])).toEqual([
			["101", "+35722000101"],
			["107", null],
			["108", null],
		]);
		expect(result.counters).toEqual({ mobilePhones: 1, invalidPhones: 1 });
	});

	it("reads the synthetic rota's five files whole, with nothing quarantined", async () => {
		const dir = mkdtempSync(join(tmpdir(), "apercura-duty-unit-"));
		writeCyDutyFixtures(dir);
		const fetched = await cyDutySource.fetch(WINDOW, {
			offline: true,
			sourceDir: dir,
			workDir: dir,
			env: {},
			log: () => {},
		});
		expect(fetched.errors).toEqual({});
		expect(fetched.files.map((file) => file.key)).toEqual([
			"lefkosia",
			"lemesos",
			"larnaka",
			"pafos",
			"ammochostos",
		]);
		const result = cyDutySource.normalize(fetched, WINDOW);
		expect(result.lines).toBe(cyDutyRows().length);
		expect(result.quarantined).toEqual([]);
		// 16 days, six pharmacies a day; the row given twice is one slot.
		expect(result.slots).toHaveLength(96);
		expect(result.skipped.duplicate).toBe(1);
		const stored = JSON.stringify(result.slots);
		for (const value of Object.values(CY_PHARMACIST)) expect(stored).not.toContain(value);
		const raw = readFileSync(join(dir, "diimereyonta-pafos.csv"), "utf8");
		expect(raw).toContain(CY_PHARMACIST.house);
	});

	it("needs every district's file", async () => {
		const dir = mkdtempSync(join(tmpdir(), "apercura-duty-unit-"));
		const fetched = await cyDutySource.fetch(WINDOW, {
			offline: true,
			sourceDir: dir,
			workDir: dir,
			env: {},
			log: () => {},
		});
		expect(Object.keys(fetched.errors)).toEqual([
			"lefkosia",
			"lemesos",
			"larnaka",
			"pafos",
			"ammochostos",
		]);
		// The stage `directory.import_run_status()` reports.
		expect(fetched.errors.pafos).toMatch(/^fetch: /);
	});
});

describe("matching a slot to a pharmacy's page", () => {
	const page = (id: number, nationalId: string, placeId: number, addressLine: string) =>
		({
			practitionerId: id,
			idScheme: "CY-FARM",
			nationalId,
			placeId,
			addressLine,
		}) satisfies DutyCandidate;
	const slot = (officialId: string | null, street: string | null): DutySlotRow => ({
		...cyDutySlot("2026-12-14"),
		file: "lefkosia",
		lineNo: 2,
		sourceKey: officialId ?? "x",
		officialId,
		name: "Φαρμακείο",
		street,
		town: "Λευκωσία",
		district: "Λευκωσία",
		address: null,
		phone: null,
	});
	const pages = [
		page(1, "101", 10, "Οδός Παραδείγματος 12"),
		page(2, "102", 20, "Λεωφ. Υποδείγματος 5"),
		// Two pages at one address of one place: neither is guessed.
		page(3, "301", 10, "Οδός Κοινή 4"),
		page(4, "302", 10, "ΟΔΟΣ ΚΟΙΝΗ 4"),
	];

	it("finds a page by its number, at its own place", () => {
		const match = buildDutyMatcher(pages, "CY-FARM", () => 99);
		expect(match(slot("102", "Αλλού 1"))).toEqual({ practitionerId: 2, placeId: 20, by: "id" });
	});

	it("else by its address in the same place, whatever the spelling", () => {
		const match = buildDutyMatcher(pages, "CY-FARM", () => 10);
		// 106, a second pharmacist of 101's pharmacy, has no page of its own.
		expect(match(slot("106", "Οδός  ΠΑΡΑΔΕΙΓΜΑΤΟΣ 12"))).toEqual({
			practitionerId: 1,
			placeId: 10,
			by: "address",
		});
		// The same address in another place is another pharmacy.
		const elsewhere = buildDutyMatcher(pages, "CY-FARM", () => 20);
		expect(elsewhere(slot("106", "Οδός Παραδείγματος 12"))).toEqual({
			practitionerId: null,
			placeId: 20,
			by: "none",
		});
	});

	it("never guesses between two pages", () => {
		const match = buildDutyMatcher(pages, "CY-FARM", () => 10);
		expect(match(slot("999", "Οδός Κοινή 4"))).toEqual({
			practitionerId: null,
			placeId: 10,
			by: "ambiguous",
		});
	});

	it("keeps an unmatched slot's place, or none", () => {
		expect(buildDutyMatcher(pages, "CY-FARM", () => 10)(slot("999", "Αλλού 1"))).toEqual({
			practitionerId: null,
			placeId: 10,
			by: "none",
		});
		expect(buildDutyMatcher(pages, "CY-FARM", () => null)(slot("999", "Αλλού 1"))).toEqual({
			practitionerId: null,
			placeId: null,
			by: "none",
		});
		// Numbers of another scheme are never compared.
		expect(buildDutyMatcher(pages, "XX", () => null)(slot("101", null)).by).toBe("none");
	});
});

describe("duty guards", () => {
	it("blocks an empty window, whatever an approval says", () => {
		const checks = checkDutyFeed(
			"cy-diimereyonta",
			{ lines: 300, quarantined: 0, slots: 0, unplaced: 0 },
			90,
		);
		const result = verdict(checks, true);
		expect(result.ok).toBe(false);
		expect(result.blocking.map((check) => check.name)).toEqual(["duty.cy-diimereyonta.slots"]);
	});

	it("blocks a rota that lost half its slots, unless approved", () => {
		const checks = checkDutyFeed(
			"cy-diimereyonta",
			{ lines: 300, quarantined: 0, slots: 44, unplaced: 0 },
			90,
		);
		expect(verdict(checks, false).blocking).toEqual([
			{
				name: "duty.cy-diimereyonta.volume",
				ok: false,
				approvable: true,
				detail: "44 slots in the window vs 90 stored (51.11%)",
			},
		]);
		expect(verdict(checks, true).ok).toBe(true);
		expect(
			verdict(
				checkDutyFeed(
					"cy-diimereyonta",
					{ lines: 300, quarantined: 0, slots: 45, unplaced: 0 },
					90,
				),
				false,
			).ok,
		).toBe(true);
	});

	it("blocks more than 2% of rows quarantined", () => {
		const feed = { lines: 3000, slots: 90, unplaced: 0 };
		const over = checkDutyFeed("cy-diimereyonta", { ...feed, quarantined: 61 }, 0);
		expect(verdict(over, true).blocking.map((check) => check.name)).toEqual([
			"duty.cy-diimereyonta.quarantine",
		]);
		const within = checkDutyFeed("cy-diimereyonta", { ...feed, quarantined: 60 }, 0);
		expect(verdict(within, false).ok).toBe(true);
	});

	it("blocks more than 5% of the window's slots unplaced, never approvable", () => {
		const feed = { lines: 3000, quarantined: 0 };
		const over = checkDutyFeed("cy-diimereyonta", { ...feed, slots: 94, unplaced: 6 }, 0);
		expect(verdict(over, true).blocking).toEqual([
			{
				name: "duty.cy-diimereyonta.placement",
				ok: false,
				approvable: false,
				detail: "6 of 100 slots in the window not placed (6.00%)",
			},
		]);
		const within = checkDutyFeed("cy-diimereyonta", { ...feed, slots: 95, unplaced: 5 }, 0);
		expect(verdict(within, false).ok).toBe(true);
	});
});

describe("placing a rota's town", () => {
	const place = (id: number, code: string, name: string) => ({
		id,
		code,
		name,
		districtCode: code.slice(0, 1),
		postcodes: [],
		longitude: null,
		latitude: null,
	});
	// Real census names (CYSTAT, 2021): names, not people.
	const index = buildCyPlaceIndex([
		place(1, "1000", "Λευκωσία"),
		place(2, "1011", "Έγκωμη Λευκωσίας"),
		place(3, "3103", "Σωτήρα Αμμοχώστου"),
		place(4, "5214", "Σωτήρα Λεμεσού"),
		place(5, "5000", "Λεμεσός"),
		place(6, "5020", "Πάνω Πολεμίδια"),
		place(7, "5022", "Κάτω Πολεμίδια"),
		place(8, "4102", "Βορόκληνη (Ορόκληνη)"),
	]);

	it("places a town by its census name, or that name and its district's", () => {
		expect(placeCyDutyTown("Λευκωσία", "Λευκωσία", index)).toBe(1);
		expect(placeCyDutyTown("Έγκωμη", "Λευκωσία", index)).toBe(2);
		expect(placeCyDutyTown("Σωτήρα", "Αμμόχωστος", index)).toBe(3);
		expect(placeCyDutyTown("Σωτήρα", "Λεμεσός", index)).toBe(4);
	});

	it("knows the rota's own spellings and Nicosia's quarters, by district", () => {
		expect(placeCyDutyTown("Ορόκλινη", "Λάρνακα", index)).toBe(8);
		expect(placeCyDutyTown("Παλλουριώτισσα", "Λευκωσία", index)).toBe(1);
		expect(placeCyDutyTown("Παλλουριώτισσα", "Λεμεσός", index)).toBeNull();
	});

	it("never guesses", () => {
		// Κάτω or Πάνω Πολεμίδια; and never Λεμεσός, which `Πολεμίδια Λεμεσού` also names.
		expect(placeCyDutyTown("Πολεμίδια", "Λεμεσός", index)).toBeNull();
		expect(placeCyDutyTown("Άγνωστο Χωριό", "Πάφος", index)).toBeNull();
		expect(placeCyDutyTown(null, "Πάφος", index)).toBeNull();
	});
});

describe("etl:duty options", () => {
	const env = { DATABASE_URL_ETL: "postgres://localhost/x" };

	it("refreshes every rota by default, or those named", () => {
		expect(parseDutySources(undefined).map((source) => source.id)).toEqual([
			"cy-diimereyonta",
			"es-madrid-guardias",
			"es-navarra-guardias",
			"es-castellon-guardias",
			"es-zaragoza-guardias",
			"it-fvg-farmacie-turno",
			"it-firenze-turni-farmacie",
		]);
		expect(parseDutySources("cy-diimereyonta").map((source) => source.runSource)).toEqual([
			"duty-cy-diimereyonta",
		]);
		expect(() => parseDutySources("xx-garde")).toThrow(/Unknown duty source/);
	});

	it("reads local files only with --offline, and a date with --as-of", () => {
		expect(() => buildDutyOptions(new Map([["offline", true]]), env)).toThrow(/--source-dir/);
		const options = buildDutyOptions(
			new Map<string, string | true>([
				["offline", true],
				["source-dir", "/tmp/x"],
				["as-of", "2026-12-14"],
				["dry-run", true],
			]),
			{ ...env, APP_URL: "http://app" },
		);
		expect(options).toMatchObject({
			offline: true,
			sourceDir: "/tmp/x",
			asOf: "2026-12-14",
			dryRun: true,
			appUrl: null,
		});
		expect(() => buildDutyOptions(new Map([["as-of", "14/12/2026"]]), env)).toThrow(/--as-of/);
		expect(() => buildDutyOptions(new Map([["approve", "x"]]), env)).toThrow(/--approve/);
	});

	it("exits 1 when a rota failed, else 2 when one was blocked", () => {
		expect(dutyExitCode([{ status: "succeeded" }, { status: "dry_run" }])).toBe(0);
		expect(dutyExitCode([{ status: "blocked" }, { status: "succeeded" }])).toBe(2);
		expect(dutyExitCode([{ status: "blocked" }, { status: "failed" }])).toBe(1);
	});
});
