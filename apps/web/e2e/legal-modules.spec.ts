import { type ChildProcess, spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { axeViolations } from "./axe";

/*
 * What France's privacy notice, terms and guides say of the modules of the practitioner space:
 * on the test server, with the replacements, their contracts, the openings, the messages, the
 * pages of territories, the open data and the professional API on, then on a server of the same
 * build with other modules, which shares its page cache.
 */

const PRIVACY = "/fr/confidentialite";
const TERMS = "/fr/conditions";
const GUIDES = "/fr/guides";
const GUIDE = "/fr/guides/remplacement-entre-professionnels";

test.describe.configure({ mode: "serial" });

/** The anchors of the page's sections that are a module's, in order. */
async function moduleSections(page: Page, address: string): Promise<string[]> {
	const response = await page.goto(address);
	expect(response?.status(), address).toBe(200);
	const ids = await page
		.locator("main section[id]")
		.evaluateAll((sections) => sections.map((section) => section.id));
	expect(ids.length, address).toBeGreaterThan(5);
	return ids.filter((id) =>
		[
			"notifications",
			"agenda-personnel",
			"remplacements",
			"contrats-de-remplacement",
			"collaborations",
			"messages-entre-professionnels",
			"structures",
			"sites-de-cabinet",
			"messages-des-patients",
			"rappels-par-sms",
			"assistant-telephonique",
			"consultations-video",
			"tournees-a-domicile",
			"alertes-nouveaux-patients",
			"services-payants",
			"territoires",
			"donnees-ouvertes",
			"api-professionnelle",
			"demarchage-commercial",
		].includes(id),
	);
}

async function expectAccessible(page: Page, address: string, name: string) {
	const dir = process.env.E2E_SCREENSHOTS_DIR;
	for (const viewport of [
		{ width: 390, height: 844 },
		{ width: 1280, height: 900 },
	]) {
		await page.setViewportSize(viewport);
		await page.goto(address);
		expect(await axeViolations(page), address).toEqual([]);
		expect(
			await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
		).toBeLessThanOrEqual(0);
		if (!dir) continue;
		mkdirSync(dir, { recursive: true });
		for (const colorScheme of ["light", "dark"] as const) {
			await page.emulateMedia({ colorScheme });
			await page.screenshot({
				path: join(dir, `${name}-${viewport.width}-${colorScheme}.png`),
				fullPage: true,
			});
		}
		await page.emulateMedia({ colorScheme: null });
	}
}

test("the notice and the terms speak of the modules on, in each language", async ({ page }) => {
	const own = [
		"remplacements",
		"contrats-de-remplacement",
		"collaborations",
		"messages-entre-professionnels",
	];
	for (const path of [TERMS, "/fr-de/nutzungsbedingungen"]) {
		expect(await moduleSections(page, path), path).toEqual(own);
	}
	// The terms say nothing of these: they commit nobody who reads the site.
	const notice = [
		...own,
		"territoires",
		"donnees-ouvertes",
		"api-professionnelle",
		"demarchage-commercial",
	];
	for (const path of [PRIVACY, "/fr-en/privacy"]) {
		expect(await moduleSections(page, path), path).toEqual(notice);
	}
	// Another market's notice is its own.
	expect(await moduleSections(page, "/be-fr/confidentialite")).toEqual([]);

	await page.goto(PRIVACY);
	await expect(page.locator("#transferts")).toContainText("Aucun :");
	await expect(page.locator("#patients")).not.toContainText("Liste d’attente");
	await page.goto(TERMS);
	await expect(page.locator("#remplacements")).toContainText(
		"ni partie au remplacement, ni employeur, ni mandataire",
	);
	// No paid service there.
	await expect(page.locator("#compte-et-gratuite")).toContainText("aucun abonnement");
});

test("both come from the page cache once rendered, at no other address", async ({ request }) => {
	for (const path of [PRIVACY, TERMS, GUIDES]) {
		await request.get(path);
		const headers = (await request.get(path)).headers();
		expect(headers["x-nextjs-cache"], path).toBe("HIT");
		expect(headers["cache-control"], path).toBe(
			"public, max-age=0, s-maxage=300, stale-while-revalidate=3600",
		);
	}
	expect((await request.get("/fr/with-modules/locum/confidentialite")).status()).toBe(404);
});

test("the guide to the replacements is listed, served and in the sitemap", async ({
	page,
	request,
}) => {
	await page.goto(GUIDES);
	await page.locator(`main a[href="${GUIDE}"]`).first().click();
	await expect(page).toHaveURL(new RegExp(`${GUIDE}$`));
	await expect(page.getByRole("heading", { level: 1 })).toContainText("remplacer un confrère");
	expect(await (await request.get("/sitemaps/fr/pages-0.xml")).text()).toContain(`${GUIDE}</loc>`);
});

test("no axe violation in either theme, on a phone and on a desktop", async ({ page }) => {
	test.setTimeout(120_000);
	await expectAccessible(page, PRIVACY, "privacy");
	await expectAccessible(page, TERMS, "terms");
	await expectAccessible(page, GUIDE, "guide");
});

test.describe("with the replacements off and the notifications on", () => {
	// Beyond the ports the other specs' own servers take.
	const port = Number(process.env.E2E_PORT ?? 3100) + 10;
	const origin = `http://localhost:${port}`;
	let server: ChildProcess | undefined;

	test.beforeAll(async ({ baseURL }) => {
		// In a group of its own, stopped as one: `bun run` starts the server as its child.
		server = spawn("bun", ["run", "start", "--port", String(port)], {
			env: {
				...process.env,
				SKIP_ENV_VALIDATION: "1",
				APP_URL: baseURL,
				FEATURE_LOCUM: "false",
				FEATURE_LOCUM_CONTRACTS: "false",
				FEATURE_OPENINGS: "false",
				FEATURE_MESSAGING: "false",
				FEATURE_STRUCTURES: "false",
				FEATURE_PRACTICE_SITES: "false",
				FEATURE_TERRITORIES: "false",
				FEATURE_OPEN_DATA: "false",
				FEATURE_PRO_API: "false",
				FEATURE_PRO_API_PAGE: "false",
				FEATURE_NOTIFICATIONS: "true",
				FEATURE_CALENDAR_SYNC: "true",
				// No push key pair: nothing is sent to a device.
				VAPID_PUBLIC_KEY: "",
				VAPID_PRIVATE_KEY: "",
				VAPID_SUBJECT: "",
			},
			stdio: "ignore",
			detached: true,
		});
		await expect(async () => {
			expect((await fetch(`${origin}/fr/pro/connexion`)).status).toBe(200);
		}).toPass({ timeout: 45_000 });
	});

	test.afterAll(() => {
		if (server?.pid) process.kill(-server.pid, "SIGTERM");
	});

	test("the same build says what runs there, and nothing of the rest", async ({
		page,
		request,
	}) => {
		expect(await moduleSections(page, `${origin}${PRIVACY}`)).toEqual([
			"notifications",
			"agenda-personnel",
		]);
		await expect(page.locator("#notifications")).not.toContainText("Notifications sur un appareil");
		await expect(page.locator("#transferts")).toContainText("Agenda personnel relié");
		await expect(page.locator("#transferts")).not.toContainText("Aucun :");
		expect(await moduleSections(page, `${origin}${TERMS}`)).toEqual([]);

		expect((await request.get(`${origin}${GUIDE}`)).status()).toBe(404);
		expect(await (await request.get(`${origin}${GUIDES}`)).text()).not.toContain(GUIDE);
		const sitemap = await request.get(`${origin}/sitemaps/fr/pages-0.xml`);
		expect(await sitemap.text()).not.toContain(GUIDE);
	});
});
