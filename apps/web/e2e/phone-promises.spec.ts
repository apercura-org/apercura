import { expect, type Page, test } from "@playwright/test";

/*
 * No text promises a phone where there is none (#284), against the SYNTHETIC fixtures of every
 * market (packages/etl/fixtures): the home's last step follows the share of the market's pages
 * with a phone, and a page's, a listing's or a search's description names a phone only when
 * there is one. Also the words of the same pages that were English or plural where they should
 * not be: the Czech data page's publisher, the Baltic institutions' kind.
 */

const description = (page: Page) =>
	page.locator('meta[name="description"]').getAttribute("content");

/** The home's "How it works" section. */
const howItWorks = (page: Page) => page.locator('section[aria-labelledby="specimen-heading"]');

test.describe("a market where no page has a phone", () => {
	test.use({ locale: "lt-LT" });

	test("its home points to the address and the way there, never to a call", async ({ page }) => {
		await page.goto("/lt");
		const steps = howItWorks(page);
		await expect(steps.getByRole("heading", { name: "Raskite kelią", level: 3 })).toBeVisible();
		await expect(steps).not.toContainText(/Skambinkite|telefon/i);
	});

	test("its institution's description, title and badge name no phone and the kind in the singular", async ({
		page,
	}) => {
		await page.goto("/lt/istaiga/vsi-pavyzdzio-ligonine-9002-90000003");
		expect(await description(page)).not.toMatch(/telefon|skambin/i);
		await expect(page).toHaveTitle(/, ligoninė,/);
		await expect(page).not.toHaveTitle(/ligoninės/);
		// The badge under the name; the breadcrumb's link to the listing stays plural.
		await expect(page.locator("main p", { hasText: /^Ligoninė$/ }).first()).toBeVisible();
		await expect(page.locator("main p", { hasText: /^Ligoninės$/ })).toHaveCount(0);
	});

	test("its search says to contact a place, not to call it", async ({ page }) => {
		// A name: a kind of care alone leads to its listing, not to the results.
		await page.goto(`/lt/paieska?quoi=${encodeURIComponent("Pavyzdžio")}`);
		await expect(page.locator("main")).toContainText("kreipkitės tiesiai į įstaigą");
		await expect(page.locator("main")).not.toContainText(/skambinkite/i);
	});
});

test.describe("pages without a phone in other markets", () => {
	const cases: [string, string, RegExp][] = [
		["en-GB", "/gb/practice/example-dental-practice-v99001", /phone/i],
		["en-IE", "/ie/facility/example-pharmacy-blanchardstown-p9001", /phone/i],
		["sl-SI", "/si/zdravnik/ana-primer-si90001", /telefon|pokli/i],
		["da-DK", "/dk/virksomhed/koebenhavn-eksempel-apotek-ap9001", /telefon|\bring\b/i],
		// A Slovak pharmacy whose register gives no fixed line (mobile numbers are never read).
		["sk-SK", "/sk/zariadenie/lekaren-vzor-2-bl99002", /telef|zavolaj/i],
		// Iceland: a medical centre whose list gives no phone, among places that mostly have one.
		["is-IS", "/is/starfsstod/daemamyndgreining-l24eac1f530", /sím|hring/i],
	];
	for (const [locale, path, words] of cases) {
		test(`${path} (${locale}) promises no phone in its description`, async ({ browser }) => {
			const context = await browser.newContext({ locale });
			const page = await context.newPage();
			const response = await page.goto(path);
			expect(response?.status()).toBe(200);
			expect(await description(page)).not.toMatch(words);
			await context.close();
		});
	}

	test("an Icelandic pharmacy with a phone names it", async ({ browser }) => {
		const context = await browser.newContext({ locale: "is-IS" });
		const page = await context.newPage();
		await page.goto("/is/starfsstod/daemaapotek-reykjavik-1-aa7f96ece12");
		expect(await description(page)).toMatch(/sími/);
		await context.close();
	});

	test("an Italian pharmacy names the phone a region's list gives it, and only then (#331)", async ({
		browser,
	}) => {
		const context = await browser.newContext({ locale: "it-IT" });
		const page = await context.newPage();
		await page.goto("/it/struttura/farmacia-esempio-fiorentina-f9000016");
		expect(await description(page)).toMatch(/telefono/);
		await page.goto("/it/struttura/farmacia-prova-f9000017");
		expect(await description(page)).not.toMatch(/telefon/i);
		// Italy's home: some pages have a phone (a twentieth of the fixtures'), so it says to call
		// where a page gives a number, never to call as the way (in production, 4% of the pages:
		// the address and the way there).
		await page.goto("/it");
		await expect(howItWorks(page)).toContainText("quando indica un numero");
		await context.close();
	});

	test("a page with a phone still names it", async ({ browser }) => {
		const context = await browser.newContext({ locale: "en-GB" });
		const page = await context.newPage();
		await page.goto("/gb/practice/the-example-surgery-a99001");
		expect(await description(page)).toMatch(/phone/);
		await context.close();
	});
});

test.describe("Latvia: pharmacies have phones, hospitals none", () => {
	test.use({ locale: "lv-LV" });

	test("the hospitals' hub promises no phone, the pharmacies' does", async ({ page }) => {
		await page.goto("/lv/slimnicas");
		expect(await description(page)).not.toMatch(/tālr/i);
		await page.goto("/lv/aptiekas");
		expect(await description(page)).toMatch(/tālr/i);
	});

	test("a hospital's title and badge name its kind in the singular", async ({ page }) => {
		await page.goto("/lv/iestade/paraugu-regionala-slimnica-s9004");
		await expect(page).toHaveTitle(/, slimnīca,/);
		await expect(page.locator("main p", { hasText: /^Slimnīca$/ }).first()).toBeVisible();
		await expect(page.locator("main p", { hasText: /^Slimnīcas$/ })).toHaveCount(0);
		expect(await description(page)).not.toMatch(/tālr/i);
	});

	test("the home says to call where a page gives a number", async ({ page }) => {
		await page.goto("/lv");
		await expect(
			howItWorks(page).getByRole("heading", { name: "Zvaniet vai dodieties uz vietu", level: 3 }),
		).toBeVisible();
	});
});

test.describe("the sources' publishers in the page's language", () => {
	test("the Czech data page names its publishers in Czech", async ({ browser }) => {
		const context = await browser.newContext({ locale: "cs-CZ" });
		const page = await context.newPage();
		await page.goto("/cz/data");
		await expect(
			page.getByText(
				"Ústav zdravotnických informací a statistiky ČR (ÚZIS ČR) a Ministerstvo zdravotnictví ČR",
				{ exact: true },
			),
		).toBeVisible();
		await expect(page.locator("main")).not.toContainText("Ministry of Health");
		await context.close();
	});

	test("the Austrian data page names Vienna's list in German", async ({ browser }) => {
		const context = await browser.newContext({ locale: "de-AT" });
		const page = await context.newPage();
		await page.goto("/at/daten");
		await expect(
			page.getByText("Stadt Wien (Daten der Ärztekammer für Wien)", { exact: true }),
		).toBeVisible();
		await expect(page.locator("main")).not.toContainText("data from the");
		await context.close();
	});

	test("the Estonian data page names GeoNames' places in Estonian", async ({ browser }) => {
		const context = await browser.newContext({ locale: "et-EE" });
		const page = await context.newPage();
		await page.goto("/ee/andmed");
		// The dataset's title is a link, whose text also says it opens elsewhere.
		await expect(page.locator("main")).toContainText(
			"GeoNames: asustusüksused ja nende muud nimed",
		);
		await expect(page.locator("main")).not.toContainText("populated places");
		await context.close();
	});
});
