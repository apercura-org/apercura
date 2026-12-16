import { LOCALE_PREFIXES, LOCALES, type Locale } from "~/i18n/locales";
import { routing } from "~/i18n/routing";
import { institutionPath } from "~/lib/institution-path";
import { localizedSlugPath } from "~/lib/localized-slugs";
import type { SitemapChunk, SitemapMarket } from "~/server/queries/sitemap-sql";

/** XML of sitemaps and sitemap indexes (sitemaps.org 0.9), without changefreq or priority. */

const escapeXml = (value: string) =>
	value
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;")
		.replace(/'/g, "&apos;");

const HEADER = '<?xml version="1.0" encoding="UTF-8"?>\n';
const NAMESPACE = "http://www.sitemaps.org/schemas/sitemap/0.9";

export function sitemapIndexXml(entries: { loc: string; lastmod?: string }[]): string {
	const items = entries
		.map(
			(entry) =>
				`<sitemap><loc>${escapeXml(entry.loc)}</loc>${
					entry.lastmod ? `<lastmod>${entry.lastmod}</lastmod>` : ""
				}</sitemap>`,
		)
		.join("\n");
	return `${HEADER}<sitemapindex xmlns="${NAMESPACE}">\n${items}\n</sitemapindex>\n`;
}

/**
 * The entries of the sitemap index: the international home's file, then each market's static
 * pages and its non-empty chunks. The files of static pages change only with the code: their
 * `lastmod` is the build's day (`staticLastmod`, SITE_BUILD_DATE), a chunk's the latest change
 * of its rows.
 */
export function sitemapIndexEntries(input: {
	origin: string;
	markets: readonly SitemapMarket[];
	chunks: readonly Pick<SitemapChunk, "market" | "kind" | "chunk" | "lastmod">[];
	staticLastmod: string | undefined;
}): { loc: string; lastmod?: string }[] {
	const { origin, staticLastmod } = input;
	const fixed = (loc: string) => (staticLastmod ? { loc, lastmod: staticLastmod } : { loc });
	return [
		fixed(`${origin}/sitemaps/international.xml`),
		...input.markets.flatMap((market) => [
			fixed(`${origin}/sitemaps/${market}/pages-0.xml`),
			...input.chunks
				.filter((chunk) => chunk.market === market)
				.map((chunk) => ({
					loc: `${origin}/sitemaps/${market}/${chunk.kind}-${chunk.chunk}.xml`,
					lastmod: chunk.lastmod,
				})),
		]),
	];
}

const XHTML_NAMESPACE = "http://www.w3.org/1999/xhtml";

export type UrlSetEntry = {
	loc: string;
	lastmod?: string;
	/** hreflang alternates (absolute URLs by language tag), as `xhtml:link` after the URL. */
	alternates?: Record<string, string>;
};

const alternateLinks = (alternates: Record<string, string> | undefined) =>
	Object.entries(alternates ?? {})
		.map(
			([hreflang, href]) =>
				`<xhtml:link rel="alternate" hreflang="${escapeXml(hreflang)}" href="${escapeXml(href)}"/>`,
		)
		.join("");

/**
 * A sitemap. An entry's hreflang alternates are printed as `xhtml:link` (Google's sitemap
 * extension), the namespace declared only when one entry has some.
 */
export function urlSetXml(entries: UrlSetEntry[]): string {
	const items = entries
		.map(
			(entry) =>
				`<url><loc>${escapeXml(entry.loc)}</loc>${
					entry.lastmod ? `<lastmod>${entry.lastmod}</lastmod>` : ""
				}${alternateLinks(entry.alternates)}</url>`,
		)
		.join("\n");
	const xhtml = entries.some((entry) => entry.alternates && Object.keys(entry.alternates).length)
		? ` xmlns:xhtml="${XHTML_NAMESPACE}"`
		: "";
	return `${HEADER}<urlset xmlns="${NAMESPACE}"${xhtml}>\n${items}\n</urlset>\n`;
}

/**
 * Sitemaps change with every import: browsers ask again on every visit and a shared cache
 * keeps one five minutes at most (`max-age=3600` let any cache serve the index from before an
 * import for an hour).
 */
export const SITEMAP_CACHE_CONTROL = "public, max-age=0, s-maxage=300";

export const xmlResponse = (body: string) =>
	new Response(body, {
		headers: {
			"content-type": "application/xml; charset=utf-8",
			"cache-control": SITEMAP_CACHE_CONTROL,
		},
	});

/** A French path of the directory (`/praticien/…`, `/` for the home) under France's segment. */
export const francePath = (path: string) =>
	path === "/" ? LOCALE_PREFIXES.fr : `${LOCALE_PREFIXES.fr}${path}`;

/**
 * First segments of the internal (French) paths and their form in each locale
 * (`praticien` → `arzt` in Austria), from the routing table: the read models
 * store internal paths, the sitemaps print public ones. Listing slugs, place slugs and dynamic
 * segments are data and stay as they are here (`marketPagePath` writes Switzerland's and
 * Belgium's in their language).
 */
const FIRST_SEGMENTS: ReadonlyMap<string, Record<Locale, string>> = (() => {
	const map = new Map<string, Record<Locale, string>>();
	for (const [pathname, entry] of Object.entries(routing.pathnames)) {
		const first = pathname.split("/")[1];
		if (!first || first.startsWith("[") || typeof entry === "string") continue;
		const forms = Object.fromEntries(
			Object.entries(entry as Record<Locale, string>).map(([locale, path]) => [
				locale,
				path.split("/")[1] ?? first,
			]),
		) as Record<Locale, string>;
		map.set(first, forms);
	}
	return map;
})();

/** The locale of a sitemap segment: the one whose pages live under it (`ch-fr` → `fr-CH`). */
function localeOfSegment(market: SitemapMarket): Locale {
	const locale = LOCALES.find((candidate) => LOCALE_PREFIXES[candidate] === `/${market}`);
	if (!locale) throw new RangeError(`No locale lives under /${market}`);
	return locale;
}

/**
 * An internal (French) path of a market's directory under the segment of one of its languages,
 * with that language's route segments: `marketPagePath("at", "/praticien/x")` is `/at/arzt/x`,
 * `marketPagePath("fr", "/annuaire")` is `/fr/annuaire`, `marketPagePath("ch-fr", "/annuaire")`
 * is `/ch-fr/annuaire`.
 */
export function marketPagePath(market: SitemapMarket, path: string): string {
	const locale = localeOfSegment(market);
	const prefix = LOCALE_PREFIXES[locale];
	if (path === "/") return prefix;
	const [, first = "", ...rest] = path.split("/");
	const translated = FIRST_SEGMENTS.get(first)?.[locale] ?? first;
	// A Croatian institution's page under its own segment (`/hr/ustanova/…`); a listing or a
	// directory hub of Switzerland's and Belgium's languages in its language's slugs.
	return localizedSlugPath(institutionPath(`${prefix}/${[translated, ...rest].join("/")}`));
}

/** Indexable pages that do not come from the read models, as French paths. */
export const STATIC_PATHS = [
	"/",
	"/pro",
	"/annuaire",
	"/sur-votre-site",
	"/a-propos",
	"/open-source",
	"/donnees",
	"/accessibilite",
	"/confidentialite",
	"/mentions-legales",
	"/conditions",
] as const;

/**
 * The static pages of each market's sitemap. Austria and the UK list no practitioner space
 * (their claims go through documents, the space's entry pages are France's); Austria has no
 * accessibility statement of its own (none is required of a private site there), the UK has
 * one (`/gb/accessibility`), and so do Czechia (`/cz/pristupnost`), Poland (`/pl/dostepnosc`), Spain (`/es/accesibilidad`),
 * Italy (`/it/accessibilita`), Germany (`/de/barrierefreiheit`), Switzerland, Estonia
 * (`/ee/ligipaasetavus`), Ireland (`/ie/accessibility`), Lithuania (`/lt/prieinamumas`), Slovenia
 * (`/si/dostopnost`), Latvia (`/lv/pieklustamiba`), Malta (`/mt/accessibility`), Croatia
 * (`/hr/pristupacnost`), the Netherlands (`/nl/toegankelijkheid`), Belgium (`/be/toegankelijkheid`,
 * `/be-fr/accessibilite`), Denmark (`/dk/tilgaengelighed`), Slovakia (`/sk/pristupnost`) and
 * Iceland (`/is/adgengi`), voluntary statements.
 */
export const MARKET_STATIC_PATHS: Record<SitemapMarket, readonly string[]> = {
	// The locum fee split calculator: France's rules, France's page only.
	fr: [...STATIC_PATHS, "/remplacement/calcul-retrocession"],
	at: STATIC_PATHS.filter((path) => path !== "/pro" && path !== "/accessibilite"),
	gb: STATIC_PATHS.filter((path) => path !== "/pro"),
	cz: STATIC_PATHS.filter((path) => path !== "/pro"),
	es: STATIC_PATHS.filter((path) => path !== "/pro"),
	it: STATIC_PATHS.filter((path) => path !== "/pro"),
	de: STATIC_PATHS.filter((path) => path !== "/pro"),
	ch: STATIC_PATHS.filter((path) => path !== "/pro"),
	"ch-fr": STATIC_PATHS.filter((path) => path !== "/pro"),
	"ch-it": STATIC_PATHS.filter((path) => path !== "/pro"),
	ee: STATIC_PATHS.filter((path) => path !== "/pro"),
	pl: STATIC_PATHS.filter((path) => path !== "/pro"),
	no: STATIC_PATHS.filter((path) => path !== "/pro"),
	ie: STATIC_PATHS.filter((path) => path !== "/pro"),
	fi: STATIC_PATHS.filter((path) => path !== "/pro"),
	lt: STATIC_PATHS.filter((path) => path !== "/pro"),
	si: STATIC_PATHS.filter((path) => path !== "/pro"),
	cy: STATIC_PATHS.filter((path) => path !== "/pro"),
	lv: STATIC_PATHS.filter((path) => path !== "/pro"),
	se: STATIC_PATHS.filter((path) => path !== "/pro"),
	mt: STATIC_PATHS.filter((path) => path !== "/pro"),
	hr: STATIC_PATHS.filter((path) => path !== "/pro"),
	nl: STATIC_PATHS.filter((path) => path !== "/pro"),
	be: STATIC_PATHS.filter((path) => path !== "/pro"),
	"be-fr": STATIC_PATHS.filter((path) => path !== "/pro"),
	dk: STATIC_PATHS.filter((path) => path !== "/pro"),
	sk: STATIC_PATHS.filter((path) => path !== "/pro"),
	is: STATIC_PATHS.filter((path) => path !== "/pro"),
};
