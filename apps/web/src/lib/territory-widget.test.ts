import { describe, expect, it } from "vitest";
import { LOCALE_SEGMENTS } from "~/i18n/locales";
import { widgetPathPattern } from "./security-headers";
import { type TerritoryWidget, territoryWidgetHtml, territoryWidgetPath } from "./territory-widget";

const HOSTILE = `"><script>alert('x')</script>&`;
const PAGE = { lang: "fr-FR", theme: "auto", title: HOSTILE } as const;

const territory = (over: Partial<TerritoryWidget> = {}): TerritoryWidget => ({
	title: HOSTILE,
	openings: { heading: HOSTILE, items: [{ title: HOSTILE, details: [HOSTILE] }], note: HOSTILE },
	missions: { heading: HOSTILE, text: HOSTILE },
	page: { url: `https://apercura.example/${HOSTILE}`, label: HOSTILE, newTab: HOSTILE },
	signature: HOSTILE,
	...over,
});

describe("a territory's frame", () => {
	it("escapes every text it prints and loads nothing", () => {
		const html = territoryWidgetHtml(territory(), PAGE);
		expect(html).not.toContain("<script");
		expect(html).not.toMatch(/<(?:img|link|iframe)\b|@import|url\(/);
		expect(html).toContain('<meta name="robots" content="noindex">');
		expect(html).toContain('target="_blank" rel="noopener"');
	});

	it("leaves out the modules that are switched off", () => {
		const html = territoryWidgetHtml(
			territory({ title: "Pays d’Exemple", openings: null, missions: null }),
			PAGE,
		);
		expect(html).not.toContain("<section");
		expect(html).toContain("Pays d’Exemple");
	});

	it("has a path other sites may frame", () => {
		const path = territoryWidgetPath("fr", "pays-exemple");
		expect(path).toBe("/fr/widget/territoire/pays-exemple");
		expect(widgetPathPattern(LOCALE_SEGMENTS).test(path)).toBe(true);
	});
});
