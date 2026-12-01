import { expect, test } from "@playwright/test";
import { axeViolations } from "./axe";

/**
 * One home for every market (#163): France and its interface translations, then each market in
 * each of its languages print the same sections, in the same order, from the synthetic fixtures.
 */
const HOMES = [
	"/fr",
	"/fr-en",
	"/fr-de",
	"/fr-es",
	"/fr-it",
	"/at",
	"/gb",
	"/cz",
	"/es",
	"/it",
	"/de",
	"/ch",
	"/ch-fr",
	"/ch-it",
	"/ee",
	"/pl",
	"/no",
	"/ie",
	"/fi",
	"/lt",
	"/si",
	"/cy",
	"/lv",
	"/se",
	"/mt",
	"/hr",
	"/nl",
	"/be",
	"/be-fr",
];

/** The opening's title, then the sections' headings in order: the directory first, after the search. */
const SECTIONS = [
	"listings-heading",
	"specimen-heading",
	"pillars-heading",
	"registry-heading",
	"pro-heading",
];

for (const path of HOMES) {
	test(`${path} prints the home's sections in order, with no axe violations`, async ({ page }) => {
		await page.goto(path);
		await expect(page.locator("main h1")).toBeVisible();
		// The hero band (#211): the title, the search bar, and the most common listings as links.
		const hero = page.locator("main .surface-hero");
		await expect(hero.locator("h1")).toHaveCount(1);
		await expect(hero.locator("search form[data-hero]")).toHaveCount(1);
		await expect(hero.locator("ul[aria-label] a").first()).toBeVisible();
		await expect(page.locator("main h2")).toHaveCount(SECTIONS.length);
		expect(
			await page.locator("main h2").evaluateAll((items) => items.map((item) => item.id)),
		).toEqual(SECTIONS);
		// One sample stamp, beside what every page is.
		await expect(
			page.locator('section[aria-labelledby="specimen-heading"] figure .stamp'),
		).toHaveCount(1);
		// Five commitments everywhere, "no tracking" among them (#316), none naming a hosting
		// regime or place.
		await expect(page.locator('section[aria-labelledby="pillars-heading"] li')).toHaveCount(5);
		await expect(page.locator('section[aria-labelledby="pillars-heading"]')).not.toContainText(
			"HDS",
		);
		// Live figures with their source and date.
		await expect(page.locator('section[aria-labelledby="registry-heading"] time')).toHaveCount(1);
		expect(await axeViolations(page)).toEqual([]);
	});
}
