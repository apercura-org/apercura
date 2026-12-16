/**
 * The logo's two inks, per theme. The logo files are fixed artwork (`docs/brand`, the favicon),
 * so they keep their own graphite rather than following the interface's text colour; the light
 * accent is the theme's accent seed. In a file of their own: the logo is in the browser's code of
 * every page (its error view), which has no use for the map's palettes.
 */
export const brandInks = {
	light: { ink: "#191d24", accent: "#0f6e63" },
	dark: { ink: "#eceff2", accent: "#68bdb0" },
} as const;
