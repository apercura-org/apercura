import { createFormatter } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import { messagesFor } from "~/i18n/catalogs";
import { LOCALES, marketOf } from "~/i18n/locales";
import type { Locale } from "~/i18n/routing";
import { legalFacts } from "~/lib/legal";
import { LEGAL_MARKETS } from "~/lib/legal/markets";
import type {
	Block,
	LegalContext,
	LegalImportStatus,
	Messages,
	ProseRef,
	TextRef,
	TextsRef,
} from "~/lib/legal/pages";
import { PUBLIC_MODULES } from "~/lib/public-modules";

/*
 * The institutional pages read most of their words by keys built while they render: a data
 * page's table reads `sources.items.<id>.use` for every source of its market's adapter. A key no
 * catalog has, not even the English source, escapes the catalog tests (catalog-fallbacks.test.ts
 * looks for keys the English source has), and the page logs MISSING_MESSAGE and prints the key:
 * GeoNames, added to Austria's and Italy's sources without its row's words (#354). These tests
 * render every market's five pages, for each of its locales, through the same specs the renderer
 * walks, and list every key read that the locale's catalog lacks.
 */

// The pages read their import status from the database; with none, as before a first import,
// and then with one, so that the rows printed after an import are read too.
let importStatus: unknown = null;
vi.mock("~/server/queries/registry", () => ({
	getImportStatus: async () => importStatus,
	getRegistryStatus: async () => importStatus,
}));
vi.mock("~/server/queries/swiss-coverage", () => ({
	getSwissRegistries: async () => (await import("@apercura/core/country")).switzerland.registries,
	getSwissCoverageTexts: async () => ({ summary: [] }),
}));

const IMPORTED = {
	importedAt: "2026-12-01",
	checkedAt: "2026-12-01",
	files: {},
	listDates: {},
};

/** The value at a dotted key of a catalog, or undefined. */
function lookup(tree: unknown, key: string): unknown {
	let node = tree;
	for (const part of key.split(".")) {
		if (!node || typeof node !== "object") return undefined;
		node = (node as Record<string, unknown>)[part];
	}
	return node;
}

/** A context that reads the locale's catalog and notes every key it lacks. */
function recordingContext(locale: Locale, namespace: string, missing: Set<string>): LegalContext {
	const catalog = messagesFor(locale);
	const messages = (ns: string): Messages => {
		const read = (key: string) => {
			const value = lookup(catalog, `${ns}.${key}`);
			if (value === undefined) missing.add(`${ns}.${key}`);
			return value;
		};
		const t = ((key: string) => {
			const value = read(key);
			return typeof value === "string" ? value : key;
		}) as Messages;
		t.raw = (key: string) => read(key) ?? key;
		t.has = (key: string) => lookup(catalog, `${ns}.${key}`) !== undefined;
		return t;
	};
	const format = createFormatter({ locale, timeZone: "UTC" });
	return {
		locale,
		t: messages(namespace),
		messages: async (ns) => messages(ns),
		format,
		facts: legalFacts({}),
		env: { hdsHost: null, audience: true },
		modules: PUBLIC_MODULES,
		status: async () => importStatus as LegalImportStatus,
		importDate: (value) => value,
	};
}

async function readText(ref: TextRef | undefined, ctx: LegalContext): Promise<void> {
	if (ref === undefined) return;
	if (typeof ref === "string") ctx.t(ref);
	else if (typeof ref === "function") await ref(ctx);
	else if ("ns" in ref) (await ctx.messages(ref.ns))(ref.key);
}

async function readTexts(ref: TextsRef | undefined, ctx: LegalContext): Promise<void> {
	if (ref === undefined) return;
	if (typeof ref === "function") await ref(ctx);
	else if (Array.isArray(ref)) for (const item of ref) await readText(item, ctx);
	else ctx.t.raw(ref.raw);
}

async function readProse(ref: ProseRef, ctx: LegalContext): Promise<void> {
	if (typeof ref === "function") return readProse(ref(ctx), ctx);
	if (typeof ref === "string") {
		ctx.t.raw(`sections.${ref}`);
		return;
	}
	if ("raw" in ref) {
		ctx.t.raw(ref.raw);
		return;
	}
	await readText(ref.heading, ctx);
	await readTexts(ref.body, ctx);
	await readTexts(ref.list, ctx);
}

/** Every key a block reads, whatever its conditions (a row printed only after an import too). */
async function readBlock(block: Block, ctx: LegalContext): Promise<void> {
	switch (block.kind) {
		case "facts": {
			const rows = typeof block.rows === "function" ? await block.rows(ctx) : block.rows;
			for (const row of rows) {
				await readText(row.label, ctx);
				if ("empty" in row) await readText(row.empty, ctx);
				if ("date" in row) {
					const date = await row.date(ctx);
					if (date && row.format) row.format(ctx, date);
				}
				if ("value" in row) {
					if (typeof row.value === "function") await row.value(ctx);
					else await readText(row.value, ctx);
				}
			}
			return;
		}
		case "paragraph":
			return readText(block.text, ctx);
		case "paragraphs":
			return readTexts(block.texts, ctx);
		case "link":
		case "download":
			return readText(block.label, ctx);
		case "external":
			if (typeof block.href === "function") block.href(ctx);
			return readText(block.label, ctx);
		case "subsection":
			await readText(block.heading, ctx);
			for (const child of block.blocks) await readBlock(child, ctx);
			return;
		case "list":
			await readText(block.heading, ctx);
			return readTexts(block.items, ctx);
		case "sourceList":
			await block.items(ctx);
			return;
		case "sourcesTable":
			for (const ref of [
				block.caption,
				block.columns.source,
				block.columns.use,
				block.columns.licence,
				block.columns.last,
			]) {
				await readText(ref, ctx);
			}
			await block.rows(ctx);
			return;
		case "sourceNote":
			await readText(block.label, ctx);
			await readText(block.text, ctx);
			return readText(block.link, ctx);
		case "importStatus":
			ctx.t("status.notImported");
			return;
		case "form":
			ctx.t(`${block.prefix}.formTitle`);
			ctx.t(`${block.prefix}.formBody`);
			return;
	}
}

describe.each(LOCALES)("the institutional pages of %s", (locale) => {
	const market = LEGAL_MARKETS[marketOf(locale)];

	it("read no key its catalog lacks, before and after an import", async () => {
		const missing = new Set<string>();
		for (const status of [null, IMPORTED]) {
			importStatus = status;
			for (const spec of Object.values(market.pages)) {
				const ctx = recordingContext(locale, spec.namespace, missing);
				ctx.t("title");
				ctx.t("lead");
				for (const section of spec.sections) {
					await readProse(section.prose, ctx);
					for (const block of section.blocks ?? []) await readBlock(block, ctx);
				}
			}
		}
		importStatus = null;
		expect([...missing].sort()).toEqual([]);
	});
});
