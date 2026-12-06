import type { RegistrySource } from "@apercura/core/country";
import { CH_DEFAULT_PROFESSIONS } from "@apercura/core/taxonomy";
import type { LegalFact } from "~/lib/legal";
import type { LegalContext, MarketLegal, SourceItem } from "~/lib/legal/pages";
import { swissAttribution } from "~/lib/market";
import { getImportStatus } from "~/server/queries/registry";
import { getSwissCoverageTexts, getSwissRegistries } from "~/server/queries/swiss-coverage";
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
 * The Swiss pages, in the market's three languages (`/ch`, `/ch-fr`, `/ch-it`), written for
 * Swiss law: the Impressum gives the identity and contact address article 3(1)(s) of the Federal
 * Act against Unfair Competition (UWG) asks of a provider of online services; the privacy notice
 * follows the revised Federal Act on Data Protection (DSG, in force since 1 September 2023) and
 * its ordinance (DSV), with a section on the GDPR, which also applies to the provider. The
 * hosting provider appears among the processors of the privacy page, never with a location.
 */

/** The Federal Data Protection and Information Commissioner (EDÖB, PFPDT, IFPDT). */
const FDPIC = "https://www.edoeb.admin.ch";

/** The three languages of the Swiss pages. */
type ChLanguage = "de" | "fr" | "it";

/** The terms of use of opendata.swiss, in a page language. */
const openDataTerms = (language: ChLanguage) => `https://opendata.swiss/${language}/terms-of-use`;

/** The language of a Swiss locale (`de-CH` → `de`, `fr-CH` → `fr`, `it-CH` → `it`). */
function chLanguage(locale: string): ChLanguage {
	const language = locale.slice(0, 2);
	return language === "fr" || language === "it" ? language : "de";
}

/** The lists published in French only, whose attribution is French in every page language. */
const FRENCH_SOURCES: ReadonlySet<string> = new Set([
	"ch-ge-hopitaux",
	"ch-ge-ems",
	"ch-ge-pharmacies",
	"ch-ju-institutions",
]);

/**
 * The attribution of a Swiss source, word for word (`swissAttribution`: SITG's dated by the day
 * of the last Swiss import), with the language it is written in: the page's when its publisher
 * words it in that language, else the language of the list.
 */
function chAttribution(
	source: RegistrySource,
	language: ChLanguage,
	importedAt: string | null,
): { text: string; lang: string } | null {
	const text = swissAttribution(
		source.id,
		language,
		importedAt,
		source.id === "ch-bag-kzp" ? Number(source.asOf) : undefined,
	);
	if (!text) return null;
	const own = Boolean(source.attributions?.[language]);
	return { text, lang: own ? language : FRENCH_SOURCES.has(source.id) ? "fr" : "de" };
}

type LicenceKey = "fophPermission" | "termsBy" | "termsOpen" | "ccBy" | "sitg" | "swisstopo";

/** The licence a source is reused under, by its licence's text. */
function licenceKey(source: RegistrySource): LicenceKey {
	if (source.id === "ch-bag-kzp" && source.asOf !== "2023") return "fophPermission";
	const url = source.licenceUrl ? new URL(source.licenceUrl) : null;
	const host = url?.hostname ?? "";
	if (host === "creativecommons.org") return "ccBy";
	if (host === "sitg.ge.ch") return "sitg";
	if (host === "www.swisstopo.admin.ch") return "swisstopo";
	if (url?.hash === "#terms_by") return "termsBy";
	return "termsOpen";
}

/** The day of the last Swiss import, which dates SITG's attribution. */
async function importedAt(ctx: LegalContext): Promise<string | null> {
	return (await ctx.status())?.importedAt ?? null;
}

/** The facts the Impressum prints: no hosting section. */
const CH_NOTICE_FACTS: LegalFact[] = [
	"publisherName",
	"publisherLegalForm",
	"publisherAddress",
	"publisherPhone",
	"contactEmail",
	"publisherRegistration",
	"publicationDirector",
];

export const switzerlandLegal: MarketLegal = {
	status: () => getImportStatus("ch"),
	pages: {
		legal: {
			namespace: "LegalNoticeCh",
			mark: "draft",
			noteFacts: CH_NOTICE_FACTS,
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
			namespace: "PrivacyCh",
			mark: "draft",
			noteFacts: PRIVACY_FACTS,
			sections: [
				{ id: "controller", prose: "controller", blocks: [controllerFacts] },
				{ id: "law", prose: "law" },
				{ id: "directory", prose: "directory" },
				{ id: "people", prose: "people" },
				{
					id: "sources",
					prose: "sources",
					blocks: [
						{
							kind: "sourceList",
							items: async (ctx) => {
								const language = chLanguage(ctx.locale);
								const date = await importedAt(ctx);
								return (await getSwissRegistries()).map(
									(source): SourceItem => ({
										id: source.id,
										name: source.name,
										publisher: source.publisher,
										url: source.url,
										attribution: chAttribution(source, language, date),
									}),
								);
							},
						},
					],
				},
				{ id: "grounds", prose: "grounds" },
				{ id: "information", prose: "information" },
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
				{ id: "abroad", prose: "abroad" },
				{ id: "automated", prose: "automated" },
				{
					id: "rights",
					prose: "rights",
					blocks: [
						contactFacts("fields.email"),
						{ kind: "external", href: FDPIC, label: "authorityLink" },
					],
				},
				{ id: "gdpr", prose: "gdpr" },
				{ id: "changes", prose: "changes" },
			],
		},
		terms: {
			namespace: "TermsCh",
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
					blocks: [{ kind: "link", to: "/donnees", label: { ns: "DataCh", key: "title" } }],
				},
				{ id: "liability", prose: "liability" },
				{ id: "code-and-data", prose: "ip" },
				{ id: "law", prose: "law", blocks: [contactFacts()] },
			],
		},
		accessibility: {
			namespace: "AccessibilityCh",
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
			namespace: "DataCh",
			sections: [
				statusSection(),
				sourcesSection(
					sourcesTable(async (ctx) => {
						const language = chLanguage(ctx.locale);
						const date = await importedAt(ctx);
						return [
							...(await getSwissRegistries()).map((source) =>
								registryRow(
									ctx,
									source,
									{
										name: ctx.t(`sources.licences.${licenceKey(source)}`),
										href: source.licenceUrl ?? openDataTerms(language),
									},
									chAttribution(source, language, date),
								),
							),
							mapRow(ctx, "sources.licences.odbl"),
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
									href: (ctx) => openDataTerms(chLanguage(ctx.locale)),
									label: "sources.termsText",
									inline: true,
								},
							],
						},
					],
				),
				{
					id: "coverage",
					prose: {
						heading: "coverage.heading",
						body: { raw: "coverage.body" },
						// The cantons covered, kind by kind, live from the directory.
						list: async (ctx) => [
							...(await getSwissCoverageTexts(ctx.locale)).summary,
							ctx.t("coverage.elsewhere"),
						],
					},
					blocks: [
						{
							kind: "list",
							heading: "coverage.kindsLabel",
							items: CH_DEFAULT_PROFESSIONS.map((profession) => `coverage.kinds.${profession}`),
						},
					],
				},
				dataSection("not-imported", "excluded", { list: true }),
				dataSection("fields-not-read", "unread", { list: true }),
				dataSection("locations", "locations"),
				dataSection("identifiers", "identifiers", { list: true }),
				...formSections(),
			],
		},
	},
};
