import { type practiceSiteHost, practiceSiteSlugProblem } from "@apercura/core/practice-site";

/** The files a site is made of, by their path under its address. There is nothing else. */
export const PRACTICE_SITE_FILES = {
	"": "home",
	"mentions-legales": "legal",
	"style.css": "stylesheet",
	"photo.webp": "photo",
	"allo-latin.woff2": "font",
	"allo-latin-ext.woff2": "font",
} as const;
export type PracticeSitePath = keyof typeof PRACTICE_SITE_FILES;

export function practiceSitePath(segments: readonly string[] = []): PracticeSitePath | null {
	const path = segments.join("/");
	return Object.hasOwn(PRACTICE_SITE_FILES, path) ? (path as PracticeSitePath) : null;
}

/** A site on its own host, or exported, is its owner's to have found. */
export const PRACTICE_SITE_ROBOTS = "User-agent: *\nAllow: /\n";

/** What the proxy does with a request sent to a host of the sites' domain. */
export type PracticeSiteHostAnswer =
	/** Served by the site's own routes, at this path of the app. */
	| { kind: "serve"; path: string }
	| { kind: "robots" }
	| { kind: "not_found" }
	| { kind: "method_not_allowed" };

/** A path no site has: its route answers the 404 page of the sites. */
const NO_SUCH_FILE = "not-found";

/**
 * Nothing but a site answers on its host: its own files, its `robots.txt`, and 404 for every
 * other path of the app (the pages, the practitioner space, the API, the assets). The path served
 * comes from the list above, never from the request.
 */
export function practiceSiteHostAnswer(
	host: Exclude<ReturnType<typeof practiceSiteHost>, null>,
	request: { method: string; pathname: string },
	enabled: boolean,
): PracticeSiteHostAnswer {
	if (!enabled || host === "unknown") return { kind: "not_found" };
	if (request.method !== "GET" && request.method !== "HEAD") return { kind: "method_not_allowed" };
	if (request.pathname === "/robots.txt") return { kind: "robots" };
	const file = practiceSitePath([request.pathname.slice(1)]);
	const base = `/site/${host.slug}`;
	if (file === "") return { kind: "serve", path: base };
	return { kind: "serve", path: `${base}/${file ?? NO_SUCH_FILE}` };
}

/** The address a request names, in lower case, or null when no site can have it. */
export function practiceSiteSlugOf(segment: string): string | null {
	const slug = segment.toLowerCase();
	return practiceSiteSlugProblem(slug) === null ? slug : null;
}
