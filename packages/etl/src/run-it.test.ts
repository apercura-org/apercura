import { describe, expect, it, vi } from "vitest";
import { buildItOptions } from "./config";
import type { SourceFile } from "./lib/files";
import { downloadItList } from "./run-it";
import { IT_SOURCES, LOMBARDIA_RICOVERI_FALLBACK } from "./sources/it/types";

const source = "lombardia-ricoveri";
const primary = IT_SOURCES[source].url;
const db = { DATABASE_URL: "postgres://test:pass@localhost/test" };
const file: SourceFile = {
	key: source,
	url: LOMBARDIA_RICOVERI_FALLBACK,
	resolvedUrl: LOMBARDIA_RICOVERI_FALLBACK,
	path: "/tmp/fictional.csv",
	bytes: 1000,
	sha256: "synthetic",
	lastModified: null,
	utf8Valid: null,
	endsWithNewline: true,
};

describe("Lombardy hospital download", () => {
	it("tries the identical distribution on the alternate host when the first fails", async () => {
		const download = vi
			.fn()
			.mockRejectedValueOnce(new Error("network unavailable"))
			.mockResolvedValueOnce(file);
		await expect(
			downloadItList(source, buildItOptions(new Map(), db), file.path, () => {}, download),
		).resolves.toBe(file);
		expect(download.mock.calls.map(([arg]) => arg.url)).toEqual([
			primary,
			LOMBARDIA_RICOVERI_FALLBACK,
		]);
	});

	it("does not replace an explicit source override", async () => {
		const download = vi.fn().mockRejectedValue(new Error("network unavailable"));
		const url = "https://example.test/fictional.csv";
		const options = buildItOptions(new Map(), { ...db, ETL_IT_LOMBARDIA_RICOVERI_URL: url });
		await expect(downloadItList(source, options, file.path, () => {}, download)).rejects.toThrow(
			"network unavailable",
		);
		expect(download).toHaveBeenCalledOnce();
		expect(download.mock.calls[0]?.[0].url).toBe(url);
	});
});
