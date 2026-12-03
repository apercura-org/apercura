import { norway } from "@apercura/core/country";
import { NO_DEFAULT_PROFESSIONS } from "@apercura/core/taxonomy";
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
 * The Norwegian pages (`/no/juridisk`, `/no/personvern`, `/no/vilkar`, `/no/tilgjengelighet`,
 * `/no/data`), written for Norwegian law. The legal notice gives what section 8 of the E-Commerce
 * Act (ehandelsloven) asks of a service provider: its name, address, e-mail and contact details,
 * its register and organisation number, and its VAT status; the hosting provider appears among the
 * processors of the privacy page, without its location. The data page says what is kept from the
 * Central Coordinating Register for Legal Entities and why, under the Norwegian Licence for Open
 * Government Data (NLOD 2.0).
 */

/** The Norwegian Data Protection Authority (Datatilsynet), the supervisory authority (checked 2026-11-27). */
const SUPERVISORY_AUTHORITY = "https://www.datatilsynet.no/";

/** The Authority for Universal Design of ICT (Tilsynet for universell utforming av IKT). */
const ACCESSIBILITY_AUTHORITY = "https://www.uutilsynet.no/";

/** The register's source, the dataset the licence asks to link to. */
const BRREG = norway.registries.find((source) => source.id === "no-brreg");

/** The Norwegian Licence for Open Government Data 2.0, in Norwegian. */
const NLOD_2 = BRREG?.licenceUrl ?? "https://data.norge.no/nlod/no/2.0";

/** The register's open data, as the credit links to it. */
const BRREG_DATASET =
	BRREG?.url ?? "https://data.brreg.no/enhetsregisteret/api/dokumentasjon/no/index.html";

/** The licence of each Norwegian source, as the data page names it. */
const LICENCE_OF: Readonly<Record<string, "nlod" | "ccBy">> = {
	"no-brreg": "nlod",
	"no-adresser": "ccBy",
	"no-kommuner": "ccBy",
	geonames: "ccBy",
};

export const norwayLegal: MarketLegal = {
	status: () => getImportStatus("no"),
	pages: {
		legal: {
			namespace: "LegalNoticeNo",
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
					id: "tjenesteyter",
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
				{ id: "tjenesten", prose: "service" },
				{ id: "markedsforing", prose: "marketing" },
				{
					id: "ansvarlig",
					prose: "editor",
					blocks: [facts({ label: "fields.editor", fact: "publicationDirector" })],
				},
				{ id: "innhold", prose: "liability" },
				{
					id: "kode-og-data",
					prose: "ip",
					blocks: [{ kind: "link", to: "/donnees", label: "dataLink" }],
				},
				{ id: "status", prose: "review", draftOnly: true },
			],
		},
		privacy: {
			namespace: "PrivacyNo",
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
								norway.registries.map((source) => ({
									id: source.id,
									name: source.name,
									publisher: source.publisher,
									url: source.url,
									lang: "nb",
									attribution: { text: source.attribution ?? "", lang: "nb" },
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
							{ label: "fields.authority", value: "authorityAddress", lang: "nb" },
						),
						{ kind: "external", href: SUPERVISORY_AUTHORITY, label: "authorityLink" },
					],
				},
				{ id: "changes", prose: "changes" },
			],
		},
		terms: {
			namespace: "TermsNo",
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
					blocks: [{ kind: "link", to: "/donnees", label: { ns: "DataNo", key: "title" } }],
				},
				{ id: "liability", prose: "liability" },
				{ id: "code-and-data", prose: "ip" },
				{ id: "law", prose: "law", blocks: [contactFacts()] },
			],
		},
		accessibility: {
			namespace: "AccessibilityNo",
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
			namespace: "DataNo",
			sections: [
				statusSection(),
				sourcesSection(
					sourcesTable((ctx) => [
						...norway.registries.map((source) => ({
							...registryRow(
								ctx,
								source,
								{
									name: ctx.t(`sources.${LICENCE_OF[source.id] ?? "ccBy"}`),
									href: source.licenceUrl ?? NLOD_2,
								},
								source.attribution ? { text: source.attribution, lang: "nb" } : null,
							),
							lang: "nb",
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
									href: NLOD_2,
									label: "licence.licenceLink",
									inline: true,
								},
								{
									kind: "external",
									href: BRREG_DATASET,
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
							items: NO_DEFAULT_PROFESSIONS.map((profession) => `coverage.kinds.${profession}`),
						},
					],
				}),
				dataSection("identifiers", "identifiers", { list: true }),
				...formSections(),
			],
		},
	},
};
