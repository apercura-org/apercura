import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, type Page, test } from "@playwright/test";
import { axeViolations } from "./axe";
import { capture } from "./booking-helpers";

/*
 * The list of a town's health professionals that a town hall puts on its own site
 * (`/{locale}/widget/commune/{department}/{town}`): pasted in a page of another site, in both
 * themes and at 320 px, with the pharmacies on duty where a rota is read (Cyprus, its clock
 * pinned by DUTY_TEST_NOW) and who to ask elsewhere; then the page that prepares its code
 * (`/sur-votre-site`), by keyboard alone. Fixtures of France, Austria, Switzerland and Cyprus.
 */

const LYON = "/fr/widget/commune/69-rhone/lyon";
const PARIS = "/fr/widget/commune/75-paris";
const STROVOLOS = "/cy/widget/commune/eparchia-lefkosias/strovolos";
const BUILDER = "/fr/sur-votre-site";
const DUTY_NOW = "x-apercura-duty-now";

const THEMES = [
	{ theme: "light", scheme: "dark", background: "rgb(255, 255, 255)" },
	{ theme: "dark", scheme: "light", background: "rgb(36, 38, 42)" },
	{ theme: "auto", scheme: "dark", background: "rgb(36, 38, 42)" },
	{ theme: "auto", scheme: "light", background: "rgb(255, 255, 255)" },
] as const;

const VIEWPORTS = [
	{ name: "phone", width: 390, height: 844 },
	{ name: "desktop", width: 1280, height: 900 },
] as const;

let site: Server;
let siteOrigin = "";
let siteBody = "";

const iframe = (src: string) =>
	`<iframe src="${src}" title="Liste" style="display:block;box-sizing:border-box;width:100%;max-width:720px;height:720px;border:0"></iframe>`;

/** Opens the town's own site with `body` in its page. */
async function openSite(page: Page, body: string) {
	siteBody = body;
	await page.goto(siteOrigin);
}

const frameOf = (page: Page) => page.frameLocator("iframe").getByRole("main");

test.beforeAll(async () => {
	// Another site for the browser: 127.0.0.1, where the app is localhost.
	site = createServer((_request, response) => {
		response.setHeader("content-type", "text/html; charset=utf-8");
		response.end(
			`<!DOCTYPE html><html lang="fr"><head><title>Mairie</title><link rel="icon" href="data:,"><meta name="viewport" content="width=device-width"></head><body style="margin:0"><main><h1>Votre mairie</h1>${siteBody}</main></body></html>`,
		);
	});
	await new Promise<void>((resolve) => site.listen(0, "127.0.0.1", resolve));
	siteOrigin = `http://127.0.0.1:${(site.address() as AddressInfo).port}`;
});

test.afterAll(async () => {
	await new Promise((resolve) => site.close(resolve));
});

for (const { path, duty, names } of [
	{
		path: LYON,
		duty: "Pharmacie de garde à Lyon (69)",
		names: { emergency: "Numéros d’urgence", lists: "Par spécialité" },
	},
	{
		path: STROVOLOS,
		duty: "Διημερεύοντα φαρμακεία: Στρόβολος",
		names: { emergency: "Αριθμοί έκτακτης ανάγκης", lists: "Ανά είδος μονάδας" },
	},
]) {
	test(`${path} on another site, at 320 px and in both themes`, async ({
		page,
		context,
		baseURL,
	}) => {
		const requests: string[] = [];
		page.on("request", (request) => requests.push(request.url()));
		await page.setViewportSize({ width: 320, height: 800 });
		await openSite(page, iframe(`${baseURL}${path}?theme=light`));
		const frame = frameOf(page);
		await expect(frame.getByRole("heading", { level: 1 })).toBeVisible();
		await expect(frame.getByRole("region", { name: names.emergency })).toBeVisible();
		await expect(frame.getByRole("region", { name: names.lists })).toBeVisible();
		await expect(frame.getByRole("region", { name: duty })).toBeVisible();
		// Two documents: no script, font, image or beacon, and no cookie.
		expect(requests).toEqual([`${siteOrigin}/`, `${baseURL}${path}?theme=light`]);
		expect(await context.cookies()).toEqual([]);

		for (const { theme, scheme, background } of THEMES) {
			await page.emulateMedia({ colorScheme: scheme });
			await openSite(page, iframe(`${baseURL}${path}?theme=${theme}`));
			await expect(frame.locator("xpath=..")).toHaveCSS("background-color", background);
			expect(await axeViolations(page), theme).toEqual([]);
			await page.emulateMedia({ colorScheme: scheme });
			expect(await frame.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
				true,
			);
			// Every link is a 44 px target.
			const heights = await frame
				.getByRole("link")
				.evaluateAll((links) => links.map((link) => link.getBoundingClientRect().height));
			expect(Math.min(...heights.filter((height) => height > 0))).toBeGreaterThanOrEqual(44);
			const name = `commune-frame-${path.split("/").at(-1)}-${theme}-on-${scheme}`;
			await capture(page, `${name}-320`);
			await page.setViewportSize({ width: 900, height: 800 });
			await capture(page, `${name}-900`);
			await page.setViewportSize({ width: 320, height: 800 });
		}
	});
}

test("the figures and the links are those of the town's page", async ({
	page,
	context,
	baseURL,
}) => {
	await openSite(page, iframe(`${baseURL}${PARIS}`));
	const frame = frameOf(page);
	const list = frame.getByRole("region", { name: "Par spécialité" });
	const shown = await list.getByRole("listitem").allInnerTexts();
	await list.getByText(/^Les autres listes/).click();
	const all = await list.getByRole("listitem").allInnerTexts();
	expect(shown.length).toBeLessThan(all.length);

	const open = frame.getByRole("link", { name: "Voir la page sur Apercura" });
	const [tab] = await Promise.all([context.waitForEvent("page"), open.click()]);
	await expect(tab).toHaveURL(/\/fr\/annuaire\/75-paris$/);
	const listed = tab.getByRole("region", { name: "Par spécialité" }).getByRole("listitem");
	// The new tab has its address before its content.
	await expect(listed).toHaveCount(all.length);
	const onPage = await listed.allInnerTexts();
	const flat = (texts: string[]) =>
		texts.map((text) => text.replace("(ouvre un nouvel onglet)", "").replace(/\s+/g, " ").trim());
	expect(flat(all)).toEqual(flat(onPage));
	await expect(frame.getByText("Annuaire Santé (ANS)")).toBeVisible();
});

test("who is on duty where a rota is read, who to ask elsewhere", async ({ page, request }) => {
	await page.goto(STROVOLOS);
	const duty = page.getByRole("region", { name: "Διημερεύοντα φαρμακεία: Στρόβολος" });
	await expect(duty.getByText("Έως τις 22:00")).toBeVisible();
	await expect(duty.getByRole("link", { name: /Κλήση 22 002008/ })).toHaveAttribute(
		"href",
		"tel:+35722002008",
	);
	await expect(duty.getByRole("link", { name: /Οδός Υποδείγματος 108/ })).toHaveAttribute(
		"href",
		/\/cy\/monada\/farmakeio-odos-ypodeigmatos-108-strovolos-f209$/,
	);
	// The source of the rota, as its page credits it.
	await expect(duty.getByText("Πηγή")).toBeVisible();

	// Before that day's duty, as the duty page.
	await page.setExtraHTTPHeaders({ [DUTY_NOW]: "2026-12-14T08:00:00Z" });
	await page.goto(STROVOLOS);
	await expect(duty.getByRole("link", { name: /Κλήση/ })).toHaveCount(0);
	await expect(duty.getByText(/13:30/).first()).toBeVisible();
	await page.setExtraHTTPHeaders({});

	await page.goto(LYON);
	const guide = page.getByRole("region", { name: "Pharmacie de garde à Lyon (69)" });
	await expect(guide.getByText(/Apercura ne reçoit pas le tableau de garde/)).toBeVisible();
	await expect(guide.getByRole("link", { name: /3237/ }).first()).toBeVisible();

	// What says who is on duty stays a minute in a shared cache; the rest, as the town's page.
	const cache = async (path: string) => (await request.get(path)).headers()["cache-control"];
	expect(await cache(STROVOLOS)).toBe("public, max-age=0, s-maxage=60");
	expect(await cache(LYON)).toBe(await cache("/fr/annuaire/69-rhone/lyon"));
});

test("answers as the town's page does, and only its path can be framed", async ({
	page,
	request,
	baseURL,
}) => {
	const found = await request.get(LYON);
	expect(found.status()).toBe(200);
	const headers = found.headers();
	expect(headers["x-frame-options"]).toBeUndefined();
	expect(headers["content-security-policy"]).toBe(
		"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors *",
	);
	expect(headers["x-robots-tag"]).toBe("noindex");
	expect(headers["set-cookie"]).toBeUndefined();
	expect(await found.text()).not.toMatch(/<script|<form|<input/i);

	const moved = async (path: string) => {
		const response = await request.get(path, { maxRedirects: 0 });
		return [response.status(), response.headers().location?.replace(baseURL ?? "", "")];
	};
	expect(await moved(`${PARIS}/paris?theme=dark`)).toEqual([308, `${PARIS}?theme=dark`]);
	// Each language's slugs, as the directory writes them.
	expect(await moved("/ch-it/widget/commune/geneve")).toEqual([
		308,
		"/ch-it/widget/commune/ginevra",
	]);
	expect((await request.get("/ch-it/widget/commune/ginevra")).status()).toBe(200);
	expect((await request.get(`${PARIS}/paris-15e-arrondissement`)).status()).toBe(200);
	expect((await request.get("/at/widget/commune/wien")).status()).toBe(200);

	const unknown = await request.get("/fr/widget/commune/69-rhone/inconnue");
	expect(unknown.status()).toBe(404);
	expect(unknown.headers()["x-frame-options"]).toBeUndefined();
	await openSite(page, iframe(`${baseURL}/fr/widget/commune/69-rhone/inconnue`));
	await expect(frameOf(page).getByText("Cette page n’est pas disponible.")).toBeVisible();
	expect(await axeViolations(page)).toEqual([]);

	for (const path of ["/fr/annuaire/69-rhone/lyon", BUILDER, `${LYON}/pro`, "/fr/rdv"]) {
		await openSite(page, iframe(`${baseURL}${path}`));
		await expect
			.poll(() => page.frames()[1]?.url(), { message: path })
			.toBe("chrome-error://chromewebdata/");
		const refused = (await request.get(path)).headers();
		expect(refused["x-frame-options"], path).toBe("DENY");
		expect(refused["content-security-policy"], path).toContain("frame-ancestors 'none'");
	}
});

test("a town without a practitioner says so, and leads to its department", async ({ page }) => {
	const response = await page.goto("/fr/widget/commune/69-rhone/villeurbanne");
	expect(response?.status()).toBe(200);
	await expect(page.getByText(/L’annuaire ne recense ici aucun professionnel/)).toBeVisible();
	await expect(page.getByRole("region", { name: "Par spécialité" })).toHaveCount(0);
	await expect(page.getByRole("link", { name: /Professionnels de santé.*Rhône/ })).toHaveAttribute(
		"href",
		/\/fr\/annuaire\/69-rhone$/,
	);
	await capture(page, "commune-frame-none");
	expect(await axeViolations(page)).toEqual([]);
});

test.describe("the page that prepares the code", () => {
	test.use({ locale: "fr-FR", permissions: ["clipboard-read", "clipboard-write"] });

	test("by keyboard alone: a town, a theme, a language, the copy", async ({ page, baseURL }) => {
		await page.goto(BUILDER);
		const form = page.getByRole("region", { name: "Votre code" });
		const town = page.getByRole("combobox", { name: "Commune" });
		await town.focus();
		await page.keyboard.type("lyon");
		await expect(page.getByRole("option", { name: "Lyon, 69 · Rhône" })).toBeVisible();
		await page.keyboard.press("ArrowDown");
		await page.keyboard.press("Enter");
		await expect(
			page.getByRole("status").getByText("Professionnels de santé à Lyon"),
		).toBeVisible();
		const preview = page.frameLocator("iframe").getByRole("main");
		await expect(preview.getByRole("heading", { level: 1 })).toHaveText(
			"Professionnels de santé à Lyon (69)",
		);

		await page.keyboard.press("Tab");
		await expect(form.getByRole("radio", { name: "Clair" })).toBeFocused();
		await page.keyboard.press("ArrowDown");
		await expect(form.getByRole("radio", { name: "Sombre" })).toBeChecked();
		await page.keyboard.press("Tab");
		await expect(form.getByRole("radio", { name: "Français" })).toBeFocused();
		await page.keyboard.press("ArrowDown");
		await expect(form.getByRole("radio", { name: "English" })).toBeChecked();
		await expect(preview.getByRole("heading", { level: 1 })).toHaveText(
			"Health practitioners in Lyon (69)",
		);

		const copies = page.getByRole("button", { name: "Copier" });
		const copied = async (index: number) => {
			await expect(async () => {
				await page.keyboard.press("Tab");
				await expect(copies.nth(index)).toBeFocused({ timeout: 100 });
			}).toPass();
			await page.keyboard.press("Enter");
			await expect(page.getByText("Copié dans le presse-papiers.").nth(index)).toBeVisible();
			return page.evaluate(() => navigator.clipboard.readText());
		};
		const frame = await copied(0);
		expect(frame).toContain(
			`src="${baseURL}/fr-en/widget/commune/69-rhone/lyon?theme=dark" title="Health practitioners in Lyon (69)"`,
		);
		expect(frame).not.toMatch(/<script|on\w+=|allow/i);
		expect(await copied(1)).toBe(
			`<a href="${baseURL}/fr-en/directory/69-rhone/lyon">Health practitioners in Lyon (69)</a>`,
		);

		// What was copied works on another site.
		await openSite(page, frame);
		await expect(frameOf(page).getByRole("heading", { level: 1 })).toHaveText(
			"Health practitioners in Lyon (69)",
		);
	});

	for (const viewport of VIEWPORTS) {
		test(`from the town's page, on a ${viewport.name}, without an axe violation`, async ({
			page,
		}) => {
			await page.setViewportSize(viewport);
			await page.goto("/fr/annuaire/69-rhone/lyon");
			const link = page.getByRole("link", { name: "Mettre cette liste sur votre site" });
			expect((await link.boundingBox())?.height).toBeGreaterThanOrEqual(44);
			await capture(page, `commune-hub-${viewport.name}`, link);
			await link.click();
			await expect(page).toHaveURL(/\/fr\/sur-votre-site\?lieu=\d+$/);
			// The town is already chosen, and the policy of this page lets the preview show.
			await expect(page.frameLocator("iframe").getByRole("heading", { level: 1 })).toHaveText(
				"Professionnels de santé à Lyon (69)",
			);
			expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
				viewport.width,
			);
			expect(await axeViolations(page)).toEqual([]);
			await capture(page, `commune-builder-${viewport.name}`);
			await capture(
				page,
				`commune-builder-preview-${viewport.name}`,
				page.getByText("Aperçu", { exact: true }),
			);
			await page.emulateMedia({ colorScheme: "dark" });
			await capture(page, `commune-builder-${viewport.name}-dark`);
			await page.emulateMedia({ colorScheme: "light" });
		});
	}

	test("says what the list is without JavaScript, in every language", async ({ browser }) => {
		const context = await browser.newContext({ javaScriptEnabled: false });
		const page = await context.newPage();
		for (const path of [
			BUILDER,
			"/fr-en/on-your-website",
			"/at/auf-ihrer-website",
			"/ch-it/sul-suo-sito",
			"/cy/ston-istotopo-sas",
		]) {
			const response = await page.goto(path);
			expect(response?.status(), path).toBe(200);
			expect(response?.headers()["content-security-policy"], path).toContain("frame-src 'self'");
			await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
			await expect(page.getByRole("main")).toContainText("JavaScript");
			await expect(page.getByRole("combobox")).toHaveCount(0);
			// The footer of every page leads to it.
			await expect(page.getByRole("contentinfo").locator(`a[href="${path}"]`)).toBeVisible();
		}
		await context.close();
	});
});
