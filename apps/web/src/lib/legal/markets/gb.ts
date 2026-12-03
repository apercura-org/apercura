import { GB_NATIONS, unitedKingdom } from "@apercura/core/country";
import type { MarketLegal } from "~/lib/legal/pages";
import { LINKS } from "~/lib/links";
import { getImportStatus } from "~/server/queries/registry";
import {
	audienceSection,
	contactFacts,
	controllerFacts,
	dataSection,
	errorLogsSection,
	facts,
	formSections,
	hostFacts,
	mapRow,
	NOTICE_FACTS,
	noTrackingSection,
	PRIVACY_FACTS,
	postcodesRow,
	providerFacts,
	recipientFacts,
	registryList,
	registryRow,
	serviceFacts,
	sourcesSection,
	sourcesTable,
	statementFacts,
	statusSection,
	TERMS_FACTS,
} from "./shared";

/*
 * The UK's pages (`/gb/legal-notice`…), written for UK law: the Electronic Commerce (EC
 * Directive) Regulations 2002 (reg. 6), UK GDPR articles 13, 14 and 21 with the ICO, a
 * directory without booking, a WCAG 2.2 AA statement, and the sources under the OGL v3.0.
 */
export const unitedKingdomLegal: MarketLegal = {
	status: () => getImportStatus("gb"),
	pages: {
		legal: {
			namespace: "LegalNoticeGb",
			mark: "draft",
			noteFacts: NOTICE_FACTS,
			sections: [
				{ id: "provider", prose: "provider", blocks: [providerFacts] },
				{ id: "service", prose: "service" },
				{
					id: "editor",
					prose: "editor",
					blocks: [facts({ label: "fields.editor", fact: "publicationDirector" })],
				},
				{ id: "hosting", prose: "hosting", blocks: [hostFacts] },
				{ id: "content", prose: "liability" },
				{
					id: "code-and-data",
					prose: "ip",
					blocks: [{ kind: "link", to: "/donnees", label: "dataLink" }],
				},
				{ id: "status", prose: "review", draftOnly: true },
			],
		},
		privacy: {
			namespace: "PrivacyGb",
			mark: "draft",
			noteFacts: PRIVACY_FACTS,
			sections: [
				{ id: "controller", prose: "controller", blocks: [controllerFacts] },
				{ id: "directory", prose: "directory" },
				{ id: "people", prose: "people" },
				{ id: "sources", prose: "sources", blocks: [registryList(unitedKingdom.registries)] },
				{ id: "legitimate-interests", prose: "balancing" },
				{
					id: "objection",
					prose: "objection",
					blocks: [{ kind: "link", to: "/donnees", hash: "remove", label: "objectLink" }],
				},
				{ id: "accounts", prose: "accounts" },
				{ id: "requests", prose: "requests" },
				{ id: "technical", prose: "technical" },
				noTrackingSection(),
				audienceSection(),
				errorLogsSection(),
				{ id: "recipients", prose: "recipients", blocks: [recipientFacts] },
				{ id: "transfers", prose: "transfers" },
				{ id: "automated", prose: "automated" },
				{
					id: "rights",
					prose: "rights",
					blocks: [
						contactFacts("fields.email"),
						{ kind: "external", href: LINKS.icoComplaint, label: "icoLink" },
					],
				},
				{ id: "changes", prose: "changes" },
			],
		},
		terms: {
			namespace: "TermsGb",
			mark: "draft",
			noteFacts: TERMS_FACTS,
			sections: [
				{ id: "service", prose: "service", blocks: [serviceFacts] },
				{ id: "content", prose: "content" },
				{ id: "health", prose: "health" },
				{ id: "practices", prose: "practices" },
				{
					id: "removal",
					prose: "removal",
					blocks: [{ kind: "link", to: "/donnees", label: { ns: "DataGb", key: "title" } }],
				},
				{ id: "liability", prose: "liability" },
				{ id: "code-and-data", prose: "ip" },
				{ id: "law", prose: "law", blocks: [contactFacts()] },
			],
		},
		accessibility: {
			namespace: "AccessibilityGb",
			mark: "audit",
			noteFacts: ["contactEmail"],
			sections: [
				{ id: "scope", prose: "scope" },
				{ id: "status", prose: "status", blocks: [statementFacts] },
				{ id: "tests", prose: "tests" },
				{ id: "pending", prose: "pending" },
				{ id: "feedback", prose: "feedback", blocks: [contactFacts()] },
			],
		},
		data: {
			namespace: "DataGb",
			sections: [
				statusSection(),
				sourcesSection(
					sourcesTable((ctx) => [
						...unitedKingdom.registries.map((source) =>
							registryRow(ctx, source, {
								name: ctx.t("sources.ogl"),
								href: source.licenceUrl ?? LINKS.ogl,
							}),
						),
						mapRow(ctx),
						postcodesRow(ctx),
					]),
				),
				dataSection("nations", "coverage", {
					blocks: [
						facts(
							...Object.entries(GB_NATIONS).map(([code, name]) => ({
								label: { literal: name },
								value: `coverage.nations.${code}`,
							})),
						),
					],
				}),
				dataSection("identifiers", "identifiers", { list: true }),
				...formSections(),
			],
		},
	},
};
