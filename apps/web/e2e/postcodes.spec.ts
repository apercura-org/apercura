import { expect, test } from "@playwright/test";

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
		["/ee/otsing?ou=10118", "Kesklinna"],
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
