import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import proxy, { config } from "./proxy";

/*
 * The hosts of the practice sites (PRACTICE_SITE_DOMAIN), and the page a 404 is served from. Every
 * other rule of the proxy has the tests of the module that decides it, and the e2e specs.
 */

const ask = (
	host: string,
	pathname: string,
	{ method = "GET", headers = {} }: { method?: string; headers?: Record<string, string> } = {},
) =>
	proxy(
		new NextRequest(`https://internal.example${pathname}`, {
			method,
			headers: { host, ...headers },
		}),
	);
const rewritten = (response: Response) => {
	const target = response.headers.get("x-middleware-rewrite");
	return target ? new URL(target).pathname : null;
};
const passed = (response: Response) => response.headers.get("x-middleware-next") === "1";

describe("the hosts of the practice sites", () => {
	beforeEach(() => {
		vi.stubEnv("NODE_ENV", "production");
		vi.stubEnv("APP_URL", "https://apercura.example.org");
		vi.stubEnv("PRACTICE_SITE_DOMAIN", "sites.example.org");
		vi.stubEnv("FEATURE_PRACTICE_SITES", "true");
		vi.stubEnv("TRUSTED_PROXY_COUNT", "0");
	});
	afterEach(() => vi.unstubAllEnvs());

	it("serves a site on its own host, without a cookie", async () => {
		const home = await ask("cabinet-exemple.sites.example.org", "/");
		expect(rewritten(home)).toBe("/site/cabinet-exemple");
		expect(home.headers.get("set-cookie")).toBeNull();
		expect(
			rewritten(await ask("Cabinet-Exemple.sites.example.org:8443", "/mentions-legales")),
		).toBe("/site/cabinet-exemple/mentions-legales");
		const robots = await ask("cabinet-exemple.sites.example.org", "/robots.txt");
		expect(await robots.text()).toBe("User-agent: *\nAllow: /\n");
	});

	it("answers nothing of the app there", async () => {
		for (const pathname of [
			"/fr",
			"/fr/pro/connexion",
			"/api/trpc/health.ping",
			"/api/auth/get-session",
			"/mcp",
			"/_next/static/chunks/main.js",
			"/pro-sw.js",
			"/site/autre-cabinet",
		]) {
			const response = await ask("cabinet-exemple.sites.example.org", pathname);
			expect(rewritten(response), pathname).toBe("/site/cabinet-exemple/not-found");
		}
		const post = await ask("cabinet-exemple.sites.example.org", "/api/trpc/x", { method: "POST" });
		expect(post.status).toBe(405);
	});

	it("has no site on the domain itself, under a name none can have, or with the feature off", async () => {
		for (const host of [
			"sites.example.org",
			"www.sites.example.org",
			"a.b.sites.example.org",
			"xn--cabinet-cva.sites.example.org",
		]) {
			expect((await ask(host, "/")).status, host).toBe(404);
			expect((await ask(host, "/api/health")).status, host).toBe(404);
		}
		vi.stubEnv("FEATURE_PRACTICE_SITES", "false");
		expect((await ask("cabinet-exemple.sites.example.org", "/")).status).toBe(404);
	});

	it("never takes a hostile host for a site's", async () => {
		for (const host of [
			"cabinet-exemple.sites.example.org.evil.example",
			"evilsites.example.org",
			"evil.example/.sites.example.org",
			"evil.example?.sites.example.org",
			"cabinet-exemple.sites.example.org@evil.example",
			"cabinet-exemple.sites.example.org, evil.example",
		]) {
			const response = await ask(host, "/fr");
			// Any other host of production: the page at its place on the app's own.
			expect(rewritten(response), host).toBeNull();
			expect(response.headers.get("location"), host).toBe("https://apercura.example.org/fr");
		}
	});

	it("reads the forwarded host only behind a trusted proxy", async () => {
		const headers = { "x-forwarded-host": "cabinet-exemple.sites.example.org" };
		expect(rewritten(await ask("apercura.example.org", "/fr", { headers }))).not.toBe(
			"/site/cabinet-exemple/not-found",
		);
		vi.stubEnv("TRUSTED_PROXY_COUNT", "1");
		expect(rewritten(await ask("internal", "/", { headers }))).toBe("/site/cabinet-exemple");
	});

	it("leaves the app's API and assets alone on every other host", async () => {
		for (const host of ["apercura.example.org", "www.example.org", "unknown.host.example"]) {
			for (const pathname of ["/api/trpc/x", "/mcp", "/_next/static/a.js", "/theme.js"]) {
				const response = await ask(host, pathname, { method: "POST" });
				expect(passed(response), `${host}${pathname}`).toBe(true);
			}
		}
		// A site by its path, on the app's host: its own route, untouched.
		expect(passed(await ask("apercura.example.org", "/site/cabinet-exemple"))).toBe(true);
	});

	it("sees the API and the assets on a host that may be a site's, and on no other", () => {
		const everything = config.matcher.find((entry) => typeof entry !== "string");
		const [rule] = typeof everything === "object" ? everything.has : [];
		const host = new RegExp(`^${rule?.value}$`);
		for (const name of ["cabinet.sites.localhost", "cabinet.sites.example.org"]) {
			expect(host.test(name), name).toBe(true);
		}
		for (const name of ["localhost", "apercura.org"]) expect(host.test(name), name).toBe(false);
	});
});

describe("the 404s decided here", () => {
	afterEach(() => vi.unstubAllEnvs());

	it("come from the page that answers 404 even when it is not in the cache", async () => {
		vi.stubEnv("NODE_ENV", "production");
		vi.stubEnv("APP_URL", "https://apercura.example.org");
		for (const feature of ["PRACTICE_SITES", "NOTIFICATIONS", "LOCUM", "WAITLIST"]) {
			vi.stubEnv(`FEATURE_${feature}`, "");
		}
		for (const [pathname, target] of [
			["/fr/pro/site", "/fr/-"],
			["/fr/pro/notifications", "/fr/-"],
			["/fr/pro/remplacements", "/fr/-"],
			["/fr/rdv/liste-attente", "/fr/-"],
			// A place of a market that has its hub only.
			["/de/apotheken-notdienst/no-such/place/more", "/de-DE/-"],
		] as const) {
			expect(rewritten(await ask("apercura.example.org", pathname)), pathname).toBe(target);
		}
	});
});

describe("the pages that link to the tools of a module", () => {
	beforeEach(() => {
		for (const feature of ["LOCUM", "LOCUM_CONTRACTS", "OPENINGS"]) {
			vi.stubEnv(`FEATURE_${feature}`, "");
		}
	});
	afterEach(() => vi.unstubAllEnvs());

	const PRO = "/fr/pro";
	const CALCULATOR = "/fr/remplacement/calcul-retrocession";
	const CONTRACT = "/fr/remplacement/contrat";
	const at = (pathname: string) => ask("apercura.example.org", pathname);

	it("are served at their own place while no module is on", async () => {
		// The contracts are nothing without the replacements.
		vi.stubEnv("FEATURE_LOCUM_CONTRACTS", "true");
		for (const pathname of [PRO, CALCULATOR]) {
			expect(passed(await at(pathname)), pathname).toBe(true);
		}
	});

	it("are served from the copy for the modules on, read for each request", async () => {
		const copies = async () => [rewritten(await at(PRO)), rewritten(await at(CALCULATOR))];
		const copy = (modules: string) => [
			`/fr/with-modules/${modules}/pro`,
			`/fr/with-modules/${modules}/remplacement/calcul-retrocession`,
		];
		vi.stubEnv("FEATURE_OPENINGS", "true");
		expect(await copies()).toEqual(copy("openings"));
		expect(rewritten(await at(CONTRACT))).toBe("/fr/-");
		vi.stubEnv("FEATURE_LOCUM", "true");
		vi.stubEnv("FEATURE_LOCUM_CONTRACTS", "true");
		expect(await copies()).toEqual(copy("contracts-openings"));
		vi.stubEnv("FEATURE_OPENINGS", "");
		expect(await copies()).toEqual(copy("contracts"));
		expect(rewritten(await at(CONTRACT))).toBe("/fr/with-modules/contracts/remplacement/contrat");
		expect(rewritten(await at("/fr-en/locum/fee-split-calculator"))).toBe(
			"/en/with-modules/contracts/remplacement/calcul-retrocession",
		);
		// Cached as the page itself, and in France's pages only.
		expect((await at(PRO)).headers.get("cache-control")).toBe(
			"public, max-age=0, s-maxage=300, stale-while-revalidate=3600",
		);
		expect(rewritten(await at("/be-fr/pro"))).toBe("/fr-BE/pro");
	});

	it("have no other address", async () => {
		vi.stubEnv("FEATURE_OPENINGS", "true");
		expect(rewritten(await at("/fr/with-modules/openings/pro"))).toBe("/fr/-");
		expect(rewritten(await at("/fr-en/with-modules/openings/pro"))).toBe("/en/-");
	});
});

describe("the pages of establishments managed by their structure", () => {
	afterEach(() => vi.unstubAllEnvs());

	it("exist in France with the feature on, and nowhere else", async () => {
		const at = async (pathname: string) =>
			rewritten(await ask("apercura.example.org", pathname))?.endsWith("/-") ?? false;
		const page = "/pro/structures/3f0c1a52-0000-4000-8000-000000000000/horaires";
		expect(await at("/fr/pro/structures")).toBe(true);
		vi.stubEnv("FEATURE_STRUCTURES", "true");
		expect(await at("/fr/pro/structures")).toBe(false);
		expect(await at(`/fr${page}`)).toBe(false);
		expect(await at(`/be-fr${page}`)).toBe(true);
	});
});
