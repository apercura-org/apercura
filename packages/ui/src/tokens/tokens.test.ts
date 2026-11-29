import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
	composite,
	contrastRatio,
	mapPaletteDarkHex,
	mapPaletteHex,
	mixSrgb,
	oklchToHex,
	type PaletteToken,
	paletteDarkHex,
	paletteHex,
	parseColor,
	parseHex,
	parseOklch,
	relativeLuminance,
	toHex,
} from "./index";

const themeCss = readFileSync(new URL("../styles/theme.css", import.meta.url), "utf8");
const builtCss = readFileSync(new URL("../astryx/built/apercura.css", import.meta.url), "utf8");

/** The built theme's own variables: the first `:scope` block of its `astryx-theme` layer. */
const builtTokens = (() => {
	const layer = builtCss.slice(builtCss.indexOf("@layer astryx-theme"));
	const start = layer.indexOf(":scope {");
	const block = layer.slice(start, layer.indexOf("\n  }", start));
	const tokens = new Map<string, string>();
	for (const match of block.matchAll(/(--[\w-]+): ([^;]+);/g)) {
		tokens.set(match[1] as string, (match[2] as string).trim());
	}
	return tokens;
})();

/** The `@theme inline` block of theme.css: the Tailwind names and what they alias. */
const aliases = (() => {
	const start = themeCss.indexOf("@theme inline {");
	const block = themeCss.slice(start, themeCss.indexOf("\n}", start));
	const entries = new Map<string, string>();
	for (const match of block.matchAll(/^\t(--[\w-]+): ([^;]+);/gm)) {
		const [, name, value] = match as unknown as [string, string, string];
		if (value !== "initial") entries.set(name, value.trim());
	}
	return entries;
})();

const referenced = (value: string) => [...value.matchAll(/var\((--[\w-]+)/g)].map((m) => m[1]);

type Mode = 0 | 1;
const MODES = [
	["light", 0],
	["dark", 1],
] as const;

/** A built variable's value in a mode: one side of its `light-dark()`, or the plain value. */
function built(name: string, mode: Mode): string {
	const value = builtTokens.get(name);
	if (value === undefined) throw new Error(`The built theme defines no ${name}`);
	const pair = /^light-dark\(([^,]+),\s*([^)]+)\)$/.exec(value);
	if (pair) return (pair[mode + 1] as string).trim();
	const alias = /^var\((--[\w-]+)\)$/.exec(value);
	if (alias) return built(alias[1] as string, mode);
	return value;
}

/** A Tailwind colour (`paper`, `stamp-strong`…) in a mode, as theme.css computes it. */
function color(name: string, mode: Mode): string {
	const value = aliases.get(`--color-${name}`);
	if (value === undefined) throw new Error(`theme.css declares no --color-${name}`);
	const mix = /^color-mix\(in srgb, var\((--[\w-]+)\), var\((--[\w-]+)\) (\d+)%\)$/.exec(value);
	if (mix) {
		const [, first, second, weight] = mix as unknown as [string, string, string, string];
		return mixSrgb(built(first, mode), built(second, mode), Number(weight) / 100);
	}
	const alias = /^var\((--[\w-]+)\)$/.exec(value);
	if (!alias) throw new Error(`Unexpected alias for --color-${name}: ${value}`);
	return built(alias[1] as string, mode);
}

/** What the eye sees: a translucent colour flattened over the surface. */
const opaque = (name: string, mode: Mode, ground = color("paper", mode)) =>
	composite(color(name, mode), ground);

const kebab = (name: string) => name.replace(/[A-Z]/g, (char) => `-${char.toLowerCase()}`);

describe("Tailwind names for the Astryx theme", () => {
	it("aliases every colour, corner, shadow and font to a variable the built theme defines", () => {
		expect(aliases.size).toBeGreaterThan(15);
		for (const [name, value] of aliases) {
			// The pill corner is geometry and the font features are Allo's, not theme values.
			if (name === "--radius-full" || name.endsWith("--font-feature-settings")) continue;
			const names = referenced(value);
			expect(names.length, `${name} names no Astryx variable`).toBeGreaterThan(0);
			for (const variable of names) {
				expect(builtTokens.has(variable as string), `${name} → ${variable}`).toBe(true);
			}
		}
	});

	it("names Astryx variables, not raw colours", () => {
		for (const [name, value] of aliases) {
			if (!name.startsWith("--color-")) continue;
			expect(value, name).not.toMatch(/#[0-9a-f]{3,8}\b|oklch\(|rgb\(/i);
		}
	});

	it("declares no second palette in theme.css", () => {
		expect(themeCss).not.toMatch(/--(light|dark)-[\w-]+:/);
		expect(themeCss).not.toMatch(/:\s*(#[0-9a-f]{3,8}|oklch\(|rgb\()/i);
	});

	it("loads the built theme on every page", () => {
		expect(themeCss).toContain('@import "../astryx/built/apercura.css";');
	});

	it("keeps the plain values for OG images, emails and the map equal to the built theme", () => {
		for (const [name, mode, values] of [
			["light", 0, paletteHex],
			["dark", 1, paletteDarkHex],
		] as const) {
			for (const token of Object.keys(values) as PaletteToken[]) {
				expect(values[token], `${name} ${token}`).toBe(opaque(kebab(token), mode));
			}
		}
	});
});

describe("colour maths", () => {
	it("parses oklch() with optional alpha and percentages", () => {
		expect(parseOklch("oklch(0.24 0.012 255)")).toEqual({ l: 0.24, c: 0.012, h: 255 });
		expect(parseOklch("oklch(50% 0.1 20 / 40%)")).toEqual({ l: 0.5, c: 0.1, h: 20, alpha: 0.4 });
		expect(() => parseOklch("#fff")).toThrow();
	});

	it("parses hex with optional alpha", () => {
		expect(parseHex("#fff")).toEqual({ r: 1, g: 1, b: 1, alpha: 1 });
		expect(parseHex("#00000080").alpha).toBeCloseTo(0.5, 2);
		expect(() => parseHex("#ggg")).toThrow();
		expect(toHex(parseColor("oklch(1 0 0)"))).toBe("#ffffff");
	});

	it("matches known sRGB reference points", () => {
		expect(oklchToHex("oklch(1 0 0)")).toBe("#ffffff");
		expect(oklchToHex("oklch(0 0 0)")).toBe("#000000");
		expect(contrastRatio("oklch(0 0 0)", "oklch(1 0 0)")).toBeCloseTo(21, 1);
		expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 1);
		expect(relativeLuminance("#808080")).toBeCloseTo(0.2159, 3);
	});

	it("flattens and mixes in sRGB", () => {
		expect(composite("#00000080", "#ffffff")).toBe("#7f7f7f");
		expect(mixSrgb("#000000", "#ffffff", 0.5)).toBe("#808080");
	});

	it("derives hex values for the map", () => {
		const all = [...Object.values(mapPaletteHex), ...Object.values(mapPaletteDarkHex)];
		expect(all.every((hex) => /^#[0-9a-f]{6}$/.test(hex))).toBe(true);
	});
});

/**
 * Every foreground/background pair the UI uses, as Tailwind names, with its WCAG 2.2 minimum:
 * 4.5 for text, 3 for control edges and focus indicators. Disabled text is exempt (1.4.3) and
 * hairlines (`rule-soft`) are decorative: neither is listed.
 */
const PAIRS: Array<[string, string, string, number]> = [
	["body text on paper", "ink", "paper", 4.5],
	[
		"body text on the quiet shade (openings, footer, title strips, hovered rows)",
		"ink",
		"paper-shade",
		4.5,
	],
	["secondary text and placeholders on paper", "ink-muted", "paper", 4.5],
	["secondary text on the quiet shade", "ink-muted", "paper-shade", 4.5],
	["field and control edges on paper", "field-edge", "paper", 3],
	["field and control edges on the quiet shade", "field-edge", "paper-shade", 3],
	["accent button label on the accent", "paper", "stamp", 4.5],
	["accent button label on the hovered accent", "paper", "stamp-strong", 4.5],
	["accent text on paper (stamps, verified marks)", "stamp", "paper", 4.5],
	["accent text on the quiet shade", "stamp", "paper-shade", 4.5],
	["accent text on the accent wash (verified badge)", "stamp-ink", "stamp-tint", 4.5],
	["accent edge on the accent wash (verified badge)", "stamp", "stamp-tint", 3],
	["ink text on the accent wash (selection)", "ink", "stamp-tint", 4.5],
	["focus ring (accent) on paper", "stamp", "paper", 3],
	["focus ring (accent) on the quiet shade", "stamp", "paper-shade", 3],
	["error text on paper", "error", "paper", 4.5],
	["error text on the error wash", "error", "error-tint", 4.5],
	["ink text on the error wash", "ink", "error-tint", 4.5],
	["error edge on paper", "error", "paper", 3],
	["paper type on ink (selected date, block, today)", "paper", "ink", 4.5],
];

describe.each(MODES)("contrast (%s)", (_name, mode) => {
	it.each(PAIRS)("%s: %s on %s ≥ %s:1", (_label, foreground, background, minimum) => {
		const ground = opaque(background, mode);
		const ratio = contrastRatio(opaque(foreground, mode, ground), ground);
		expect(ratio).toBeGreaterThanOrEqual(minimum);
	});
});

/**
 * The controls the server draws like Astryx's (`theme.css`, "Astryx's controls, drawn by the
 * server"), and the Astryx components they stand for: each pair is a text colour over its
 * layers, Astryx variables named as the built theme defines them, flattened bottom first over
 * the surface (the page's one ground). Hover and press lay Astryx's overlays on top.
 */
const CONTROL_PAIRS: Array<[string, string, string[], number]> = [
	["secondary button label on its neutral fill", "--color-text-primary", ["--color-neutral"], 4.5],
	[
		"secondary button label, hovered",
		"--color-text-primary",
		["--color-neutral", "--color-overlay-hover"],
		4.5,
	],
	[
		"secondary button label, pressed",
		"--color-text-primary",
		["--color-neutral", "--color-overlay-pressed"],
		4.5,
	],
	["primary button label on the accent", "--color-on-accent", ["--color-accent"], 4.5],
	[
		"primary button label, hovered",
		"--color-on-accent",
		["--color-accent", "--color-overlay-hover"],
		4.5,
	],
	[
		"primary button label, pressed",
		"--color-on-accent",
		["--color-accent", "--color-overlay-pressed"],
		4.5,
	],
	["ghost button label, hovered", "--color-text-primary", ["--color-overlay-hover"], 4.5],
	["theme-switch choice on its track", "--color-text-primary", ["--color-neutral"], 4.5],
	[
		"theme-switch checked choice, raised on the surface",
		"--color-text-primary",
		["--color-neutral", "--color-background-surface"],
		4.5,
	],
	["neutral badge text", "--color-text-primary", ["--color-neutral"], 4.5],
	["accent badge text on the accent wash", "--color-text-accent", ["--color-accent-muted"], 4.5],
	["error badge text on the error fill", "--color-on-error", ["--color-error"], 4.5],
	["notice text on the muted ground", "--color-text-primary", ["--color-background-muted"], 4.5],
	[
		"success notice text on the success wash",
		"--color-on-success-muted",
		["--color-success-muted"],
		4.5,
	],
	["error notice text on the error wash", "--color-on-error-muted", ["--color-error-muted"], 4.5],
	["menu item text, hovered", "--color-text-primary", ["--color-overlay-hover"], 4.5],
	[
		"menu item text, pressed (an open menu's toggle)",
		"--color-text-primary",
		["--color-overlay-pressed"],
		4.5,
	],
];

describe.each(MODES)("contrast of the server-drawn controls (%s)", (_name, mode) => {
	it.each(CONTROL_PAIRS)("%s: %s over %j ≥ %s:1", (_label, foreground, layers, minimum) => {
		const ground = layers.reduce(
			(below, layer) => composite(built(layer, mode), below),
			built("--color-background-surface", mode),
		);
		const ratio = contrastRatio(composite(built(foreground, mode), ground), ground);
		expect(ratio).toBeGreaterThanOrEqual(minimum);
	});
});

/**
 * The hero band of the homes and the specialty hubs (DESIGN.md, "Layout"): its type and quiet
 * print on its ground (the deep teal in light; in dark a raised neutral, checked also under the
 * strongest point of its teal glow), the focus ring and the quiet controls' edges on it, the
 * quick links, and its search bar: the bar against the band, and the text, hints and focus ring
 * on the bar.
 */
const glow = (mode: Mode) =>
	mode === 0 ? color("hero", 0) : composite(built("--color-hero-glow", 1), color("hero", 1));

const HERO_PAIRS: Array<[string, (mode: Mode) => [string, string], number]> = [
	["title and figures on the band", (mode) => [color("on-hero", mode), color("hero", mode)], 4.5],
	["title and figures under the glow", (mode) => [color("on-hero", mode), glow(mode)], 4.5],
	["quiet print on the band", (mode) => [color("on-hero-muted", mode), color("hero", mode)], 4.5],
	["quiet print under the glow", (mode) => [color("on-hero-muted", mode), glow(mode)], 4.5],
	["focus ring on the band", (mode) => [color("on-hero", mode), color("hero", mode)], 3],
	[
		"edge of the quiet controls (country) on the band",
		(mode) => [color("on-hero-muted", mode), color("hero", mode)],
		3,
	],
	["quick link text on the band", (mode) => [color("on-hero", mode), color("hero", mode)], 4.5],
	[
		"quick link, hovered",
		(mode) => [color("on-hero", mode), mixSrgb(color("hero", mode), color("on-hero", mode), 0.12)],
		4.5,
	],
	[
		"search bar against the band (its surface in light, its edge in dark)",
		(mode) => [mode === 0 ? color("hero-bar", 0) : color("hero-bar-edge", 1), color("hero", mode)],
		3,
	],
	["text typed in the search bar", (mode) => [color("ink", mode), color("hero-bar", mode)], 4.5],
	[
		"hints and icons of the search bar",
		(mode) => [color("hero-bar-muted", mode), color("hero-bar", mode)],
		4.5,
	],
	[
		"search bar's focus ring (the accent) on its surface",
		(mode) => [color("stamp", mode), color("hero-bar", mode)],
		3,
	],
];

describe.each(MODES)("contrast on the hero band (%s)", (_name, mode) => {
	it.each(HERO_PAIRS)("%s ≥ %s:1", (_label, pair, minimum) => {
		const [foreground, background] = pair(mode);
		expect(contrastRatio(foreground, background)).toBeGreaterThanOrEqual(minimum);
	});
});

describe("the hero band's grounds", () => {
	it("is a deep teal in light, darker than the accent", () => {
		expect(relativeLuminance(color("hero", 0))).toBeLessThan(relativeLuminance(color("stamp", 0)));
		const { r, g } = parseColor(color("hero", 0));
		expect(g).toBeGreaterThan(r);
	});

	it("is a neutral one step above the page in dark, the bar a step above it, with an edge", () => {
		const hero = parseColor(color("hero", 1));
		// A neutral: no channel more than a few percent from the others (no green ground).
		expect(Math.max(hero.r, hero.g, hero.b) - Math.min(hero.r, hero.g, hero.b)).toBeLessThan(0.04);
		expect(relativeLuminance(color("hero", 1))).toBeGreaterThan(
			relativeLuminance(color("paper", 1)),
		);
		expect(relativeLuminance(color("hero-bar", 1))).toBeGreaterThan(
			relativeLuminance(color("hero", 1)),
		);
		expect(contrastRatio(color("hero-bar-edge", 1), color("hero-bar", 1))).toBeGreaterThanOrEqual(
			3,
		);
		// The glow and the hairline are the dark band's only: transparent in light.
		expect(builtTokens.get("--color-hero-glow")).toMatch(
			/^light-dark\(transparent, #[0-9a-f]{8}\)$/,
		);
		expect(builtTokens.get("--color-border-hero-bar")).toMatch(/^light-dark\(transparent, /);
	});

	it("draws the quick links' edge in the accent in dark, at 3:1 on the band", () => {
		expect(color("hero-pill-edge", 1)).toBe(color("stamp", 1));
		expect(contrastRatio(color("hero-pill-edge", 1), color("hero", 1))).toBeGreaterThanOrEqual(3);
	});
});

describe("the two modes", () => {
	it("keeps a white surface in the light mode and a dark ground with light ink in the dark", () => {
		expect(color("paper", 0)).toBe("#ffffff");
		expect(relativeLuminance(color("paper", 1))).toBeLessThan(0.05);
		expect(relativeLuminance(color("ink", 1))).toBeGreaterThan(0.8);
	});
});
