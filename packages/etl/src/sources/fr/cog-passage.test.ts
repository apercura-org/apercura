import { describe, expect, it } from "vitest";
import { writeXlsxSheets } from "../../lib/xlsx";
import { writeStoredZip } from "../../lib/zip";
import { readCogPassage } from "./cog-passage";
import { historicalCommuneTargets } from "./places";

const workbook = (rows: string[][]) =>
	writeStoredZip([
		{
			name: "passage.xlsx",
			data: writeXlsxSheets([{ name: "Table de passage", rows }]),
		},
	]);

describe("INSEE historical commune correspondences", () => {
	it("keeps unique successors, excludes identities, split and conflicting codes, and keeps leading zeros", async () => {
		const result = await readCogPassage(
			workbook([
				["Preamble"],
				["CODGEO_INI", "CODGEO_2026", "LIBGEO_2026"],
				["01001", "01002", "Example"],
				["01001", "01002", "Example"],
				["01002", "01002", "Example"],
				["01003", "01004", "Example"],
				["01003", "01005", "Example"],
				["01006", "01006", "Example"],
				["01006", "01007", "Example"],
				["2A123", "2A124", "Example"],
			]),
			2026,
		);
		expect(result).toEqual({ rows: 8, targets: { "01001": "01002", "2A123": "2A124" } });
	});
	it("rejects a different edition or malformed table", async () => {
		await expect(
			readCogPassage(
				workbook([
					["CODGEO_INI", "CODGEO_2025"],
					["01001", "01002"],
				]),
				2026,
			),
		).rejects.toThrow();
		await expect(
			readCogPassage(
				workbook([
					["CODGEO_INI", "CODGEO_2026"],
					["1001", "01002"],
				]),
				2026,
			),
		).rejects.toThrow();
	});
	it("contains the complete pinned set of unique public geography links", () => {
		expect(historicalCommuneTargets.size).toBeGreaterThan(1_000);
		// Administrative codes, not practitioner data.
		expect(historicalCommuneTargets.get("85166")).toBe("85194");
		expect(historicalCommuneTargets.get("74181")).toBe("74112");
	});
});
