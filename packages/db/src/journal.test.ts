import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const DRIZZLE_DIR = join(import.meta.dirname, "..", "drizzle");

type Journal = { entries: { idx: number; when: number; tag: string }[] };

const journal = JSON.parse(
	readFileSync(join(DRIZZLE_DIR, "meta", "_journal.json"), "utf8"),
) as Journal;

describe("migration journal", () => {
	it("lists every SQL file once, in order", () => {
		const files = readdirSync(DRIZZLE_DIR)
			.filter((name) => name.endsWith(".sql"))
			.map((name) => name.replace(/\.sql$/, ""))
			.sort();
		expect(journal.entries.map((entry) => entry.tag)).toEqual(files);
		journal.entries.forEach((entry, index) => {
			expect(entry.idx, entry.tag).toBe(index);
		});
	});

	it("dates every migration after the one before it", () => {
		// The migrator applies only the migrations dated after the last one a database ran: a
		// migration dated earlier (a branch generated before another merged) is skipped for good,
		// silently (#290).
		for (const [index, entry] of journal.entries.entries()) {
			if (index === 0) continue;
			const previous = journal.entries[index - 1];
			expect(entry.when, `${entry.tag} after ${previous?.tag}`).toBeGreaterThan(
				previous?.when ?? 0,
			);
		}
	});
});
