import { transfersSection } from "~/lib/legal";
import type { Block, LegalContext, SectionSpec, TextRef, TextsRef } from "~/lib/legal/pages";
import type { PublicModule } from "~/lib/public-modules";

/*
 * What France's privacy notice and terms say of each module of the practitioner space. A module's
 * text is printed only where it is switched on (`ctx.modules`): a notice names the processing that
 * takes place, not the one the code could do. The legal basis of each purpose, to be confirmed by
 * the lawyer, is in docs/legal/records-of-processing.md.
 */

const NAMESPACE = "LegalModules" as const;

const isOn = (module: PublicModule) => (ctx: LegalContext) => ctx.modules.includes(module);

const heading = (key: string): TextRef => ({ ns: NAMESPACE, key: `${key}.heading` });

const body =
	(key: string): TextsRef =>
	async (ctx) =>
		(await ctx.messages(NAMESPACE)).raw(`${key}.body`) as string[];

/** Paragraphs of a section that is printed anyway, where the module is on. */
const modulePart = (key: string, module: PublicModule): Block => ({
	kind: "paragraphs",
	texts: async (ctx) =>
		isOn(module)(ctx) ? ((await ctx.messages(NAMESPACE)).raw(`${key}.body`) as string[]) : [],
});

/** A section, its parts under headings of their own, where its module is on (always without one). */
const section = (
	id: string,
	key: string,
	{ module, parts = [] }: { module?: PublicModule; parts?: string[] } = {},
): SectionSpec => ({
	id,
	prose: { heading: heading(key), body: body(key) },
	blocks: parts.map((part) => ({
		kind: "subsection",
		heading: heading(`${key}.${part}`),
		blocks: [{ kind: "paragraphs", texts: body(`${key}.${part}`) }],
	})),
	...(module ? { when: isOn(module) } : {}),
});

/** What the owner of a page states about their practice. */
export const ownerStatements = section("declarations-du-titulaire", "privacy.owner");

/** The waiting list, among what is said of patients. */
export const waitlistPart = modulePart("privacy.waitlist", "waitlist");

/** The modules of the practitioner space, after accounts and patients. */
export const privacyModules: SectionSpec[] = [
	{
		...section("notifications", "privacy.notifications", { module: "notifications" }),
		blocks: [modulePart("privacy.push", "push")],
	},
	section("agenda-personnel", "privacy.calendar", { module: "calendar" }),
	section("remplacements", "privacy.locum", {
		module: "locum",
		parts: ["missions", "messages", "statements", "handover", "students", "retention"],
	}),
	section("contrats-de-remplacement", "privacy.contracts", { module: "contracts" }),
	section("collaborations", "privacy.openings", { module: "openings" }),
	section("messages-entre-professionnels", "privacy.messaging", { module: "messaging" }),
	section("structures", "privacy.structures", { module: "structures" }),
	section("sites-de-cabinet", "privacy.sites", { module: "sites" }),
	section("chiffres-d-usage", "privacy.figures"),
];

/** Who else receives data, by module. */
export const recipientParts: Block[] = (
	["locum", "openings", "messaging", "push", "calendar"] as const
).map((module) => modulePart(`privacy.recipients.${module}`, module));

/** The modules whose data a company outside the European Union may carry. */
const TRANSFERRING = ["push", "calendar"] as const;

/** Transfers: none, unless a module hands data to a service the practitioner chose. */
export const transfers: SectionSpec = {
	id: "transferts",
	prose: {
		heading: (ctx) => ctx.t(`sections.${transfersSection(ctx.env.hdsHost)}.heading`),
		body: async (ctx) => {
			const modules = TRANSFERRING.filter((module) => isOn(module)(ctx));
			// Where health data is hosted is only said with an HDS-certified host.
			if (modules.length === 0)
				return ctx.t.raw(`sections.${transfersSection(ctx.env.hdsHost)}.body`) as string[];
			const t = await ctx.messages(NAMESPACE);
			return [
				t(ctx.env.hdsHost ? "privacy.transfers.hostingHds" : "privacy.transfers.hosting"),
				...modules.map((module) => t(`privacy.transfers.${module}`)),
				t("privacy.transfers.changes"),
			];
		},
	},
};

/** What each side commits to, after the terms for practitioners. */
export const termsModules: SectionSpec[] = [
	section("compte-et-gratuite", "terms.account"),
	section("remplacements", "terms.locum", {
		module: "locum",
		parts: ["practice", "substitute", "conduct", "statements"],
	}),
	section("contrats-de-remplacement", "terms.contracts", { module: "contracts" }),
	section("collaborations", "terms.openings", { module: "openings" }),
	section("messages-entre-professionnels", "terms.messaging", { module: "messaging" }),
];
