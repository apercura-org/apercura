// Load the root `.env` first, then validate it (skipped with SKIP_ENV_VALIDATION=1).
import { monorepoRoot } from "./src/load-root-env";
import "./src/env";

import path from "node:path";
import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";
import { INDEXABLE_LOCALES, LOCALE_PREFIXES, LOCALE_SEGMENTS } from "./src/i18n/locales";
import { routing } from "./src/i18n/routing";
import {
	API_CONTENT_SECURITY_POLICY,
	baseSecurityHeaders,
	callPermissionsPolicy,
	FRAME_DENIED,
	unframedSource,
} from "./src/lib/security-headers";
import { OG_FONT_FILES } from "./src/server/og/font-files";
import { PDF_FONT_FILES } from "./src/server/pdf/font-files";
import { SITE_FONT_FILES } from "./src/server/practice-site/font-files";

const nextConfig: NextConfig = {
	cacheComponents: true,
	// The site has two root layouts (the international home and the locales): a URL no route
	// matches gets app/global-not-found.tsx, a document of its own, instead of Next.js's page.
	// `proxyClientMaxBodySize`: on a host of three labels or more the proxy also sees the API
	// (src/proxy.ts), and would cut a body at 10 MB, the size of the largest claim document alone.
	experimental: { globalNotFound: true, proxyClientMaxBodySize: "11mb" },
	partialPrefetching: true,
	output: "standalone",
	outputFileTracingRoot: monorepoRoot,
	// The Open Graph images and the PDF documents read their fonts with fs at request time, which
	// tracing cannot follow: ship those exact files with the routes that draw them.
	outputFileTracingIncludes: {
		"/og/**": OG_FONT_FILES.map((file) => `./${file}`),
		// So do the practice sites and their export, with the fonts' licence.
		"/site/**": SITE_FONT_FILES.map((file) => `./${file}`),
		"/api/pro/site/**": SITE_FONT_FILES.map((file) => `./${file}`),
		"/api/pro/locum/**": Object.values(PDF_FONT_FILES).map((file) => `./${file}`),
		// Contracts: proposing and signing one writes its PDF, the public generator returns it.
		"/api/trpc/**": Object.values(PDF_FONT_FILES).map((file) => `./${file}`),
		"/api/locum/**": Object.values(PDF_FONT_FILES).map((file) => `./${file}`),
		"/api/admin/claim-letters/**": Object.values(PDF_FONT_FILES).map((file) => `./${file}`),
	},
	// Pages, route responses and "use cache" results go to Valkey when CACHE_REDIS_URL is set
	// at run time, bounded by its memory limit; otherwise these handlers hand every call to
	// Next.js's own caches (see cache-handler/runtime.mjs). Next.js traces them, and their
	// imports, into the standalone output.
	cacheHandler: path.resolve("cache-handler/incremental.mjs"),
	cacheHandlers: {
		default: path.resolve("cache-handler/data.mjs"),
		remote: path.resolve("cache-handler/data.mjs"),
	},
	// The guides (content/guides/*.md) are imported as their text and parsed at build time.
	turbopack: {
		rules: { "*.md": { type: "text" } },
	},
	// The day of the build (YYYY-MM-DD), inlined: the sitemap files of static pages
	// (`international.xml`, `pages-0.xml`) change only with the code, so their `lastmod` in the
	// sitemap index is the build's (~/lib/sitemap-xml).
	env: { SITE_BUILD_DATE: new Date().toISOString().slice(0, 10) },
	reactStrictMode: true,
	poweredByHeader: false,
	transpilePackages: ["@apercura/core", "@apercura/db", "@apercura/monitoring", "@apercura/ui"],
	// Loaded as they are published, from node_modules, never bundled nor sent to a browser: the
	// Sentry SDK (error tracking, docs/monitoring.md), and pdfkit with its font reader
	// (src/server/pdf), whose modules look for files next to themselves.
	serverExternalPackages: ["@sentry/node", "@sentry/core", "pdfkit"],
	async redirects() {
		// Browsers ask for /favicon.ico whatever the page says: the 48 px site icon.
		return [{ source: "/favicon.ico", destination: "/icon/48", permanent: true }];
	},
	async headers() {
		// Every response: nosniff, referrer, permissions, opener isolation and, in an
		// HTTPS production build, HSTS (with `preload` when HSTS_PRELOAD is set at build time).
		// Pages get their Content-Security-Policy from the proxy.
		const security = baseSecurityHeaders({
			production: process.env.NODE_ENV === "production",
			appUrl: process.env.APP_URL,
			preload: ["true", "1"].includes(process.env.HSTS_PRELOAD ?? ""),
		});
		// API answers are data: nothing may run, load or frame them, nor read them cross-origin.
		// The claim document route sets its own sandboxed policy, the preview of a practice site the
		// one of the site itself.
		const api = [
			{ key: "Content-Security-Policy", value: API_CONTENT_SECURITY_POLICY },
			{ key: "Cross-Origin-Resource-Policy", value: "same-origin" },
		];
		// The public MCP server (`/mcp`): data as the API's, readable from any origin (it is public,
		// read-only and cookieless; the route sets its CORS headers), never indexed.
		const mcp = [
			{ key: "Content-Security-Policy", value: API_CONTENT_SECURITY_POLICY },
			{ key: "Cross-Origin-Resource-Policy", value: "cross-origin" },
			{ key: "X-Robots-Tag", value: "noindex, nofollow" },
		];
		// The appointment page reads its token from the URL fragment, the page that leaves a waiting
		// list and the one that manages an alert from the query: no referrer may leave them, they are
		// never indexed and never stored by a shared cache.
		const manage = [
			{ key: "Referrer-Policy", value: "no-referrer" },
			{ key: "X-Robots-Tag", value: "noindex, nofollow" },
			{ key: "Cache-Control", value: "private, no-store" },
		];
		// The same directives as the pages' robots meta, for crawlers that read headers only:
		// pages in a locale other than French (`/fr-en`, `/fr-de`…) are never indexed in v1, nor
		// search results, the practitioner space and the per-practitioner forms. `/fr/pro` itself
		// (the practitioners' page) and the international home `/` stay indexable.
		const noindex = [{ key: "X-Robots-Tag", value: "noindex" }];
		const noindexNofollow = [{ key: "X-Robots-Tag", value: "noindex, nofollow" }];
		const unindexed = routing.locales
			.filter((locale) => !INDEXABLE_LOCALES.includes(locale))
			.map((locale) => LOCALE_PREFIXES[locale].slice(1));
		const notIndexed = `:prefix(${unindexed.join("|")})`;
		const anyPrefix = `:prefix(${LOCALE_SEGMENTS.join("|")})`;
		const forms = [
			"/praticien/[slug]/signaler",
			"/praticien/[slug]/retrait",
			"/praticien/[slug]/c-est-moi",
		] as const;
		return [
			{ source: "/:path*", headers: security },
			// No site may frame a page, the card and the list made for other sites excepted.
			{ source: unframedSource(LOCALE_SEGMENTS), headers: [FRAME_DENIED] },
			{ source: "/api/:path((?!admin/claim-documents/|pro/site/).*)", headers: api },
			{ source: "/mcp", headers: mcp },
			{ source: `/${notIndexed}`, headers: noindex },
			{ source: `/${notIndexed}/:path*`, headers: noindex },
			// Search results in every locale, at its own path (`/fr/recherche`, `/gb/search`…).
			...routing.locales.map((locale) => ({
				source: `${LOCALE_PREFIXES[locale]}${routing.pathnames["/recherche"][locale]}`,
				headers: noindex,
			})),
			{ source: `/${anyPrefix}/pro/:path+`, headers: noindexNofollow },
			// An embedded frame repeats a page that is indexed itself.
			{ source: `/${anyPrefix}/widget/:path+`, headers: noindex },
			...routing.locales.flatMap((locale) =>
				forms.map((form) => ({
					source: `${LOCALE_PREFIXES[locale]}${routing.pathnames[form][locale].replace("[slug]", ":slug")}`,
					headers: noindexNofollow,
				})),
			),
			// Last, so they win over the rules above.
			{ source: `/${anyPrefix}/rdv`, headers: manage },
			{ source: `/${anyPrefix}/rdv/:path+`, headers: manage },
			{ source: `/${anyPrefix}/alerte-nouveaux-patients/gerer`, headers: manage },
			// The camera and the microphone, on the two pages of a video consultation alone: they
			// replace the policy every response carries. Without FEATURE_TELECONSULTATION, which is
			// only known at run time, both answer 404.
			{
				source: `/${anyPrefix}/rdv/teleconsultation`,
				headers: [{ key: "Permissions-Policy", value: callPermissionsPolicy({ screen: false }) }],
			},
			{
				source: `/${anyPrefix}/pro/agenda/teleconsultation/:id`,
				headers: [{ key: "Permissions-Policy", value: callPermissionsPolicy({ screen: true }) }],
			},
		];
	},
};

const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

export default withNextIntl(nextConfig);
