import { type ChildProcess, spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { type APIRequestContext, expect, type Page, test } from "@playwright/test";
import { axeViolations } from "./axe";

/*
 * The links between France's public tools for locums and practices (`PublicTools`), in the HTML a
 * crawler gets: with both modules on (the test server), with the contracts only and with none, on
 * servers of the same build that share its page cache. A tool switched off is never linked.
 */

const PRO = "/fr/pro";
const CALCULATOR = "/fr/remplacement/calcul-retrocession";
const CONTRACT = "/fr/remplacement/contrat";
const OPENINGS = "/fr/remplacement/cabinets-a-reprendre";

test.describe.configure({ mode: "serial" });

/** The tools a page links to, read in its HTML before any script; null without the section. */
async function linked(request: APIRequestContext, address: string): Promise<string[] | null> {
	const response = await request.get(address, { maxRedirects: 0 });
	expect(response.status(), address).toBe(200);
	const html = await response.text();
	// Nothing streamed into place by a script.
	expect(html, address).not.toContain('<div hidden id="S:');
	const main = html.slice(html.indexOf("<main"), html.indexOf("</main>"));
	const section = /<section aria-labelledby="tools-heading"[\s\S]*?<\/section>/.exec(main)?.[0];
	return section ? [...section.matchAll(/href="([^"]+)"/g)].map((match) => match[1] ?? "") : null;
}

/** Each page's links, on a server: null for a page that answers 404 there. */
async function expectLinks(
	request: APIRequestContext,
	origin: string,
	pages: Record<string, readonly string[] | "no section" | "404">,
) {
	for (const [path, expected] of Object.entries(pages)) {
		if (expected === "404") {
			expect((await request.get(`${origin}${path}`)).status(), path).toBe(404);
			continue;
		}
		const found = await linked(request, `${origin}${path}`);
		expect(found ?? "no section", path).toEqual(expected);
		for (const href of found ?? []) {
			const answer = await request.get(`${origin}${href}`, { maxRedirects: 0 });
			expect(answer.status(), `${path} → ${href}`).toBe(200);
		}
	}
}

async function shoot(page: Page, name: string) {
	const dir = process.env.E2E_SCREENSHOTS_DIR;
	if (!dir) return;
	mkdirSync(dir, { recursive: true });
	for (const colorScheme of ["light", "dark"] as const) {
		await page.emulateMedia({ colorScheme });
		await page.waitForTimeout(300);
		await page.screenshot({ path: join(dir, `${name}-${colorScheme}.png`), fullPage: true });
	}
	await page.emulateMedia({ colorScheme: null });
}

async function expectAccessible(page: Page, address: string, name: string) {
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
		await shoot(page, `${name}-${viewport.width}`);
	}
}

test("with both modules on, each page links to the other tools", async ({ request }) => {
	await expectLinks(request, "", {
		[PRO]: [CALCULATOR, CONTRACT, OPENINGS],
		[CALCULATOR]: [CONTRACT, OPENINGS],
		[CONTRACT]: [CALCULATOR, OPENINGS],
		[OPENINGS]: [CALCULATOR, CONTRACT],
		"/fr-en/pro": [
			"/fr-en/locum/fee-split-calculator",
			"/fr-en/locum/contract",
			"/fr-en/locum/practices-to-take-over",
		],
		"/fr-de/praxisvertretung/honoraraufteilung": [
			"/fr-de/praxisvertretung/vertrag",
			"/fr-de/praxisvertretung/praxisuebernahmen",
		],
		// French contracts and professions: no other market's page.
		"/be-fr/pro": "no section",
		"/gb/pro": "no section",
		// How the proxy serves them is no address of theirs.
		"/fr/with-modules/contracts-openings/pro": "404",
	});
	// From the page cache, as before these links.
	for (const path of [PRO, CALCULATOR, CONTRACT]) {
		const { "x-nextjs-cache": cache } = (await request.get(path)).headers();
		expect(cache, path).toBe("HIT");
	}
});

test("the links lead from page to page, each at its own address", async ({ page }) => {
	await page.goto(PRO);
	const tools = page.getByRole("region", { name: "Pour les remplaçants et les cabinets" });
	for (const [name, path] of [
		["Calcul de la rétrocession d’honoraires", CALCULATOR],
		["Contrat de remplacement", CONTRACT],
		["Cabinets à reprendre et collaborations", OPENINGS],
	] as const) {
		const link = tools.getByRole("link", { name, exact: true });
		expect((await link.boundingBox())?.height).toBeGreaterThanOrEqual(44);
		await link.click();
		await expect(page).toHaveURL(new RegExp(`${path}$`));
		await expect(page.getByRole("heading", { level: 1, name, exact: true })).toBeVisible();
		await expect(tools.getByRole("link", { name, exact: true })).toHaveCount(0);
		await expect(tools.getByRole("link")).toHaveCount(2);
	}
});

test("no axe violation in either theme, on a phone and on a desktop", async ({ page }) => {
	test.setTimeout(120_000);
	await expectAccessible(page, PRO, "pro");
	await expectAccessible(page, CALCULATOR, "calculator");
	await expectAccessible(page, CONTRACT, "contract");
	await expectAccessible(page, OPENINGS, "openings");
});

for (const { name, offset, env, pages } of [
	{
		name: "with the contracts only",
		offset: 7,
		env: { FEATURE_LOCUM: "true", FEATURE_LOCUM_CONTRACTS: "true", FEATURE_OPENINGS: "false" },
		pages: {
			[PRO]: [CALCULATOR, CONTRACT],
			[CALCULATOR]: [CONTRACT],
			[CONTRACT]: [CALCULATOR],
			[OPENINGS]: "404",
		},
	},
	{
		name: "with no module on",
		offset: 8,
		env: { FEATURE_LOCUM: "false", FEATURE_LOCUM_CONTRACTS: "false", FEATURE_OPENINGS: "false" },
		pages: {
			[PRO]: [CALCULATOR],
			[CALCULATOR]: "no section",
			[CONTRACT]: "404",
			[OPENINGS]: "404",
		},
	},
] as const) {
	test.describe(name, () => {
		// Beyond the ports the other specs' own servers take.
		const port = Number(process.env.E2E_PORT ?? 3100) + offset;
		const origin = `http://localhost:${port}`;
		let server: ChildProcess | undefined;

		test.beforeAll(async ({ baseURL }) => {
			// In a group of its own, stopped as one: `bun run` starts the server as its child.
			server = spawn("bun", ["run", "start", "--port", String(port)], {
				env: { ...process.env, SKIP_ENV_VALIDATION: "1", APP_URL: baseURL, ...env },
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

		test("the same build links to nothing that answers 404", async ({ page, request }) => {
			test.setTimeout(120_000);
			await expectLinks(request, origin, pages);
			await expectAccessible(page, `${origin}${PRO}`, `pro-${offset}`);
			await expectAccessible(page, `${origin}${CALCULATOR}`, `calculator-${offset}`);
		});
	});
}
