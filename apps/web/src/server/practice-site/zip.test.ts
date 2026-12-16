import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { storedZip } from "./zip";

const text = (value: string) => new TextEncoder().encode(value);

describe("storedZip", () => {
	const entries = [
		{ name: "index.html", content: text("<!doctype html><p>Présentation</p>") },
		{ name: "fonts/allo.woff2", content: new Uint8Array([0, 255, 1, 254]) },
		{ name: "empty.txt", content: new Uint8Array() },
	];

	it("is read back by the system's own tool", () => {
		const folder = mkdtempSync(path.join(tmpdir(), "practice-site-"));
		try {
			const file = path.join(folder, "site.zip");
			writeFileSync(file, storedZip(entries));
			expect(execFileSync("unzip", ["-tq", file], { encoding: "utf8" })).toContain("No errors");
			execFileSync("unzip", ["-q", file, "-d", folder]);
			for (const { name, content } of entries) {
				expect(new Uint8Array(readFileSync(path.join(folder, name))), name).toEqual(content);
			}
		} finally {
			rmSync(folder, { recursive: true, force: true });
		}
	});

	it("gives the same bytes for the same files", () => {
		expect(storedZip(entries)).toEqual(storedZip(entries));
	});

	it("refuses a name that would leave the folder it is extracted in", () => {
		for (const name of ["../index.html", "a/../b", "/index.html", "a//b", "", "a\\b", "é.html"]) {
			expect(() => storedZip([{ name, content: text("") }]), name).toThrow(
				"Invalid ZIP entry name",
			);
		}
	});
});
