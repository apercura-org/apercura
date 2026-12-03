import { poland } from "@apercura/core/country";
import { PL_DEFAULT_PROFESSIONS } from "@apercura/core/taxonomy";
import type { MarketLegal } from "~/lib/legal/pages";
import { LINKS } from "~/lib/links";
import { polishAttribution, RPWDL_SOURCE_ID } from "~/lib/market";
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
	registryRow,
	serviceFacts,
	sourcesSection,
	sourcesTable,
	statementFacts,
	TERMS_FACTS,
} from "./shared";

/*
 * The Polish pages (`/pl/nota-prawna`, `/pl/prywatnosc`, `/pl/regulamin`, `/pl/dostepnosc`,
 * `/pl/dane`), written for Polish law: the information the Act of 18 July 2002 on providing
 * services by electronic means asks of a service provider (art. 5) and its terms (art. 8), the GDPR
 * with the Act of 10 May 2018 on personal data protection, and a voluntary accessibility statement
 * following the structure of the Act of 4 April 2019 (art. 10).
 */

/** The contact page of the President of the Personal Data Protection Office (UODO), checked 2026-11-27. */
const UODO_CONTACT = "https://uodo.gov.pl/pl/p/kontakt";

/**
 * The Act of 11 August 2021 on open data and the re-use of public sector information, whose
 * art. 15 ust. 1 pkt 1 sets RPWDL's condition (source, time of production, time of obtaining).
 */
const OPEN_DATA_ACT = "https://isap.sejm.gov.pl/isap.nsf/DocDetails.xsp?id=WDU20210001641";

/** The dates RPWDL's attribution states: the register's report (production) and the import (obtaining). */
async function rpwdlDates(): Promise<{ producedAt: string | null; obtainedAt: string | null }> {
	const status = await getImportStatus("pl");
	return { producedAt: status?.files.rpwdl ?? null, obtainedAt: status?.importedAt ?? null };
}

export const polandLegal: MarketLegal = {
	status: () => getImportStatus("pl"),
	pages: {
		legal: {
			namespace: "LegalNoticePl",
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
				{ id: "advertising", prose: "advertising" },
				{
					id: "code-and-data",
					prose: "ip",
					blocks: [{ kind: "link", to: "/donnees", label: "dataLink" }],
				},
				{ id: "status", prose: "review", draftOnly: true },
			],
		},
		privacy: {
			namespace: "PrivacyPl",
			mark: "draft",
			noteFacts: PRIVACY_FACTS,
			sections: [
				{ id: "controller", prose: "controller", blocks: [controllerFacts] },
				{ id: "directory", prose: "directory" },
				{ id: "people", prose: "people" },
				{
					id: "sources",
					prose: "sources",
					blocks: [
						{
							kind: "sourceList",
							items: async () => {
								const { producedAt, obtainedAt } = await rpwdlDates();
								return poland.registries.map((source) => ({
									id: source.id,
									name: source.name,
									publisher: source.publisher,
									url: source.url,
									attribution: {
										text: polishAttribution(source.id, producedAt, obtainedAt),
										lang: "pl",
									},
								}));
							},
						},
					],
				},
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
						{ kind: "external", href: UODO_CONTACT, label: "authorityLink" },
					],
				},
				{ id: "changes", prose: "changes" },
			],
		},
		terms: {
			namespace: "TermsPl",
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
					blocks: [{ kind: "link", to: "/donnees", label: { ns: "DataPl", key: "title" } }],
				},
				{ id: "technical", prose: "technical" },
				{ id: "unlawful", prose: "unlawful" },
				{ id: "complaints", prose: "complaints", blocks: [contactFacts()] },
				{ id: "liability", prose: "liability" },
				{ id: "code-and-data", prose: "ip" },
				{ id: "law", prose: "law", blocks: [contactFacts()] },
			],
		},
		accessibility: {
			namespace: "AccessibilityPl",
			mark: "audit",
			noteFacts: ["contactEmail"],
			sections: [
				{ id: "scope", prose: "scope" },
				{ id: "status", prose: "status", blocks: [statementFacts] },
				{ id: "tests", prose: "tests" },
				{ id: "pending", prose: "pending" },
				{ id: "other", prose: "other" },
				{ id: "feedback", prose: "feedback", blocks: [contactFacts()] },
			],
		},
		data: {
			namespace: "DataPl",
			sections: [
				{
					id: "updates",
					prose: { heading: "status.heading", body: ["status.body"] },
					blocks: [
						facts(
							{
								label: "status.importedAt",
								importDate: "importedAt",
								empty: "status.notImportedValue",
							},
							{
								// RPWDL's report date (the time of production), recorded by the import as its file's date.
								label: "status.producedAt",
								date: async () => (await rpwdlDates()).producedAt,
								empty: "status.notImportedValue",
							},
							{
								label: "status.checkedAt",
								importDate: "checkedAt",
								empty: "status.notImportedValue",
							},
						),
						{ kind: "importStatus" },
					],
				},
				sourcesSection(
					sourcesTable(async (ctx) => {
						const { producedAt, obtainedAt } = await rpwdlDates();
						return [
							...poland.registries.map((source) => {
								const attribution = polishAttribution(source.id, producedAt, obtainedAt);
								return registryRow(
									ctx,
									source,
									{ name: ctx.t("sources.ccBy"), href: source.licenceUrl ?? LINKS.ccBy4 },
									attribution ? { text: attribution } : null,
								);
							}),
							mapRow(ctx),
							postcodesRow(ctx),
						];
					}),
					[
						{
							kind: "subsection",
							heading: "sources.conditionsHeading",
							blocks: [
								{ kind: "paragraph", text: "sources.conditions" },
								{
									kind: "paragraph",
									text: async () => {
										const { producedAt, obtainedAt } = await rpwdlDates();
										return polishAttribution(RPWDL_SOURCE_ID, producedAt, obtainedAt);
									},
									lang: "pl",
									small: true,
								},
								{ kind: "paragraph", text: "sources.prgStatement" },
								{
									kind: "external",
									href: OPEN_DATA_ACT,
									label: "sources.openDataAct",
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
							items: PL_DEFAULT_PROFESSIONS.map((profession) => `coverage.kinds.${profession}`),
						},
					],
				}),
				dataSection("identifiers", "identifiers", { list: true }),
				...formSections(),
			],
		},
	},
};
