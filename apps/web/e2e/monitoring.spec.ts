import { expect, test } from "@playwright/test";
import { originOf } from "../src/lib/security-headers";

/*
 * Error tracking (docs/monitoring.md) on the built app as CI runs it, without SENTRY_DSN: off,
 * with nothing served for it and no request leaving the site, and the Content-Security-Policy
 * the same as before it existed (`connect-src` is our origin and the map's, nothing else). With
 * a DSN, the browser's reports still go to our own origin only: the reporter and the relay are
 * covered by src/lib/monitoring-script.test.ts and src/server/monitoring-relay.integration.test.ts.
 */

const MAP_ORIGIN = originOf(
	process.env.NEXT_PUBLIC_MAP_STYLE_URL || "https://tiles.openfreemap.org/styles/positron",
);

/** Pages without a map: every request they make must stay on our origin. */
const PAGES = ["/", "/fr", "/fr/annuaire", "/fr/a-propos", "/fr/pro/connexion", "/gb"];

test("error tracking is off without SENTRY_DSN: no reporter, no relay", async ({ request }) => {
	const script = await (await request.get("/theme.js")).text();
	expect(script).toContain("apercura-theme");
	expect(script).not.toContain("/api/monitoring/error");
	const relay = await request.post("/api/monitoring/error", {
		data: { kind: "error", type: "Error", value: "E", stack: "", path: "/fr" },
	});
	expect(relay.status()).toBe(404);
});

for (const path of PAGES) {
	test(`${path}: no request to any other origin, even when the page throws`, async ({
		page,
		baseURL,
		request,
	}) => {
		const own = new URL(baseURL ?? "http://localhost").origin;
		const elsewhere: string[] = [];
		page.on("request", (sent) => {
			const url = sent.url();
			if (/^(?:data|blob):/.test(url)) return;
			if (new URL(url).origin !== own) elsewhere.push(url);
		});
		await page.goto(path);
		await page.waitForLoadState("networkidle");
		// An uncaught error and an unhandled rejection, as a broken script would raise.
		await page.evaluate(() => {
			setTimeout(() => {
				throw new Error("E2E_UNCAUGHT");
			});
			void Promise.reject(new Error("E2E_REJECTED"));
		});
		await page.waitForTimeout(300);
		await page.waitForLoadState("networkidle");
		expect(elsewhere).toEqual([]);

		// The policy lets the page reach our origin and the map's, nothing more.
		const policy =
			(await request.get(path, { maxRedirects: 0 })).headers()["content-security-policy"] ?? "";
		const connect = policy
			.split("; ")
			.find((directive) => directive.startsWith("connect-src "))
			?.split(" ")
			.slice(1);
		expect(connect).toEqual(["'self'", MAP_ORIGIN]);
	});
}
