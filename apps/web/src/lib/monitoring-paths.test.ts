import { readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { scrubPath } from "@apercura/monitoring";
import { describe, expect, it } from "vitest";
import { APP_SEGMENTS, monitoringPathSegments } from "./monitoring-paths";

const APP_DIR = fileURLToPath(new URL("../app", import.meta.url));

/** The static folder names under src/app: no `[param]`, no `(group)`. */
function staticFolders(dir: string): string[] {
	return readdirSync(dir, { withFileTypes: true })
		.filter((entry) => entry.isDirectory())
		.flatMap((entry) => {
			const name = decodeURIComponent(entry.name);
			const own = /^[[(]/.test(name) ? [] : [name];
			return [...own, ...staticFolders(path.join(dir, entry.name))];
		});
}

describe("path segments of error reports", () => {
	const known = new Set(monitoringPathSegments());

	it("list every static folder of src/app", () => {
		const missing = [...new Set(staticFolders(APP_DIR))].filter(
			(name) => !(APP_SEGMENTS as readonly string[]).includes(name),
		);
		expect(missing).toEqual([]);
	});

	it("keep the static parts of the pages in every locale, never a slug or an id", () => {
		expect(scrubPath("/fr/praticien/camille-exemple-19999990013", known)).toBe("/fr/praticien/:x");
		expect(scrubPath("/gb/practitioner/jane-example-gb123", known)).toBe("/gb/practitioner/:x");
		expect(scrubPath("/fr/recherche?quoi=psychiatre&ou=Lyon", known)).toBe("/fr/recherche");
		expect(scrubPath("/fr/medecin-generaliste/75-paris", known)).toBe("/fr/:x/:x");
		expect(scrubPath("/api/ics/0123456789abcdef", known)).toBe("/api/ics/:x");
		expect(scrubPath("/api/monitoring/error", known)).toBe("/api/monitoring/error");
	});
});
