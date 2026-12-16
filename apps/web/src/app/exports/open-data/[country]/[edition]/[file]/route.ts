import { LICENCE_OUVERTE_2 } from "@apercura/core/open-data";
import { connection } from "next/server";
import { requestedRange } from "~/lib/byte-range";
import { getDb, hasDatabaseUrl } from "~/server/db";
import { openDataEnabled, openDataKey } from "~/server/open-data/config";
import { publishedFile } from "~/server/open-data/read";
import { getStorage, storageConfigured } from "~/server/storage";

const notFound = () =>
	new Response("Not found", { status: 404, headers: { "cache-control": "no-store" } });

/**
 * A file of a published open data edition (docs/open-data.md). Streamed through the app: the
 * storage may have no public address, so there is nothing to redirect to. A download that stopped
 * resumes with `Range`. A cache asks again each time: the files are withdrawn as soon as somebody
 * objects to the page of an establishment they hold.
 */
export async function GET(
	request: Request,
	{ params }: RouteContext<"/exports/open-data/[country]/[edition]/[file]">,
) {
	await connection();
	if (!openDataEnabled() || !hasDatabaseUrl() || !storageConfigured()) return notFound();
	const address = await params;
	const file = await publishedFile(getDb(), address);
	if (!file) return notFound();

	const etag = `"${file.sha256}"`;
	const headers = new Headers({
		"content-type": file.mediaType,
		"content-disposition": `attachment; filename="apercura-fr-${address.edition}-${file.name}"`,
		"accept-ranges": "bytes",
		// Not compressed on the way: the length, the checksum and the ranges are the file's own.
		"cache-control": "no-cache, no-transform",
		etag,
		link: `<${LICENCE_OUVERTE_2.url}>; rel="license"`,
		"x-content-type-options": "nosniff",
	});
	const known = request.headers.get("if-none-match");
	if (known?.split(",").some((tag) => tag.trim().replace(/^W\//, "") === etag)) {
		return new Response(null, { status: 304, headers });
	}
	// A part of another edition's file would not join what the reader already has.
	const condition = request.headers.get("if-range");
	const range =
		condition === null || condition === etag
			? requestedRange(request.headers.get("range"), file.bytes)
			: null;
	if (range === "unsatisfiable") {
		headers.set("content-range", `bytes */${file.bytes}`);
		return new Response(null, { status: 416, headers });
	}
	headers.set("content-length", String(range ? range.end - range.start + 1 : file.bytes));
	if (range) headers.set("content-range", `bytes ${range.start}-${range.end}/${file.bytes}`);
	const status = range ? 206 : 200;
	if (request.method === "HEAD") return new Response(null, { status, headers });

	const body = await getStorage().open(openDataKey(address.edition, file.name), range ?? undefined);
	return body ? new Response(body, { status, headers }) : notFound();
}
