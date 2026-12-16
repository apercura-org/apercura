import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { getPathMatch } from "next/dist/shared/lib/router/utils/path-match";
import { describe, expect, it } from "vitest";
import nextConfig from "../../next.config";
import {
	baseSecurityHeaders,
	callPathPattern,
	callPermissionsPolicy,
	contentSecurityPolicy,
	newNonce,
	noncePathPattern,
	originOf,
	PERMISSIONS_POLICY,
	REACT_TIMING_SCRIPT,
	REACT_TIMING_SCRIPT_HASH,
	WIDGET_CONTENT_SECURITY_POLICY,
	widgetPathPattern,
} from "./security-headers";

const directive = (policy: string, name: string) =>
	policy
		.split("; ")
		.find((entry) => entry === name || entry.startsWith(`${name} `))
		?.split(" ")
		.slice(1);

describe("content security policy", () => {
	const map = ["https://tiles.openfreemap.org"];

	it("never allows eval, plugins, framing, <base> or foreign form posts in production", () => {
		for (const policy of [
			contentSecurityPolicy({ mapOrigins: map }),
			contentSecurityPolicy({ mapOrigins: map, nonce: newNonce() }),
		]) {
			expect(policy).not.toContain("unsafe-eval");
			expect(directive(policy, "object-src")).toEqual(["'none'"]);
			expect(directive(policy, "base-uri")).toEqual(["'none'"]);
			expect(directive(policy, "frame-ancestors")).toEqual(["'none'"]);
			expect(directive(policy, "frame-src")).toEqual(["'none'"]);
			expect(directive(policy, "form-action")).toEqual(["'self'"]);
			expect(directive(policy, "default-src")).toEqual(["'self'"]);
		}
	});

	it("frames our own documents only where asked: the practitioner space's preview", () => {
		const policy = contentSecurityPolicy({ nonce: newNonce(), ownFrames: true });
		expect(directive(policy, "frame-src")).toEqual(["'self'"]);
		expect(directive(policy, "frame-ancestors")).toEqual(["'none'"]);
	});

	it("runs per-request scripts by nonce, never by 'unsafe-inline'", () => {
		const nonce = newNonce();
		const scripts = directive(contentSecurityPolicy({ nonce }), "script-src");
		expect(scripts).toEqual(["'self'", `'nonce-${nonce}'`, REACT_TIMING_SCRIPT_HASH]);
	});

	it("allows inline scripts on cached pages only, which cannot carry a nonce", () => {
		expect(directive(contentSecurityPolicy(), "script-src")).toEqual(["'self'", "'unsafe-inline'"]);
	});

	it("lets MapLibre and ALTCHA start their workers and reach the map server", () => {
		const policy = contentSecurityPolicy({ mapOrigins: map });
		expect(directive(policy, "worker-src")).toEqual(["'self'", "blob:"]);
		expect(directive(policy, "connect-src")).toEqual(["'self'", ...map]);
		expect(directive(policy, "img-src")).toEqual(expect.arrayContaining(["'self'", ...map]));
	});

	it("adds eval and the hot-reload socket in development only", () => {
		const policy = contentSecurityPolicy({ development: true });
		expect(directive(policy, "script-src")).toContain("'unsafe-eval'");
		expect(directive(policy, "connect-src")).toContain("ws:");
	});

	it("upgrades insecure requests only when asked (HTTPS deployments)", () => {
		expect(contentSecurityPolicy()).not.toContain("upgrade-insecure-requests");
		expect(contentSecurityPolicy({ upgradeInsecureRequests: true })).toContain(
			"; upgrade-insecure-requests",
		);
	});

	it("refuses a nonce that could break out of the header", () => {
		expect(() => contentSecurityPolicy({ nonce: "abc'; script-src *" })).toThrow();
		expect(newNonce()).toMatch(/^[A-Za-z0-9+/]{22}==$/);
		expect(newNonce()).not.toBe(newNonce());
	});

	it("pins the hash of React's timing script to the React build Next.js ships", () => {
		const hash = createHash("sha256").update(REACT_TIMING_SCRIPT).digest("base64");
		expect(REACT_TIMING_SCRIPT_HASH).toBe(`'sha256-${hash}'`);
		const require = createRequire(import.meta.url);
		const next = dirname(require.resolve("next/package.json"));
		const reactDomServer = readFileSync(
			join(next, "dist/compiled/react-dom/cjs/react-dom-server.node.production.js"),
			"utf8",
		);
		expect(reactDomServer).toContain(JSON.stringify(REACT_TIMING_SCRIPT));
	});

	it("keeps only http(s) origins", () => {
		expect(originOf("https://tiles.openfreemap.org/styles/positron")).toBe(
			"https://tiles.openfreemap.org",
		);
		expect(originOf("javascript:alert(1)")).toBeNull();
		expect(originOf("not a url")).toBeNull();
		expect(originOf(undefined)).toBeNull();
	});
});

describe("nonce routes", () => {
	const pattern = noncePathPattern(["fr", "fr-en", "fr-de"]);

	it("covers the practitioner space and the appointment page in every locale", () => {
		for (const path of [
			"/fr/pro/connexion",
			"/fr/pro/agenda/reglages",
			"/fr/pro/admin/revendications/2f0e8c4e-1111-4a4a-9b9b-123456789abc",
			"/fr-en/pro/securite",
			"/fr-de/pro/inscription",
			"/fr/rdv",
			"/fr-en/rdv",
			"/fr/rdv/liste-attente",
			"/fr/rdv/teleconsultation",
		]) {
			expect(pattern.test(path), path).toBe(true);
		}
	});

	it("leaves cached public pages, the /pro presentation included, to the static policy", () => {
		for (const path of [
			"/",
			"/fr",
			"/fr/pro",
			"/fr-en/pro",
			"/fr/praticien/camille-exemple-1",
			"/fr/prothesiste",
			"/fr/rdvx",
			// Unprefixed paths only ever answer a redirect.
			"/pro/connexion",
		]) {
			expect(pattern.test(path), path).toBe(false);
		}
	});
});

describe("video consultations", () => {
	const appointment = "2f0e8c4e-1111-4a4a-9b9b-123456789abc";
	const patient = "/fr/rdv/teleconsultation";
	const practitioner = `/fr-en/pro/agenda/teleconsultation/${appointment}`;
	const others = [
		"/fr",
		"/fr/rdv",
		"/fr/rdv/liste-attente",
		"/fr/pro/agenda",
		"/fr/pro/agenda/reglages",
		"/fr/pro/agenda/teleconsultation",
		"/fr/praticien/camille-exemple-1",
	];
	/** The last rule wins, as Next.js applies them. */
	const permissions = async (path: string) =>
		((await nextConfig.headers?.()) ?? [])
			.filter((rule) => getPathMatch(rule.source, { strict: true })(path) !== false)
			.flatMap((rule) => rule.headers)
			.findLast((header) => header.key === "Permissions-Policy")?.value;

	it("have pages of their own", () => {
		const pattern = callPathPattern(["fr", "fr-en"]);
		for (const path of [patient, practitioner]) expect(pattern.test(path), path).toBe(true);
		for (const path of others) expect(pattern.test(path), path).toBe(false);
	});

	it("may use the camera and the microphone there, and nowhere else", async () => {
		for (const path of [patient, practitioner]) {
			const value = await permissions(path);
			for (const feature of ["camera", "microphone", "autoplay"]) {
				expect(value, path).toContain(`${feature}=(self)`);
			}
			expect(value, path).toContain("usb=()");
		}
		for (const path of others) expect(await permissions(path), path).toBe(PERMISSIONS_POLICY);
		expect(PERMISSIONS_POLICY).toContain("camera=()");
		expect(PERMISSIONS_POLICY).toContain("microphone=()");
	});

	it("let the practitioner alone show a screen", async () => {
		expect(await permissions(practitioner)).toContain("display-capture=(self)");
		expect(await permissions(patient)).toContain("display-capture=()");
		expect(callPermissionsPolicy({ screen: false })).not.toContain("display-capture=(self)");
	});

	it("reach the media server from the policies that name it only", () => {
		const callOrigins = ["wss://media.example.org", "https://media.example.org"];
		expect(directive(contentSecurityPolicy({ callOrigins }), "connect-src")).toEqual([
			"'self'",
			...callOrigins,
		]);
		expect(contentSecurityPolicy()).not.toContain("media.example.org");
	});
});

describe("framing by other sites", () => {
	const prefixes = ["fr", "fr-en", "gb"];
	const pattern = widgetPathPattern(prefixes);
	const slug = "camille-exemple-19999990013";
	const widgets = prefixes.flatMap((prefix) => [
		`/${prefix}/widget/praticien/${slug}`,
		`/${prefix}/widget/commune/75-paris`,
		`/${prefix}/widget/commune/69-rhone/lyon`,
		`/${prefix}/widget/territoire/pays-exemple`,
	]);
	const others = [
		"/",
		"/fr",
		"/fr/pro",
		"/fr/pro/connexion",
		"/fr/pro/partager",
		"/fr/rdv",
		`/fr/praticien/${slug}`,
		`/fr/praticien/${slug}/signaler`,
		"/fr/widget",
		"/fr/widget/praticien",
		"/fr/widget/praticien/",
		`/fr/widget/praticien/${slug}/`,
		`/fr/widget/praticien/${slug}/signaler`,
		`/fr/widget/praticien/${slug}.rsc`,
		`/fr/widget/praticien/${slug}%2Fpro`,
		`/fr/widget/etablissement/${slug}`,
		"/fr/widget/commune",
		"/fr/widget/commune/",
		"/fr/widget/commune/69-rhone/",
		"/fr/widget/commune/69-rhone/lyon/",
		"/fr/widget/commune/69-rhone/lyon/rdv",
		"/fr/widget/commune/69-rhone/lyon.rsc",
		"/fr/widget/commune/69-rhone%2Flyon",
		"/fr/annuaire/69-rhone/lyon",
		"/fr/sur-votre-site",
		"/widget/commune/69-rhone/lyon",
		`/fr/pro/widget/praticien/${slug}`,
		`/widget/praticien/${slug}`,
		`/xx/widget/praticien/${slug}`,
		`//fr/widget/praticien/${slug}`,
		"/api/health",
		"/mcp",
		"/robots.txt",
		"/_next/static/chunks/main.js",
	];

	it("is open to the frames' exact paths, and to no other", () => {
		for (const path of widgets) expect(pattern.test(path), path).toBe(true);
		for (const path of others) expect(pattern.test(path), path).toBe(false);
	});

	it("is refused by X-Frame-Options on every other path, as Next.js matches them", async () => {
		const rules = (await nextConfig.headers?.()) ?? [];
		const refused = (path: string) =>
			rules.some(
				(rule) =>
					rule.headers.some(({ key, value }) => key === "X-Frame-Options" && value === "DENY") &&
					getPathMatch(rule.source, { strict: true })(path) !== false,
			);
		for (const path of widgets) expect(refused(path), path).toBe(false);
		for (const path of others) expect(refused(path), path).toBe(true);
	});

	it("gives the frames a policy that loads, runs and submits nothing", () => {
		expect(WIDGET_CONTENT_SECURITY_POLICY).not.toMatch(/script|'self'|unsafe-eval/);
		expect(directive(WIDGET_CONTENT_SECURITY_POLICY, "default-src")).toEqual(["'none'"]);
		expect(directive(WIDGET_CONTENT_SECURITY_POLICY, "base-uri")).toEqual(["'none'"]);
		expect(directive(WIDGET_CONTENT_SECURITY_POLICY, "form-action")).toEqual(["'none'"]);
	});
});

describe("base security headers", () => {
	const keys = (headers: { key: string }[]) => headers.map((header) => header.key);

	it("adds preload to HSTS only when asked, and only where HSTS is sent", () => {
		const hsts = (options: Parameters<typeof baseSecurityHeaders>[0]) =>
			baseSecurityHeaders(options).find((header) => header.key === "Strict-Transport-Security")
				?.value;
		const https = "https://annuaire.example.org";
		expect(hsts({ production: true, appUrl: https })).toBe("max-age=63072000; includeSubDomains");
		expect(hsts({ production: true, appUrl: https, preload: true })).toBe(
			"max-age=63072000; includeSubDomains; preload",
		);
		expect(hsts({ production: false, appUrl: https, preload: true })).toBeUndefined();
		expect(
			hsts({ production: true, appUrl: "http://localhost:3000", preload: true }),
		).toBeUndefined();
	});

	it("sets HSTS only on an HTTPS production build", () => {
		expect(
			keys(baseSecurityHeaders({ production: true, appUrl: "https://annuaire.example.org" })),
		).toContain("Strict-Transport-Security");
		expect(
			keys(baseSecurityHeaders({ production: true, appUrl: "http://localhost:3000" })),
		).not.toContain("Strict-Transport-Security");
		expect(
			keys(baseSecurityHeaders({ production: false, appUrl: "https://annuaire.example.org" })),
		).not.toContain("Strict-Transport-Security");
	});

	it("always sends nosniff, a referrer policy and a permissions policy", () => {
		const headers = Object.fromEntries(
			baseSecurityHeaders({ production: false, appUrl: undefined }).map((h) => [h.key, h.value]),
		);
		expect(headers["X-Content-Type-Options"]).toBe("nosniff");
		expect(headers["Referrer-Policy"]).toBe("strict-origin-when-cross-origin");
		expect(headers["Cross-Origin-Opener-Policy"]).toBe("same-origin");
		expect(headers["Permissions-Policy"]).toContain("camera=()");
		expect(headers["Permissions-Policy"]).toContain("geolocation=(self)");
	});
});
