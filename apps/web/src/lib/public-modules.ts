/*
 * France's public pages that link to the tools of a module (`PublicTools`) are static, and a module
 * is switched on by the environment the built app runs in: a page rendered during the build, or
 * kept in the page cache, cannot read it. Each such page therefore has a copy per set of modules
 * switched on (`app/[locale]/with-modules/[modules]/…`), and the proxy, which runs for each
 * request, picks the copy (`pageWithModules`, ~/server/public-modules). The address never shows it,
 * and the page at its own place is the one of a site with none of them on.
 */

/** The modules with a public page of their own: an address that answers 404 while they are off. */
const PUBLIC_MODULES = ["contracts", "openings"] as const;
export type PublicModule = (typeof PUBLIC_MODULES)[number];

/** The folder of the copies, under the locale. Asked for as an address, it answers 404. */
export const MODULES_SEGMENT = "with-modules";

/** The copy's `[modules]` segment: `contracts`, `openings` or `contracts-openings`. */
export const modulesParam = (modules: readonly PublicModule[]) => modules.join("-");

/** The copy built with the app; the others are rendered on their first request, then kept. */
export const ALL_MODULES_PARAM = modulesParam(PUBLIC_MODULES);

/** The modules on, from the segment; none at the page's own place, which has no such segment. */
export function modulesOf(param: string | undefined): PublicModule[] {
	const named = param?.split("-") ?? [];
	return PUBLIC_MODULES.filter((module) => named.includes(module));
}

/** The params of a page that has these copies, at its own place or in one of them. */
export type ModulesParams = Promise<{ locale: string; modules?: string }>;
