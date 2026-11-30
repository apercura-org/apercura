import { LOCALE_PREFIXES, MARKET_COUNTRIES, type MarketCountry } from "~/i18n/locales";
import { type Locale, routing } from "~/i18n/routing";

/*
 * Audience measurement (#268): page views and a few aggregate events, sent to a self-hosted Umami
 * through our own origin, never to a third party and without any cookie.
 *
 * - `/pulse.js` (~/app/pulse.js/route.ts, the body below) runs in the browser: it posts the path
 *   of each page (never its query string nor its fragment) and the events to `/api/pulse`. It
 *   sends nothing when the browser asks not to be tracked (Global Privacy Control, Do Not Track)
 *   nor from the practitioner space or the appointment page.
 * - `/api/pulse` (~/app/api/pulse/route.ts) applies the same rules again, as the browser is never
 *   trusted, and forwards what is left to Umami, server to server, with the visitor's address
 *   truncated (~/server/audience).
 *
 * Off unless both UMAMI_URL and UMAMI_WEBSITE_ID are set: the pages then load no script and the
 * route forwards nothing. Static pages decide at build time whether to load the script (like the
 * search engine tokens), so both are build arguments of the image too.
 *
 * Why the browser, and not the proxy: the proxy cannot tell a page view from the RSC fetches and
 * prefetches of client-side navigations (Next.js hides their headers from it), misses what a
 * shared cache answers, would add a request to every page, and cannot see a call button, a
 * suggestion or a booking that never reaches the server. Everything that matters for privacy
 * still happens on the server: the filters, the truncated address, the bot and opt-out checks.
 */

/** What decides whether the measurement is on. */
export interface AudienceEnv {
	UMAMI_URL?: string | undefined;
	UMAMI_WEBSITE_ID?: string | undefined;
}

export interface AudienceConfig {
	/** Umami's origin and base path, without a trailing slash (`https://stats.example.org`). */
	url: string;
	websiteId: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Umami's address and website, or null when the measurement is off (either one unset or invalid). */
export function audienceConfig(
	env: AudienceEnv = process.env as AudienceEnv,
): AudienceConfig | null {
	const url = env.UMAMI_URL?.trim();
	const websiteId = env.UMAMI_WEBSITE_ID?.trim();
	if (!url || !websiteId || !UUID.test(websiteId)) return null;
	try {
		const parsed = new URL(url);
		if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
		return { url: `${parsed.origin}${parsed.pathname.replace(/\/+$/, "")}`, websiteId };
	} catch {
		return null;
	}
}

/** The tracker's path on our origin: neither "analytics" nor "umami", which blockers list. */
export const AUDIENCE_SCRIPT_PATH = "/pulse.js";
/** Where the tracker posts, on our origin. */
export const AUDIENCE_COLLECT_PATH = "/api/pulse";

/** Longest path forwarded; anything longer is not a page of ours. */
const MAX_PATH_LENGTH = 300;

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const localized = (page: keyof typeof routing.pathnames, locale: Locale) => {
	const path = routing.pathnames[page];
	return typeof path === "string" ? path : path[locale];
};

/**
 * Pages never measured, in every locale: the practitioner space and its accounts (everything below
 * `/pro`; `/pro` itself is the public presentation page), the appointment page (its token is in
 * the fragment, never sent, but the page is a patient's), the component gallery. As a pattern's
 * source, so the tracker carries the same rule.
 */
export const EXCLUDED_PATHS_SOURCE = `^(?:${[
	...new Set(
		routing.locales.flatMap((locale) => {
			const prefix = escapeRegExp(LOCALE_PREFIXES[locale]);
			return [
				`${prefix}${escapeRegExp(localized("/pro", locale))}/`,
				`${prefix}${escapeRegExp(localized("/rdv", locale))}(?:/|$)`,
				`${prefix}/(?:_|%5f)ui(?:/|$)`,
			];
		}),
	),
].join("|")})`;

const EXCLUDED_PATHS = new RegExp(EXCLUDED_PATHS_SOURCE, "i");

/** A segment that is no page of ours and may be someone's: an email, a phone or file number. */
const PERSONAL_SEGMENT = /@|^[\d\s+().-]{6,}$/;

function decodedSegment(segment: string): string {
	try {
		return decodeURIComponent(segment);
	} catch {
		return segment;
	}
}

/**
 * The path Umami may record for a page, or null when the page is not measured:
 *
 * - only the path: the query string (search terms, filters) and the fragment are dropped;
 * - never the practitioner space, the appointment page or the component gallery;
 * - never the API, Next.js's own files, or a path that does not look like one of our pages (too
 *   long, a segment holding an email address, a phone or another long number): a mistyped
 *   address can hold anything, and a 404 is counted under its path.
 *
 * The public pages' paths (a practitioner, a listing, a guide) are public and kept.
 */
export function audiencePath(raw: unknown): string | null {
	if (typeof raw !== "string" || !raw.startsWith("/") || raw.startsWith("//")) return null;
	let pathname: string;
	try {
		pathname = new URL(raw, "http://audience.invalid").pathname;
	} catch {
		return null;
	}
	if (pathname.length > MAX_PATH_LENGTH) return null;
	if (/^\/(?:api|trpc|_next)(?:\/|$)/i.test(pathname)) return null;
	if (EXCLUDED_PATHS.test(pathname)) return null;
	const segments = pathname.split("/").filter(Boolean);
	if (segments.some((segment) => PERSONAL_SEGMENT.test(decodedSegment(segment)))) return null;
	return pathname;
}

/**
 * The site a visitor came from, as Umami may record it: its origin only (`https://www.google.com`),
 * never its path or query string (a search engine's results page, another site's page). Our own
 * pages and anything but http(s) give null.
 */
export function audienceReferrer(raw: unknown, ownHost: string | null): string | null {
	if (typeof raw !== "string" || raw.length === 0 || raw.length > 2_000) return null;
	try {
		const url = new URL(raw);
		if (url.protocol !== "https:" && url.protocol !== "http:") return null;
		if (ownHost && url.host.toLowerCase() === ownHost.toLowerCase()) return null;
		return url.origin;
	} catch {
		return null;
	}
}

/** A screen size (`1280x720`), or null. */
export function audienceScreen(raw: unknown): string | null {
	if (typeof raw !== "string") return null;
	const match = /^(\d{2,5})x(\d{2,5})$/.exec(raw);
	return match ? `${match[1]}x${match[2]}` : null;
}

/** A language tag (`fr-FR`), or null. */
export function audienceLanguage(raw: unknown): string | null {
	return typeof raw === "string" && /^[a-z]{2,3}(?:-[a-z0-9]{2,8}){0,2}$/i.test(raw) ? raw : null;
}

/** The kinds of suggestion of the search form (the prefix of their ids, ~/components/search-form). */
export const SUGGESTION_TYPES = ["listing", "establishment", "practitioner", "place"] as const;
export type SuggestionType = (typeof SUGGESTION_TYPES)[number];

/**
 * The events, and the only data each may carry: never a search term, an identifier or a page.
 *
 * - `search`: a search sent, with whether "who" and "where" were filled in;
 * - `suggestion`: a suggestion chosen, its kind only;
 * - `call`: a click on a phone number;
 * - `booking`: the booking panel opened;
 * - `country`: the country menu used, the country chosen;
 * - `404`: a page not found (its path is the event's page, filtered as any other).
 */
export type AudienceEvent =
	| { name: "search"; data: { who: boolean; where: boolean } }
	| { name: "suggestion"; data: { type: SuggestionType } }
	| { name: "call" }
	| { name: "booking" }
	| { name: "country"; data: { to: MarketCountry } }
	| { name: "404" };

export type AudienceEventName = AudienceEvent["name"];

const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * An event as the tracker sent it, rebuilt from the allowed names and values only (anything else
 * is dropped), or null when it is not one of ours.
 */
export function audienceEvent(name: unknown, data: unknown): AudienceEvent | null {
	const fields = isRecord(data) ? data : {};
	switch (name) {
		case "search":
			return { name, data: { who: fields.who === true, where: fields.where === true } };
		case "suggestion":
			return SUGGESTION_TYPES.includes(fields.type as SuggestionType)
				? { name, data: { type: fields.type as SuggestionType } }
				: null;
		case "country":
			return MARKET_COUNTRIES.includes(fields.to as MarketCountry)
				? { name, data: { to: fields.to as MarketCountry } }
				: null;
		case "call":
		case "booking":
		case "404":
			return { name };
		default:
			return null;
	}
}

/** What the tracker posts to `/api/pulse`. */
export interface AudienceBeacon {
	/** The page's path (`location.pathname`). */
	p: string;
	/** `document.referrer`, on the first page of a visit only. */
	r?: string;
	/** `screen.width x screen.height`. */
	s?: string;
	/** `navigator.language`. */
	l?: string;
	/** An event's name; a page view without one. */
	e?: string;
	/** The event's data. */
	d?: unknown;
}

/** A beacon reduced to what Umami may record, or null when nothing is to be sent. */
export interface AudienceHit {
	path: string;
	referrer: string | null;
	screen: string | null;
	language: string | null;
	event: AudienceEvent | null;
}

export function audienceHit(body: unknown, ownHost: string | null): AudienceHit | null {
	if (!isRecord(body)) return null;
	const path = audiencePath(body.p);
	if (!path) return null;
	let event: AudienceEvent | null = null;
	if (body.e !== undefined) {
		event = audienceEvent(body.e, body.d);
		if (!event) return null;
	}
	return {
		path,
		// The referrer belongs to the page view that opens a visit, never to an event.
		referrer: event ? null : audienceReferrer(body.r, ownHost),
		screen: audienceScreen(body.s),
		language: audienceLanguage(body.l),
		event,
	};
}

/**
 * The tracker, plain ES5 with no dependency, served as `/pulse.js` (about 0.7 KB gzip). It
 * - sends nothing at all when the browser asks not to be tracked (GPC, DNT);
 * - posts a page view for the first page and for each client-side navigation to another path
 *   (`history.pushState`, back and forward), never for a change of query string or fragment;
 * - posts the referrer of the first page only, and only another site's;
 * - counts a click on a phone number (`call`), on an element marked `data-pulse` (its value is
 *   the event, `data-pulse-to` the country of `country`), a search form sent (`search`, whether
 *   its `quoi` and `ou` fields were filled in, never their text);
 * - exposes `window.pulse(name, data)` for the rest (~/lib/audience-client), and drains the calls
 *   queued in `window.pulseq` before it loaded;
 * - loaded as `/pulse.js?e=404` by a 404 page, also counts the `404` event.
 * Every request goes to our own origin, without credentials and without a referrer.
 */
export function audienceScript(): string {
	return `(function () {
	var w = window, d = document, n = navigator;
	var script = d.currentScript;
	var notFound = !!script && /[?&]e=404\\b/.test(script.src);
	if (w.pulse) {
		if (notFound) w.pulse("404");
		return;
	}
	if (n.globalPrivacyControl === true || n.doNotTrack === "1" || w.doNotTrack === "1") {
		w.pulse = function () {};
		return;
	}
	var excluded = new RegExp(${JSON.stringify(EXCLUDED_PATHS_SOURCE)}, "i");
	var first = true;
	var last = null;
	function send(body) {
		if (excluded.test(body.p)) return;
		try {
			fetch(${JSON.stringify(AUDIENCE_COLLECT_PATH)}, {
				method: "POST",
				keepalive: true,
				credentials: "omit",
				cache: "no-store",
				referrerPolicy: "no-referrer",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify(body)
			}).catch(function () {});
		} catch (error) {}
	}
	function view() {
		var path = location.pathname;
		if (path === last) return;
		last = path;
		var body = { p: path, s: screen.width + "x" + screen.height, l: n.language };
		if (first && d.referrer) body.r = d.referrer;
		first = false;
		send(body);
	}
	function event(name, data) {
		send({ p: location.pathname, e: name, d: data });
	}
	w.pulse = event;
	var push = history.pushState;
	history.pushState = function () {
		var result = push.apply(this, arguments);
		view();
		return result;
	};
	w.addEventListener("popstate", view);
	view();
	if (notFound) event("404");
	var queued = w.pulseq || [];
	w.pulseq = { push: function (args) { event(args[0], args[1]); } };
	for (var i = 0; i < queued.length; i++) event(queued[i][0], queued[i][1]);
	d.addEventListener("click", function (click) {
		var target = click.target;
		var marked = target && target.closest && target.closest("[data-pulse],a[href^='tel:']");
		if (!marked) return;
		var name = marked.getAttribute("data-pulse");
		if (name === "country") event(name, { to: marked.getAttribute("data-pulse-to") });
		else event(name || "call");
	}, true);
	d.addEventListener("submit", function (submit) {
		var form = submit.target;
		var who = form && form.elements && form.elements.namedItem("quoi");
		if (!who) return;
		var where = form.elements.namedItem("ou");
		var near = form.querySelector("[data-near-me]");
		event("search", {
			who: !!(who.value && who.value.trim()),
			where: !!((where && where.value && where.value.trim()) || (near && near.value))
		});
	}, true);
})();
`;
}
