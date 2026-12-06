import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	downloadPublisherArchive,
	inspectPublisherArchive,
	isPublisherSource,
	PUBLISHER_SOURCES,
} from "./publisher-source";
import { writeXlsxSheets } from "./xlsx";
import { writeStoredZip } from "./zip";

const sample = writeStoredZip([
	{
		name: "partner.xml",
		data: Buffer.from("<PARTNER><ITEM><GLN>fictional</GLN></ITEM></PARTNER>"),
	},
]);
let dir: string;
beforeEach(async () => {
	dir = await mkdtemp(join(tmpdir(), "apercura-publisher-test-"));
});
afterEach(async () => {
	await rm(dir, { recursive: true, force: true });
});
describe("publisher archive receipt", () => {
	it("uses the documented fixed destination with a header-only credential and private file", async () => {
		const fetcher = vi.fn(async () => new Response(sample)).mockName("synthetic download");
		const receipt = await downloadPublisherArchive(
			"refdata",
			dir,
			{ ETL_CH_REFDATA_API_KEY: "fixture-key" },
			fetcher as unknown as typeof fetch,
		);
		expect(fetcher).toHaveBeenCalledWith(
			PUBLISHER_SOURCES.refdata.url,
			expect.objectContaining({
				headers: { "X-API-Key": "fixture-key", accept: "application/zip" },
				redirect: "error",
			}),
		);
		expect(receipt).toMatchObject({ source: "refdata", bytes: sample.length, xmlEntries: 1 });
		expect(JSON.stringify(receipt)).not.toMatch(/fixture-key|fictional/);
		expect((await stat(join(dir, "Refdata.Partners.zip"))).mode & 0o077).toBe(0);
	});
	it("rejects arbitrary sources and unconfigured credentials", async () => {
		expect(isPublisherSource("https://example.test")).toBe(false);
		const fetcher = vi.fn();
		await expect(
			downloadPublisherArchive("stockholm", dir, {}, fetcher as unknown as typeof fetch),
		).rejects.toThrow("ETL_DATA_REPO_TOKEN");
		expect(fetcher).not.toHaveBeenCalled();
	});
	it("does not echo provider errors or save non-archives", async () => {
		const denied = vi.fn(async () => new Response("private secret", { status: 403 }));
		await expect(
			downloadPublisherArchive(
				"refdata",
				dir,
				{ ETL_CH_REFDATA_API_KEY: "fixture-key" },
				denied as unknown as typeof fetch,
			),
		).rejects.toThrow("HTTP 403");
		const html = vi.fn(async () => new Response("<html>private secret</html>"));
		await expect(
			downloadPublisherArchive(
				"refdata",
				dir,
				{ ETL_CH_REFDATA_API_KEY: "fixture-key" },
				html as unknown as typeof fetch,
			),
		).rejects.toThrow("not a supported publisher archive");
		await expect(stat(join(dir, "Refdata.Partners.zip"))).rejects.toThrow();
	});
	it("does not replace an already archived file", async () => {
		const path = join(dir, "Refdata.Partners.zip");
		await writeFile(path, sample);
		const fetcher = vi.fn(async () => new Response(sample));
		await expect(
			downloadPublisherArchive(
				"refdata",
				dir,
				{ ETL_CH_REFDATA_API_KEY: "fixture-key" },
				fetcher as unknown as typeof fetch,
			),
		).rejects.toThrow();
		expect(await readFile(path)).toEqual(sample);
	});
	it("validates a private Stockholm workbook without publishing its data", async () => {
		const xlsx = writeXlsxSheets([
			{
				name: "Synthetic",
				rows: [
					["name", "postcode"],
					["private fixture", "123 45"],
				],
			},
		]);
		const fetcher = vi.fn(async () => new Response(xlsx));
		const receipt = await downloadPublisherArchive(
			"stockholm",
			dir,
			{ ETL_DATA_REPO_TOKEN: "fixture-token" },
			fetcher as unknown as typeof fetch,
		);
		expect(fetcher).toHaveBeenCalledWith(
			PUBLISHER_SOURCES.stockholm.url,
			expect.objectContaining({
				headers: {
					authorization: "Bearer fixture-token",
					accept: "application/vnd.github.raw+json",
				},
				redirect: "error",
			}),
		);
		expect(receipt.worksheets).toBe(1);
		expect(JSON.stringify(receipt)).not.toMatch(/private fixture|fixture-token/);
		expect(
			await inspectPublisherArchive("stockholm", join(dir, PUBLISHER_SOURCES.stockholm.file)),
		).toEqual(receipt);
	});
});
