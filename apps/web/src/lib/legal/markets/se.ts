import { sweden } from "@apercura/core/country";
import { SE_DEFAULT_PROFESSIONS } from "@apercura/core/taxonomy";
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
 * The Swedish pages (`/se/juridisk-information`, `/se/integritet`, `/se/villkor`,
 * `/se/tillganglighet`, `/se/data`), written for Swedish law. The legal notice gives what section
 * 8 of the E-Commerce Act (lag 2002:562) asks of a service provider: its name, its address in its
 * state of establishment, its e-mail address, its registration and VAT numbers; the hosting
 * provider appears among the processors of the privacy page, without its location. The data page
 * says what is kept from the Swedish Medical Products Agency's register of licensed pharmacies
 * (CC BY 4.0) and from Västra Götalandsregionen's list of health centres (CC0 1.0), and why.
 */

/** The Swedish Authority for Privacy Protection (IMY), the supervisory authority (checked 2026-11-27). */
const SUPERVISORY_AUTHORITY = "https://www.imy.se/";

/** The Agency for Digital Government (DIGG), which supervises lag (2018:1937). */
const ACCESSIBILITY_AUTHORITY = "https://www.digg.se/";

/** The pharmacies' register, the dataset the CC BY 4.0 credit links to. */
const PHARMACIES = sweden.registries.find((source) => source.id === "se-apotek");

/** Creative Commons Attribution 4.0, in Swedish. */
const CC_BY_4 = PHARMACIES?.licenceUrl ?? "https://creativecommons.org/licenses/by/4.0/deed.sv";

/** The register of licensed pharmacies, as the credit links to it. */
const PHARMACIES_DATASET =
	PHARMACIES?.url ??
	"https://www.lakemedelsverket.se/sv/handel-med-lakemedel/apotek/sok-apotek-som-har-tillstand";

/** The licence of each Swedish source, as the data page names it. */
const LICENCE_OF: Readonly<Record<string, "ccBy" | "cc0">> = {
	"se-apotek": "ccBy",
	"se-vgr-vardcentraler": "cc0",
	"se-scb-granser": "cc0",
	geonames: "ccBy",
};

export const swedenLegal: MarketLegal = {
	status: () => getImportStatus("se"),
	pages: {
		legal: {
			namespace: "LegalNoticeSe",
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
					id: "tjansteleverantor",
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
				{ id: "tjansten", prose: "service" },
				{ id: "marknadsforing", prose: "marketing" },
				{
					id: "ansvarig",
					prose: "editor",
					blocks: [facts({ label: "fields.editor", fact: "publicationDirector" })],
				},
				{ id: "innehall", prose: "liability" },
				{
					id: "kod-och-data",
					prose: "ip",
					blocks: [{ kind: "link", to: "/donnees", label: "dataLink" }],
				},
				{ id: "status", prose: "review", draftOnly: true },
			],
		},
		privacy: {
			namespace: "PrivacySe",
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
								sweden.registries.map((source) => ({
									id: source.id,
									name: source.name,
									publisher: source.publisher,
									url: source.url,
									lang: "sv",
									attribution: { text: source.attribution ?? "", lang: "sv" },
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
							{ label: "fields.authority", value: "authorityAddress", lang: "sv" },
						),
						{ kind: "external", href: SUPERVISORY_AUTHORITY, label: "authorityLink" },
					],
				},
				{ id: "changes", prose: "changes" },
			],
		},
		terms: {
			namespace: "TermsSe",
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
					blocks: [{ kind: "link", to: "/donnees", label: { ns: "DataSe", key: "title" } }],
				},
				{ id: "liability", prose: "liability" },
				{ id: "code-and-data", prose: "ip" },
				{ id: "law", prose: "law", blocks: [contactFacts()] },
			],
		},
		accessibility: {
			namespace: "AccessibilitySe",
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
			namespace: "DataSe",
			sections: [
				statusSection(),
				sourcesSection(
					sourcesTable((ctx) => [
						...sweden.registries.map((source) => ({
							...registryRow(
								ctx,
								source,
								{
									name: ctx.t(`sources.${LICENCE_OF[source.id] ?? "cc0"}`),
									href: source.licenceUrl ?? CC_BY_4,
								},
								source.attribution ? { text: source.attribution, lang: "sv" } : null,
							),
							lang: "sv",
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
									href: CC_BY_4,
									label: "licence.licenceLink",
									inline: true,
								},
								{
									kind: "external",
									href: PHARMACIES_DATASET,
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
							items: SE_DEFAULT_PROFESSIONS.map((profession) => `coverage.kinds.${profession}`),
						},
					],
				}),
				dataSection("identifiers", "identifiers", { list: true }),
				...formSections(),
			],
		},
	},
};
