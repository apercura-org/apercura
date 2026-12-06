/**
 * Reproduce the geographic snapshot from the official source archive. The
 * resulting pairs contain commune codes only (no registry or personal data).
 * Review any edition change before replacing the checked-in snapshot.
 */
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { readCogPassage } from "./cog-passage";

const input = process.argv[2];
const year = Number(process.argv[3] ?? 2026);
if (!input || !Number.isInteger(year)) throw new Error("Usage: generate-cog-passage <zip> <year>");
const archive = await readFile(input);
const { rows, targets } = await readCogPassage(archive, year);
if (rows < 30_000 || Object.keys(targets).length < 1_000) {
	throw new Error("Incomplete national COG passage table");
}
console.log(
	JSON.stringify(
		{
			year,
			sha256: createHash("sha256").update(archive).digest("hex"),
			rows,
			targets,
		},
		null,
		"\t",
	),
);
