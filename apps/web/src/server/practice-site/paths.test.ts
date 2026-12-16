import { describe, expect, it } from "vitest";
import { practiceSiteHostAnswer, practiceSitePath, practiceSiteSlugOf } from "./paths";

const SITE = { slug: "cabinet-exemple" };
const get = (pathname: string) => ({ method: "GET", pathname });

describe("practiceSiteHostAnswer", () => {
	it("serves the site's own files", () => {
		const serve = (pathname: string) => practiceSiteHostAnswer(SITE, get(pathname), true);
		expect(serve("/")).toEqual({ kind: "serve", path: "/site/cabinet-exemple" });
		for (const file of ["mentions-legales", "style.css", "photo.webp", "allo-latin.woff2"]) {
			expect(serve(`/${file}`)).toEqual({
				kind: "serve",
				path: `/site/cabinet-exemple/${file}`,
			});
		}
		expect(serve("/robots.txt")).toEqual({ kind: "robots" });
	});

	it("serves nothing else of the app, whatever the path", () => {
		for (const pathname of [
			"/fr",
			"/fr/pro/connexion",
			"/pro",
			"/api/trpc/health.ping",
			"/api/auth/sign-in/email",
			"/mcp",
			"/_next/static/chunks/main.js",
			"/site/autre-cabinet",
			"/sitemap.xml",
			"//evil.example",
			"/constructor",
			"/__proto__",
			"/style.css/",
			"/%2e%2e/api",
		]) {
			expect(practiceSiteHostAnswer(SITE, get(pathname), true), pathname).toEqual({
				kind: "serve",
				path: "/site/cabinet-exemple/not-found",
			});
		}
		expect(practiceSitePath(["not-found"])).toBeNull();
	});

	it("only reads", () => {
		for (const method of ["POST", "PUT", "DELETE", "OPTIONS", "TRACE"]) {
			expect(practiceSiteHostAnswer(SITE, { method, pathname: "/" }, true), method).toEqual({
				kind: "method_not_allowed",
			});
		}
	});

	it("has no site on the domain itself, nor anywhere while the feature is off", () => {
		expect(practiceSiteHostAnswer("unknown", get("/"), true)).toEqual({ kind: "not_found" });
		expect(practiceSiteHostAnswer(SITE, get("/"), false)).toEqual({ kind: "not_found" });
	});
});

describe("practiceSiteSlugOf", () => {
	it("reads an address whatever its case, and refuses what no site can have", () => {
		expect(practiceSiteSlugOf("Cabinet-Exemple")).toBe("cabinet-exemple");
		for (const segment of ["", "..", "www", "a b", "cabinet%2F", "cabinet'--"]) {
			expect(practiceSiteSlugOf(segment), segment).toBeNull();
		}
	});
});
