import { describe, expect, it } from "vitest";
import { LOCALE_PREFIXES } from "~/i18n/locales";
import { routing } from "~/i18n/routing";
import nextConfig from "../../next.config";

/** The sources of the header rules that send `X-Robots-Tag: noindex…` (next.config.ts). */
async function noindexSources(): Promise<Set<string>> {
	const rules = (await nextConfig.headers?.()) ?? [];
	return new Set(
		rules
			.filter((rule) =>
				rule.headers.some(
					(header) => header.key === "X-Robots-Tag" && header.value.includes("noindex"),
				),
			)
			.map((rule) => rule.source),
	);
}

describe("X-Robots-Tag headers", () => {
	it("marks the search page of every locale noindex, not only France's", async () => {
		const sources = await noindexSources();
		for (const locale of routing.locales) {
			const path = `${LOCALE_PREFIXES[locale]}${routing.pathnames["/recherche"][locale]}`;
			expect(sources.has(path), path).toBe(true);
		}
		expect(sources.has("/fr/recherche")).toBe(true);
		expect(sources.has("/gb/search")).toBe(true);
	});
});
