import { describe, expect, it } from "vitest";
import { inParts, type PartRequest, uploadInParts } from "./multipart";

async function* chunksOf(...sizes: number[]) {
	let value = 0;
	for (const size of sizes) {
		value += 1;
		yield new Uint8Array(size).fill(value);
	}
}

/** An S3 that keeps what it is sent; `failAt` is the part it refuses. */
function fakeS3(failAt?: number) {
	const calls: string[] = [];
	const parts: number[][] = [];
	let completed: string | null = null;
	const request: PartRequest = async (query, init) => {
		calls.push(`${init.method} ${query}`);
		if (init.method === "DELETE") return new Response(null, { status: 204 });
		if (query === "uploads=") {
			return new Response("<R><UploadId>a+b/c</UploadId></R>", { status: 200 });
		}
		if (init.method === "PUT") {
			if (parts.length + 1 === failAt) return new Response(null, { status: 500 });
			parts.push([...(init.body ?? [])]);
			return new Response(null, { status: 200, headers: { etag: `"tag-${parts.length}"` } });
		}
		completed = new TextDecoder().decode(init.body);
		return new Response("<CompleteMultipartUploadResult/>", { status: 200 });
	};
	return { request, calls, parts, completed: () => completed };
}

describe("an object sent in parts", () => {
	it("regroups the chunks, whatever their size", async () => {
		const parts: number[][] = [];
		for await (const part of inParts(chunksOf(3, 1, 7), 4)) parts.push([...part]);
		expect(parts).toEqual([
			[1, 1, 1, 2],
			[3, 3, 3, 3],
			[3, 3, 3],
		]);
	});

	it("is completed with the tag of each part, in order", async () => {
		const s3 = fakeS3();
		await uploadInParts(s3.request, chunksOf(3, 3), "text/csv", 4);
		expect(s3.calls).toEqual([
			"POST uploads=",
			"PUT partNumber=1&uploadId=a%2Bb%2Fc",
			"PUT partNumber=2&uploadId=a%2Bb%2Fc",
			"POST uploadId=a%2Bb%2Fc",
		]);
		expect(s3.completed()).toBe(
			'<CompleteMultipartUpload><Part><PartNumber>1</PartNumber><ETag>"tag-1"</ETag></Part><Part><PartNumber>2</PartNumber><ETag>"tag-2"</ETag></Part></CompleteMultipartUpload>',
		);
	});

	it("is aborted, never completed, when a part or its source fails", async () => {
		const refused = fakeS3(2);
		await expect(uploadInParts(refused.request, chunksOf(4, 4), "text/csv", 4)).rejects.toThrow(
			"Part 2 failed",
		);
		expect(refused.calls.at(-1)).toBe("DELETE uploadId=a%2Bb%2Fc");
		expect(refused.completed()).toBeNull();

		const cut = fakeS3();
		async function* broken() {
			yield new Uint8Array(4);
			throw new Error("connection lost");
		}
		await expect(uploadInParts(cut.request, broken(), "text/csv", 4)).rejects.toThrow(
			"connection lost",
		);
		expect(cut.calls.at(-1)).toBe("DELETE uploadId=a%2Bb%2Fc");
		expect(cut.completed()).toBeNull();
	});
});
