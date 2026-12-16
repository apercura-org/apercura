import { parseSearchQuery } from "@apercura/core";
import { practiceSiteHost } from "@apercura/core/practice-site";
import { NextRequest, NextResponse } from "next/server";
import createMiddleware from "next-intl/middleware";
import { clientEnv } from "./env";
import { LOCALE_PREFIXES, LOCALE_SEGMENTS, marketOf, marketOfSegment } from "./i18n/locales";
import { getPathname } from "./i18n/navigation";
import { type Locale, routing } from "./i18n/routing";
import { canonicalPath } from "./lib/canonical-path";
import { croatianPageMove, institutionRoute } from "./lib/institution-path";
import { slugMove, storedSlugPath } from "./lib/localized-slugs";
import { CONTRACT_GENERATOR_PATH } from "./lib/locum-contract-path";
import { isPagePath, marketPath, parseHosts } from "./lib/market-path";
import { OPEN_DATA_PAGE_PATH } from "./lib/open-data-page-path";
import { OPENINGS_PAGE_PATH } from "./lib/openings-page-path";
import { hasOwnStaticForm, ownPathnames } from "./lib/own-pathname";
import { CONTACT_OPTOUT_PATH, PRO_API_PAGE_PATH } from "./lib/pro-api-paths";
import { DUTY_PAGES, publicPageCacheControl } from "./lib/public-cache";
import { MODULES_SEGMENT } from "./lib/public-modules";
import { requestHost } from "./lib/request-host";
import {
	API_CONTENT_SECURITY_POLICY,
	callPathPattern,
	contentSecurityPolicy,
	newNonce,
	noncePathPattern,
	originOf,
	WIDGET_CONTENT_SECURITY_POLICY,
	widgetPathPattern,
} from "./lib/security-headers";
import { billingOffered } from "./server/billing/config";
import {
	BOOKING_COUNTRIES,
	homeRoundsEnabled,
	patientMessagesOffered,
	waitlistEnabled,
} from "./server/booking/config";
import { claimLettersEnabled } from "./server/claims/letters/config";
import { type DutyRouteAnswer, dutyRouteAnswer } from "./server/duty-route";
import { contractsEnabled, locumEnabled } from "./server/locum/config";
import { messagingEnabled } from "./server/messaging/config";
import { newPatientAlertsOffered } from "./server/new-patient-alerts/config";
import { hiddenNotificationsPage } from "./server/notifications/config";
import { openDataEnabled } from "./server/open-data/config";
import { openingsEnabled } from "./server/openings/config";
import {
	hiddenPracticeSitePage,
	practiceSiteDomain,
	practiceSitesEnabled,
} from "./server/practice-site/config";
import { PRACTICE_SITE_ROBOTS, practiceSiteHostAnswer } from "./server/practice-site/paths";
import { proApiAdminEnabled, proApiPageEnabled } from "./server/pro-api/config";
import { isSwitchedOffGuide, pageWithModules } from "./server/public-modules";
import { SEARCH_CHECKED_HEADER, searchRedirect } from "./server/search-redirect";
import { timed, withServerTiming } from "./server/server-timing";
import { structuresOffered } from "./server/structures/config";
import { callOrigins, teleconsultationEnabled } from "./server/teleconsultation/config";
import { territoriesOffered } from "./server/territories/config";
import { missingTerritoryPage } from "./server/territories/routes";
import { voiceAssistantEnabled } from "./server/voice/enabled";

const intl = createMiddleware(routing);

/** The middleware that reads a path with one locale's route table only (~/lib/own-pathname). */
const ownIntl = new Map<Locale, ReturnType<typeof createMiddleware>>();

/** The locale a page path is under (`/ch-fr/…`), if any. */
function localeOf(pathname: string): Locale | undefined {
	const segment = pathname.split("/")[1] ?? "";
	return (Object.keys(LOCALE_PREFIXES) as Locale[]).find(
		(candidate) => LOCALE_PREFIXES[candidate] === `/${segment.toLowerCase()}`,
	);
}

/**
 * next-intl's middleware for a page path: its locale's own table when the path is that locale's
 * own form of a page (France's `/fr/etablissement/…` is never read as the Swiss French form of a
 * facility's page and redirected), else the shared one.
 */
function intlFor(pathname: string) {
	const rest = pathname.split("/").slice(2);
	const locale = localeOf(pathname);
	if (!locale || !hasOwnStaticForm(routing.pathnames, locale, `/${rest.join("/")}`)) return intl;
	let middleware = ownIntl.get(locale);
	if (!middleware) {
		middleware = createMiddleware({
			...routing,
			pathnames: ownPathnames(routing.pathnames, locale),
		});
		ownIntl.set(locale, middleware);
	}
	return middleware;
}

const NONCE_PATHS = noncePathPattern(LOCALE_SEGMENTS);
const WIDGET_PATHS = widgetPathPattern(LOCALE_SEGMENTS);
const CALL_PATHS = callPathPattern(LOCALE_SEGMENTS);

function cspOptions() {
	const production = process.env.NODE_ENV === "production";
	return {
		development: process.env.NODE_ENV === "development",
		mapOrigins: [originOf(clientEnv.NEXT_PUBLIC_MAP_STYLE_URL)].filter((o) => o !== null),
		imageOrigins: [originOf(process.env.S3_PUBLIC_URL)].filter((o) => o !== null),
		upgradeInsecureRequests: production && Boolean(process.env.APP_URL?.startsWith("https://")),
	};
}

let staticPolicy: string | undefined;
let previewPolicy: string | undefined;

/** The page that previews a town's frame, in every locale. */
const PREVIEW_PATHS: ReadonlySet<string> = new Set(
	routing.locales.map((locale) => getPathname({ href: "/sur-votre-site", locale })),
);

/** The policy of the pages served from a cache, whose scripts carry no nonce. */
function cachedPagePolicy(): { csp: string } {
	staticPolicy ??= contentSecurityPolicy(cspOptions());
	return { csp: staticPolicy };
}

/**
 * The page's Content-Security-Policy (see ~/lib/security-headers): with a fresh nonce for the
 * practitioner space and the appointment page, rendered per request (the pages of a video
 * consultation also reach the media server); the frames' own, which lets other sites frame them;
 * the static policy for cached public pages and redirects, which lets the one page that previews a
 * frame show it.
 */
function pagePolicy(request: NextRequest): { csp: string; nonce?: string } {
	if (WIDGET_PATHS.test(request.nextUrl.pathname)) {
		return { csp: WIDGET_CONTENT_SECURITY_POLICY };
	}
	if (PREVIEW_PATHS.has(request.nextUrl.pathname)) {
		previewPolicy ??= contentSecurityPolicy({ ...cspOptions(), ownFrames: true });
		return { csp: previewPolicy };
	}
	const perRequest =
		(request.method === "GET" || request.method === "HEAD") &&
		NONCE_PATHS.test(request.nextUrl.pathname);
	if (!perRequest) return cachedPagePolicy();
	const nonce = newNonce();
	// The appointment page frames nothing.
	const ownFrames = request.nextUrl.pathname.includes("/pro/");
	const call = CALL_PATHS.test(request.nextUrl.pathname) ? { callOrigins: callOrigins() } : {};
	return { csp: contentSecurityPolicy({ ...cspOptions(), ...call, nonce, ownFrames }), nonce };
}

/**
 * The request Next.js renders: with the policy in its headers, Next.js reads
 * the nonce from it and puts it on its own scripts. Client-sent copies of
 * these headers are always replaced.
 *
 * A search this proxy has already looked up and found no page for (`searchChecked`) tells the
 * page so (`SEARCH_CHECKED_HEADER`), which then does not run the same lookups again (#255). A
 * client-sent copy of that header is always removed: only the proxy sets it.
 */
function withPolicy(
	request: NextRequest,
	policy: { csp: string; nonce?: string },
	searchChecked = false,
) {
	const sent = request.headers.has(SEARCH_CHECKED_HEADER);
	if (!policy.nonce && !searchChecked && !sent) return request;
	const headers = new Headers(request.headers);
	headers.delete(SEARCH_CHECKED_HEADER);
	if (searchChecked) headers.set(SEARCH_CHECKED_HEADER, "1");
	if (policy.nonce) {
		headers.set("content-security-policy", policy.csp);
		headers.set("x-nonce", policy.nonce);
	}
	return new NextRequest(request.url, { headers, method: request.method });
}

/** The request as the router reads it at another path (a rewrite: the address stays). */
function routedTo(request: NextRequest, pathname: string) {
	const url = request.nextUrl.clone();
	url.pathname = pathname;
	return new NextRequest(url, { headers: request.headers, method: request.method });
}

function secured<T extends Response>(response: T, policy: { csp: string }): T {
	response.headers.set("Content-Security-Policy", policy.csp);
	response.headers.set("Cross-Origin-Resource-Policy", "same-origin");
	return response;
}

const LOOPBACK = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;

/**
 * The public origin from APP_URL, when the canonical host redirect applies:
 * production only, and not disabled with CANONICAL_HOST_REDIRECT=false.
 */
function canonicalOrigin(): URL | null {
	if (process.env.NODE_ENV !== "production") return null;
	if (process.env.CANONICAL_HOST_REDIRECT === "false") return null;
	try {
		return process.env.APP_URL ? new URL(process.env.APP_URL) : null;
	} catch {
		return null;
	}
}

/**
 * Former hosts of the French site (`LEGACY_HOSTS`, e.g. `apercura.fr,www.apercura.fr`): all of
 * their URLs redirect, robots.txt, sitemaps and Open Graph images included, and their home `/`
 * is France's (`/fr`). Any other host only has its pages redirected, its home to the
 * international one.
 */
function isLegacyHost(host: string): boolean {
	return parseHosts(process.env.LEGACY_HOSTS).includes(host.toLowerCase());
}

/** 301 for GET and HEAD (understood by every client), 308 otherwise (keeps method and body). */
const permanent = (request: NextRequest) =>
	request.method === "GET" || request.method === "HEAD" ? 301 : 308;

/**
 * The public form of a page path, in one hop: lowercase (`canonicalPath`), then its listing and
 * place slugs in its language's (`slugMove`: `/ch-fr/apotheke/geneve` →
 * `/ch-fr/pharmacies/geneve`, ~/lib/localized-slugs).
 */
function publicPath(pathname: string): string {
	const lower = canonicalPath(pathname) ?? pathname;
	return slugMove(lower) ?? lower;
}

/**
 * The redirect from any host other than APP_URL's to the same page there, moved to the
 * current scheme on the way (`apercura.fr/praticien/x` → `apercura.org/fr/praticien/x`).
 */
function offHostRedirect(request: NextRequest, canonical: URL, host: string): NextResponse | null {
	const pathname = request.nextUrl.pathname;
	const page = isPagePath(pathname);
	const legacy = isLegacyHost(host);
	// API calls and files of an unknown host (the container name the import calls, a provider's
	// default domain) are served where they are, as before.
	if (!page && !legacy) return null;
	// `www.` of the canonical host is the same site: its home stays the international one.
	const legacyRoot = legacy && host.toLowerCase() !== `www.${canonical.host}`;
	const moved = marketPath(pathname, { legacyRoot })?.path ?? pathname;
	const path = page ? publicPath(moved) : moved;
	return NextResponse.redirect(
		new URL(path + request.nextUrl.search, canonical),
		permanent(request),
	);
}

/**
 * The redirect of a path of the former scheme on the canonical host itself (`/annuaire` →
 * `/fr/annuaire`, `/en/about` → `/fr-en/about`). Former locale prefixes answer a temporary
 * 307: no former locale prefix is a market still to open any more (`/es` is Spain's since #148,
 * `/it` Italy's since #150 and `/de` Germany's since #152: they move only on the former hosts). `/ch-de/…` moves to Switzerland's
 * German pages at `/ch/…` for good.
 */
function marketRedirect(request: NextRequest): NextResponse | null {
	const moved = marketPath(request.nextUrl.pathname, { legacyRoot: false });
	if (!moved) return null;
	const target = request.nextUrl.clone();
	target.pathname = publicPath(moved.path);
	return NextResponse.redirect(target, moved.move === "locale" ? 307 : permanent(request));
}

/** Search pages by locale (`/fr/recherche`, `/fr-en/search`, `/fr-de/suche`…). */
const SEARCH_PATHS: Record<string, Locale> = Object.fromEntries(
	routing.locales.map((locale) => [getPathname({ href: "/recherche", locale }), locale]),
);

/**
 * A search query that names a page (an RPPS number, a specialty in a place, a place of another
 * market) answers a real 307, decided here before the page starts streaming. Otherwise the page
 * is told the query names none (`checked`), unless the lookup failed: the page then tries again.
 * The lookups' durations go in the answer's `Server-Timing` header (#255): their names and
 * durations only, never the text searched.
 */
async function searchShortcut(request: NextRequest): Promise<{
	redirect: NextResponse | null;
	checked: boolean;
	serverTiming: string | null;
}> {
	const locale = SEARCH_PATHS[request.nextUrl.pathname];
	const params = request.nextUrl.searchParams;
	const chosen = marketOfSegment(params.get("pays"));
	const switching = chosen !== null && chosen !== (locale ? marketOf(locale) : null);
	if (!locale || (!params.get("quoi") && !params.get("ou") && !switching)) {
		return { redirect: null, checked: false, serverTiming: null };
	}
	const page = Number(params.get("page") ?? "1");
	const { value: found, serverTiming } = await withServerTiming(() =>
		timed("redirect", async () => {
			try {
				const target = await searchRedirect(
					// "Où ?" is a postcode only in the format of the market searched.
					parseSearchQuery(
						{
							quoi: params.get("quoi"),
							ou: params.get("ou"),
							lieu: params.get("lieu"),
							pres: params.get("pres"),
							nouveaux: params.get("nouveaux"),
						},
						chosen ?? marketOf(locale),
					),
					Number.isInteger(page) && page > 0 ? page : 1,
					locale,
					chosen,
				);
				return { target, failed: false };
			} catch {
				// The page applies the same rules; never fail a search in the proxy.
				return { target: null, failed: true };
			}
		}),
	);
	return {
		redirect: found.target
			? NextResponse.redirect(new URL(getPathname(found.target), request.url), 307)
			: null,
		checked: !found.failed && !found.target,
		serverTiming,
	};
}

/** The proxy's answer to a page of on-duty pharmacies; null when the lookup fails (the page decides). */
async function dutyAnswer(pathname: string): Promise<DutyRouteAnswer | null> {
	if (!DUTY_PAGES.test(pathname)) return null;
	try {
		return await dutyRouteAnswer(pathname);
	} catch {
		return null;
	}
}

/** The locale of a territory's page that is not online, for its 404; null when the lookup fails. */
async function territoryNotFound(pathname: string): Promise<Locale | null> {
	try {
		return await missingTerritoryPage(pathname);
	} catch {
		return null;
	}
}

/**
 * The public pages' Cache-Control on a page about to render (not on redirects). `dutyGuide`: a
 * guide page of on-duty pharmacies, cached as the listings are (`dutyRouteAnswer`).
 */
function cacheable<T extends Response>(request: NextRequest, response: T, dutyGuide = false): T {
	if (response.status >= 300) return response;
	const value = publicPageCacheControl(
		{ method: request.method, pathname: request.nextUrl.pathname },
		undefined,
		dutyGuide,
	);
	if (value) response.headers.set("Cache-Control", value);
	return response;
}

/**
 * The page a 404 decided here is served from: the specialty page under a slug that is none, which
 * answers 404 whether or not it is in the cache. A page whose shell streams first (the on-duty
 * pharmacies') would answer 200 the first time after a deployment.
 */
const notFoundPath = (locale: Locale) => `/${locale}/-`;

/**
 * The pages of replacements between practitioners, and the review of students' licences: the same
 * path in every locale.
 */
const LOCUM_PAGES = /^\/[^/]+\/pro\/(?:remplacements|admin\/licences)(?:\/|$)/;
const LOCUM_CONTRACT_PAGE = /^\/[^/]+\/pro\/remplacements\/engagements\/[^/]+\/contrat$/;
const CONTRACT_GENERATOR_PAGES = new Set(
	routing.locales.map((locale) => getPathname({ locale, href: CONTRACT_GENERATOR_PATH })),
);

/** The pages of the openings (collaborations, successions): the same path in every locale. */
const OPENING_PAGES = /^\/[^/]+\/pro\/collaborations(?:\/|$)/;
const PUBLIC_OPENINGS_PAGES = new Set(
	routing.locales.map((locale) => getPathname({ locale, href: OPENINGS_PAGE_PATH })),
);

/** The public pages of the API for professionals' software, and its administrators' screens. */
const PRO_API_PAGES = new Set(
	routing.locales.flatMap((locale) =>
		([PRO_API_PAGE_PATH, CONTACT_OPTOUT_PATH] as const).map((href) =>
			getPathname({ locale, href }),
		),
	),
);
const PRO_API_ADMIN_PAGES = /^\/[^/]+\/pro\/admin\/(?:demandes-api|opposition-demarchage)(?:\/|$)/;

/** The page of the open data files. */
const OPEN_DATA_PAGES = new Set(
	routing.locales.map((locale) => getPathname({ locale, href: OPEN_DATA_PAGE_PATH })),
);

/** The phone assistant's page: the same path in every locale. */
const ASSISTANT_PAGE = /^\/[^/]+\/pro\/assistant(?:\/|$)/;

/** The copies of the pages that link to the modules' tools: a route (`pageWithModules`), no address. */
const MODULES_COPIES = new RegExp(`^/[^/]+/${MODULES_SEGMENT}(?:/|$)`);

/** The round of home visits: the same path in every locale. */
const HOME_ROUND_PAGE = /^\/[^/]+\/pro\/agenda\/tournee(?:\/|$)/;

/** The messages between professionals: the same path in every locale. */
const MESSAGING_PAGES = /^\/[^/]+\/pro\/messagerie(?:\/|$)/;

/** The practice's messages with its patients: the same path in every locale. */
const PATIENT_MESSAGE_PAGES = /^\/[^/]+\/pro\/messages-patients(?:\/|$)/;

/** The pages of the establishments their structure manages: the same path in every locale. */
const STRUCTURE_PAGES = /^\/[^/]+\/pro\/structures(?:\/|$)/;

/** The page of the paid services: the same path in every locale. */
const BILLING_PAGE = /^\/[^/]+\/pro\/facturation(?:\/|$)/;

/** The alerts about new patients: the same path in every locale. */
const NEW_PATIENT_ALERT_PAGES = /^\/[^/]+\/alerte-nouveaux-patients(?:\/|$)/;

/** Where a territory writes its page and an administrator sets it up: the same path in every locale. */
const TERRITORY_PRO_PAGES = /^\/[^/]+\/pro\/(?:territoire|admin\/territoires)(?:\/|$)/;

/** The page a claim letter names, and the administrators' letters: the same path in every locale. */
const CLAIM_LETTER_PAGES = /^\/[^/]+\/pro\/(?:courrier|admin\/courriers)\/?$/;

/**
 * A page of a module that is switched off (or not offered in the locale's market), or the guide
 * that explains one (`isSwitchedOffGuide`): its address is that of a page that does not exist, a
 * real 404 decided here, before the practitioner space starts streaming its own frame. So are,
 * always, the routes `pageWithModules` serves.
 */
function switchedOffPage(request: NextRequest): NextResponse | null {
	const { pathname } = request.nextUrl;
	const locale = localeOf(pathname);
	if (!locale) return null;
	const contract = LOCUM_CONTRACT_PAGE.test(pathname) || CONTRACT_GENERATOR_PAGES.has(pathname);
	const off =
		MODULES_COPIES.test(pathname) ||
		(NEW_PATIENT_ALERT_PAGES.test(pathname) && !newPatientAlertsOffered(locale)) ||
		(contract ? !contractsEnabled() : LOCUM_PAGES.test(pathname) && !locumEnabled()) ||
		((OPENING_PAGES.test(pathname) || PUBLIC_OPENINGS_PAGES.has(pathname)) && !openingsEnabled()) ||
		(MESSAGING_PAGES.test(pathname) && !messagingEnabled()) ||
		(HOME_ROUND_PAGE.test(pathname) && !homeRoundsEnabled()) ||
		(ASSISTANT_PAGE.test(pathname) && !voiceAssistantEnabled()) ||
		(OPEN_DATA_PAGES.has(pathname) && !openDataEnabled()) ||
		(PATIENT_MESSAGE_PAGES.test(pathname) && !patientMessagesOffered(locale)) ||
		(STRUCTURE_PAGES.test(pathname) && !structuresOffered(locale)) ||
		(CLAIM_LETTER_PAGES.test(pathname) && !claimLettersEnabled()) ||
		(TERRITORY_PRO_PAGES.test(pathname) && !territoriesOffered(locale)) ||
		(PRO_API_PAGES.has(pathname) && !proApiPageEnabled()) ||
		(PRO_API_ADMIN_PAGES.test(pathname) && !proApiAdminEnabled()) ||
		(BILLING_PAGE.test(pathname) && !billingOffered(locale)) ||
		isSwitchedOffGuide(pathname);
	if (!off) return null;
	const target = request.nextUrl.clone();
	target.pathname = notFoundPath(locale);
	return secured(NextResponse.rewrite(target), cachedPagePolicy());
}

/**
 * The answer to a request sent to a host of the practice sites' domain (PRACTICE_SITE_DOMAIN), or
 * null for any other host. Only a site's own files answer there: the app's pages, its API and its
 * assets do not, whoever asks.
 */
function practiceSiteAnswer(request: NextRequest, host: string | null): NextResponse | null {
	const site = practiceSiteHost(host, practiceSiteDomain());
	if (!site) return null;
	const { method, nextUrl } = request;
	const answer = practiceSiteHostAnswer(
		site,
		{ method, pathname: nextUrl.pathname },
		practiceSitesEnabled(),
	);
	if (answer.kind === "serve") return NextResponse.rewrite(new URL(answer.path, request.url));
	const plain = (body: string, status: number, headers: Record<string, string> = {}) =>
		new NextResponse(body, {
			status,
			headers: {
				"Content-Type": "text/plain; charset=utf-8",
				"Content-Security-Policy": API_CONTENT_SECURITY_POLICY,
				...headers,
			},
		});
	if (answer.kind === "robots") return plain(PRACTICE_SITE_ROBOTS, 200);
	if (answer.kind === "method_not_allowed") {
		return plain("Method not allowed\n", 405, { Allow: "GET, HEAD" });
	}
	return plain("Not found\n", 404, { "X-Robots-Tag": "noindex" });
}

/**
 * The paths the proxy answers for on any host, as `config.matcher` writes them. On a host of three
 * labels or more it also sees the others (API, assets), in case the host is a practice site's:
 * those it lets through untouched.
 */
const PROXIED =
	/^\/(?!api|trpc|mcp(?:\/|$)|_next|_vercel|icon\/|apple-icon|.*\.)|^\/(?:(?:robots\.txt|sitemap\.xml|manifest\.webmanifest|icon\.svg|apple-icon)$|(?:sitemaps|og|\.well-known|icon|brand)(?:\/|$))/;

/** The page that takes someone off a waiting list: the same path in every locale. */
const WAITLIST_PAGE = /^\/[^/]+\/rdv\/liste-attente\/?$/;

/** Waiting list switched off (FEATURE_WAITLIST), or a market without online booking: a real 404. */
function waitlistNotFound(request: NextRequest): NextResponse | null {
	const { pathname } = request.nextUrl;
	const locale = WAITLIST_PAGE.test(pathname) ? localeOf(pathname) : undefined;
	if (!locale || (waitlistEnabled() && BOOKING_COUNTRIES.includes(marketOf(locale)))) return null;
	const target = request.nextUrl.clone();
	target.pathname = notFoundPath(locale);
	return secured(NextResponse.rewrite(target), cachedPagePolicy());
}

/** Video consultations switched off, or a market without online booking: a real 404. */
function callNotFound(request: NextRequest): NextResponse | null {
	const { pathname } = request.nextUrl;
	const locale = CALL_PATHS.test(pathname) ? localeOf(pathname) : undefined;
	if (!locale || (teleconsultationEnabled() && BOOKING_COUNTRIES.includes(marketOf(locale)))) {
		return null;
	}
	const target = request.nextUrl.clone();
	target.pathname = notFoundPath(locale);
	return secured(NextResponse.rewrite(target), cachedPagePolicy());
}

const LOCALE_PREFIX = new RegExp(`^/(?:${LOCALE_SEGMENTS.join("|")})(?:/|$)`, "i");

/**
 * 0. A host of the practice sites' domain serves its site and nothing else
 *    (`practiceSiteAnswer`).
 * 1. Canonical host: any other host (apercura.fr, www., the hosting provider's default
 *    domain) answers a permanent redirect (301 for GET and HEAD, 308 otherwise) to the same
 *    page on APP_URL, moved to the current scheme (~/lib/market-path). The former hosts listed
 *    in LEGACY_HOSTS redirect their robots.txt, sitemaps and images too. Loopback hosts are
 *    left alone so health checks and local runs of a production build keep working.
 * 2. Files and metadata routes on the canonical host are served as they are (old sitemap
 *    names redirect to France's).
 * 3. The root `/` is the international home (`app/(international)`), outside the locales.
 * 4. Former scheme: unprefixed French paths and the old locale prefixes redirect under
 *    `/fr`, `/fr-en`… (`marketRedirect`).
 * 5. Canonical path: 308 to the lowercase form (`canonicalPath`) written in its language's
 *    listing and place slugs (`slugMove`: `/ch-fr/apotheke/…` → `/ch-fr/pharmacies/…`), in one
 *    hop; a Croatian page under the other segment to its own (`croatianPageMove`).
 * 6. Search shortcuts: 307 to the page a query names.
 * 6b. Pages of on-duty pharmacies: their 404 (`notFoundPath`) and 308 decided here, as
 *    they render for each request (`dutyRouteAnswer`). So is the 404 of the notifications' pages
 *    and of the practice site's editor where there are none (`hiddenNotificationsPage`,
 *    `hiddenPracticeSitePage`), and of a territory's page that is not online
 *    (`missingTerritoryPage`).
 * 6c. The pages of a module that is switched off: a 404 (`switchedOffPage`,
 *    `callNotFound`).
 * 6d. France's static pages that speak of a module (its tools, the privacy notice, the terms, the
 *    guides): served from their copy for the modules switched on (`pageWithModules`).
 * 7. Locale routing (next-intl): every locale under its prefix (`/fr`, `/fr-en`, `/fr-de`…).
 *    Its redirects of a localized path in the wrong form (`/fr-en/annuaire` →
 *    `/fr-en/directory`) are permanent.
 *
 * Every page answer carries the page's Content-Security-Policy (`pagePolicy`), and the public
 * pages about to render their CDN-friendly Cache-Control (`cacheable`, ~/lib/public-cache).
 */
export default async function proxy(request: NextRequest) {
	const canonical = canonicalOrigin();
	const host = requestHost(request.headers);
	const site = practiceSiteAnswer(request, host);
	if (site) return site;
	if (!PROXIED.test(request.nextUrl.pathname)) return NextResponse.next();
	if (canonical && host && host !== canonical.host && !LOOPBACK.test(host)) {
		const redirect = offHostRedirect(request, canonical, host);
		// Files keep the headers they always had; pages get their policy, as every page answer.
		if (redirect && !isPagePath(request.nextUrl.pathname)) return redirect;
		if (redirect) return secured(redirect, pagePolicy(request));
	}
	if (!isPagePath(request.nextUrl.pathname)) {
		return marketRedirect(request) ?? NextResponse.next();
	}
	const policy = pagePolicy(request);
	if (request.nextUrl.pathname === "/") {
		return cacheable(request, secured(NextResponse.next(), policy));
	}
	const moved = marketRedirect(request);
	if (moved) return secured(moved, policy);
	const pathname = request.nextUrl.pathname;
	const lowered = publicPath(pathname);
	const path = lowered !== pathname ? lowered : croatianPageMove(pathname);
	if (path) {
		const target = request.nextUrl.clone();
		target.pathname = path;
		return secured(NextResponse.redirect(target, 308), policy);
	}
	const switchedOff = switchedOffPage(request);
	if (switchedOff) return switchedOff;
	const waitlistOff = waitlistNotFound(request);
	if (waitlistOff) return waitlistOff;
	const callOff = callNotFound(request);
	if (callOff) return callOff;
	const shortcut = await searchShortcut(request);
	const timing = <T extends Response>(answer: T): T => {
		if (shortcut.serverTiming) answer.headers.set("Server-Timing", shortcut.serverTiming);
		return answer;
	};
	if (shortcut.redirect) return timing(secured(shortcut.redirect, policy));
	// A page of on-duty pharmacies, rendered for each request, has its 404 and 308 decided here,
	// before it starts streaming (`dutyRouteAnswer`); the page applies the same rules.
	const duty = await dutyAnswer(pathname);
	if (duty?.kind === "moved") {
		return secured(NextResponse.redirect(new URL(duty.path, request.url), 308), policy);
	}
	if (duty?.kind === "not_found") {
		// At the address asked.
		const target = request.nextUrl.clone();
		target.pathname = notFoundPath(duty.locale);
		return cacheable(request, secured(NextResponse.rewrite(target), policy));
	}
	const noTerritory = await territoryNotFound(pathname);
	if (noTerritory) {
		const target = request.nextUrl.clone();
		target.pathname = notFoundPath(noTerritory);
		return cacheable(request, secured(NextResponse.rewrite(target), policy));
	}
	const hidden = hiddenNotificationsPage(pathname) ?? hiddenPracticeSitePage(pathname);
	if (hidden) {
		// The same 404, under the static pages' policy: it carries no nonce.
		const target = request.nextUrl.clone();
		target.pathname = notFoundPath(hidden);
		return secured(NextResponse.rewrite(target), { csp: contentSecurityPolicy(cspOptions()) });
	}
	const copy = pageWithModules(pathname);
	if (copy) {
		const target = request.nextUrl.clone();
		target.pathname = copy;
		return cacheable(request, secured(NextResponse.rewrite(target), policy));
	}
	// A Croatian institution's page (`/hr/ustanova/…`) is served by the practitioner route, a
	// listing or directory page in its language's slugs at its stored ones (`/ch-fr/pharmacies/…`
	// by `/ch-fr/apotheke/…`).
	const served = institutionRoute(pathname) ?? storedSlugPath(pathname);
	const routed = served ? routedTo(request, served) : request;
	const response = intlFor(routed.nextUrl.pathname)(withPolicy(routed, policy, shortcut.checked));
	if (response.status === 307 && LOCALE_PREFIX.test(request.nextUrl.pathname)) {
		return secured(new NextResponse(null, { status: 308, headers: response.headers }), policy);
	}
	return timing(cacheable(routed, secured(response, policy), duty?.kind === "guide"));
}

export const config = {
	matcher: [
		// Pages: everything but API routes (the MCP server's `/mcp` among them), Next.js internals
		// and files with an extension. The site icons (`/icon/{size}`, `/apple-icon`) are metadata
		// routes, outside the locales.
		"/((?!api|trpc|mcp(?:/|$)|_next|_vercel|icon/|apple-icon|.*\\..*).*)",
		// What a former host must redirect too, for crawlers and shared links: robots.txt,
		// sitemaps, the Open Graph images, security.txt, the icons and the logo files. Never API
		// routes, whose request bodies a proxy would buffer.
		"/robots.txt",
		"/sitemap.xml",
		"/sitemaps/:path*",
		"/og/:path*",
		"/.well-known/:path*",
		"/manifest.webmanifest",
		"/icon/:path*",
		"/icon.svg",
		"/apple-icon",
		"/brand/:path*",
		// Everything, API and assets included, on a host of three labels or more: it may be a
		// practice site's (`{address}.{PRACTICE_SITE_DOMAIN}`), where nothing else may answer. The
		// setting is only known at run time, and a matcher at build time, hence the shape alone;
		// the proxy lets the API and assets of every other host through (`PROXIED`).
		{
			source: "/:path*",
			has: [{ type: "host", value: "(?:[^.]+\\.){2,}[^.]+\\.?" }],
		},
	],
};
