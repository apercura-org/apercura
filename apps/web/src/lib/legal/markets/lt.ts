import { lithuania } from "@apercura/core/country";
import { LT_DEFAULT_PROFESSIONS } from "@apercura/core/taxonomy";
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
	mapRow,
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
 * The Lithuanian pages (`/lt/teisine-informacija`, `/lt/privatumas`, `/lt/naudojimo-salygos`,
 * `/lt/prieinamumas`, `/lt/duomenys`), written for Lithuanian law. The legal information names no
 * hosting provider section: Lithuanian law asks an information society service for its own
 * identification (Law on Information Society Services, No. X-614, article 6); the hosting provider
 * appears among the processors of the privacy page.
 */

/**
 * The complaint page of the State Data Protection Inspectorate (Valstybinė duomenų apsaugos
 * inspekcija, VDAI), found 2026-11-27.
 */
const VDAI_COMPLAINT = "https://vdai.lrv.lt/lt/veiklos-sritys-1/skundu-nagrinejimas/";

/**
 * The Lithuanian text of the CC BY 4.0 licence both sources are published under, as data.gov.lt
 * links it.
 */
const CC_BY_LT = "https://creativecommons.org/licenses/by/4.0/deed.lt";

export const lithuaniaLegal: MarketLegal = {
	status: () => getImportStatus("lt"),
	pages: {
		legal: {
			namespace: "LegalNoticeLt",
			mark: "draft",
			noteFacts: [
				"publisherName",
				"publisherLegalForm",
				"publisherAddress",
				"publisherPhone",
				"contactEmail",
				"publisherRegistration",
				"publicationDirector",
			],
			sections: [
				{ id: "provider", prose: "provider", blocks: [providerFacts] },
				{ id: "service", prose: "service" },
				{
					id: "editor",
					prose: "editor",
					blocks: [facts({ label: "fields.editor", fact: "publicationDirector" })],
				},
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
			namespace: "PrivacyLt",
			mark: "draft",
			noteFacts: PRIVACY_FACTS,
			sections: [
				{ id: "controller", prose: "controller", blocks: [controllerFacts] },
				{ id: "directory", prose: "directory" },
				{ id: "people", prose: "people" },
				{ id: "sources", prose: "sources", blocks: [registryList(lithuania.registries)] },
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
						{ kind: "external", href: VDAI_COMPLAINT, label: "authorityLink" },
					],
				},
				{ id: "changes", prose: "changes" },
			],
		},
		terms: {
			namespace: "TermsLt",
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
					blocks: [{ kind: "link", to: "/donnees", label: { ns: "DataLt", key: "title" } }],
				},
				{ id: "liability", prose: "liability" },
				{ id: "code-and-data", prose: "ip" },
				{ id: "law", prose: "law", blocks: [contactFacts()] },
			],
		},
		accessibility: {
			namespace: "AccessibilityLt",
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
			namespace: "DataLt",
			sections: [
				statusSection(),
				sourcesSection(
					sourcesTable((ctx) => [
						...lithuania.registries.map((source) =>
							registryRow(ctx, source, {
								name: ctx.t("sources.ccBy"),
								href: source.licenceUrl ?? LINKS.ccBy4,
							}),
						),
						mapRow(ctx),
						postcodesRow(ctx),
					]),
					[
						{
							kind: "subsection",
							heading: "sources.citationHeading",
							blocks: [
								{ kind: "paragraph", text: "sources.citation", lang: "lt", small: true },
								{
									kind: "external",
									href: CC_BY_LT,
									label: "sources.licenceTerms",
									inline: true,
								},
							],
						},
					],
				),
				dataSection("coverage", "coverage", {
					blocks: [
						{
							kind: "list",
							heading: "coverage.kindsLabel",
							// The kinds of institution listed, in the taxonomy's order (most specific first).
							items: LT_DEFAULT_PROFESSIONS.map((profession) => `coverage.kinds.${profession}`),
						},
					],
				}),
				dataSection("identifiers", "identifiers", { list: true }),
				...formSections(),
			],
		},
	},
};
