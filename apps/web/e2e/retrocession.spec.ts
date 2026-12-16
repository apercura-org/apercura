import { expect, type Page, test } from "@playwright/test";
import { axeViolations } from "./axe";

/*
 * The locum fee split calculator (`/fr/remplacement/calcul-retrocession`): the split in the
 * browser, its errors, its accessibility in both themes on a phone and on a desktop, and the
 * promise it prints: no amount leaves the page.
 */

const PATH = "/fr/remplacement/calcul-retrocession";
const TRANSLATIONS = [
	"/fr-en/locum/fee-split-calculator",
	"/fr-de/praxisvertretung/honoraraufteilung",
	"/fr-es/sustitucion/reparto-honorarios",
	"/fr-it/sostituzione/ripartizione-onorari",
];

const VIEWPORTS = [
	{ name: "a phone", width: 390, height: 844 },
	{ name: "a desktop", width: 1280, height: 900 },
] as const;

const box = (page: Page, name: string) => page.getByRole("textbox", { name, exact: true });
const calculate = (page: Page) => page.getByRole("button", { name: "Calculer", exact: true });
const result = (page: Page) => page.getByRole("region", { name: "Résultat" });

/** The page, its island ready to answer. */
async function open(page: Page) {
	const response = await page.goto(PATH);
	expect(response?.status()).toBe(200);
	// A submit before hydration does nothing: wait until one answers.
	await expect(async () => {
		await calculate(page).click();
		await expect(page.locator('[aria-invalid="true"]').first()).toBeVisible({ timeout: 500 });
	}).toPass();
}

for (const viewport of VIEWPORTS) {
	test(`on ${viewport.name}: errors, a full calculation, no axe violation`, async ({ page }) => {
		await page.setViewportSize(viewport);
		await page.goto(PATH);
		expect(await axeViolations(page)).toEqual([]);
		await open(page);

		// The focus goes to the first field to correct, and each error is tied to its field.
		const total = box(page, "Total des honoraires (€)");
		await expect(total).toBeFocused();
		await expect(total).toHaveAccessibleDescription("Indiquez un montant.");
		await box(page, "Part du remplaçant sur les honoraires (%)").fill("120");
		await expect(
			box(page, "Part du remplaçant sur les honoraires (%)"),
		).toHaveAccessibleDescription(/Le pourcentage ne peut pas dépasser 100\./);
		await expect(result(page)).toHaveCount(0);
		expect(await axeViolations(page)).toEqual([]);

		await total.fill("1 236,75");
		await box(page, "Part du remplaçant sur les honoraires (%)").fill("65");
		await box(page, "Total des indemnités (€)").fill("54");
		await box(page, "Part du remplaçant sur les indemnités (%)").fill("100");
		await box(page, "Montant par jour (€)").fill("20");
		await box(page, "Nombre de jours").fill("3");
		await calculate(page).click();
		await expect(page.getByRole("heading", { name: "Résultat" })).toBeFocused();
		// 803.8875 rounds to 803.89; 803.89 + 54 - 60 and 432.86 + 60.
		await expect(result(page)).toContainText("1 236,75 € × 65 % = 803,89 €");
		await expect(result(page)).toContainText("20,00 € × 3 = 60,00 €, du remplaçant au titulaire");
		await expect(result(page)).toContainText("803,89 € + 54,00 € − 60,00 € = 797,89 €");
		await expect(result(page)).toContainText("797,89 € + 492,86 € = 1 290,75 €");
		expect(await axeViolations(page)).toEqual([]);

		// The result follows what is typed, and leaves with an amount that reads no more.
		await page.getByRole("radio", { name: "Au remplaçant" }).check({ force: true });
		await expect(result(page)).toContainText("917,89 € + 372,86 € = 1 290,75 €");
		await total.fill("douze");
		await expect(result(page)).toHaveCount(0);
		await expect(total).toHaveAccessibleDescription(/Écrivez le montant en chiffres/);

		// Nothing is wider than the screen.
		expect(
			await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
		).toBeLessThanOrEqual(0);
	});
}

test("one amount per day: lines added, removed, left empty, with the keyboard", async ({
	page,
}) => {
	await open(page);
	await page.getByRole("radio", { name: "Un montant par jour" }).check({ force: true });
	await box(page, "Jour 1 (€)").fill("412,50");
	const add = page.getByRole("button", { name: "Ajouter un jour" });
	await add.press("Enter");
	await expect(box(page, "Jour 2 (€)")).toBeFocused();
	await page.keyboard.type("388");
	await add.press("Enter");
	await expect(box(page, "Jour 3 (€)")).toBeFocused();
	await add.press("Enter");
	await expect(box(page, "Jour 4 (€)")).toBeFocused();
	await page.keyboard.type("436.25");
	await box(page, "Part du remplaçant sur les honoraires (%)").fill("65 %");
	await box(page, "Montant par jour (€)").fill("10");
	await expect(box(page, "Nombre de jours")).toHaveCount(0);
	await page.keyboard.press("Enter");
	await expect(result(page)).toContainText("412,50 € + 388,00 € + 436,25 € = 1 236,75 €");
	// The empty day is not counted.
	await expect(result(page)).toContainText("10,00 € × 3 = 30,00 €");

	await page.getByRole("button", { name: "Retirer le jour 2" }).click();
	await expect(add).toBeFocused();
	await expect(result(page)).toContainText("412,50 € + 436,25 € = 848,75 €");
});

test("a fixed amount above a party's shares says who owes", async ({ page }) => {
	await open(page);
	await box(page, "Total des honoraires (€)").fill("100");
	await box(page, "Part du remplaçant sur les honoraires (%)").fill("50");
	await box(page, "Montant par jour (€)").fill("80");
	await box(page, "Nombre de jours").fill("1");
	await calculate(page).click();
	await expect(result(page)).toContainText("-30,00 €");
	await expect(result(page)).toContainText("elle doit la différence à l’autre");
});

test("no amount leaves the page: no request, no URL, no storage", async ({ page, context }) => {
	await open(page);
	const requests: string[] = [];
	page.on("request", (request) => {
		requests.push(`${request.method()} ${request.url()} ${request.postData() ?? ""}`);
	});
	await box(page, "Total des honoraires (€)").fill("98765,43");
	await box(page, "Part du remplaçant sur les honoraires (%)").fill("61,7");
	await calculate(page).click();
	await expect(result(page)).toContainText("98 765,43 €");
	expect(requests.filter((request) => /98765|61[,.]7/.test(request))).toEqual([]);
	expect(new URL(page.url()).pathname + new URL(page.url()).search).toBe(PATH);
	expect(await page.evaluate(() => [localStorage.length, sessionStorage.length])).toEqual([0, 0]);
	expect(await context.cookies()).toEqual([]);
	// None of the figures has a name a plain submit could send.
	await expect(page.locator('main form input[type="text"][name]')).toHaveCount(0);
});

test("without JavaScript: the formula and a worked example, no dead form", async ({ browser }) => {
	const context = await browser.newContext({ javaScriptEnabled: false });
	const page = await context.newPage();
	await page.goto(PATH);
	await expect(page.getByText("Le calculateur a besoin de JavaScript")).toBeVisible();
	await expect(calculate(page)).toBeHidden();
	const example = page.getByRole("region", { name: "Un exemple chiffré" });
	await expect(example).toContainText("1 236,75 € × 65 % = 803,89 €");
	await expect(example).toContainText("857,89 € + 432,86 € = 1 290,75 €");
	await context.close();
});

test("indexed in French only, in France's sitemap, with truthful structured data", async ({
	page,
	request,
}) => {
	await page.goto(PATH);
	await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /^index/);
	await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
		"href",
		new RegExp(`${PATH}$`),
	);
	const script = await page.locator('script[type="application/ld+json"]').textContent();
	const nodes = (JSON.parse(script ?? "{}") as { "@graph": { "@type": string }[] })["@graph"];
	expect(nodes.map((node) => node["@type"])).toEqual(["WebPage", "BreadcrumbList"]);
	for (const path of TRANSLATIONS) {
		expect((await page.goto(path))?.status(), path).toBe(200);
		await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
		expect(await axeViolations(page), path).toEqual([]);
	}
	expect(await (await request.get("/sitemaps/fr/pages-0.xml")).text()).toContain(`${PATH}</loc>`);
	expect(await (await request.get("/sitemaps/ch-fr/pages-0.xml")).text()).not.toContain(
		"calcul-retrocession",
	);
});

test("linked from France's practitioners page; other markets answer 404", async ({
	page,
	request,
}) => {
	await page.goto("/fr/pro");
	await page.getByRole("link", { name: "Calcul de la rétrocession d’honoraires" }).click();
	await expect(page).toHaveURL(new RegExp(`${PATH}$`));
	expect(await (await request.get("/gb/pro")).text()).not.toContain("fee-split-calculator");
	for (const path of [
		"/ch-fr/remplacement/calcul-retrocession",
		"/be-fr/remplacement/calcul-retrocession",
		"/gb/locum/fee-split-calculator",
		"/at/praxisvertretung/honoraraufteilung",
		"/es/sustitucion/reparto-honorarios",
		"/it/sostituzione/ripartizione-onorari",
		"/cz/locum/fee-split-calculator",
	]) {
		expect((await request.get(path)).status(), path).toBe(404);
	}
});
