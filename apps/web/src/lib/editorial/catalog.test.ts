import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { GUIDES } from "~/lib/guides/catalog";
import {
	EDITORIAL_ARTICLES,
	editorialBySlug,
	editorialFor,
	editorialPaths,
	editorialSchema,
} from "./catalog";

describe("market editorial catalog", () => {
	it("registers every reviewed source file once, with unique slugs in its market", () => {
		const dir = join(process.cwd(), "content/editorial");
		const files = readdirSync(dir).filter((file) => file.endsWith(".json"));
		expect(files).toHaveLength(EDITORIAL_ARTICLES.length);
		const keys = new Set<string>();
		for (const file of files) {
			const article = editorialSchema.parse(JSON.parse(readFileSync(join(dir, file), "utf8")));
			const key = `${article.locale}:${article.slug}`;
			expect(keys.has(key)).toBe(false);
			keys.add(key);
			expect(editorialBySlug(article.locale, article.slug)).toEqual(article);
			if (article.locale === "fr")
				expect(GUIDES.some((guide) => guide.slug === article.slug)).toBe(false);
		}
	});
	it("keeps market content separate and never emits an empty market sitemap", () => {
		expect(editorialFor("fr").length).toBeGreaterThanOrEqual(2);
		expect(editorialFor("en")).toEqual(editorialFor("fr"));
		expect(editorialFor("en-GB").length).toBeGreaterThanOrEqual(2);
		for (const article of EDITORIAL_ARTICLES) {
			expect(editorialFor(article.locale).every((item) => item.locale === article.locale)).toBe(
				true,
			);
		}
		expect(editorialPaths("gb")).toHaveLength(editorialFor("en-GB").length + 1);
		expect(editorialPaths("gb")[0]?.path).toBe("/guides");
		expect(editorialPaths("fr-en")).toEqual([]);
	});
	it("rejects fake source hosts, old news presented as new, unverified dates and missing evidence", () => {
		const article = EDITORIAL_ARTICLES.find((item) => item.kind === "news");
		expect(article).toBeDefined();
		if (!article) return;
		expect(
			editorialSchema.safeParse({
				...article,
				sources: [{ ...article.sources[0], url: "https://example.test/fake" }],
			}).success,
		).toBe(false);
		expect(editorialSchema.safeParse({ ...article, eventDate: "2025-01-01" }).success).toBe(false);
		expect(editorialSchema.safeParse({ ...article, publishedAt: "2026-02-30" }).success).toBe(
			false,
		);
		expect(
			editorialSchema.safeParse({
				...article,
				sections: [{ ...article.sections[0], evidence: [999] }, ...article.sections.slice(1)],
			}).success,
		).toBe(false);
	});
});
