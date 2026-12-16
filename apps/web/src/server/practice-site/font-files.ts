/**
 * The font files a practice site serves and its export holds, with their licence (SIL OFL 1.1,
 * which lets them be given along with it), relative to the web app's root. They are read with fs
 * at request time, which the build's file tracing cannot see: next.config.ts lists them in
 * `outputFileTracingIncludes`. Imported by next.config.ts: no dependencies.
 */
export const SITE_FONTS = ["allo-latin.woff2", "allo-latin-ext.woff2", "OFL.txt"] as const;
export type SiteFont = (typeof SITE_FONTS)[number];

export const siteFontFile = (file: SiteFont): string => `src/fonts/allo/${file}`;

export const SITE_FONT_FILES: readonly string[] = SITE_FONTS.map(siteFontFile);
