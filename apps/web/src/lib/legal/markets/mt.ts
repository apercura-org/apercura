import { malta } from "@apercura/core/country";
import { MT_DEFAULT_PROFESSIONS } from "@apercura/core/taxonomy";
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
 * Malta's pages (`/mt/legal-notice`, `/mt/privacy`, `/mt/terms`, `/mt/accessibility`,
 * `/mt/data`), written for Maltese law: the information of the Electronic Commerce Act (Cap. 426,
 * article 8C), the GDPR with the Data Protection Act (Cap. 586) and the Information and Data
 * Protection Commissioner, a voluntary accessibility statement, and a data page that names every
 * source with its CC BY 4.0 credit, the rules on advertising and what is left out.
 */

/** The Information and Data Protection Commissioner's page for lodging a complaint. */
const IDPC_COMPLAINT = "https://idpc.org.mt/file-a-complaint/";

/** The register's record on the European data portal, harvested from data.gov.mt (its licence). */
const REGISTER_RECORD = "https://data.europa.eu/data/datasets/0dfe65b7-626f-49ef-ab09-6a6ab8a4db72";

export const maltaLegal: MarketLegal = {
	status: () => getImportStatus("mt"),
	pages: {
		legal: {
			namespace: "LegalNoticeMt",
			mark: "draft",
			noteFacts: NOTICE_FACTS,
			sections: [
				{ id: "provider", prose: "provider", blocks: [providerFacts] },
				{ id: "origin", prose: "origin" },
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
			namespace: "PrivacyMt",
			mark: "draft",
			noteFacts: PRIVACY_FACTS,
			sections: [
				{ id: "controller", prose: "controller", blocks: [controllerFacts] },
				{ id: "directory", prose: "directory" },
				{ id: "people", prose: "people" },
				{ id: "sources", prose: "sources", blocks: [registryList(malta.registries)] },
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
						{ kind: "external", href: IDPC_COMPLAINT, label: "idpcLink" },
						{ kind: "external", href: LINKS.cnilComplaint, label: "cnilLink" },
					],
				},
				{ id: "changes", prose: "changes" },
			],
		},
		terms: {
			namespace: "TermsMt",
			mark: "draft",
			noteFacts: TERMS_FACTS,
			sections: [
				{ id: "service", prose: "service", blocks: [serviceFacts] },
				{ id: "content", prose: "content" },
				{ id: "health", prose: "health" },
				{ id: "facilities", prose: "facilities" },
				{
					id: "removal",
					prose: "removal",
					blocks: [{ kind: "link", to: "/donnees", label: { ns: "DataMt", key: "title" } }],
				},
				{ id: "liability", prose: "liability" },
				{ id: "code-and-data", prose: "ip" },
				{ id: "law", prose: "law", blocks: [contactFacts()] },
			],
		},
		accessibility: {
			namespace: "AccessibilityMt",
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
			namespace: "DataMt",
			sections: [
				statusSection(),
				sourcesSection(
					sourcesTable((ctx) => [
						...malta.registries.map((source) =>
							registryRow(ctx, source, {
								name: ctx.t(
									source.id === "mt-osm" ? "sources.licences.odbl" : "sources.licences.ccBy",
								),
								href: source.licenceUrl ?? "https://creativecommons.org/licenses/by/4.0/",
							}),
						),
						mapRow(ctx, "sources.licences.odbl"),
						postcodesRow(ctx),
					]),
					[
						{
							kind: "subsection",
							id: "conditions",
							heading: "sources.conditionsHeading",
							blocks: [
								{ kind: "paragraphs", texts: { raw: "sources.conditions" } },
								{
									kind: "external",
									href: "/exports/mt-openstreetmap.csv",
									label: "sources.osmExport",
									inline: true,
								},
								{
									kind: "external",
									href: REGISTER_RECORD,
									label: "sources.termsText",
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
							items: (ctx) =>
								MT_DEFAULT_PROFESSIONS.map((profession) => ctx.t(`coverage.kinds.${profession}`)),
						},
					],
				}),
				dataSection("not-imported", "excluded", { list: true }),
				dataSection("fields-not-read", "unread", { list: true }),
				dataSection("locations", "locations"),
				dataSection("identifiers", "identifiers", { list: true }),
				...formSections(),
			],
		},
	},
};
