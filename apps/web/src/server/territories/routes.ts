import "server-only";
import { LOCALE_PREFIXES, marketOf } from "~/i18n/locales";
import { type Locale, routing } from "~/i18n/routing";
import { TERRITORY_PAGE_PATH } from "~/lib/territory-page-path";
import { getDb } from "~/server/db";
import { TERRITORY_COUNTRY, territoriesEnabled } from "./config";
import { publishedTerritory } from "./public";

/*
 * The status of a territory's page, decided in the proxy: the page is rendered for each request,
 * and has started streaming with a 200 before it reaches its own `notFound()` (as the pages of
 * on-duty pharmacies, ../duty-route.ts).
 */

/** What comes before the slug, per locale: `/fr/remplacement/territoires/`. */
const ROOTS: readonly { locale: Locale; root: string }[] = routing.locales.map((locale) => ({
	locale,
	root: `${LOCALE_PREFIXES[locale]}${routing.pathnames[TERRITORY_PAGE_PATH][locale]}`.replace(
		"[slug]",
		"",
	),
}));

/** Whether a path is the one of a territory's page, online or not. */
const pageOf = (pathname: string) => ROOTS.find(({ root }) => pathname.startsWith(root));

/**
 * The locale to answer a 404 in, when the path is a territory's page that is not online: switched
 * off, another market's, unknown, not published yet or suspended. Null for every other path.
 */
export async function missingTerritoryPage(pathname: string): Promise<Locale | null> {
	const found = pageOf(pathname);
	if (!found) return null;
	if (!territoriesEnabled() || marketOf(found.locale) !== TERRITORY_COUNTRY) return found.locale;
	const territory = await publishedTerritory(getDb(), pathname.slice(found.root.length));
	return territory ? null : found.locale;
}
