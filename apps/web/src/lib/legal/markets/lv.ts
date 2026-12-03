import { latvia } from "@apercura/core/country";
import { LV_DEFAULT_PROFESSIONS } from "@apercura/core/taxonomy";
import type { MarketLegal, SourceItem } from "~/lib/legal/pages";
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
	registryRow,
	serviceFacts,
	sourcesSection,
	sourcesTable,
	statementFacts,
	statusSection,
	TERMS_FACTS,
} from "./shared";

/*
 * Latvia's pages (`/lv/juridiska-informacija`, `/lv/privatums`, `/lv/lietosanas-noteikumi`,
 * `/lv/pieklustamiba`, `/lv/dati`), written for Latvian law: the legal information identifies the
 * provider as section 4 of the Law on Information Society Services (Informācijas sabiedrības
 * pakalpojumu likums) asks; the hosting provider appears among the processors of the privacy
 * page, which says only that it is in the European Economic Area.
 *
 * A GP practice's page names the GPs who work there, as the National Health Service publishes
 * them: the privacy page carries the article 14 notice those GPs are owed.
 */

/**
 * How to lodge a complaint with the Data State Inspectorate (Datu valsts inspekcija), whose
 * address (Elijas iela 17, Rīga, LV-1050) and e-mail (pasts@dvi.gov.lv) were checked on
 * dvi.gov.lv on 2026-11-27.
 */
const DVI_COMPLAINT = "https://www.dvi.gov.lv/lv/iesniegumu-paraugi";

/** The credit the State Land Service asks for the address register's data, word for word. */
const VAR_CREDIT = "Izmantoti Valsts adrešu reģistra informācijas sistēmas dati";

/** The CC0 1.0 deed, in Latvian, when a source names no licence page. */
const CC0_DEED = "https://creativecommons.org/publicdomain/zero/1.0/deed.lv";

/** The licence of a Latvian source, as the data page names it (CC0 1.0 or CC BY 4.0). */
function licenceOf(licence: string | undefined): "cc0" | "ccBy" {
	return licence?.includes("CC BY") ? "ccBy" : "cc0";
}

export const latviaLegal: MarketLegal = {
	status: () => getImportStatus("lv"),
	pages: {
		legal: {
			namespace: "LegalNoticeLv",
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
			namespace: "PrivacyLv",
			mark: "draft",
			noteFacts: PRIVACY_FACTS,
			sections: [
				{ id: "controller", prose: "controller", blocks: [controllerFacts] },
				{ id: "directory", prose: "directory" },
				{ id: "gps", prose: "gps" },
				{ id: "people", prose: "people" },
				{
					id: "sources",
					prose: "sources",
					blocks: [
						{
							kind: "sourceList",
							// Every source's attribution, word for word, in Latvian.
							items: () =>
								latvia.registries.map(
									(source): SourceItem => ({
										id: source.id,
										name: source.name,
										publisher: source.publisher,
										url: source.url,
										attribution: source.attribution
											? { text: source.attribution, lang: "lv" }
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
						contactFacts("fields.email"),
						{ kind: "external", href: DVI_COMPLAINT, label: "authorityLink" },
					],
				},
				{ id: "changes", prose: "changes" },
			],
		},
		terms: {
			namespace: "TermsLv",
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
					blocks: [{ kind: "link", to: "/donnees", label: { ns: "DataLv", key: "title" } }],
				},
				{ id: "liability", prose: "liability" },
				{ id: "code-and-data", prose: "ip" },
				{ id: "law", prose: "law", blocks: [contactFacts()] },
			],
		},
		accessibility: {
			namespace: "AccessibilityLv",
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
			namespace: "DataLv",
			sections: [
				statusSection(),
				sourcesSection(
					sourcesTable((ctx) => [
						...latvia.registries.map((source) => {
							const licence = licenceOf(source.licence);
							return registryRow(
								ctx,
								source,
								{
									name: ctx.t(`sources.${licence}`),
									href: source.licenceUrl ?? (licence === "ccBy" ? LINKS.ccBy4 : CC0_DEED),
								},
								source.attribution ? { text: source.attribution, lang: "lv" } : null,
							);
						}),
						mapRow(ctx),
						postcodesRow(ctx),
					]),
					[
						{
							kind: "subsection",
							heading: "sources.creditHeading",
							blocks: [
								{ kind: "paragraph", text: { literal: VAR_CREDIT }, lang: "lv", data: "lv-var" },
								{ kind: "paragraph", text: "sources.changes" },
								{ kind: "paragraph", text: "sources.cc0Credit" },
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
								LV_DEFAULT_PROFESSIONS.map((profession) => ctx.t(`coverage.kinds.${profession}`)),
						},
					],
				}),
				dataSection("identifiers", "identifiers", { list: true }),
				...formSections(),
			],
		},
	},
};
