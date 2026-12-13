import { italy } from "@apercura/core/country";
import { IT_DEFAULT_PROFESSIONS } from "@apercura/core/taxonomy";
import type { MarketLegal, SourceItem } from "~/lib/legal/pages";
import { LINKS } from "~/lib/links";
import { italianAttribution, italianSourceDate } from "~/lib/market";
import { getImportStatus } from "~/server/queries/registry";
import {
	audienceSection,
	contactFacts,
	controllerFacts,
	dataSection,
	dutyRow,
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
 * Italy's pages (`/it/note-legali`, `/it/privacy`, `/it/condizioni`, `/it/accessibilita`,
 * `/it/dati`), written for Italian law: the operator's identification as article 7 of D.Lgs.
 * 70/2003 asks, with the VAT number article 35 of D.P.R. 633/1972 requires on a website (the
 * hosting provider appears among the processors of the privacy page), GDPR articles 13, 14 and
 * 21 with the Codice and the Garante, a directory without booking, a voluntary WCAG 2.2 AA
 * statement (Legge 4/2004 binds public administrations and the largest private companies), and
 * the ministry's lists under the IODL v2.0, ISTAT's boundaries and the regions' lists (#331) under
 * CC BY 4.0 or CC0.
 */

/** The complaint page of the Garante per la protezione dei dati personali, checked 2026-11-26. */
const GARANTE_COMPLAINT =
	"https://www.garanteprivacy.it/home/docweb/-/docweb-display/docweb/4535524";

/** The text of the Italian Open Data Licence v2.0, under which the ministry publishes its lists. */
const IODL_TEXT = "https://www.dati.gov.it/iodl/2.0/";

/**
 * A source's attribution, word for word: the ministry's lists dated by the files of the last
 * Italian import, ISTAT's boundaries by the year they name.
 */
const attribution = (
	sourceId: string,
	status: Awaited<ReturnType<typeof getImportStatus>>,
): { text: string; lang: string } | null => {
	const text = italianAttribution(sourceId, italianSourceDate(sourceId, status));
	return text ? { text, lang: "it" } : null;
};

/**
 * The catalog key of a source's licence: the ministry's IODL 2.0, ISTAT's and the regions' CC BY
 * 4.0, Bolzano's and Lombardy's CC0 (#331).
 */
const licenceKey = (licence: string) =>
	/IODL/.test(licence) ? "sources.iodl" : /CC0/.test(licence) ? "sources.cc0" : "sources.ccBy";

export const italyLegal: MarketLegal = {
	status: () => getImportStatus("it"),
	pages: {
		legal: {
			namespace: "LegalNoticeIt",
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
			namespace: "PrivacyIt",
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
								const status = await getImportStatus("it");
								return italy.registries.map(
									(source): SourceItem => ({
										id: source.id,
										name: source.name,
										publisher: source.publisher,
										url: source.url,
										attribution: attribution(source.id, status),
									}),
								);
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
						{ kind: "external", href: GARANTE_COMPLAINT, label: "authorityLink" },
					],
				},
				{ id: "changes", prose: "changes" },
			],
		},
		terms: {
			namespace: "TermsIt",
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
					blocks: [{ kind: "link", to: "/donnees", label: { ns: "DataIt", key: "title" } }],
				},
				{ id: "liability", prose: "liability" },
				{ id: "code-and-data", prose: "ip" },
				{ id: "law", prose: "law", blocks: [contactFacts()] },
			],
		},
		accessibility: {
			namespace: "AccessibilityIt",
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
			namespace: "DataIt",
			sections: [
				statusSection(),
				sourcesSection(
					sourcesTable(async (ctx) => {
						const status = await getImportStatus("it");
						return [
							...italy.registries.map((source) =>
								// A rota of pharmacies on duty: one use and one frequency for every rota.
								(source.provides.includes("duty") ? dutyRow : registryRow)(
									ctx,
									source,
									{
										name: ctx.t(licenceKey(source.licence)),
										href: source.licenceUrl ?? LINKS.ccBy4,
									},
									attribution(source.id, status),
								),
							),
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
								{ kind: "external", href: IODL_TEXT, label: "sources.iodlText", inline: true },
							],
						},
					],
				),
				dataSection("coverage", "coverage", {
					blocks: [
						{
							kind: "list",
							heading: "coverage.kindsLabel",
							items: IT_DEFAULT_PROFESSIONS.map((profession) => `coverage.kinds.${profession}`),
						},
					],
				}),
				dataSection("locations", "locations"),
				dataSection("identifiers", "identifiers", { list: true }),
				...formSections(),
			],
		},
	},
};
