/**
 * The Apercura theme for Astryx, and the one source of the interface's colour, radius, type and
 * motion. Build it with `bun run --cwd packages/ui theme:build`, which writes `apercura.css` and
 * `apercura.js` beside this file; `theme:check` fails when they are stale.
 *
 * Astryx's Neutral theme draws the interface: its grey page body under white surfaces and cards,
 * its borders, its elevation scale, its corners and its control states. Apercura adds only its
 * brand on top: the teal accent, the Allo typeface, 18 px body text, 44 px targets and the 3 px
 * accent focus ring. The colours come from Astryx's palette generator, seeded with the brand's
 * three inks; the recipe is pinned so an upgrade cannot shift a shade.
 *
 * Every colour compiles to `light-dark()`: the page's `color-scheme` picks the side, and
 * `theme.css` sets it from the visitor's choice (`data-theme`) or the system. The Tailwind
 * utilities the app writes (`bg-paper`, `text-ink`, `border-field-edge`…) are aliases of these
 * variables, declared in `theme.css`; `tokens.test.ts` checks the aliases and the contrast pairs
 * against the built output.
 */
import { generateTonalPalette, themePalette } from "@astryxdesign/core/palette";
import { defineTheme } from "@astryxdesign/core/theme";
import { neutralTheme } from "@astryxdesign/theme-neutral";

const family =
	'var(--font-allo, "Allo"), var(--font-allo-ext, "Allo"), "Allo Fallback", ui-sans-serif, system-ui, sans-serif';
const fallbacks = '"Allo Fallback", ui-sans-serif, system-ui, sans-serif';

const generated = themePalette({
	// A deep teal-green: action, verified, booked, focus.
	accent: "#0f6e63",
	// A cool graphite (hue ~260, low chroma) for grounds, text and rules.
	neutral: "#6b6f78",
	// Red is for errors only.
	danger: "#b33736",
	recipe: "astryx-oklch-v2",
});

/**
 * A tonal ramp of one of the theme's seeds, the one `themePalette` draws its roles from: the
 * accent's stop 85 is the light accent wash and its dark stop 30 the dark one; the neutral's dark
 * stop 15 is the dark surface and 10 the dark page body. The hero band takes its steps from
 * them, so it holds no hand-picked colour.
 */
function ramp(seed: string, kind: "chromatic" | "neutral") {
	const candidate = generateTonalPalette({
		recipe: "astryx-oklch-v2",
		families: [{ id: "family", seed, kind }],
		neutralProfile: "custom",
		modeStrategy: "light-and-dark",
	});
	const family = candidate.palette.family as {
		light: Record<string, string>;
		dark: Record<string, string>;
	};
	return (mode: "light" | "dark", stop: number) => {
		const value = family[mode][String(stop)];
		if (!value) throw new Error(`The ${seed} ramp has no ${mode} stop ${stop}`);
		return value;
	};
}
const accentRamp = ramp("#0f6e63", "chromatic");
const neutralRamp = ramp("#6b6f78", "neutral");

/**
 * The palette also lifts secondary text, in the dark mode, on the tinted parts of a few
 * components. Each lift compiles to a long run of per-mode selectors (about 20 KB a component),
 * and the built theme loads on every page: only the components the app renders keep theirs (the
 * selected row of a menu or a select).
 */
const usedComponents = new Set(["item"]);
const palette = {
	...generated,
	components: Object.fromEntries(
		Object.entries(generated.components ?? {}).filter(([name]) => usedComponents.has(name)),
	),
} as typeof generated;

export const colorModes = ["light", "dark"] as const;

export const apercuraTheme = defineTheme({
	name: "apercura",
	extends: neutralTheme,
	palette,
	// 18 px body text, the floor on patient surfaces; headings step up by 1.2.
	typography: {
		scale: { base: 18, ratio: 1.2 },
		body: { family: "Allo", fallbacks },
		heading: { family: "Allo", fallbacks },
	},
	// Calm motion: 150 ms colour transitions, 180 ms overlays.
	motion: { fast: 150, medium: 180, slow: 240, ratio: 0.75 },
	tokens: {
		"--font-family-body": family,
		"--font-family-heading": family,

		/*
		 * Field and control edges, where the edge is the control's only boundary: lifted from the
		 * generated `#d2d4d8` / `#51545d` (1.5:1 and 2:1 on the surface) to 3:1 on the surface and
		 * on the muted ground, in both modes (WCAG 2.2, 1.4.11).
		 */
		"--color-border-emphasized": ["#82868e", "#70757c"],

		// Every target at least 44 px; the search row's fields are 52 px.
		"--size-element-sm": "44px",
		"--size-element-md": "44px",
		"--size-element-lg": "52px",

		// The focus ring: a 3 px accent outline, 2 px off the element (a surface may re-colour it).
		"--focus-outline-width": "3px",
		"--focus-outline-offset": "2px",
		"--focus-outline-color": "var(--focus-ring, var(--color-accent))",
	},
	/*
	 * Apercura's own roles, beside Astryx's: the hero band of the homes and the specialty hubs
	 * (DESIGN.md, "Layout"). `tokens.test.ts` checks the pairs.
	 *
	 * Light: a deep teal ground from the accent ramp, white type on it (`--color-on-dark`), a pale
	 * teal for its quiet print, and the white search bar raised on it.
	 * Dark: no green ground. The band is a neutral surface one step lighter than the page's, with
	 * a faint teal glow from the top and a hairline under it; its quiet print is a light grey. The
	 * search bar is raised one step further, with a clear edge and its own lighter hint colour.
	 * The teal lives in the actions: the search button, the quick links' edges, the focus ring.
	 */
	localTokens: {
		"--color-background-hero": [accentRamp("light", 25), neutralRamp("dark", 20)],
		"--color-text-on-hero-secondary": [accentRamp("light", 90), neutralRamp("dark", 80)],
		// The glow from the top of the band (dark only): the accent at 14 % alpha.
		"--color-hero-glow": ["transparent", `${accentRamp("dark", 70)}24`],
		// The hairline under the band (dark only), where it meets the page.
		"--color-border-hero": ["transparent", "var(--color-border)"],
		// The quick links' edges: the pale teal at 45 % on the light band, the accent in dark.
		"--color-border-hero-pill": [`${accentRamp("light", 90)}73`, accentRamp("dark", 70)],
		// The search bar: the white surface in light; in dark, raised a step above the band.
		"--color-background-hero-bar": [neutralRamp("light", 100), neutralRamp("dark", 25)],
		"--color-border-hero-bar": ["transparent", neutralRamp("dark", 60)],
		// The bar's hints and icons: the secondary grey in light, a lighter one on the raised bar.
		"--color-text-hero-bar-secondary": [neutralRamp("light", 30), neutralRamp("dark", 70)],
	},
	components: {
		/*
		 * A button's label wraps instead of being cut short with an ellipsis ("Appeler le
		 * 01 99 00 01 01" on a phone, at 400 % zoom: WCAG 2.2, 1.4.10): the label breaks onto a
		 * second line and the button grows from its size's height instead of keeping it.
		 */
		button: {
			base: { whiteSpace: "normal", height: "auto", textAlign: "center" },
			"size:sm": { minHeight: "var(--size-element-sm)" },
			"size:md": { minHeight: "var(--size-element-md)" },
			"size:lg": { minHeight: "var(--size-element-lg)" },
		},
	},
});
