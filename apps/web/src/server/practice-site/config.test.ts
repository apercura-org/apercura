import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	hiddenPracticeSitePage,
	practiceSiteDomain,
	practiceSitesEnabled,
	practiceSitesOffered,
	practiceSiteUrl,
} from "./config";

const ON = { FEATURE_PRACTICE_SITES: "true" };

describe("the practice sites' settings", () => {
	beforeEach(() => vi.stubEnv("APP_URL", "https://apercura.example"));
	afterEach(() => vi.unstubAllEnvs());

	it("is off unless asked", () => {
		expect(practiceSitesEnabled({})).toBe(false);
		expect(practiceSitesEnabled({ FEATURE_PRACTICE_SITES: "false" })).toBe(false);
		expect(practiceSitesEnabled(ON)).toBe(true);
		expect(practiceSitesEnabled({ FEATURE_PRACTICE_SITES: "1" })).toBe(true);
	});

	it("offers them in France's space, in each of its languages", () => {
		for (const locale of ["fr", "en", "de", "es", "it"] as const) {
			expect(practiceSitesOffered(locale, ON), locale).toBe(true);
			expect(practiceSitesOffered(locale, {}), locale).toBe(false);
		}
		expect(practiceSitesOffered("de-AT", ON)).toBe(false);
		expect(practiceSitesOffered("en-GB", ON)).toBe(false);
	});

	it("names the editor's pages that must answer 404", () => {
		expect(hiddenPracticeSitePage("/fr/pro/site", {})).toBe("fr");
		expect(hiddenPracticeSitePage("/at/pro/site", ON)).toBe("de-AT");
		expect(hiddenPracticeSitePage("/fr/pro/site", ON)).toBeNull();
		expect(hiddenPracticeSitePage("/fr/pro/sites", {})).toBeNull();
		expect(hiddenPracticeSitePage("/fr/pro/page", {})).toBeNull();
	});

	it("gives a site's address by path, or on its own host", () => {
		expect(practiceSiteUrl("cabinet-exemple", {})).toBe(
			"https://apercura.example/site/cabinet-exemple",
		);
		const byHost = { PRACTICE_SITE_DOMAIN: "Sites.example.org" };
		expect(practiceSiteDomain(byHost)).toBe("sites.example.org");
		expect(practiceSiteUrl("cabinet-exemple", byHost)).toBe(
			"https://cabinet-exemple.sites.example.org/",
		);
		vi.stubEnv("APP_URL", "http://localhost:4400");
		expect(practiceSiteUrl("cabinet-exemple", { PRACTICE_SITE_DOMAIN: "sites.localhost" })).toBe(
			"http://cabinet-exemple.sites.localhost:4400/",
		);
	});
});
