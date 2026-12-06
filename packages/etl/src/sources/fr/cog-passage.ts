/**
 * Source: Insee, Code officiel géographique, table de passage 2003–2026
 * (published 19 March 2026, Licence Ouverte 2.0). Only unchanged or unique
 * successor relationships are safe to interpret; split communes are ambiguous.
 */
import { xlsxRows } from "../../lib/xlsx";
import { readZipEntries } from "../../lib/zip";

const CODE = /^(?:[0-9]{5}|2[AB][0-9]{3})$/;

export async function readCogPassage(
	archive: Buffer,
	year: number,
): Promise<{ rows: number; targets: Record<string, string> }> {
	const entries = readZipEntries(archive, (name) => name.endsWith(".xlsx"));
	if (entries.length !== 1 || !entries[0]) throw new Error("Expected one COG passage workbook");
	const candidates = new Map<string, Set<string>>();
	let header = false;
	let rows = 0;
	for await (const { cells } of xlsxRows(entries[0].data, "Table de passage")) {
		if (!header) {
			if (cells[0] === "CODGEO_INI" && cells[1] === `CODGEO_${year}`) header = true;
			continue;
		}
		const [code, target] = cells;
		if (!code && !target) continue;
		if (!code || !target || !CODE.test(code) || !CODE.test(target)) {
			throw new Error("Invalid commune code in the COG passage table");
		}
		rows++;
		if (!candidates.has(code)) candidates.set(code, new Set());
		candidates.get(code)?.add(target);
	}
	if (!header || rows === 0) throw new Error("Missing COG passage header or rows");
	const targets: Record<string, string> = {};
	for (const code of [...candidates.keys()].sort()) {
		const matches = candidates.get(code);
		if (matches?.size !== 1) continue;
		const [target] = matches;
		if (target && code !== target) targets[code] = target;
	}
	return { rows, targets };
}
