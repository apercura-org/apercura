import { finland } from "@apercura/core/country";
import { FI_DEFAULT_PROFESSIONS } from "@apercura/core/taxonomy";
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
 * The Finnish pages (`/fi/oikeudelliset-tiedot`, `/fi/tietosuoja`, `/fi/kayttoehdot`,
 * `/fi/saavutettavuus`, `/fi/aineisto`), written for Finnish law. The legal notice gives what
 * section 176 of the Act on Electronic Communications Services (laki sähköisen viestinnän
 * palveluista, 917/2014) asks of a service provider: its name, address and contact details, e-mail
 * included, its register and business id, and its VAT number when it has one; the hosting provider
 * appears among the processors of the privacy page. The legal notice also says why Finland has no
 * booking (Act 784/2021 on client data and Kanta) and how the pages stay factual (Consumer
 * Protection Act, chapter 2). The data page says the Finnish Service Catalogue's data is CC0 1.0
 * and Statistics Finland's places CC BY 4.0, with their credit.
 */

/** The Office of the Data Protection Ombudsman (Tietosuojavaltuutetun toimisto), the supervisory authority. */
const SUPERVISORY_AUTHORITY = "https://tietosuoja.fi/";

/** The Finnish Service Catalogue's dedication (CC0 1.0), its full legal code. */
const CC0_LEGALCODE = "https://creativecommons.org/publicdomain/zero/1.0/legalcode";

/** The Finnish Service Catalogue's dataset on avoindata.fi, where its licence is stated. */
const PTV_DATASET =
	finland.registries.find((source) => source.id === "fi-ptv")?.url ?? CC0_LEGALCODE;

/** The licence of each Finnish source, as the data page names it. */
const LICENCE_OF: Readonly<Record<string, "cc0" | "ccBy">> = {
	"fi-ptv": "cc0",
	"fi-tilastokeskus": "ccBy",
	geonames: "ccBy",
};

export const finlandLegal: MarketLegal = {
	status: () => getImportStatus("fi"),
	pages: {
		legal: {
			namespace: "LegalNoticeFi",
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
					id: "palvelun-tarjoaja",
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
				{ id: "palvelu", prose: "service" },
				{ id: "ajanvaraus", prose: "booking" },
				{
					id: "vastaava",
					prose: "editor",
					blocks: [facts({ label: "fields.editor", fact: "publicationDirector" })],
				},
				{ id: "sisalto", prose: "liability" },
				{ id: "markkinointi", prose: "advertising" },
				{
					id: "koodi-ja-tiedot",
					prose: "ip",
					blocks: [{ kind: "link", to: "/donnees", label: "dataLink" }],
				},
				{ id: "tila", prose: "review", draftOnly: true },
			],
		},
		privacy: {
			namespace: "PrivacyFi",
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
								finland.registries.map((source) => ({
									id: source.id,
									name: source.name,
									publisher: source.publisher,
									url: source.url,
									lang: "fi",
									attribution: { text: source.attribution ?? "", lang: "fi" },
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
							{ label: "fields.authority", value: "authorityAddress", lang: "fi" },
						),
						{ kind: "external", href: SUPERVISORY_AUTHORITY, label: "authorityLink" },
					],
				},
				{ id: "changes", prose: "changes" },
			],
		},
		terms: {
			namespace: "TermsFi",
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
					blocks: [{ kind: "link", to: "/donnees", label: { ns: "DataFi", key: "title" } }],
				},
				{ id: "liability", prose: "liability" },
				{ id: "code-and-data", prose: "ip" },
				{ id: "law", prose: "law", blocks: [contactFacts()] },
			],
		},
		accessibility: {
			namespace: "AccessibilityFi",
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
			namespace: "DataFi",
			sections: [
				statusSection(),
				sourcesSection(
					sourcesTable((ctx) => [
						...finland.registries.map((source) => ({
							...registryRow(
								ctx,
								source,
								{
									name: ctx.t(`sources.${LICENCE_OF[source.id] ?? "cc0"}`),
									href: source.licenceUrl ?? CC0_LEGALCODE,
								},
								source.attribution ? { text: source.attribution, lang: "fi" } : null,
							),
							lang: "fi",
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
									href: CC0_LEGALCODE,
									label: "licence.licenceLink",
									inline: true,
								},
								{ kind: "external", href: PTV_DATASET, label: "licence.datasetLink", inline: true },
							],
						},
					],
				}),
				dataSection("coverage", "coverage", {
					blocks: [
						{
							kind: "list",
							heading: "coverage.kindsLabel",
							items: FI_DEFAULT_PROFESSIONS.map((profession) => `coverage.kinds.${profession}`),
						},
					],
				}),
				dataSection("identifiers", "identifiers", { list: true }),
				...formSections(),
			],
		},
	},
};
