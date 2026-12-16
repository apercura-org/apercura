import { createFormatter } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import type { Locale } from "~/i18n/locales";
import { legalFacts } from "~/lib/legal";
import type {
	Block,
	LegalContext,
	LegalPageKind,
	Messages,
	SectionSpec,
	TextRef,
	TextsRef,
} from "~/lib/legal/pages";
import { PUBLIC_MODULES, type PublicModule } from "~/lib/public-modules";
import de from "../../../messages/de.json";
import en from "../../../messages/en.json";
import es from "../../../messages/es.json";
import fr from "../../../messages/fr.json";
import it_ from "../../../messages/it.json";
import { franceLegal } from "./markets/fr";

/*
 * What France's privacy notice and terms say of the modules of the practitioner space: each text
 * in every language the pages are in, printed where its module is on and nowhere else.
 */

vi.mock("~/server/queries/registry", () => ({ getRegistryStatus: async () => null }));
vi.mock("~/server/queries/swiss-coverage", () => ({ getSwissRegistries: async () => [] }));

const CATALOGS = { fr, en, de, es, it: it_ } as const;
type Language = keyof typeof CATALOGS;
const LANGUAGES = Object.keys(CATALOGS) as Language[];

/** Every text of a tree, by its dotted key (the paragraphs of a body by their place in it). */
function texts(tree: unknown, prefix = ""): [string, string][] {
	if (typeof tree === "string") return [[prefix, tree]];
	if (!tree || typeof tree !== "object") return [];
	return Object.entries(tree).flatMap(([key, value]) =>
		texts(value, prefix ? `${prefix}.${key}` : key),
	);
}

function context(
	language: Language,
	namespace: string,
	modules: readonly PublicModule[],
	hdsHost: string | null = null,
): LegalContext {
	const reader = (ns: string): Messages => {
		const read = (key: string) =>
			`${ns}.${key}`
				.split(".")
				.reduce<unknown>(
					(node, part) => (node as Record<string, unknown> | undefined)?.[part],
					CATALOGS[language],
				);
		const t = ((key: string) => {
			const value = read(key);
			if (typeof value !== "string") throw new Error(`${language}: no text at ${ns}.${key}`);
			return value;
		}) as Messages;
		t.raw = (key) => {
			const value = read(key);
			if (value === undefined) throw new Error(`${language}: nothing at ${ns}.${key}`);
			return value;
		};
		t.has = (key) => read(key) !== undefined;
		return t;
	};
	return {
		locale: language satisfies Locale,
		t: reader(namespace),
		messages: async (ns) => reader(ns),
		format: createFormatter({ locale: language, timeZone: "UTC" }),
		facts: legalFacts({}),
		env: { hdsHost, audience: true },
		modules,
		status: async () => null,
		importDate: (value) => value,
	};
}

async function textOf(ref: TextRef, ctx: LegalContext): Promise<string> {
	if (typeof ref === "string") return ctx.t(ref);
	if (typeof ref === "function") return ref(ctx);
	return "literal" in ref ? ref.literal : (await ctx.messages(ref.ns))(ref.key);
}

async function listOf(ref: TextsRef | undefined, ctx: LegalContext): Promise<string[]> {
	if (!ref) return [];
	if (typeof ref === "function") return ref(ctx);
	if (Array.isArray(ref)) return Promise.all(ref.map((item) => textOf(item, ctx)));
	return ctx.t.raw(ref.raw) as string[];
}

/** The paragraphs and headings of a block; facts and links say nothing of a module. */
async function blockTexts(block: Block, ctx: LegalContext): Promise<string[]> {
	if (block.kind === "paragraphs") return listOf(block.texts, ctx);
	if (block.kind !== "subsection") return [];
	return [
		...(block.heading ? [await textOf(block.heading, ctx)] : []),
		...(await Promise.all(block.blocks.map((child) => blockTexts(child, ctx)))).flat(),
	];
}

async function sectionTexts(section: SectionSpec, ctx: LegalContext): Promise<string[]> {
	const prose = typeof section.prose === "function" ? section.prose(ctx) : section.prose;
	const own: string[] = [];
	if (typeof prose === "string") {
		const { heading, body } = ctx.t.raw(`sections.${prose}`) as { heading: string; body: string[] };
		own.push(heading, ...body);
	} else if (!("raw" in prose)) {
		own.push(await textOf(prose.heading, ctx), ...(await listOf(prose.body, ctx)));
	}
	const blocks = await Promise.all((section.blocks ?? []).map((block) => blockTexts(block, ctx)));
	return [...own, ...blocks.flat()];
}

/** A page as it is printed with these modules on: the texts of each section, by anchor. */
async function printed(
	kind: LegalPageKind,
	modules: readonly PublicModule[],
	{ language = "fr", hdsHost = null }: { language?: Language; hdsHost?: string | null } = {},
): Promise<Map<string, string[]>> {
	const spec = franceLegal.pages[kind];
	const ctx = context(language, spec.namespace, modules, hdsHost);
	const sections = new Map<string, string[]>();
	for (const section of spec.sections) {
		if (section.when && !section.when(ctx)) continue;
		sections.set(section.id, await sectionTexts(section, ctx));
	}
	return sections;
}

/** The section each module has to itself. */
const SECTIONS = {
	privacy: {
		notifications: "notifications",
		calendar: "agenda-personnel",
		locum: "remplacements",
		contracts: "contrats-de-remplacement",
		openings: "collaborations",
		messaging: "messages-entre-professionnels",
		structures: "structures",
		sites: "sites-de-cabinet",
	},
	terms: {
		locum: "remplacements",
		contracts: "contrats-de-remplacement",
		openings: "collaborations",
		messaging: "messages-entre-professionnels",
	},
} as const satisfies Record<"privacy" | "terms", Partial<Record<PublicModule, string>>>;

describe("the texts of the modules", () => {
	it.each(LANGUAGES)("are complete in %s, under the keys of the English source", (language) => {
		const source = texts(en.LegalModules);
		const own = texts(CATALOGS[language].LegalModules);
		expect(own.map(([key]) => key)).toEqual(source.map(([key]) => key));
		for (const [index, [key, text]] of own.entries()) {
			expect(text.trim(), key).not.toBe("");
			// Nothing left in English; a heading may be the same word in two languages.
			if (language !== "en" && !key.endsWith("heading"))
				expect(text, key).not.toBe(source[index]?.[1]);
		}
	});

	it.each(LANGUAGES)("are all printed in %s once every module is on", async (language) => {
		const shown = new Set<string>();
		for (const kind of ["privacy", "terms"] as const) {
			for (const hdsHost of [null, "Hébergeur Exemple"]) {
				const sections = await printed(kind, PUBLIC_MODULES, { language, hdsHost });
				for (const text of [...sections.values()].flat()) shown.add(text);
			}
		}
		const missing = texts(CATALOGS[language].LegalModules).filter(([, text]) => !shown.has(text));
		expect(missing.map(([key]) => key)).toEqual([]);
	});

	it("keep the French punctuation from starting a line", () => {
		for (const [key, text] of texts(fr.LegalModules)) {
			expect(text, key).not.toMatch(/ [:;?!»]|« /);
			expect(text, key).not.toContain("'");
		}
	});
});

describe.each(["privacy", "terms"] as const)("the %s page", (kind) => {
	it("has the section of a module only while that module is on", async () => {
		const none = await printed(kind, []);
		for (const [module, id] of Object.entries(SECTIONS[kind])) {
			expect(none.has(id), `${id} with no module on`).toBe(false);
			const alone = await printed(kind, [module as PublicModule]);
			expect(alone.get(id)?.length, id).toBeGreaterThan(1);
			expect(
				[...alone.keys()].filter((section) => !none.has(section)),
				`with ${module} alone`,
			).toEqual([id]);
		}
	});

	it("has anchors of its own for every section", () => {
		const ids = franceLegal.pages[kind].sections.map(({ id }) => id);
		expect(new Set(ids).size).toBe(ids.length);
	});
});

describe("what the privacy notice adds to a section it always has", () => {
	const { privacy } = fr.LegalModules;
	const section = async (id: string, modules: PublicModule[], hdsHost: string | null = null) =>
		(await printed("privacy", modules, { hdsHost })).get(id) ?? [];

	it("says of the waiting list only where it is on", async () => {
		const [paragraph = ""] = privacy.waitlist.body;
		expect(paragraph).toContain("Liste d’attente");
		expect(await section("patients", [])).not.toContain(paragraph);
		expect(await section("patients", ["waitlist"])).toContain(paragraph);
	});

	it("says of the notifications on a device only where they can be sent", async () => {
		const [paragraph = ""] = privacy.push.body;
		expect(await section("notifications", ["notifications"])).not.toContain(paragraph);
		expect(await section("notifications", ["notifications", "push"])).toContain(paragraph);
	});

	it("names the recipients of the modules on, the browsers' push services among them", async () => {
		const always = await section("destinataires", []);
		for (const module of ["locum", "openings", "messaging", "push", "calendar"] as const) {
			expect(await section("destinataires", [module])).toEqual([
				...always,
				...privacy.recipients[module].body,
			]);
		}
		const push = privacy.recipients.push.body.join(" ");
		for (const company of ["Google", "Mozilla", "Apple", "Microsoft"]) {
			expect(push).toContain(company);
		}
	});

	it("says there is no transfer only while no module makes one", async () => {
		const { transfers, transfersHds } = fr.PrivacyPage.sections;
		expect(await section("transferts", ["locum", "openings"])).toEqual([
			transfers.heading,
			...transfers.body,
		]);
		expect(await section("transferts", [], "Hébergeur Exemple")).toEqual([
			transfersHds.heading,
			...transfersHds.body,
		]);
		const { hosting, hostingHds, push, calendar, changes } = privacy.transfers;
		expect(await section("transferts", ["push"])).toEqual([
			transfers.heading,
			hosting,
			push,
			changes,
		]);
		expect(await section("transferts", ["calendar", "push"], "Hébergeur Exemple")).toEqual([
			transfersHds.heading,
			hostingHds,
			push,
			calendar,
			changes,
		]);
	});

	it("says where health data is hosted only with an HDS host, in every language", () => {
		for (const language of LANGUAGES) {
			const { hosting, hostingHds } = CATALOGS[language].LegalModules.privacy.transfers;
			expect(hosting, language).not.toMatch(/France|Frankreich|Francia|HDS/);
			expect(hostingHds, language).toMatch(/France|Frankreich|Francia/);
		}
	});
});
