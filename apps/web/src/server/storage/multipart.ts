/*
 * An object larger than what should sit in memory, sent to S3 in parts as it is produced
 * (https://docs.aws.amazon.com/AmazonS3/latest/userguide/mpuoverview.html). The object appears
 * only when the last request completes it: an upload that stops halfway leaves nothing to read,
 * and what was there before stays.
 */

/** S3 takes parts of 5 MiB or more, the last one excepted. */
export const PART_BYTES = 8 * 1024 * 1024;

export type PartRequest = (
	query: string,
	init: { method: "POST" | "PUT" | "DELETE"; body?: Uint8Array; headers?: Record<string, string> },
) => Promise<Response>;

/** The bytes regrouped in parts of `size`, the last one shorter. */
export async function* inParts(
	chunks: AsyncIterable<Uint8Array>,
	size: number,
): AsyncGenerator<Uint8Array> {
	let part = new Uint8Array(size);
	let filled = 0;
	for await (const chunk of chunks) {
		let offset = 0;
		while (offset < chunk.byteLength) {
			const taken = chunk.subarray(offset, offset + size - filled);
			part.set(taken, filled);
			filled += taken.byteLength;
			offset += taken.byteLength;
			if (filled === size) {
				yield part;
				part = new Uint8Array(size);
				filled = 0;
			}
		}
	}
	if (filled > 0) yield part.subarray(0, filled);
}

/** Sends `chunks` as one object. `request` signs and sends a query on the object's address. */
export async function uploadInParts(
	request: PartRequest,
	chunks: AsyncIterable<Uint8Array>,
	contentType: string,
	partBytes = PART_BYTES,
): Promise<void> {
	const started = await request("uploads=", {
		method: "POST",
		headers: { "content-type": contentType },
	});
	const uploadId = /<UploadId>([^<]+)<\/UploadId>/.exec(await started.text())?.[1];
	if (!started.ok || !uploadId) throw new Error(`Upload not started (${started.status})`);
	const upload = `uploadId=${encodeURIComponent(uploadId)}`;
	try {
		const parts: string[] = [];
		for await (const body of inParts(chunks, partBytes)) {
			const number = parts.length + 1;
			const sent = await request(`partNumber=${number}&${upload}`, { method: "PUT", body });
			const etag = sent.headers.get("etag");
			if (!sent.ok || !etag) throw new Error(`Part ${number} failed (${sent.status})`);
			parts.push(`<Part><PartNumber>${number}</PartNumber><ETag>${etag}</ETag></Part>`);
		}
		const completed = await request(upload, {
			method: "POST",
			headers: { "content-type": "application/xml" },
			body: new TextEncoder().encode(
				`<CompleteMultipartUpload>${parts.join("")}</CompleteMultipartUpload>`,
			),
		});
		// S3 may answer 200 and still report a failure in the body.
		if (!completed.ok || !(await completed.text()).includes("CompleteMultipartUploadResult")) {
			throw new Error(`Upload not completed (${completed.status})`);
		}
	} catch (error) {
		// Parts of an upload never completed stay on the bill until it is aborted.
		await request(upload, { method: "DELETE" }).catch(() => undefined);
		throw error;
	}
}
