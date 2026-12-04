import { expect, type Page, test } from "@playwright/test";
import { axeViolations } from "./axe";
import { searchField } from "./search-field";

/**
 * Postcodes in every market's format, and a search that never jumps to another market because a
 * local postcode or number happens to exist there (#219), over the SYNTHETIC fixtures of every
 * market (packages/etl/fixtures). The places of most markets carry no postcode list: their
 * postcodes are their places of care's (Helsinki's 00100, Stockholm's 111 22, Warszawa's 00-950).
 */

test.describe("a local postcode keeps the search in its market (#219)", () => {
	for (const [from, market] of [
		// Paris 8e is 75008 in France: in Sweden, 750 08 is a Swedish postcode (Uppsala's).
		["/se/sok?quoi=apotek&ou=75008", "/se/"],
		[`/fi/haku?quoi=${encodeURIComponent("hammaslääkäri")}&ou=33100`, "/fi/"],
		["/lt/paieska?quoi=odontologas&ou=01100", "/lt/"],
		// Figures that are no postcode of the market searched: still never another market's.
		["/no/sok?ou=75008", "/no/"],
		["/si/iskanje?ou=75008", "/si/"],
	] as const) {
		test(`${from} stays under ${market}`, async ({ request }) => {
			const response = await request.get(from, { maxRedirects: 0 });
			if (response.status() === 307) {
				const location = new URL(response.headers().location ?? "", "http://localhost");
				expect(location.pathname).toMatch(new RegExp(`^${market}`));
			} else {
				expect(response.status()).toBe(200);
			}
		});
	}
});

test.describe("each market finds its own postcodes", () => {
	for (const [path, place] of [
		["/fi/haku?ou=00100", "Helsinki"],
		["/se/sok?ou=111%2022", "Stockholm"],
		["/se/sok?ou=11122", "Stockholm"],
		["/pl/szukaj?ou=00-950", "Warszawa"],
		["/pl/szukaj?ou=00950", "Warszawa"],
		["/cz/hledat?ou=110%2000", "Praha 1"],
		["/lv/meklet?ou=LV-1050", "Rīga"],
		["/lv/meklet?ou=1050", "Rīga"],
		["/at/suche?ou=1020", "Wien-Leopoldstadt"],
		["/de/suche?ou=07743", "Jena"],
		["/es/buscar?ou=03001", "Alacant/Alicante"],
		["/it/cerca?ou=00047", "Marino"],
		// A code of Tallinn's city centre: Tallinn, as Omniva names it, not its district (#378).
		["/ee/otsing?ou=10118", "Tallinn"],
		["/no/sok?ou=0150", "Oslo"],
		["/si/iskanje?ou=1000", "Ljubljana"],
		["/cy/anazitisi?ou=2003", "Στρόβολος"],
		["/ch/suche?ou=1004", "Lausanne"],
		["/gb/search?ou=B1%201ZZ", "Birmingham"],
		// A UK outward code, an Irish routing key: the places of that area.
		["/gb/search?ou=B1", "Birmingham"],
		["/ie/search?ou=C15", "Navan"],
		["/mt/search?ou=BKR%201000", "Birkirkara"],
	] as const) {
		test(`${path} lists the places of care of ${place}`, async ({ page }) => {
			await page.goto(path);
			await expect(page.locator("#results-heading")).toContainText(place);
		});
	}
});

test("the suggestions and the search page read a postcode alike", async ({ page }) => {
	await page.goto("/si/iskanje");
	const where = page.locator('main search input[name="ou"]');
	await where.click();
	await where.pressSequentially("1000");
	await expect(page.getByRole("option", { name: /Ljubljana/ })).toBeVisible();
	await page.goto("/si/iskanje?ou=1000");
	await expect(page.locator("#results-heading")).toContainText("Ljubljana");
});

/** The distances the results print, in kilometres, in their order ("1,2 km entfernt"). */
async function distancesOf(page: Page): Promise<number[]> {
	const notes = await page
		.locator('[aria-labelledby="results-heading"] li span.tabular')
		.allTextContents();
	return notes.flatMap((note) => {
		const km = /(\d+(?:[.,]\d+)?)\s*km/.exec(note)?.[1];
		return km ? [Number(km.replace(",", "."))] : [];
	});
}

test.describe("a postcode is a point: the places of care nearest it, nearest first (#366)", () => {
	for (const [path, heading] of [
		// A code no place of care has, which the search did not know.
		["/de/suche?ou=20144", "20144 Hamburg"],
		// Followed by its town, as the suggestions write it.
		["/de/suche?ou=20144%20Hamburg", "20144 Hamburg"],
		// A post office box's code, in no list: the codes sharing its start.
		["/pl/szukaj?ou=00-001", "00-001 Warszawa"],
		["/pl/szukaj?ou=00001", "00-001 Warszawa"],
		// A code several places share: never "which place?".
		["/si/iskanje?ou=1000", "1000 Ljubljana"],
		// A UK postcode by its sector, an outward code alone, in any case.
		["/gb/search?ou=SW1A%201AA", "SW1A 1AA London"],
		["/gb/search?ou=sw1a", "SW1A London"],
		["/lv/meklet?ou=lv1050", "LV-1050 Rīga"],
		// A city's code its districts share is named after the city, as its post office is (#378);
		// a district's own code after the district.
		["/hr/trazilica?ou=10000", "10000 Zagreb"],
		["/ee/otsing?ou=10111", "10111 Tallinn"],
		["/fr/recherche?ou=69003", "69003 Lyon 3e Arrondissement"],
		["/at/suche?ou=1010", "1010 Wien-Innere Stadt"],
	] as const) {
		test(`${path} lists what is nearest ${heading}`, async ({ page }) => {
			await page.goto(path);
			await expect(page.locator("#results-heading")).toContainText(heading);
			await expect(page.locator("#places-heading")).toHaveCount(0);
			const distances = await distancesOf(page);
			expect(distances.length).toBeGreaterThan(0);
			expect(distances).toEqual([...distances].sort((a, b) => a - b));
		});
	}

	test("a kind with a postcode is listed nearest first, never sent to a place's page", async ({
		page,
		request,
	}) => {
		const path = "/de/suche?quoi=Krankenhaus&ou=20144";
		const response = await request.get(path, { maxRedirects: 0 });
		expect(response.status()).toBe(200);
		await page.goto(path);
		await expect(page.locator("#results-heading")).toContainText("20144 Hamburg");
		await expect(page.getByText(/nach Entfernung von 20144 Hamburg/)).toBeVisible();
		expect(await axeViolations(page)).toEqual([]);
	});

	test("a postcode in a region not covered yet says so, then lists the nearest", async ({
		page,
	}) => {
		await page.goto("/sk/vyhladavanie?ou=811%2001");
		await expect(page.locator("#near-gap-heading")).toContainText(
			"Bratislavský kraj: zatiaľ nepokryté",
		);
		await expect(page.getByText(/Banskobystrický kraj/).first()).toBeVisible();
		await expect(page.locator("#results-heading")).toContainText("811 01");
		expect((await distancesOf(page)).length).toBeGreaterThan(0);
		expect(await axeViolations(page)).toEqual([]);
	});

	test("the suggestions offer the postcode with its town, and the search reads it", async ({
		page,
	}) => {
		await page.goto("/de/suche");
		// The plain field loads the form with suggestions when reached; then the combo box, by its
		// role: it and its list of suggestions share the field's name.
		await searchField(page, "ou").click();
		const where = page.getByRole("main").getByRole("combobox", { name: "Wo?" });
		await expect(where).toBeVisible();
		await where.pressSequentially("20144");
		const option = page.getByRole("option", { name: "20144 Hamburg" });
		await expect(option).toBeVisible();
		await option.click();
		await expect(where).toHaveValue("20144 Hamburg");
		await page.getByRole("main").getByRole("button", { name: "Suchen" }).click();
		await expect(page.locator("#results-heading")).toContainText("20144 Hamburg");
	});

	test.describe("without JavaScript", () => {
		test.use({ javaScriptEnabled: false });

		test("the plain form submits the postcode and lands on what is nearest it", async ({
			page,
		}) => {
			await page.goto("/pl/szukaj");
			await searchField(page, "ou").fill("00-001");
			await page.getByRole("main").getByRole("button", { name: "Szukaj" }).click();
			await expect(page).toHaveURL(/\/pl\/szukaj\?quoi=&ou=00-001/);
			await expect(page.locator("#results-heading")).toContainText("00-001 Warszawa");
		});
	});
});

test("a search in Cyrillic answers at once, in its market", async ({ request }) => {
	for (const [path, market] of [
		[
			`/ee/otsing?quoi=${encodeURIComponent("стоматолог")}&ou=${encodeURIComponent("Нарва")}`,
			"/ee/",
		],
		[`/lv/meklet?quoi=${encodeURIComponent("аптека")}&ou=${encodeURIComponent("Рига")}`, "/lv/"],
		[
			`/lt/paieska?quoi=${encodeURIComponent("стоматолог")}&ou=${encodeURIComponent("Вильнюс")}`,
			"/lt/",
		],
	] as const) {
		const started = Date.now();
		const response = await request.get(path);
		expect(Date.now() - started, path).toBeLessThan(3000);
		expect(response.status(), path).toBe(200);
		expect(new URL(response.url()).pathname, path).toMatch(new RegExp(`^${market}`));
	}
});
