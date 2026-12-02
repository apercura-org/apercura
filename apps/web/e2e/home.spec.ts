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
	"/dk",
	"/sk",
	"/is",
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

/**
 * The figures read one by one (#318): at a desktop and a phone width, the text of each figure,
 * its label and its number, stays inside its own column, so no two labels run into each other.
 * The text's own extent is measured (a range over it), not its box: a word wider than its
 * column overflows the box without growing it.
 */
const FIGURE_WIDTHS = [
	{ width: 1280, height: 800 },
	{ width: 390, height: 844 },
];

for (const path of HOMES) {
	test(`${path} prints its figures without overlapping labels`, async ({ page }) => {
		await page.goto(path);
		const figures = page.locator('section[aria-labelledby="registry-heading"] dl > div');
		for (const size of FIGURE_WIDTHS) {
			await page.setViewportSize(size);
			await expect(figures.first()).toBeVisible();
			const boxes = await figures.evaluateAll((facts) =>
				facts.map((fact) => {
					const extent = (node: Element) => {
						const range = document.createRange();
						range.selectNodeContents(node);
						const { left, right, top, bottom } = range.getBoundingClientRect();
						return { left, right, top, bottom };
					};
					const { left, right } = fact.getBoundingClientRect();
					const label = fact.querySelector("dt");
					const value = fact.querySelector("dd");
					return {
						name: label?.textContent ?? "",
						column: { left, right },
						label: label ? extent(label) : null,
						value: value ? extent(value) : null,
					};
				}),
			);
			const at = `${path} at ${size.width} px`;
			// Half a pixel of slack for subpixel layout.
			const slack = 0.5;
			const labels = boxes.flatMap((box) => (box.label ? [{ name: box.name, ...box.label }] : []));
			expect(labels, `${at}: every figure has a label`).toHaveLength(boxes.length);
			for (const [index, a] of labels.entries()) {
				for (const b of labels.slice(index + 1)) {
					const overlap =
						a.left < b.right - slack &&
						b.left < a.right - slack &&
						a.top < b.bottom - slack &&
						b.top < a.bottom - slack;
					expect(overlap, `${at}: the label "${a.name}" overlaps "${b.name}"`).toBe(false);
				}
			}
			for (const box of boxes) {
				for (const [part, extent] of [
					["label", box.label],
					["number", box.value],
				] as const) {
					expect(extent, `${at}: "${box.name}" has a ${part}`).not.toBeNull();
					if (!extent) continue;
					expect(
						extent.left,
						`${at}: the ${part} of "${box.name}" starts in its column`,
					).toBeGreaterThanOrEqual(box.column.left - slack);
					expect(
						extent.right,
						`${at}: the ${part} of "${box.name}" ends in its column`,
					).toBeLessThanOrEqual(box.column.right + slack);
				}
			}
		}
	});
}
