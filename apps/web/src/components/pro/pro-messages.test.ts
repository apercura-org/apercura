import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { messagesFor } from "~/i18n/catalogs";
import { pickMessages } from "~/lib/client-messages";
import { PRO_MESSAGES } from "./pro-messages";

/*
 * The practitioner space serializes only the namespaces its pages list (`PRO_MESSAGES`). This
 * reads each page's imports, follows them into the client modules (a `"use client"` file and
 * everything it imports), and checks the page lists every namespace those read with
 * `useTranslations`: a client component added to a page without its messages fails here, not
 * as a raw key in the browser.
 */

const SRC = fileURLToPath(new URL("../..", import.meta.url));
const PRO_PAGES = join(SRC, "app", "[locale]", "pro");

const IMPORT = /(?:^|\n)\s*(?:import|export)\s+(?!type\b)(?:[^"';]*?\sfrom\s+)?["']([^"']+)["']/g;
const DYNAMIC_IMPORT = /\bimport\(\s*["']([^"']+)["']\s*\)/g;
const USE_TRANSLATIONS = /\buseTranslations(?:<[^>]*>)?\(\s*(?:["']([^"']*)["'])?\s*\)/g;

function resolveImport(specifier: string, from: string): string | undefined {
	let base: string;
	if (specifier.startsWith("~/")) base = join(SRC, specifier.slice(2));
	else if (specifier.startsWith(".")) base = resolve(dirname(from), specifier);
	else return undefined;
	return [base, `${base}.tsx`, `${base}.ts`, join(base, "index.tsx"), join(base, "index.ts")].find(
		(candidate) => existsSync(candidate) && statSync(candidate).isFile(),
	);
}

type Module = { client: boolean; imports: string[]; namespaces: string[] };
const modules = new Map<string, Module>();

function read(file: string): Module {
	const known = modules.get(file);
	if (known) return known;
	const source = readFileSync(file, "utf8");
	const specifiers = [...source.matchAll(IMPORT), ...source.matchAll(DYNAMIC_IMPORT)].map(
		(match) => match[1] ?? "",
	);
	const module: Module = {
		client: /^(?:\s*\/\/[^\n]*\n)*\s*["']use client["']/.test(source),
		imports: specifiers.flatMap((specifier) => resolveImport(specifier, file) ?? []),
		// `useTranslations()` reads the whole catalogue: "" covers nothing but itself.
		namespaces: [...source.matchAll(USE_TRANSLATIONS)].map((match) => match[1] ?? ""),
	};
	if (/\buseMessages\(/.test(source)) module.namespaces.push("");
	modules.set(file, module);
	return module;
}

/** The namespaces the client modules a page renders read, with the module reading each. */
function clientNamespaces(page: string): Map<string, string> {
	const found = new Map<string, string>();
	const seen = new Set<string>();
	const stack: [string, boolean][] = [[page, false]];
	for (let next = stack.pop(); next; next = stack.pop()) {
		const [file, inClient] = next;
		const key = `${file}:${inClient}`;
		if (seen.has(key)) continue;
		seen.add(key);
		const module = read(file);
		const client = inClient || module.client;
		if (client) {
			for (const namespace of module.namespaces) {
				if (!found.has(namespace)) found.set(namespace, relative(SRC, file));
			}
		}
		for (const dependency of module.imports) stack.push([dependency, client]);
	}
	return found;
}

/** What a page passes: the `PRO_MESSAGES` entries it names, and the shell's own if it has one. */
function listedNamespaces(page: string): string[] {
	const source = readFileSync(page, "utf8");
	const keys = new Set(
		[...source.matchAll(/\bPRO_MESSAGES\.(\w+)/g)].map((match) => match[1] as string),
	);
	// A structure's pages have the shell through their own frame.
	if (/<(?:ProShell|StructurePage)\b/.test(source)) keys.add("shell");
	return [...keys].flatMap((key) => {
		const entry = (PRO_MESSAGES as Record<string, readonly string[]>)[key];
		if (!entry) throw new Error(`${relative(SRC, page)}: no PRO_MESSAGES.${key}`);
		return entry;
	});
}

const covers = (listed: readonly string[], namespace: string) =>
	listed.some((path) => namespace === path || namespace.startsWith(`${path}.`));

function pages(dir: string): string[] {
	return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
		const path = join(dir, entry.name);
		if (entry.isDirectory()) return pages(path);
		return entry.name === "page.tsx" ? [path] : [];
	});
}

describe("the practitioner space's client messages", () => {
	const all = pages(PRO_PAGES);

	it("finds the pages", () => {
		expect(all.length).toBeGreaterThan(20);
	});

	it.each(all.map((page) => [relative(PRO_PAGES, page), page]))(
		"%s lists every namespace its client components read",
		(_name, page) => {
			const listed = listedNamespaces(page);
			const missing = [...clientNamespaces(page)]
				.filter(([namespace]) => !covers(listed, namespace))
				.map(([namespace, file]) => `${namespace || "(the whole catalogue)"} (${file})`);
			expect(missing).toEqual([]);
		},
	);

	it("names namespaces the catalogue has, and none of the legal pages", () => {
		const catalog = messagesFor("en");
		for (const [key, namespaces] of Object.entries(PRO_MESSAGES)) {
			for (const namespace of namespaces) {
				expect(Object.keys(pickMessages(catalog, [namespace])), `${key}: ${namespace}`).toEqual([
					namespace.split(".")[0],
				]);
				expect(namespace, key).not.toMatch(
					/^(Privacy|Terms|Data|LegalNotice|Impressum|Accessibility)/,
				);
			}
		}
	});

	it("keeps the sign-in and sign-up messages small", () => {
		for (const key of ["signIn", "signUp"] as const) {
			const size = JSON.stringify(pickMessages(messagesFor("fr"), PRO_MESSAGES[key])).length;
			expect(size, key).toBeLessThan(20_000);
		}
	});
});
