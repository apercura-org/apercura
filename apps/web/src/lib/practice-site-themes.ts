import type { PracticeSiteTheme } from "@apercura/core/practice-site";
import { paletteDarkHex, paletteHex } from "@apercura/ui/tokens";

/** The colours a look gives to the parts of a site, in one mode. */
export interface SiteColours {
	/** The page, its type, its quiet type, its hairlines. */
	ground: string;
	ink: string;
	muted: string;
	rule: string;
	/** Links and the focus ring on the page. */
	link: string;
	/** The notice of an absence. */
	notice: string;
	/** The header, its type and quiet type. */
	band: string;
	bandInk: string;
	bandMuted: string;
	/** The booking button in the header, and the edge of the second one. */
	action: string;
	onAction: string;
	bandEdge: string;
}

const light = {
	ground: paletteHex.paper,
	ink: paletteHex.ink,
	muted: paletteHex.inkMuted,
	rule: paletteHex.ruleSoft,
	link: paletteHex.stampStrong,
	notice: paletteHex.paperShade,
	band: paletteHex.paper,
	bandInk: paletteHex.ink,
	bandMuted: paletteHex.inkMuted,
	action: paletteHex.stamp,
	onAction: paletteHex.paper,
	bandEdge: paletteHex.fieldEdge,
} satisfies SiteColours;

const dark = {
	ground: paletteDarkHex.paper,
	ink: paletteDarkHex.ink,
	muted: "#c4c6cb",
	rule: paletteDarkHex.ruleSoft,
	link: paletteDarkHex.stampStrong,
	notice: paletteDarkHex.paperShade,
	band: paletteDarkHex.paper,
	bandInk: paletteDarkHex.ink,
	bandMuted: "#c4c6cb",
	action: paletteDarkHex.stamp,
	onAction: "#101114",
	bandEdge: "#82868e",
} satisfies SiteColours;

/**
 * The looks, each in light and in dark, made of the interface's own colours: no look has a colour
 * Apercura does not already use, and `themes.test.ts` checks every pair that carries a text.
 *
 * - `paper`: the plain surface, the accent on links and the booking button;
 * - `lagoon`: the same page under the deep teal band of the homes;
 * - `mist`: the quiet grey ground;
 * - `ink`: black and white, without any accent.
 */
export const SITE_THEMES: Record<PracticeSiteTheme, { light: SiteColours; dark: SiteColours }> = {
	paper: { light, dark },
	lagoon: {
		light: {
			...light,
			band: "#00463e",
			bandInk: paletteHex.paper,
			bandMuted: "#c1ede5",
			action: paletteHex.paper,
			onAction: "#00463e",
			bandEdge: "#c1ede5",
		},
		dark: { ...dark, band: "#00342e", bandMuted: "#c1ede5", bandEdge: paletteDarkHex.stamp },
	},
	mist: {
		light: {
			...light,
			ground: paletteHex.paperShade,
			band: paletteHex.paperShade,
			rule: "#d5d7da",
			notice: paletteHex.paper,
		},
		dark: {
			...dark,
			ground: paletteDarkHex.paperShade,
			band: paletteDarkHex.paperShade,
			notice: paletteDarkHex.paper,
		},
	},
	ink: {
		light: {
			...light,
			link: paletteHex.ink,
			band: paletteHex.ink,
			bandInk: paletteHex.paper,
			bandMuted: "#c4c6cb",
			action: paletteHex.paper,
			onAction: paletteHex.ink,
			bandEdge: "#c4c6cb",
		},
		dark: {
			...dark,
			link: paletteDarkHex.ink,
			band: "#101114",
			action: paletteDarkHex.ink,
			bandEdge: "#c4c6cb",
		},
	},
};
