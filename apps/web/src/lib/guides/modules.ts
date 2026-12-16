import type { PublicModule } from "~/lib/public-modules";

/**
 * The guides that explain a module, by slug: listed, in the sitemap and served only while it is
 * switched on. Apart from the catalog, so that the proxy does not load the articles.
 */
export const GUIDE_MODULES: Readonly<Record<string, PublicModule>> = {
	"remplacement-entre-professionnels": "locum",
};
