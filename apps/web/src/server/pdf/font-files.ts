/**
 * The static Allo cuts PDF documents embed, relative to the web app's root (the server's working
 * directory, in development as in the standalone build): SIL OFL 1.1, latin and latin-ext, built
 * by src/fonts/allo/build.sh. They are read with fs at request time, which the build's file
 * tracing cannot see: next.config.ts ships these exact files with every route that writes a PDF.
 * Imported by next.config.ts: no dependencies.
 */
export const PDF_FONT_FILES = {
	regular: "src/fonts/allo/pdf/allo-400.woff",
	strong: "src/fonts/allo/pdf/allo-600.woff",
} as const;

export type PdfFontWeight = keyof typeof PDF_FONT_FILES;
