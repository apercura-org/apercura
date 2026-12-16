import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { LOCALE_SEGMENTS, LOCALES } from "~/i18n/locales";
import { widgetPathPattern } from "./security-headers";
import { type TownWidget, townWidgetHtml, townWidgetPath } from "./town-widget";

const HOSTILE = `"><script>alert('x')</script>&`;
const ESCAPED = "&quot;&gt;&lt;script&gt;alert(&apos;x&apos;)&lt;/script&gt;&amp;";
const PAGE = { lang: "fr-FR", theme: "auto", title: "Exempleville" } as const;
const URL = `https://apercura.example/${HOSTILE}`;

const town = (over: Partial<TownWidget> = {}): TownWidget => ({
	title: HOSTILE,
	lead: HOSTILE,
	emergency: {
		heading: HOSTILE,
		numbers: [
			{ number: "112", dial: "112", label: HOSTILE, detail: HOSTILE },
			{ number: HOSTILE, dial: null, label: "Relay", detail: null },
		],
	},
	duty: {
		kind: "live",
		heading: HOSTILE,
		link: { url: URL, label: HOSTILE },
		notice: HOSTILE,
		now: HOSTILE,
		pharmacies: [
			{
				name: HOSTILE,
				url: URL,
				when: HOSTILE,
				address: HOSTILE,
				phone: { url: "tel:+35799000000", label: HOSTILE },
				noPhone: "No phone",
			},
		],
		none: ["None on duty"],
		notes: [HOSTILE],
		sourceLabel: HOSTILE,
		sources: [{ url: URL, label: HOSTILE }],
		updated: { label: HOSTILE, text: HOSTILE },
	},
	listings: { heading: HOSTILE, items: [{ label: HOSTILE, count: HOSTILE, url: URL }] },
	others: (count) => `others ${count}`,
	page: { url: URL, label: HOSTILE },
	source: { label: HOSTILE, names: [HOSTILE], data: { url: URL, label: HOSTILE } },
	newTab: "(new tab)",
	...over,
});

const links = (html: string) => html.match(/<a [^>]*>/g) ?? [];

describe("a town's frame", () => {
	it("is inert whatever the registers or the rota wrote", () => {
		const html = townWidgetHtml(town(), PAGE);
		expect(html).not.toMatch(/<script|<img|<form|<input|<link|url\(|@import/i);
		expect(html).toContain(ESCAPED);
		expect(html).toContain('<meta name="robots" content="noindex">');
		// The emergency number, then the pages: the list, the pharmacy and its phone, the rota's
		// source, the duty page, the town's page and the data's.
		expect(links(html)).toHaveLength(8);
	});

	it("opens every page in a new tab, and dials in place", () => {
		for (const link of links(townWidgetHtml(town(), PAGE))) {
			expect(link.includes('target="_blank" rel="noopener"'), link).toBe(!link.includes("tel:"));
		}
	});

	it("says that no pharmacy is on duty only when none is", () => {
		const { duty } = town();
		if (duty?.kind !== "live") throw new Error("a live block");
		expect(townWidgetHtml(town(), PAGE)).not.toContain("None on duty");
		const html = townWidgetHtml(town({ duty: { ...duty, pharmacies: [] } }), PAGE);
		expect(html).toContain("None on duty");
	});

	it("prints who to ask where no rota is read", () => {
		const html = townWidgetHtml(
			town({
				duty: {
					kind: "guide",
					heading: "Duty",
					link: { url: URL, label: "More" },
					notice: "Not received",
					channels: [
						{
							label: "3237",
							details: ["Day and night"],
							links: [{ url: "tel:3237", label: "Call 3237" }],
						},
					],
				},
			}),
			PAGE,
		);
		expect(html).toContain("Not received");
		expect(html).toContain('href="tel:3237">Call 3237</a>');
	});

	it("shows the first lists, and folds the others", () => {
		const items = Array.from({ length: 11 }, (_, index) => ({
			label: `List ${index}`,
			count: "1",
			url: `https://apercura.example/${index}`,
		}));
		const short = townWidgetHtml(
			town({ listings: { heading: "Lists", items: items.slice(0, 8) } }),
			PAGE,
		);
		expect(short).not.toContain("<details>");
		const [before, after] = townWidgetHtml(
			town({ listings: { heading: "Lists", items } }),
			PAGE,
		).split("<details><summary>others 3</summary>");
		expect(before).toContain("List 7");
		expect(before).not.toContain("List 8");
		expect(after).toContain("List 10");
	});

	it("leaves out what a town does not have", () => {
		const html = townWidgetHtml(
			town({ emergency: null, duty: null, listings: { heading: "Lists", items: [] } }),
			PAGE,
		);
		expect(html).not.toMatch(/<section|<ul|<details/);
	});

	it("lives, in every locale, at a path other sites may frame", () => {
		const pattern = widgetPathPattern(LOCALE_SEGMENTS);
		for (const locale of LOCALES) {
			for (const path of [
				townWidgetPath(locale, "75-exemple", null),
				townWidgetPath(locale, "75-exemple", "exempleville"),
			]) {
				expect(pattern.test(path), path).toBe(true);
			}
		}
	});
});

describe("the page that prepares the code", () => {
	it("has a title and a description search results show in full, in every catalog", () => {
		const folder = join(import.meta.dirname, "../../messages");
		const lengths = readdirSync(folder)
			.map((file) => ({
				file,
				texts: JSON.parse(readFileSync(join(folder, file), "utf8")).TownEmbed,
			}))
			.filter(({ texts }) => texts)
			.map(({ file, texts }) => ({
				file,
				title: texts.metaTitle.length,
				description: texts.metaDescription.length,
			}));
		expect(lengths.length).toBeGreaterThanOrEqual(20);
		// The limits e2e/seo.spec.ts holds the pages it opens to.
		expect(lengths.filter(({ title, description }) => title > 60 || description > 155)).toEqual([]);
	});
});
