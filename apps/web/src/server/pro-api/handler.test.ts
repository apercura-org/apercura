import { afterEach, describe, expect, it, vi } from "vitest";
import { proApiAdminEnabled, proApiEnabled, proApiPageEnabled } from "./config";
import { decodeCursor, encodeCursor } from "./cursor";
import { answerApi, jsonWithEtag } from "./handler";
import { ApiProblem } from "./problem";

afterEach(() => vi.unstubAllEnvs());

describe("the API's switches", () => {
	it("are off unless asked, and either one opens the administrators' screens", () => {
		for (const enabled of [proApiEnabled, proApiPageEnabled, proApiAdminEnabled]) {
			expect(enabled({} as NodeJS.ProcessEnv)).toBe(false);
		}
		const api = { FEATURE_PRO_API: "true" } as unknown as NodeJS.ProcessEnv;
		const page = { FEATURE_PRO_API_PAGE: "1" } as unknown as NodeJS.ProcessEnv;
		expect([proApiEnabled(api), proApiPageEnabled(api), proApiAdminEnabled(api)]).toEqual([
			true,
			false,
			true,
		]);
		expect([proApiEnabled(page), proApiPageEnabled(page), proApiAdminEnabled(page)]).toEqual([
			false,
			true,
			true,
		]);
	});

	it("answer 404 before anything is read while the API is off", async () => {
		vi.stubEnv("FEATURE_PRO_API", "");
		const run = vi.fn();
		const answer = await answerApi(new Request("http://localhost/api/v1/places"), "places", run);
		expect(answer.status).toBe(404);
		expect(answer.headers.get("content-type")).toBe("application/problem+json");
		expect(answer.headers.get("cache-control")).toBe("no-store");
		expect(run).not.toHaveBeenCalled();
	});
});

describe("an answer's ETag", () => {
	const body = { data: [1] };
	const ask = (tag?: string) =>
		jsonWithEtag(
			new Request("http://localhost/", tag ? { headers: { "if-none-match": tag } } : {}),
			body,
			{},
		);

	it("is the same for the same body, and gives a 304 to whoever holds it", () => {
		const etag = ask().headers.get("etag") ?? "";
		expect(ask().headers.get("etag")).toBe(etag);
		for (const tag of [etag, `W/${etag}`, `"other", ${etag}`, "*"]) {
			expect(ask(tag).status, tag).toBe(304);
		}
		expect(ask('"other"').status).toBe(200);
		expect(
			jsonWithEtag(new Request("http://localhost/"), { data: [2] }, {}).headers.get("etag"),
		).not.toBe(etag);
	});
});

describe("a list's cursor", () => {
	it("reads back what it was made of", () => {
		expect(decodeCursor(undefined, 1)).toBeNull();
		expect(decodeCursor(encodeCursor([42]), 1)).toEqual([42]);
		expect(decodeCursor(encodeCursor([1200, 42]), 2)).toEqual([1200, 42]);
	});

	it("refuses another list's, and anything else", () => {
		const text = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
		for (const [value, length] of [
			[encodeCursor([42]), 2],
			[encodeCursor([1200, 42]), 1],
			["nothing", 1],
			[text([-1]), 1],
			[text(["1"]), 1],
			[text([1.5]), 1],
			[text([4_294_967_296]), 1],
			[text([4_294_967_296, 42]), 2],
			[text({ id: 1 }), 1],
		] as const) {
			expect(() => decodeCursor(value, length), value).toThrow(ApiProblem);
		}
	});
});
