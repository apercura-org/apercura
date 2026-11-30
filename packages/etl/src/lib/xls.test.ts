import { describe, expect, it } from "vitest";
import { isCompoundFile, rkValue, writeXls, xlsRows, xlsSheets } from "./xls";
import { writeXlsx } from "./xlsx";

const ROWS = [
	["Naziv ustanove", "HPT broj", "Ulica", "Kućni broj"],
	["Ljekarna Đurđević", 43000, "Masarykova", "9"],
	["Ljekarna „Primjer” Čakovec", 40000, "Ulica bana Josipa Jelačića", "13c"],
	[null, 4.5, { formula: "Žitnjak" }, 1234567890123],
];

describe("the BIFF8 reader", () => {
	it("reads a workbook's sheets and cells: shared strings, numbers, a formula's text", () => {
		const data = writeXls([
			{ name: "LJEKARNE", rows: ROWS },
			{ name: "Druga", rows: [["x", -12]] },
		]);
		expect(isCompoundFile(data)).toBe(true);
		expect(xlsSheets(data).map((sheet) => sheet.name)).toEqual(["LJEKARNE", "Druga"]);
		expect(xlsRows(data)).toEqual([
			{ rowNo: 1, cells: ["Naziv ustanove", "HPT broj", "Ulica", "Kućni broj"] },
			{ rowNo: 2, cells: ["Ljekarna Đurđević", "43000", "Masarykova", "9"] },
			{
				rowNo: 3,
				cells: ["Ljekarna „Primjer” Čakovec", "40000", "Ulica bana Josipa Jelačića", "13c"],
			},
			{ rowNo: 4, cells: ["", "4.5", "Žitnjak", "1234567890123"] },
		]);
		expect(xlsRows(data, "Druga")).toEqual([{ rowNo: 1, cells: ["x", "-12"] }]);
		expect(xlsRows(data, (name) => name.startsWith("Dru"))[0]?.cells[1]).toBe("-12");
		expect(() => xlsRows(data, "Nema")).toThrow(/worksheet/);
	});

	it("reads shared strings split across CONTINUE records, their width switching mid-string", () => {
		const long = `${"Š".repeat(40)}${"a".repeat(40)}`;
		const strings = Array.from({ length: 60 }, (_, index) => `${long} ${index}`);
		const data = writeXls([{ name: "S", rows: strings.map((text) => [text]) }], { sstLimit: 64 });
		expect(xlsRows(data).map((row) => row.cells[0])).toEqual(strings);
	});

	it("reads a small workbook from the compound file's mini stream, and a large one over several FAT sectors", () => {
		const small = writeXls([{ name: "Mala", rows: [["jedan", 1]] }], { mini: true });
		expect(xlsRows(small)).toEqual([{ rowNo: 1, cells: ["jedan", "1"] }]);
		const rows = Array.from({ length: 3_000 }, (_, index) => [`Redak ${index}`, index, index * 2]);
		const large = writeXls([{ name: "Velika", rows }]);
		expect(large.length).toBeGreaterThan(64 * 1024);
		const read = xlsRows(large);
		expect(read).toHaveLength(3_000);
		expect(read[2_999]?.cells).toEqual(["Redak 2999", "2999", "5998"]);
	});

	it("decodes RK numbers: integers, hundredths and truncated doubles", () => {
		expect(rkValue((123 << 2) | 0x02)).toBe(123);
		expect(rkValue((12345 << 2) | 0x03)).toBe(123.45);
		expect(rkValue(-8 | 0x02)).toBe(-2);
		// 1.0 as a double: 0x3FF00000 in its top 32 bits.
		expect(rkValue(0x3ff00000)).toBe(1);
		expect(rkValue(0x3ff00000 | 0x01)).toBe(0.01);
	});

	it("refuses what is not a BIFF8 workbook rather than guessing", () => {
		expect(() => xlsRows(Buffer.from("<html>Stranica nije pronađena</html>"))).toThrow(
			/compound file/,
		);
		expect(() => xlsRows(writeXlsx([["a"]]))).toThrow(/compound file/);
		const data = writeXls([{ name: "S", rows: [["a"]] }]);
		const truncated = data.subarray(0, 1024);
		expect(() => xlsRows(truncated)).toThrow();
		// A BIFF5 version in the first BOF.
		const old = Buffer.from(data);
		const bof = old.indexOf(Buffer.from([0x09, 0x08, 0x10, 0x00, 0x00, 0x06]));
		old.writeUInt16LE(0x0500, bof + 4);
		expect(() => xlsRows(old)).toThrow(/BIFF8/);
	});
});
