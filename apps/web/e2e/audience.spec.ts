import { expect, test } from "@playwright/test";
import { searchField } from "./search-field";

/*
 * The audience measurement (#268) is off unless UMAMI_URL and UMAMI_WEBSITE_ID are set at build
 * and run time; the e2e build sets neither. Off, it must cost nothing: no script in the pages, no
 * request to `/api/pulse`, no third-party origin, no cookie, the Content-Security-Policy as it
 * was. The tracker and the server's filters themselves are unit-tested
 * (src/lib/audience.test.ts, src/server/audience.test.ts, src/app/api/pulse/route.test.ts).
 */

const PAGES = ["/", "/fr", "/fr/medecin-generaliste/75-paris", "/fr/annuaire", "/fr/nulle-part"];

for (const path of PAGES) {
	test(`${path}: no tracker while the measurement is off`, async ({ request }) => {
		const html = await (await request.get(path)).text();
		expect(html).not.toContain("/pulse.js");
		expect(html).not.toMatch(/umami/i);
	});
}

test("/pulse.js is a 404 and /api/pulse forwards nothing while the measurement is off", async ({
	request,
}) => {
	expect((await request.get("/pulse.js")).status()).toBe(404);
	const beacon = await request.post("/api/pulse", {
		data: { p: "/fr" },
		headers: { "sec-fetch-site": "same-origin" },
	});
	expect(beacon.status()).toBe(204);
	expect(beacon.headers()["set-cookie"]).toBeUndefined();
});

test("browsing and searching sends no beacon, reaches no third party and sets no cookie", async ({
	page,
	baseURL,
}) => {
	const origin = new URL(baseURL ?? "http://localhost").origin;
	const requests: string[] = [];
	page.on("request", (request) => requests.push(request.url()));

	await page.goto("/fr");
	await searchField(page, "quoi").fill("Essai");
	await searchField(page, "ou").fill("75015");
	await page.getByRole("button", { name: "Chercher" }).click();
	await expect(page).toHaveURL(/\/recherche\?quoi=Essai&ou=75015/);
	await page.waitForLoadState("networkidle");
	await page.goto("/fr/annuaire");
	await page.waitForLoadState("networkidle");

	const urls = requests.filter((url) => !url.startsWith("data:") && !url.startsWith("blob:"));
	expect(urls.filter((url) => new URL(url).pathname === "/api/pulse")).toEqual([]);
	expect(urls.filter((url) => new URL(url).pathname === "/pulse.js")).toEqual([]);
	expect(urls.filter((url) => new URL(url).origin !== origin)).toEqual([]);
	expect(await page.context().cookies()).toEqual([]);
});

test("the static policy still allows scripts and connections from our origin only", async ({
	request,
}) => {
	const policy = (await request.get("/fr")).headers()["content-security-policy"] ?? "";
	const directive = (name: string) =>
		policy
			.split("; ")
			.find((entry) => entry.startsWith(`${name} `))
			?.split(" ")
			.slice(1);
	expect(directive("script-src")).toEqual(["'self'", "'unsafe-inline'"]);
	expect(directive("connect-src")?.[0]).toBe("'self'");
	expect(directive("connect-src")?.join(" ")).not.toMatch(/umami|stats\./i);
});
