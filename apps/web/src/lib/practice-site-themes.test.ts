import { PRACTICE_SITE_THEMES } from "@apercura/core/practice-site";
import { contrastRatio } from "@apercura/ui/tokens";
import { describe, expect, it } from "vitest";
import { SITE_THEMES, type SiteColours } from "./practice-site-themes";

/** Every colour a text takes, on every ground the stylesheet puts it on (WCAG 1.4.3). */
const TEXTS: [keyof SiteColours, keyof SiteColours][] = [
	["ink", "ground"],
	["muted", "ground"],
	["link", "ground"],
	["ink", "notice"],
	["bandInk", "band"],
	["bandMuted", "band"],
	["onAction", "action"],
	// The preview's line, and the skip link when it shows.
	["ground", "ink"],
];
/** What a control or the focus needs to be seen by (WCAG 1.4.11, 2.4.13). */
const SHAPES: [keyof SiteColours, keyof SiteColours][] = [
	["link", "ground"],
	["bandEdge", "band"],
	["action", "band"],
	["bandInk", "band"],
];

describe("the looks of the practice sites", () => {
	const modes = PRACTICE_SITE_THEMES.flatMap((theme) =>
		(["light", "dark"] as const).map((mode) => [`${theme}, ${mode}`, SITE_THEMES[theme][mode]]),
	) as [string, SiteColours][];

	it.each(modes)("keeps every text and control readable: %s", (_name, colours) => {
		const ratio = (pair: [keyof SiteColours, keyof SiteColours]) =>
			contrastRatio(colours[pair[0]], colours[pair[1]]);
		expect(TEXTS.filter((pair) => ratio(pair) < 4.5)).toEqual([]);
		expect(SHAPES.filter((pair) => ratio(pair) < 3)).toEqual([]);
	});
});
