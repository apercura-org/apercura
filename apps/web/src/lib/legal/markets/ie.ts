import { IE_HSE_ATLAS_DATE, ireland } from "@apercura/core/country";
import { IE_DEFAULT_PROFESSIONS } from "@apercura/core/taxonomy";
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
 * Ireland's pages (`/ie/legal-notice`, `/ie/privacy`, `/ie/terms`, `/ie/accessibility`,
 * `/ie/data`), written for Irish law, not the UK's: the information of S.I. No. 68 of 2003
 * (regulation 7), the GDPR with the Data Protection Act 2018 and the Data Protection Commission,
 * a voluntary accessibility statement, and a data page that names every register with its re-use
 * conditions, the PSI's clause on advertising word for word, and the date of each list (the
 * HSE's are a March 2020 snapshot).
 */

/** The Data Protection Commission's page for raising a concern (a complaint). */
const DPC_COMPLAINT =
	"https://www.dataprotection.ie/en/individuals/exercising-your-rights/raising-concern-commission";

/** The PSI's terms of use, whose re-use conditions HIQA's follow. */
const PSI_TERMS = "https://www.psi.ie/terms-use";

/** The file keys of the PSI's and HIQA's lists in the Irish import's `files` (their dates). */
const PSI_FILE = "psi";
const HIQA_FILE = "hiqa";

/** The licence of a source as the data page names it: the PSI's or HIQA's terms, else CC BY 4.0. */
function licenceKey(sourceId: string): "psi" | "hiqa" | "ccBy" {
	if (sourceId === "ie-psi") return "psi";
	if (sourceId === "ie-hiqa") return "hiqa";
	return "ccBy";
}

export const irelandLegal: MarketLegal = {
	status: () => getImportStatus("ie"),
	pages: {
		legal: {
			namespace: "LegalNoticeIe",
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
			namespace: "PrivacyIe",
			mark: "draft",
			noteFacts: PRIVACY_FACTS,
			sections: [
				{ id: "controller", prose: "controller", blocks: [controllerFacts] },
				{ id: "directory", prose: "directory" },
				{ id: "people", prose: "people" },
				{ id: "sources", prose: "sources", blocks: [registryList(ireland.registries)] },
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
						{ kind: "external", href: DPC_COMPLAINT, label: "dpcLink" },
						{ kind: "external", href: LINKS.cnilComplaint, label: "cnilLink" },
					],
				},
				{ id: "changes", prose: "changes" },
			],
		},
		terms: {
			namespace: "TermsIe",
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
					blocks: [{ kind: "link", to: "/donnees", label: { ns: "DataIe", key: "title" } }],
				},
				{ id: "liability", prose: "liability" },
				{ id: "code-and-data", prose: "ip" },
				{ id: "law", prose: "law", blocks: [contactFacts()] },
			],
		},
		accessibility: {
			namespace: "AccessibilityIe",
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
			namespace: "DataIe",
			sections: [
				statusSection(),
				// How old each list is: the PSI's "correct at" date, HIQA's export, the HSE's March 2020.
				dataSection("dates", "dates", {
					blocks: [
						facts(
							{
								label: "dates.psi",
								date: async () => (await getImportStatus("ie"))?.files[PSI_FILE] ?? null,
								format: (ctx, date) => ctx.t("dates.psiValue", { date: ctx.importDate(date) }),
								empty: "status.notImportedValue",
							},
							{
								label: "dates.hiqa",
								date: async () => {
									const status = await getImportStatus("ie");
									return status ? (status.files[HIQA_FILE] ?? status.importedAt) : null;
								},
								format: (ctx, date) => ctx.t("dates.hiqaValue", { date: ctx.importDate(date) }),
								empty: "status.notImportedValue",
							},
							{
								label: "dates.hse",
								date: () => IE_HSE_ATLAS_DATE,
								format: (ctx, date) =>
									ctx.t("dates.hseValue", {
										date: ctx.format.dateTime(new Date(`${date}-01T12:00:00Z`), {
											month: "long",
											year: "numeric",
											timeZone: "UTC",
										}),
									}),
								empty: { literal: "" },
							},
						),
					],
				}),
				sourcesSection(
					sourcesTable((ctx) => [
						...ireland.registries.map((source) =>
							registryRow(ctx, source, {
								name: ctx.t(`sources.licences.${licenceKey(source.id)}`),
								href: source.licenceUrl ?? PSI_TERMS,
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
								{ kind: "external", href: PSI_TERMS, label: "sources.termsText", inline: true },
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
								IE_DEFAULT_PROFESSIONS.map((profession) => ctx.t(`coverage.kinds.${profession}`)),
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
