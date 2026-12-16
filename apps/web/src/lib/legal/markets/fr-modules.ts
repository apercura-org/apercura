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

/** A part of a section, under a heading of its own, and what other modules add to it. */
type Part = string | { part: string; more: Block[] };

/** A section, its parts under headings of their own, where its module is on (always without one). */
const section = (
	id: string,
	key: string,
	{ module, parts = [] }: { module?: PublicModule; parts?: Part[] } = {},
): SectionSpec => ({
	id,
	prose: { heading: heading(key), body: body(key) },
	blocks: parts.map((own) => {
		const { part, more } = typeof own === "string" ? { part: own, more: [] } : own;
		return {
			kind: "subsection",
			heading: heading(`${key}.${part}`),
			blocks: [{ kind: "paragraphs", texts: body(`${key}.${part}`) }, ...more],
		};
	}),
	...(module ? { when: isOn(module) } : {}),
});

/** What the owner of a page states about their practice. */
export const ownerStatements = section("declarations-du-titulaire", "privacy.owner");

/** The waiting list, among what is said of patients. */
export const waitlistPart = modulePart("privacy.waitlist", "waitlist");

/** Claiming a page by a letter, among what is said of accounts. */
export const lettersPart = modulePart("privacy.letters", "letters");

/** An establishment has no access to its practitioners' agendas, unless it runs the one they have there. */
const structures: SectionSpec = {
	id: "structures",
	prose: {
		heading: heading("privacy.structures"),
		body: async (ctx) => {
			const t = await ctx.messages(NAMESPACE);
			return [
				t("privacy.structures.data"),
				t(`privacy.structures.${isOn("agendas")(ctx) ? "purposeWithAgendas" : "purpose"}`),
				t("privacy.structures.retention"),
			];
		},
	},
	blocks: [modulePart("privacy.structures.agendas", "agendas")],
	when: isOn("structures"),
};

const API_MODULES = ["api", "apipage"] as const;
const anyApi = (ctx: LegalContext) => API_MODULES.some((module) => isOn(module)(ctx));

/** The professional API: what it gives, then the requests for a key where its page is open. */
const proApi: SectionSpec = {
	id: "api-professionnelle",
	prose: { heading: heading("privacy.api") },
	blocks: [modulePart("privacy.api.given", "api"), modulePart("privacy.api.requests", "apipage")],
	when: anyApi,
};

/** The modules, after accounts and patients: what patients and callers meet first. */
export const privacyModules: SectionSpec[] = [
	section("messages-des-patients", "privacy.patientMessages", { module: "patientmessages" }),
	section("rappels-par-sms", "privacy.sms", { module: "sms" }),
	section("assistant-telephonique", "privacy.voice", { module: "voice" }),
	section("consultations-video", "privacy.video", { module: "video" }),
	section("tournees-a-domicile", "privacy.rounds", { module: "rounds" }),
	section("alertes-nouveaux-patients", "privacy.alerts", { module: "alerts" }),
	{
		...section("notifications", "privacy.notifications", { module: "notifications" }),
		blocks: [modulePart("privacy.push", "push")],
	},
	{
		...section("agenda-personnel", "privacy.calendar", { module: "calendar" }),
		blocks: [
			modulePart("privacy.calendar.google", "google"),
			modulePart("privacy.calendar.microsoft", "microsoft"),
		],
	},
	section("remplacements", "privacy.locum", {
		module: "locum",
		parts: [
			"missions",
			"messages",
			{ part: "statements", more: [modulePart("privacy.locum.corrections", "corrections")] },
			"handover",
			"students",
			"retention",
		],
	}),
	section("contrats-de-remplacement", "privacy.contracts", { module: "contracts" }),
	section("collaborations", "privacy.openings", { module: "openings" }),
	section("messages-entre-professionnels", "privacy.messaging", { module: "messaging" }),
	structures,
	section("sites-de-cabinet", "privacy.sites", { module: "sites" }),
	section("services-payants", "privacy.billing", { module: "billing" }),
	section("territoires", "privacy.territories", { module: "territories" }),
	section("donnees-ouvertes", "privacy.openData", { module: "opendata" }),
	proApi,
	// The list is read before anyone is contacted about the API, and its form is on the same page.
	{ ...section("demarchage-commercial", "privacy.optout"), when: anyApi },
	section("chiffres-d-usage", "privacy.figures"),
];

/**
 * Who else receives data, by module. The lines about a calendar account complete the one about the
 * provider of a linked calendar, so they come right after it.
 */
export const recipientParts: Block[] = [
	modulePart("privacy.recipients.locum", "locum"),
	modulePart("privacy.recipients.openings", "openings"),
	modulePart("privacy.recipients.messaging", "messaging"),
	modulePart("privacy.recipients.agendas", "agendas"),
	modulePart("privacy.recipients.push", "push"),
	modulePart("privacy.recipients.calendar", "calendar"),
	modulePart("privacy.recipients.google", "google"),
	modulePart("privacy.recipients.microsoft", "microsoft"),
	modulePart("privacy.recipients.letters", "letters"),
	modulePart("privacy.recipients.sms", "sms"),
	modulePart("privacy.recipients.voice", "voice"),
	modulePart("privacy.recipients.billing", "billing"),
	modulePart("privacy.recipients.openData", "opendata"),
	modulePart("privacy.recipients.api", "api"),
];

/** The modules whose data a company outside the European Union may carry. */
const TRANSFERRING = ["push", "calendar", "google", "microsoft", "voice", "billing"] as const;

/** Transfers: none, unless a module hands data to a service the practitioner chose or turned on. */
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

/** The account: free, except for the options billed on use where billing is on. */
const account: SectionSpec = {
	id: "compte-et-gratuite",
	prose: {
		heading: heading("terms.account"),
		body: async (ctx) => {
			const t = await ctx.messages(NAMESPACE);
			const price = isOn("billing")(ctx) ? "paid" : "free";
			return [
				...(t.raw(`terms.account.${price}`) as string[]),
				...(t.raw("terms.account.body") as string[]),
			];
		},
	},
};

/** What each side commits to, after the terms for practitioners. */
export const termsModules: SectionSpec[] = [
	account,
	section("assistant-telephonique", "terms.voice", { module: "voice" }),
	section("rappels-par-sms", "terms.sms", { module: "sms" }),
	section("consultations-video", "terms.video", { module: "video" }),
	section("remplacements", "terms.locum", {
		module: "locum",
		parts: ["practice", "substitute", "conduct", "statements"],
	}),
	section("contrats-de-remplacement", "terms.contracts", { module: "contracts" }),
	section("collaborations", "terms.openings", { module: "openings" }),
	section("messages-entre-professionnels", "terms.messaging", { module: "messaging" }),
];
