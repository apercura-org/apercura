/**
 * The static cuts the Open Graph images are drawn with, relative to the web app's root (the
 * server's working directory, in development as in the standalone build):
 * - Allo for the latin and latin-ext subsets (vendored under src/fonts/allo/og, SIL OFL 1.1, built
 *   by src/fonts/allo/build.sh: the image renderer reads neither WOFF2 nor variable fonts);
 * - Noto Sans for Greek, which Allo does not draw (Cyprus's pages): the `greek` subset of
 *   `@fontsource/noto-sans` 5.3.0 (`files/noto-sans-greek-{500,600}-normal.woff`), vendored under
 *   src/fonts/noto-sans/og with its SIL OFL 1.1. The renderer would otherwise fetch a face from
 *   Google Fonts for every Greek glyph, at render time.
 * They are read with fs at request time, which the build's file tracing cannot see:
 * next.config.ts lists these exact files in `outputFileTracingIncludes`, so the standalone output
 * (and the Docker image) ships them. Imported by next.config.ts: no dependencies.
 */
export const OG_FONT_WEIGHTS = [500, 600] as const;
export const OG_FONT_SUBSETS = ["latin", "latin-ext", "greek"] as const;

/** The family name the images ask for: every subset is registered under it. */
export const OG_FONT_FAMILY = "Allo";

export type OgFontWeight = (typeof OG_FONT_WEIGHTS)[number];
export type OgFontSubset = (typeof OG_FONT_SUBSETS)[number];

export function ogFontFile(subset: OgFontSubset, weight: OgFontWeight): string {
	return subset === "greek"
		? `src/fonts/noto-sans/og/noto-sans-greek-${weight}.woff`
		: `src/fonts/allo/og/allo-${subset}-${weight}.woff`;
}

export const OG_FONT_FILES: readonly string[] = OG_FONT_SUBSETS.flatMap((subset) =>
	OG_FONT_WEIGHTS.map((weight) => ogFontFile(subset, weight)),
);
