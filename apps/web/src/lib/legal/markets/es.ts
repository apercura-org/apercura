import { spain } from "@apercura/core/country";
import { ES_DEFAULT_PROFESSIONS } from "@apercura/core/taxonomy";
import type { MarketLegal, SourceItem } from "~/lib/legal/pages";
import { LINKS } from "~/lib/links";
import { spanishAttribution, spanishSourceDate } from "~/lib/market";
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
 * The Spanish pages (`/es/aviso-legal`, `/es/privacidad`, `/es/condiciones`,
 * `/es/accesibilidad`, `/es/datos`), written for Spanish law. The legal notice names the
 * operator's identification as article 10 of the LSSI (Ley 34/2002) asks; the hosting provider
 * appears among the processors of the privacy page.
 */

/** The Spanish supervisory authority (Agencia Española de Protección de Datos), checked 2026-11-26. */
const AEPD = "https://www.aepd.es/";

/** The Ministry of Health's legal notice: reuse with the source and the date of the last update. */
const SANIDAD_LEGAL_NOTICE = "https://www.sanidad.gob.es/avisoLegal/home.htm";

/** The IGN's licence of its data (CC BY 4.0, Orden FOM/2807/2015). */
const IGN_LICENCE = "https://www.ign.es/resources/licencia/Condiciones_licenciaUso_IGN.pdf";

/**
 * The Generalitat de Catalunya's conditions of use, to which its datasets refer ("See Terms of
 * Use") without naming a licence of their own (#374).
 */
const CATALAN_TERMS =
	"https://administraciodigital.gencat.cat/ca/dades/dades-obertes/informacio-practica/llicencies/";

/** CartoCiudad's terms: free use with the credit «CC BY 4.0 www.scne.es/productos.html#CartoCiudad». */
const CARTOCIUDAD_TERMS = "https://www.cartociudad.es/web/portal/faq";

/**
 * The Generalitat de Catalunya's lists, whose licence is not stated and under review (the others
 * are REGCESS's or CC BY).
 */
const CATALAN_SOURCES: ReadonlySet<string> = new Set([
	"es-cat-farmacies",
	"es-cat-dentals",
	"es-cat-reses",
	"es-cat-equipaments",
]);

/** The legal notice's facts (no host: it appears among the privacy page's processors). */
const NOTICE_FACTS_ES = [
	"publisherName",
	"publisherLegalForm",
	"publisherAddress",
	"publisherPhone",
	"contactEmail",
	"publisherRegistration",
	"publicationDirector",
] as const;

export const spainLegal: MarketLegal = {
	status: () => getImportStatus("es"),
	pages: {
		legal: {
			namespace: "LegalNoticeEs",
			mark: "draft",
			noteFacts: [...NOTICE_FACTS_ES],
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
			namespace: "PrivacyEs",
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
							// REGCESS dated by the last Spanish import, as the Ministry of Health asks; each
							// point list by the date of its data.
							kind: "sourceList",
							items: async () => {
								const status = await getImportStatus("es");
								return spain.registries.map((source): SourceItem => {
									const text = spanishAttribution(source.id, spanishSourceDate(source.id, status));
									return {
										id: source.id,
										name: source.name,
										publisher: source.publisher,
										url: source.url,
										attribution: text ? { text, lang: "es" } : null,
									};
								});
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
						{ kind: "external", href: AEPD, label: "authorityLink" },
					],
				},
				{ id: "changes", prose: "changes" },
			],
		},
		terms: {
			namespace: "TermsEs",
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
					blocks: [{ kind: "link", to: "/donnees", label: { ns: "DataEs", key: "title" } }],
				},
				{ id: "liability", prose: "liability" },
				{ id: "code-and-data", prose: "ip" },
				{ id: "law", prose: "law", blocks: [contactFacts()] },
			],
		},
		accessibility: {
			namespace: "AccessibilityEs",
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
			namespace: "DataEs",
			sections: [
				statusSection(),
				sourcesSection(
					sourcesTable(async (ctx) => {
						const status = await getImportStatus("es");
						return [
							...spain.registries.map((source) => {
								const text = spanishAttribution(source.id, spanishSourceDate(source.id, status));
								// A rota of pharmacies on duty: read every hour, under CC BY or, Zaragoza's,
								// the city's conditions of reuse.
								if (source.provides.includes("duty")) {
									return dutyRow(
										ctx,
										source,
										{
											name: source.licence.startsWith("CC BY")
												? ctx.t("sources.ccBy")
												: ctx.t("sources.reuse"),
											href: source.licenceUrl ?? LINKS.ccBy4,
										},
										text ? { text, lang: "es" } : null,
									);
								}
								return registryRow(
									ctx,
									source,
									{
										name:
											source.id === "es-regcess"
												? ctx.t("sources.reuse")
												: CATALAN_SOURCES.has(source.id)
													? ctx.t("sources.catalanLicence")
													: ctx.t("sources.ccBy"),
										href: source.licenceUrl ?? LINKS.ccBy4,
									},
									text ? { text, lang: "es" } : null,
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
									kind: "external",
									href: SANIDAD_LEGAL_NOTICE,
									label: "sources.legalNotice",
									inline: true,
								},
								{ kind: "external", href: IGN_LICENCE, label: "sources.ignLicence", inline: true },
								{
									kind: "external",
									href: CATALAN_TERMS,
									label: "sources.catalanTerms",
									inline: true,
								},
								{
									kind: "external",
									href: CARTOCIUDAD_TERMS,
									label: "sources.cartociudadTerms",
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
							items: ES_DEFAULT_PROFESSIONS.map((profession) => `coverage.kinds.${profession}`),
						},
					],
				}),
				dataSection("identifiers", "identifiers", { list: true }),
				...formSections(),
			],
		},
	},
};
