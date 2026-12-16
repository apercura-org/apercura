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
import {
	ALL_MODULES_PARAM,
	modulesOf,
	modulesParam,
	PUBLIC_MODULES,
	type PublicModule,
} from "~/lib/public-modules";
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
		patientmessages: "messages-des-patients",
		sms: "rappels-par-sms",
		voice: "assistant-telephonique",
		video: "consultations-video",
		rounds: "tournees-a-domicile",
		alerts: "alertes-nouveaux-patients",
		billing: "services-payants",
		territories: "territoires",
		opendata: "donnees-ouvertes",
	},
	terms: {
		locum: "remplacements",
		contracts: "contrats-de-remplacement",
		openings: "collaborations",
		messaging: "messages-entre-professionnels",
		voice: "assistant-telephonique",
		sms: "rappels-par-sms",
		video: "consultations-video",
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
		// Two modules replace a text instead of adding one: it is printed while they are off.
		const replacing: readonly PublicModule[] = ["agendas", "billing"];
		const others = PUBLIC_MODULES.filter((module) => !replacing.includes(module));
		for (const kind of ["privacy", "terms"] as const) {
			for (const modules of [PUBLIC_MODULES, others]) {
				for (const hdsHost of [null, "Hébergeur Exemple"]) {
					const sections = await printed(kind, modules, { language, hdsHost });
					for (const text of [...sections.values()].flat()) shown.add(text);
				}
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

	it("reads the same while the modules it does not speak of are on", async () => {
		const none = await printed(kind, []);
		const silent: PublicModule[] =
			kind === "terms"
				? PUBLIC_MODULES.filter((module) => !(module in SECTIONS.terms) && module !== "billing")
				: // Parts of another module, which says nothing without it.
					["push", "google", "microsoft", "corrections", "agendas"];
		for (const module of silent) {
			const alone = await printed(kind, [module]);
			// Who receives the data and where is tested below; these modules are never on alone.
			for (const id of ["destinataires", "transferts"]) {
				alone.delete(id);
				none.delete(id);
			}
			expect([...alone], module).toEqual([...none]);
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
		const { openData, ...byModule } = privacy.recipients;
		for (const [module, { body }] of Object.entries({ ...byModule, opendata: openData })) {
			expect(await section("destinataires", [module as PublicModule]), module).toEqual([
				...always,
				...body,
			]);
		}
		const told = new Set([...Object.keys(byModule), "opendata"]);
		// Nobody new receives their data: the practice's own team, or the public of the page.
		for (const module of PUBLIC_MODULES.filter((name) => !told.has(name))) {
			expect(await section("destinataires", [module]), module).toEqual(always);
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

	it("says of a calendar account only where its company's credentials are there", async () => {
		const google = privacy.calendar.google.body;
		const microsoft = privacy.calendar.microsoft.body;
		const link = await section("agenda-personnel", ["calendar"]);
		expect(await section("agenda-personnel", ["calendar", "google"])).toEqual([...link, ...google]);
		expect(await section("agenda-personnel", ["calendar", "google", "microsoft"])).toEqual([
			...link,
			...google,
			...microsoft,
		]);
		const { calendar, google: toGoogle, microsoft: toMicrosoft } = privacy.transfers;
		const transfers = await section("transferts", ["calendar", "google"]);
		expect(transfers).toEqual(expect.arrayContaining([calendar, toGoogle]));
		expect(transfers).not.toContain(toMicrosoft);
	});

	it("says of the transfers made for the phone assistant and the paid services", async () => {
		for (const module of ["voice", "billing"] as const) {
			const transfers = await section("transferts", [module]);
			expect(transfers).toContain(privacy.transfers[module]);
			expect(transfers.join(" ")).not.toContain("Aucun ");
		}
	});

	it("says of the claim by a letter, and of the corrections, under what they are part of", async () => {
		const accounts = await section("comptes", []);
		expect(await section("comptes", ["letters"])).toEqual([...accounts, ...privacy.letters.body]);
		const locum = await section("remplacements", ["locum"]);
		const corrected = await section("remplacements", ["locum", "corrections"]);
		const [correction = ""] = privacy.locum.corrections.body;
		expect(corrected.filter((text) => text !== correction)).toEqual(locum);
		expect(corrected[corrected.indexOf(correction) + 1]).toBe(privacy.locum.handover.heading);
	});

	it("says an establishment reads no agenda only while it runs none", async () => {
		const { structures } = privacy;
		expect(await section("structures", ["structures"])).toEqual([
			structures.heading,
			structures.data,
			structures.purpose,
			structures.retention,
		]);
		expect(await section("structures", ["structures", "agendas"])).toEqual([
			structures.heading,
			structures.data,
			structures.purposeWithAgendas,
			structures.retention,
			...structures.agendas.body,
		]);
	});

	it("says of the professional API what is open, and of the objection with either", async () => {
		const { api, optout } = privacy;
		const read = (modules: PublicModule[]) => section("api-professionnelle", modules);
		expect(await read([])).toEqual([]);
		expect(await read(["api"])).toEqual([api.heading, ...api.given.body]);
		expect(await read(["apipage"])).toEqual([api.heading, ...api.requests.body]);
		expect(await read(["api", "apipage"])).toEqual([
			api.heading,
			...api.given.body,
			...api.requests.body,
		]);
		const objection = [optout.heading, ...optout.body];
		expect(await section("demarchage-commercial", [])).toEqual([]);
		expect(await section("demarchage-commercial", ["api"])).toEqual(objection);
		expect(await section("demarchage-commercial", ["apipage"])).toEqual(objection);
	});

	it.each(LANGUAGES)("refers in %s to sections by the heading they have", (language) => {
		const { LegalModules, PrivacyPage } = CATALOGS[language];
		const { rights, objection } = PrivacyPage.sections;
		expect(LegalModules.privacy.territories.body.join(" ")).toContain(rights.heading);
		expect(LegalModules.privacy.openData.body.join(" ")).toContain(objection.heading);
	});

	it("says where health data is hosted only with an HDS host, in every language", () => {
		for (const language of LANGUAGES) {
			const { hosting, hostingHds } = CATALOGS[language].LegalModules.privacy.transfers;
			expect(hosting, language).not.toMatch(/France|Frankreich|Francia|HDS/);
			expect(hostingHds, language).toMatch(/France|Frankreich|Francia/);
		}
	});
});

describe("what the terms say of the price", () => {
	const { account } = fr.LegalModules.terms;
	const read = async (modules: PublicModule[]) =>
		(await printed("terms", modules)).get("compte-et-gratuite");

	it("is that everything is free, except the options billed on use where billing is on", async () => {
		expect(await read([])).toEqual([account.heading, ...account.free, ...account.body]);
		expect(await read(["voice", "sms"])).toEqual(await read([]));
		expect(await read(["billing"])).toEqual([account.heading, ...account.paid, ...account.body]);
	});
});

describe("the copies of the pages", () => {
	it("have a segment read back as the modules it names, short enough for a folder", () => {
		for (const module of PUBLIC_MODULES) {
			expect(module).toMatch(/^[a-z]+$/);
			expect(modulesOf(modulesParam([module]))).toEqual([module]);
		}
		expect(modulesOf(ALL_MODULES_PARAM)).toEqual(PUBLIC_MODULES);
		// The longest name of a file or folder, where the page cache keeps each copy.
		expect(Buffer.byteLength(ALL_MODULES_PARAM)).toBeLessThanOrEqual(255);
	});
});
