/**
 * Cache-Control of the public HTML pages, set by the proxy (`src/proxy.ts`) so a CDN or a
 * caching reverse proxy may keep them, briefly:
 *
 * - `s-maxage=300`: a shared cache serves a page for five minutes without asking. The app's
 *   own cache (revalidated by tag after each import, each booking change, each owner edit)
 *   stays the source of truth: five minutes is how late a shared cache may lag behind it.
 * - `stale-while-revalidate=3600`: for an hour after that it may answer with the copy it has
 *   while it fetches the new one, which the app serves from its cache.
 * - `max-age=0`: browsers check again on every visit (the app answers 304 or a cached page).
 *
 * Without it Next.js derives the header from the pages' cache lifetimes (`s-maxage=2592000`
 * for a practitioner, a year for a static page or a 404): a shared cache would keep a page
 * for a month after a removal request. Next.js keeps a Cache-Control the response already
 * has, and still answers errors with `private, no-store`.
 *
 * The practitioners' presentation page (`/fr/pro`, `/fr-en/pro`…) is a public page like the
 * others: static, without a nonce, it gets the same header (Next.js would give it a year).
 *
 * The pages of on-duty pharmacies (`/cy/diimerevonta-farmakeia…`) say who is on duty at the
 * time of the request: a shared cache keeps them a minute, and never serves an older copy
 * (`DUTY_PAGE_CACHE_CONTROL`), so "on duty now" is never more than a minute late. Their guide
 * pages (a place no rota covers: who to ask, the place's pharmacies) say nothing of the time and
 * get the listings' header (the proxy tells them apart, `dutyRouteAnswer`). A town's frame
 * (`/cy/widget/commune/…`) says who is on duty too: in a market with a rota it gets the minute.
 *
 * The public page of the openings (`/fr/remplacement/cabinets-a-reprendre`) gets the minute too: a
 * practice that takes one back, or its name off one, does not find it there an hour later. So do a
 * territory's page and its frame, which print the area's openings (docs/territories.md).
 *
 * Never on what is personal or per request: the practitioner space (everything below `/pro`)
 * and the appointment page (`/rdv`, both have a per-request nonce),
 * search results, the report and removal forms, API routes (outside the proxy's pages), and
 * anything but GET and HEAD.
 *
 * Client navigations fetch the same pages' RSC payloads, which get the header too (the proxy
 * cannot tell them apart: Next.js hides their headers and `_rsc` parameter from it). They hold
 * the same public content, and a shared cache keeps them apart from the HTML: Next.js answers
 * them with `Vary: rsc, next-router-state-tree…`, and their URL carries `?_rsc=…` for caches
 * that ignore Vary.
 */
import { dutyMarketOf } from "@apercura/core/duty";
import { LOCALE_PREFIXES, marketOf } from "~/i18n/locales";
import { routing } from "~/i18n/routing";
import { OPENINGS_PAGE_PATH } from "./openings-page-path";
import { TERRITORY_PAGE_PATH } from "./territory-page-path";

export const PUBLIC_PAGE_CACHE_CONTROL =
	"public, max-age=0, s-maxage=300, stale-while-revalidate=3600";

/** The pages of on-duty pharmacies: a minute in a shared cache, no stale copy. */
export const DUTY_PAGE_CACHE_CONTROL = "public, max-age=0, s-maxage=60";

/**
 * A pattern matching the given page paths and everything below them. `[param]` segments
 * match any one segment.
 */
export function privatePagePattern(paths: readonly string[]): RegExp {
	const escaped = paths.map((path) =>
		path
			.split(/\[[^\]]+\]/)
			.map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
			.join("[^/]+"),
	);
	return new RegExp(`^(?:${escaped.join("|")})(?:/.*)?$`, "i");
}

/**
 * Pages never stored by a shared cache, in every locale: the practitioner space (below `/pro`,
 * not the presentation page itself), the appointment page, the alerts about new patients, search results, the per-practitioner forms and the
 * component gallery.
 */
export const PRIVATE_PAGES = privatePagePattern(
	routing.locales.flatMap((locale) =>
		(
			[
				// Any page below `/pro`, never `/pro` itself.
				["/pro", "/[page]"],
				["/rdv", ""],
				["/rdv/liste-attente", ""],
				["/alerte-nouveaux-patients", ""],
				["/rdv/teleconsultation", ""],
				["/recherche", ""],
				["/praticien/[slug]/signaler", ""],
				["/praticien/[slug]/retrait", ""],
				["/_ui", ""],
			] as const
		).map(([page, below]) => {
			const localized = routing.pathnames[page];
			const path = typeof localized === "string" ? localized : localized[locale];
			return `${LOCALE_PREFIXES[locale]}${path}${below}`;
		}),
	),
);

/** A page in every locale, and everything below it. */
const everyLocale = (
	page: "/pharmacie-de-garde" | typeof OPENINGS_PAGE_PATH | typeof TERRITORY_PAGE_PATH,
) =>
	privatePagePattern(
		routing.locales.map((locale) => `${LOCALE_PREFIXES[locale]}${routing.pathnames[page][locale]}`),
	);

/** The pages of on-duty pharmacies. */
export const DUTY_PAGES = everyLocale("/pharmacie-de-garde");

/** The public page of the openings. */
const OPENINGS_PAGES = everyLocale(OPENINGS_PAGE_PATH);

/** The territories' pages, and their frames: a page taken down is gone within the minute. */
const TERRITORY_PAGES = everyLocale(TERRITORY_PAGE_PATH);
const TERRITORY_FRAMES = privatePagePattern(
	routing.locales.map((locale) => `${LOCALE_PREFIXES[locale]}/widget/territoire`),
);

/** The towns' frames of the markets with a rota: they print who is on duty at the request's time. */
const DUTY_FRAMES = privatePagePattern(
	routing.locales
		.filter((locale) => dutyMarketOf(marketOf(locale)) !== null)
		.map((locale) => `${LOCALE_PREFIXES[locale]}/widget/commune`),
);

/** The Cache-Control a page answer gets, or null to leave the one Next.js sets. */
export function publicPageCacheControl(
	request: { method: string; pathname: string },
	privatePages: RegExp = PRIVATE_PAGES,
	/** A guide page of on-duty pharmacies (no rota read there): cached as the listings are. */
	dutyGuide = false,
): string | null {
	if (request.method !== "GET" && request.method !== "HEAD") return null;
	if (privatePages.test(request.pathname)) return null;
	if (DUTY_PAGES.test(request.pathname) && !dutyGuide) return DUTY_PAGE_CACHE_CONTROL;
	if (DUTY_FRAMES.test(request.pathname)) return DUTY_PAGE_CACHE_CONTROL;
	if (OPENINGS_PAGES.test(request.pathname)) return DUTY_PAGE_CACHE_CONTROL;
	if (TERRITORY_PAGES.test(request.pathname)) return DUTY_PAGE_CACHE_CONTROL;
	if (TERRITORY_FRAMES.test(request.pathname)) return DUTY_PAGE_CACHE_CONTROL;
	return PUBLIC_PAGE_CACHE_CONTROL;
}
