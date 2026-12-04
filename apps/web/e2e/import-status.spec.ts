import { expect, test } from "@playwright/test";

/*
 * The public import status (#382, docs/data-import.md "Reading production's state") on the built
 * app, over the synthetic fixtures CI imports: JSON, never stored, served like every API answer
 * (nothing runs, nothing frames it), with each fixture market's last import and no URL, path or
 * message in it.
 */

test("/api/status/imports answers the imports' status as JSON, never stored", async ({
	request,
}) => {
	const response = await request.get("/api/status/imports");
	expect(response.status()).toBe(200);
	const headers = response.headers();
	expect(headers["content-type"]).toContain("application/json");
	expect(headers["cache-control"]).toBe("no-store");
	expect(headers["content-security-policy"]).toContain("default-src 'none'");
	expect(headers["x-content-type-options"]).toBe("nosniff");

	const body = await response.json();
	expect(body).toMatchObject({ status: "ok" });
	expect(Number.isNaN(Date.parse(body.generatedAt))).toBe(false);
	expect(Array.isArray(body.releaseTasks)).toBe(true);
	for (const source of ["fr", "es"]) {
		expect(body.imports).toContainEqual(
			expect.objectContaining({
				source,
				status: "succeeded",
				failedGuards: [],
				leftOut: [],
				lastSucceededAt: expect.any(String),
			}),
		);
	}
	// What the imports recorded about their files (URLs, paths) and their errors stays out.
	const text = JSON.stringify(body);
	expect(text).not.toMatch(/:\/\/|\/srv\/|\/tmp\/|fixtures/);
});
