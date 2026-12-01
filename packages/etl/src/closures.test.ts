import { describe, expect, it } from "vitest";
import {
	type Closure,
	Closures,
	closureListProblems,
	closuresDigest,
	inForce,
	logClosures,
} from "./closures";
import { CH_CLOSURES } from "./sources/ch/closures";
import { DE_CLOSURES } from "./sources/de/closures";

const closure = (overrides: Partial<Closure> = {}): Closure => ({
	idScheme: "DE-KHV",
	nationalId: "1a884746fe",
	name: "Klinik Muster",
	town: "Musterstadt",
	closedOn: "2025-05-28",
	source: "https://www.example.org/klinik-muster-schliesst",
	...overrides,
});

describe("closures", () => {
	it("apply from their closing day on", () => {
		expect(inForce(closure(), "2025-05-27")).toBe(false);
		expect(inForce(closure(), "2025-05-28")).toBe(true);
	});

	it("drop a closed row whose key holds the name they record, and report the others", () => {
		const closures = new Closures(
			[
				closure(),
				closure({ nationalId: "2222222222", name: "Klinik Beispiel" }),
				closure({ nationalId: "3333333333", name: "Klinik Fiktiv" }),
				closure({ nationalId: "4444444444", name: "Klinik Später", closedOn: "2027-01-31" }),
				closure({ idScheme: "DE-RHV", nationalId: "5555555555", name: "Reha Muster" }),
			],
			"2026-12-01",
		);
		const rows = [
			{ nationalId: "1a884746fe", name: "KLINIK  Muster" },
			{ nationalId: "2222222222", name: "Klinik Umbenannt" },
			{ nationalId: "4444444444", name: "Klinik Später" },
			{ nationalId: "9999999999", name: "Klinik Offen" },
		];
		const split = closures.split("DE-KHV", rows);
		expect(split.closed.map((row) => row.nationalId)).toEqual(["1a884746fe"]);
		expect(split.open.map((row) => row.nationalId)).toEqual([
			"2222222222",
			"4444444444",
			"9999999999",
		]);
		expect(closures.keys()).toEqual([{ idScheme: "DE-KHV", nationalId: "1a884746fe" }]);
		const report = closures.report();
		expect(report.inForce).toBe(4);
		expect(report.applied).toHaveLength(1);
		expect(report.renamed).toEqual([
			{
				idScheme: "DE-KHV",
				nationalId: "2222222222",
				expected: "Klinik Beispiel",
				found: "Klinik Umbenannt",
			},
		]);
		// Absent: in force, of a scheme the run read, and not in it. The rehabilitation clinic's
		// sheet was not read, so its entry is not reported absent.
		expect(report.absent).toEqual([
			{ idScheme: "DE-KHV", nationalId: "3333333333", name: "Klinik Fiktiv" },
		]);
		expect(report.pending.map((entry) => entry.nationalId)).toEqual(["4444444444"]);
		const lines: string[] = [];
		logClosures(report, (line) => lines.push(line));
		expect(lines[0]).toMatch(
			/^closures: 1 applied of 4 in force \(version [0-9a-f]{16}\), 1 to come$/,
		);
		expect(lines.slice(1).join("\n")).toMatch(/2222222222 is "Klinik Umbenannt"/);
		expect(lines.slice(1).join("\n")).toMatch(/3333333333 \(Klinik Fiktiv\) is no longer/);
	});

	it("are versioned by the entries in force, so a new entry or a day that came runs the import", () => {
		const list = [closure(), closure({ nationalId: "4444444444", closedOn: "2027-01-31" })];
		expect(closuresDigest(list, "2026-12-01")).toBe(
			closuresDigest([list[0] as Closure], "2026-12-01"),
		);
		expect(closuresDigest(list, "2027-01-31")).not.toBe(closuresDigest(list, "2026-12-01"));
		expect(closuresDigest([...list].reverse(), "2027-01-31")).toBe(
			closuresDigest(list, "2027-01-31"),
		);
	});

	it("are checked for a missing field, a date that is not a day, a link that is not https, a key listed twice", () => {
		expect(
			closureListProblems([
				closure(),
				closure({ closedOn: "2025-02-30" }),
				closure({ nationalId: "2", source: "http://www.example.org" }),
				closure({ nationalId: "3", town: " " }),
			]),
		).toEqual([
			"DE-KHV|1a884746fe: listed twice",
			'DE-KHV|1a884746fe: closedOn "2025-02-30" is not a day',
			'DE-KHV|2: "http://www.example.org" is not an https link',
			"DE-KHV|3: no name or town",
		]);
	});

	it("of Germany and Switzerland are well formed, each with a public source", () => {
		expect(closureListProblems(DE_CLOSURES)).toEqual([]);
		expect(closureListProblems(CH_CLOSURES)).toEqual([]);
		expect(new Set(DE_CLOSURES.map((entry) => entry.idScheme))).toEqual(
			new Set(["DE-KHV", "DE-RHV"]),
		);
		expect(new Set(CH_CLOSURES.map((entry) => entry.idScheme))).toEqual(new Set(["CH-BAG"]));
		// The four hospitals of the 2025 closure lists the audit found still listed (#287), and Heiden.
		for (const key of ["1a884746fe", "46b76fdec6", "b77ee15d0d", "8f1d8a0773"]) {
			expect(DE_CLOSURES.some((entry) => entry.nationalId === key)).toBe(true);
		}
		expect(CH_CLOSURES.some((entry) => entry.nationalId === "288014332")).toBe(true);
	});
});
