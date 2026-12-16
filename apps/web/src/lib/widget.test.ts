import { contrastRatio, paletteDarkHex, paletteHex } from "@apercura/ui/tokens";
import { describe, expect, it } from "vitest";
import { LOCALE_SEGMENTS, LOCALES } from "~/i18n/locales";
import { widgetPathPattern } from "./security-headers";
import {
	buttonSnippet,
	cardSnippet,
	type WidgetCard,
	widgetCardHtml,
	widgetMissingHtml,
	widgetPath,
	widgetThemeOf,
} from "./widget";

const HOSTILE = `"><script>alert('x')</script>&`;
const ESCAPED = "&quot;&gt;&lt;script&gt;alert(&apos;x&apos;)&lt;/script&gt;&amp;";
const URL = "https://apercura.example/fr/widget/praticien/exemple-martin-10000000009";

describe("what a practitioner pastes", () => {
	it("draws the button inline, out of reach of the host's styles, and loads nothing", () => {
		const html = buttonSnippet({ url: "https://apercura.example/fr?rdv=1", label: "Book" });
		expect(html).toContain('href="https://apercura.example/fr?rdv=1"');
		const style = /style="([^"]+)"/.exec(html)?.[1] ?? "";
		// All but the spacing of the text, which a visitor's own stylesheet may widen (WCAG 1.4.12).
		expect(style.split(";").filter((declaration) => !declaration.endsWith("!important"))).toEqual([
			"line-height:1.4",
			"letter-spacing:normal",
		]);
		// The focus ring is the host's or the browser's own: never taken away.
		expect(style).not.toContain("outline");
		expect(html).not.toMatch(/<script|<img|<link|url\(|on\w+=|utm_/i);
		expect(contrastRatio(paletteHex.paper, paletteHex.stamp)).toBeGreaterThanOrEqual(4.5);
	});

	it("frames the card with a title, lazily, without a permission or a referrer", () => {
		const html = cardSnippet({ url: URL, title: "Dr Exemple Martin", theme: "dark" });
		expect(html).toContain(`src="${URL}?theme=dark"`);
		expect(html).toContain('title="Dr Exemple Martin"');
		expect(html).toContain('loading="lazy"');
		expect(html).toContain('referrerpolicy="no-referrer"');
		expect(html).not.toMatch(/<script|allow|srcdoc|utm_/i);
	});

	it("escapes what the page is called", () => {
		expect(buttonSnippet({ url: URL, label: HOSTILE })).toContain(`>${ESCAPED}</a>`);
		expect(cardSnippet({ url: URL, title: HOSTILE, theme: "auto" })).toContain(
			`title="${ESCAPED}"`,
		);
	});
});

describe("the card", () => {
	const card: WidgetCard = {
		name: HOSTILE,
		profession: HOSTILE,
		address: HOSTILE,
		absences: [HOSTILE],
		facts: [{ label: HOSTILE, values: [HOSTILE] }],
		note: HOSTILE,
		link: { url: `https://apercura.example/${HOSTILE}`, label: HOSTILE, newTab: HOSTILE },
		signature: HOSTILE,
	};
	const page = { lang: "fr-FR", theme: "auto", title: HOSTILE } as const;

	it("is inert whatever the registry or the owner wrote", () => {
		for (const html of [widgetCardHtml(card, page), widgetMissingHtml(HOSTILE, page)]) {
			expect(html).not.toMatch(/<script|<img|<form|<link|url\(|@import/i);
			expect(html).toContain(ESCAPED);
			expect(html).toContain('<meta name="robots" content="noindex">');
		}
		// Its one link leaves the frame.
		const links = widgetCardHtml(card, page).match(/<a [^>]*>/g) ?? [];
		expect(links).toHaveLength(1);
		expect(links[0]).toContain('target="_blank" rel="noopener"');
	});

	it("leaves out what the page does not state", () => {
		const html = widgetCardHtml(
			{ ...card, address: null, absences: [], facts: [], note: null },
			page,
		);
		expect(html).not.toMatch(/<ul|<dl|<p><\/p>/);
	});

	it("reads its theme from the address, the device's by default", () => {
		expect(widgetThemeOf("dark")).toBe("dark");
		for (const value of [null, "", "DARK", "red;}"]) expect(widgetThemeOf(value)).toBe("auto");
		expect(widgetMissingHtml("x", { ...page, theme: "light" })).not.toContain("color-scheme:dark");
		expect(widgetMissingHtml("x", { ...page, theme: "dark" })).not.toContain("color-scheme:light");
		expect(widgetMissingHtml("x", page)).toContain("prefers-color-scheme:dark");
	});

	it("keeps its button readable in the dark", () => {
		expect(contrastRatio(paletteDarkHex.paperShade, paletteDarkHex.stamp)).toBeGreaterThanOrEqual(
			4.5,
		);
	});

	it("lives, in every locale, at the one path other sites may frame", () => {
		const pattern = widgetPathPattern(LOCALE_SEGMENTS);
		for (const locale of LOCALES) {
			const path = widgetPath(locale, "exemple-martin-10000000009");
			expect(pattern.test(path), path).toBe(true);
		}
	});
});
