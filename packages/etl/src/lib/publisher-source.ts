/**
 * Authorized, read-only receipt of publisher extracts. This does not import or
 * publish any records. The rights and the actual format still need review.
 * Fixed destinations keep secrets out of URLs, redirects and arbitrary hosts.
 */
import { createHash } from "node:crypto";
import { open, readFile, stat, unlink } from "node:fs/promises";
import { join } from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream as WebReadableStream } from "node:stream/web";
import { xlsxSheets } from "./xlsx";
import { zipEntries } from "./zip";

const DATA_REPO = "https://api.github.com/repos/apercura-org/apercura-data/contents";
export const PUBLISHER_SOURCES = {
	refdata: {
		url: "https://api.refdata.ch/partners/1.0/Refdata.Partners.zip",
		secret: "ETL_CH_REFDATA_API_KEY",
		file: "Refdata.Partners.zip",
		kind: "zip",
	},
	"refdata-archive": {
		url: `${DATA_REPO}/ch-refdata/Refdata.Partners.zip?ref=main`,
		secret: "ETL_DATA_REPO_TOKEN",
		file: "Refdata.Partners.zip",
		kind: "zip",
	},
	stockholm: {
		url: `${DATA_REPO}/se-stockholm/stockholm-health-centres.xlsx?ref=main`,
		secret: "ETL_DATA_REPO_TOKEN",
		file: "stockholm-health-centres.xlsx",
		kind: "xlsx",
	},
} as const;

export type PublisherSource = keyof typeof PUBLISHER_SOURCES;
export function isPublisherSource(value: unknown): value is PublisherSource {
	return typeof value === "string" && Object.hasOwn(PUBLISHER_SOURCES, value);
}

const MAX_BYTES = 100 * 1024 * 1024;

export type PublisherReceipt = {
	source: PublisherSource;
	bytes: number;
	sha256: string;
	xmlEntries: number;
	worksheets?: number;
};

export async function inspectPublisherArchive(
	source: PublisherSource,
	path: string,
): Promise<PublisherReceipt> {
	const size = (await stat(path)).size;
	if (size === 0 || size > MAX_BYTES)
		throw new Error("Publisher archive size outside supported range");
	const data = await readFile(path);
	let xmlEntries = 0;
	let totalXmlBytes = 0;
	let workbook = false;
	for (const entry of zipEntries(data, (name) => name.endsWith(".xml"))) {
		xmlEntries++;
		totalXmlBytes += entry.data.length;
		if (totalXmlBytes > 300 * 1024 * 1024) throw new Error("Publisher XML archive too large");
		if (entry.name === "xl/workbook.xml") workbook = true;
	}
	if (xmlEntries === 0) throw new Error("Publisher archive contains no XML");
	const kind = PUBLISHER_SOURCES[source].kind;
	if (kind === "xlsx" && !workbook) throw new Error("Publisher file is not an XLSX workbook");
	const worksheets = kind === "xlsx" ? xlsxSheets(data).length : undefined;
	return {
		source,
		bytes: data.length,
		sha256: createHash("sha256").update(data).digest("hex"),
		xmlEntries,
		...(worksheets === undefined ? {} : { worksheets }),
	};
}

/** Downloads into the caller's private work directory, never overwrites a file. */
export async function downloadPublisherArchive(
	source: PublisherSource,
	directory: string,
	env: NodeJS.ProcessEnv,
	fetcher: typeof fetch = fetch,
): Promise<PublisherReceipt> {
	const config = PUBLISHER_SOURCES[source];
	const credential = env[config.secret];
	if (!credential) throw new Error(`${config.secret} is not configured`);
	const headers: Record<string, string> =
		source === "refdata"
			? { "X-API-Key": credential, accept: "application/zip" }
			: { authorization: `Bearer ${credential}`, accept: "application/vnd.github.raw+json" };
	const path = join(directory, config.file);
	let response: Response;
	try {
		response = await fetcher(config.url, {
			headers,
			redirect: "error",
			signal: AbortSignal.timeout(180_000),
		});
	} catch {
		// Network errors can contain request details; never include their cause.
		throw new Error(`${source}: authorized download failed`);
	}
	if (!response.ok || !response.body) throw new Error(`${source}: HTTP ${response.status}`);
	const announced = Number(response.headers.get("content-length") ?? 0);
	if (announced > MAX_BYTES) throw new Error("Publisher archive too large");
	const output = await open(path, "wx", 0o600);
	let bytes = 0;
	try {
		const limit = new Transform({
			transform(chunk: Buffer, _encoding, callback) {
				bytes += chunk.length;
				callback(bytes > MAX_BYTES ? new Error("Publisher archive too large") : null, chunk);
			},
		});
		await pipeline(
			Readable.fromWeb(response.body as WebReadableStream<Uint8Array>),
			limit,
			output.createWriteStream(),
		);
		return await inspectPublisherArchive(source, path);
	} catch {
		// This is the exclusively created file, never a pre-existing extract.
		await output.close().catch(() => {});
		await unlink(path).catch(() => {});
		throw new Error(`${source}: download is not a supported publisher archive`);
	}
}
