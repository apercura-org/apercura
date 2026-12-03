import { estonia } from "@apercura/core/country";
import { EE_DEFAULT_PROFESSIONS } from "@apercura/core/taxonomy";
import type { MarketLegal } from "~/lib/legal/pages";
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
 * The Estonian pages (`/ee/oigusteave`, `/ee/privaatsus`, `/ee/kasutustingimused`,
 * `/ee/ligipaasetavus`, `/ee/andmed`), written for Estonian law. The legal notice gives what
 * § 4(1) of the Information Society Services Act (infoühiskonna teenuse seadus, InfoTS) asks of a
 * service provider: its name, registry code and register, address and contact details, e-mail
 * included, and its VAT number when it has one; the hosting provider appears among the processors
 * of the privacy page. The data page says which licence covers the Estonian data as republished:
 * the Health Board's CC BY-NC-SA 3.0, which no other licence claim of the site covers.
 */

/** The Data Protection Inspectorate (Andmekaitse Inspektsioon), the supervisory authority (checked 2026-11-27). */
const SUPERVISORY_AUTHORITY = "https://www.aki.ee/";

/** The Health Board's licence (CC BY-NC-SA 3.0 Unported), its full legal code. */
const CC_BY_NC_SA_3_LEGALCODE = "https://creativecommons.org/licenses/by-nc-sa/3.0/legalcode";

/** The Health Board's dataset, the URI the licence asks to name. */
const MEDRE_DATASET =
	estonia.registries.find((source) => source.id === "ee-medre")?.url ?? CC_BY_NC_SA_3_LEGALCODE;

/** The licence of each Estonian source, as the data page names it. */
const LICENCE_OF: Readonly<Record<string, "ccByNcSa" | "cc0" | "maru" | "ccBy">> = {
	"ee-medre": "ccByNcSa",
	"ee-ravimiamet": "cc0",
	"ee-ads": "cc0",
	"ee-ehak": "maru",
	geonames: "ccBy",
};

export const estoniaLegal: MarketLegal = {
	status: () => getImportStatus("ee"),
	pages: {
		legal: {
			namespace: "LegalNoticeEe",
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
					id: "teenuse-osutaja",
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
				{ id: "teenus", prose: "service" },
				{ id: "tegevusload", prose: "licences" },
				{
					id: "vastutav",
					prose: "editor",
					blocks: [facts({ label: "fields.editor", fact: "publicationDirector" })],
				},
				{ id: "sisu", prose: "liability" },
				{
					id: "kood-ja-andmed",
					prose: "ip",
					blocks: [{ kind: "link", to: "/donnees", label: "dataLink" }],
				},
				{ id: "seis", prose: "review", draftOnly: true },
			],
		},
		privacy: {
			namespace: "PrivacyEe",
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
							items: () =>
								estonia.registries.map((source) => ({
									id: source.id,
									name: source.name,
									publisher: source.publisher,
									url: source.url,
									lang: "et",
									attribution: { text: source.attribution ?? "", lang: "et" },
								})),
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
							{ label: "fields.authority", value: "authorityAddress", lang: "et" },
						),
						{ kind: "external", href: SUPERVISORY_AUTHORITY, label: "authorityLink" },
					],
				},
				{ id: "changes", prose: "changes" },
			],
		},
		terms: {
			namespace: "TermsEe",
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
					blocks: [{ kind: "link", to: "/donnees", label: { ns: "DataEe", key: "title" } }],
				},
				{ id: "liability", prose: "liability" },
				{ id: "code-and-data", prose: "ip" },
				{ id: "law", prose: "law", blocks: [contactFacts()] },
			],
		},
		accessibility: {
			namespace: "AccessibilityEe",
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
			namespace: "DataEe",
			sections: [
				statusSection(),
				sourcesSection(
					sourcesTable((ctx) => [
						...estonia.registries.map((source) => ({
							...registryRow(
								ctx,
								source,
								{
									name: ctx.t(`sources.${LICENCE_OF[source.id] ?? "ccByNcSa"}`),
									href: source.licenceUrl ?? CC_BY_NC_SA_3_LEGALCODE,
								},
								source.attribution ? { text: source.attribution, lang: "et" } : null,
							),
							lang: "et",
						})),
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
								{
									kind: "external",
									href: CC_BY_NC_SA_3_LEGALCODE,
									label: "licence.licenceLink",
									inline: true,
								},
								{
									kind: "external",
									href: MEDRE_DATASET,
									label: "licence.datasetLink",
									inline: true,
								},
							],
						},
					],
				}),
				dataSection("coverage", "coverage", {
					blocks: [
						{
							kind: "list",
							heading: "coverage.kindsLabel",
							items: EE_DEFAULT_PROFESSIONS.map((profession) => `coverage.kinds.${profession}`),
						},
					],
				}),
				dataSection("identifiers", "identifiers", { list: true }),
				...formSections(),
			],
		},
	},
};
