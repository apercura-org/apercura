import { cyprus } from "@apercura/core/country";
import { CY_DEFAULT_PROFESSIONS } from "@apercura/core/taxonomy";
import type { MarketLegal, SourceItem, SourceRow } from "~/lib/legal/pages";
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
	recipientFacts,
	registryRow,
	serviceFacts,
	sourcesSection,
	sourcesTable,
	statementFacts,
	statusSection,
	TERMS_FACTS,
} from "./shared";

/*
 * Cyprus's pages (`/cy/nomiki-dilosi`, `/cy/aporrito`, `/cy/oroi-chrisis`, `/cy/prosvasimotita`,
 * `/cy/dedomena`), written for Cypriot law: the legal notice gives what section 8 of Law
 * 156(I)/2004 on information society services and electronic commerce asks of a service provider
 * (the hosting provider appears among the processors of the privacy page, without its location);
 * the privacy notice follows the GDPR and Law 125(I)/2018 with the Commissioner for Personal Data
 * Protection; the data page says what is kept from the Ministry of Health's open lists and why,
 * under Creative Commons Attribution 4.0, and that the areas where the Government does not
 * exercise effective control are not covered.
 */

/** The Commissioner for Personal Data Protection, the supervisory authority (checked 2026-11-27). */
const SUPERVISORY_AUTHORITY = "https://www.dataprotection.gov.cy/";

/** The Commissioner for Administration and the Protection of Human Rights, the equality body. */
const ACCESSIBILITY_AUTHORITY = "https://www.ombudsman.gov.cy/";

/** Creative Commons Attribution 4.0, the licence of every Cypriot source. */
const CC_BY_4 =
	cyprus.registries[0]?.licenceUrl ?? "https://creativecommons.org/licenses/by/4.0/deed.el";

/** The national open data portal, where every list is published. */
const DATA_GOV_CY = "https://www.data.gov.cy/";

export const cyprusLegal: MarketLegal = {
	status: () => getImportStatus("cy"),
	pages: {
		legal: {
			namespace: "LegalNoticeCy",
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
				{
					id: "provider",
					prose: "provider",
					blocks: [
						facts(
							{ label: "fields.name", fact: "publisherName" },
							{ label: "fields.legalForm", fact: "publisherLegalForm" },
							{ label: "fields.registration", fact: "publisherRegistration" },
							{ label: "fields.address", fact: "publisherAddress" },
							{ label: "fields.phone", fact: "publisherPhone" },
							{ label: "fields.email", fact: "contactEmail", email: true },
							{ label: "fields.vatId", vatId: true },
						),
					],
				},
				{ id: "service", prose: "service" },
				{ id: "uniform-pages", prose: "marketing" },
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
			namespace: "PrivacyCy",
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
							// Every source's attribution, word for word, in Greek.
							items: () =>
								cyprus.registries.map(
									(source): SourceItem => ({
										id: source.id,
										name: source.name,
										publisher: source.publisher,
										url: source.url,
										lang: "el",
										attribution: source.attribution
											? { text: source.attribution, lang: "el" }
											: null,
									}),
								),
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
						facts(
							{ label: "fields.email", fact: "contactEmail", email: true },
							{ label: "fields.authority", value: "authorityAddress", lang: "el" },
						),
						{ kind: "external", href: SUPERVISORY_AUTHORITY, label: "authorityLink" },
					],
				},
				{ id: "changes", prose: "changes" },
			],
		},
		terms: {
			namespace: "TermsCy",
			mark: "draft",
			noteFacts: TERMS_FACTS,
			sections: [
				{ id: "service", prose: "service", blocks: [serviceFacts] },
				{ id: "content", prose: "content" },
				{ id: "health", prose: "health" },
				{ id: "providers", prose: "providers" },
				{
					id: "removal",
					prose: "removal",
					blocks: [{ kind: "link", to: "/donnees", label: { ns: "DataCy", key: "title" } }],
				},
				{ id: "liability", prose: "liability" },
				{ id: "code-and-data", prose: "ip" },
				{ id: "law", prose: "law", blocks: [contactFacts()] },
			],
		},
		accessibility: {
			namespace: "AccessibilityCy",
			mark: "audit",
			noteFacts: ["contactEmail"],
			sections: [
				{ id: "scope", prose: "scope" },
				{ id: "status", prose: "status", blocks: [statementFacts] },
				{ id: "tests", prose: "tests" },
				{ id: "pending", prose: "pending" },
				{
					id: "feedback",
					prose: "feedback",
					blocks: [
						contactFacts(),
						{ kind: "external", href: ACCESSIBILITY_AUTHORITY, label: "authorityLink" },
					],
				},
			],
		},
		data: {
			namespace: "DataCy",
			sections: [
				statusSection(),
				sourcesSection(
					sourcesTable((ctx) => [
						...cyprus.registries.map(
							(source): SourceRow => ({
								...registryRow(
									ctx,
									source,
									{ name: ctx.t("sources.ccBy"), href: source.licenceUrl ?? CC_BY_4 },
									source.attribution ? { text: source.attribution, lang: "el" } : null,
								),
								// The registries' names and publishers are in Greek.
								lang: "el",
							}),
						),
						mapRow(ctx),
						postcodesRow(ctx),
					]),
				),
				dataSection("licence", "licence", {
					list: true,
					blocks: [
						{
							kind: "subsection",
							heading: "licence.changesHeading",
							blocks: [
								{ kind: "paragraph", text: "licence.changes" },
								{ kind: "external", href: CC_BY_4, label: "licence.licenceLink", inline: true },
								{ kind: "external", href: DATA_GOV_CY, label: "licence.datasetLink", inline: true },
							],
						},
					],
				}),
				dataSection("coverage", "coverage", {
					blocks: [
						{
							kind: "list",
							heading: "coverage.kindsLabel",
							items: (ctx) =>
								CY_DEFAULT_PROFESSIONS.map((profession) => ctx.t(`coverage.kinds.${profession}`)),
						},
					],
				}),
				dataSection("identifiers", "identifiers", { list: true }),
				...formSections(),
			],
		},
	},
};
