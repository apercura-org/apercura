import { connection } from "next/server";
import { FRANCE_SEGMENT } from "~/i18n/locales";
import { editorialPaths } from "~/lib/editorial/catalog";
import { guidePaths } from "~/lib/guides/catalog";
import { CONTRACT_GENERATOR_PATH } from "~/lib/locum-contract-path";
import { OPEN_DATA_PAGE_PATH } from "~/lib/open-data-page-path";
import { OPENINGS_PAGE_PATH } from "~/lib/openings-page-path";
import { CONTACT_OPTOUT_PATH, PRO_API_PAGE_PATH } from "~/lib/pro-api-paths";
import { sitemapAlternates } from "~/lib/seo";
import { siteOrigin } from "~/lib/site-url";
import { MARKET_STATIC_PATHS, marketPagePath, urlSetXml, xmlResponse } from "~/lib/sitemap-xml";
import { TERRITORY_PAGE_PATH } from "~/lib/territory-page-path";
import { getDb, hasDatabaseUrl } from "~/server/db";
import { contractsEnabled } from "~/server/locum/config";
import { openDataEnabled } from "~/server/open-data/config";
import { openingsEnabled } from "~/server/openings/config";
import { proApiPageEnabled } from "~/server/pro-api/config";
import { publicModules } from "~/server/public-modules";
import {
	getSitemapEntries,
	SITEMAP_KINDS,
	SITEMAP_MARKETS,
	type SitemapKind,
	type SitemapMarket,
} from "~/server/queries/sitemap";
import { territoriesEnabled } from "~/server/territories/config";
import { publishedTerritorySlugs } from "~/server/territories/public";

const FILE = /^([a-z]+)-(\d{1,6})\.xml$/;

/** The territories' pages that are online, read for each request: one taken down leaves at once. */
async function territoryPaths(): Promise<string[]> {
	if (!territoriesEnabled() || !hasDatabaseUrl()) return [];
	const slugs = await publishedTerritorySlugs(getDb());
	return slugs.map((slug) => TERRITORY_PAGE_PATH.replace("[slug]", slug));
}

/**
 * One sitemap chunk of a market: `/sitemaps/{market}/{kind}-{chunk}.xml` (at most 20,000
 * URLs), its indexable pages only, at the market's public paths. France (`fr`) and Austria
 * (`at`) are open.
 */
export async function GET(
	_request: Request,
	{ params }: RouteContext<"/sitemaps/[market]/[file]">,
) {
	await connection();
	const { market, file } = await params;
	if (!(SITEMAP_MARKETS as readonly string[]).includes(market)) {
		return new Response("Not found", { status: 404 });
	}
	const segment = market as SitemapMarket;
	const match = FILE.exec(file);
	const kind = match?.[1];
	const chunk = Number(match?.[2]);
	const origin = siteOrigin();
	if (kind === "pages" && chunk === 0) {
		// The static pages (the home and the institutional pages with the hreflang set of their
		// head), then the guides with the date of their last change.
		const paths = [
			...MARKET_STATIC_PATHS[segment],
			...(segment === FRANCE_SEGMENT && contractsEnabled() ? [CONTRACT_GENERATOR_PATH] : []),
			...(segment === FRANCE_SEGMENT && openingsEnabled() ? [OPENINGS_PAGE_PATH] : []),
			...(segment === FRANCE_SEGMENT && proApiPageEnabled()
				? [PRO_API_PAGE_PATH, CONTACT_OPTOUT_PATH]
				: []),
			...(segment === FRANCE_SEGMENT ? await territoryPaths() : []),
			...(segment === FRANCE_SEGMENT && openDataEnabled() ? [OPEN_DATA_PAGE_PATH] : []),
		];
		const articles = new Map<string, string>();
		for (const entry of [
			...(segment === FRANCE_SEGMENT ? guidePaths(publicModules()) : []),
			...editorialPaths(segment),
		]) {
			const previous = articles.get(entry.path);
			if (!previous || entry.lastmod > previous) articles.set(entry.path, entry.lastmod);
		}
		return xmlResponse(
			urlSetXml([
				...paths.map((path) => ({
					loc: `${origin}${marketPagePath(segment, path)}`,
					alternates: sitemapAlternates(path),
				})),
				// Articles are included only in their own language and market.
				...[...articles].map(([path, lastmod]) => ({
					loc: `${origin}${marketPagePath(segment, path)}`,
					lastmod,
				})),
			]),
		);
	}
	if (!kind || !(SITEMAP_KINDS as readonly string[]).includes(kind) || !hasDatabaseUrl()) {
		return new Response("Not found", { status: 404 });
	}
	const entries = await getSitemapEntries(segment, kind as SitemapKind, chunk);
	if (entries.length === 0) return new Response("Not found", { status: 404 });
	return xmlResponse(
		urlSetXml(
			entries.map((entry) => ({
				loc: `${origin}${marketPagePath(segment, entry.path)}`,
				lastmod: entry.lastmod,
			})),
		),
	);
}
