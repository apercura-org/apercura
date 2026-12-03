import { belgium, type RegistrySource } from "@apercura/core/country";
import { BE_DEFAULT_PROFESSIONS } from "@apercura/core/taxonomy";
import type { LegalContext, MarketLegal } from "~/lib/legal/pages";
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
	sourceDatesRow,
	sourcesSection,
	sourcesTable,
	statementFacts,
	TERMS_FACTS,
} from "./shared";

/*
 * The Belgian pages, in the market's two languages (`/be`, `/be-fr`), written for Belgian law. The
 * legal notice gives what article XII.6 of the Code of Economic Law (the e-Commerce Directive's
 * article 5) asks of a service provider: its name, its geographical address, its e-mail address,
 * its company number and its VAT number; the hosting provider appears among the processors of the
 * privacy page. The privacy notice follows the GDPR with the Act of 30 July 2018 and names the Data
 * Protection Authority, whose decision 149/2023 is why practitioners are never listed unless they
 * sign up. The data page says what is kept from Flanders' care facilities (Modellicentie voor
 * gratis hergebruik, "Bron: VAZG"), Wallonia's establishments for older people (CC BY 4.0) and
 * INAMI's list of the maisons médicales paid by the forfait (INAMI's information is "libres de
 * droit … moyennant mention de la source", its disclaimer, quoted there), the date the Walloon
 * list's records are of (its extraction date, which its publisher does not schedule), and says
 * plainly what is not covered yet: Brussels' and Wallonia's hospitals and the pharmacies.
 * Every text is a draft for the owner's and a Belgian lawyer's review.
 */

/** The page language of a Belgian locale: `fr` under `/be-fr`, else `nl`. */
function beLanguage(ctx: LegalContext): "nl" | "fr" {
	return ctx.locale.startsWith("fr") ? "fr" : "nl";
}

/** The Data Protection Authority's complaint page, in the page's language. */
const SUPERVISORY_AUTHORITY: Readonly<Record<"nl" | "fr", string>> = {
	nl: "https://www.gegevensbeschermingsautoriteit.be/burger/acties/klacht-indienen",
	fr: "https://www.autoriteprotectiondonnees.be/citoyen/agir/introduire-une-plainte",
};

/** Unia, the equality body that takes complaints about accessibility for disabled people. */
const ACCESSIBILITY_AUTHORITY: Readonly<Record<"nl" | "fr", string>> = {
	nl: "https://www.unia.be/nl",
	fr: "https://www.unia.be/fr",
};

const FLANDERS = belgium.registries.find((source) => source.id === "be-vazg-zorg");
const WALLONIA = belgium.registries.find((source) => source.id === "be-aviq-aines");
const INAMI = belgium.registries.find((source) => source.id === "be-inami-mm");

/** The licence of each Belgian source, as the data page names it. */
const LICENCE_OF: Readonly<Record<string, "freeReuse" | "ccBy" | "inami">> = {
	"be-vazg-zorg": "freeReuse",
	"be-aviq-aines": "ccBy",
	"be-inami-mm": "inami",
	"be-geonames": "ccBy",
	geonames: "ccBy",
};

/** Where each licence's text is: INAMI's, its disclaimer, in the page's language. */
const LICENCE_HREF: Readonly<Record<"freeReuse" | "ccBy" | "inami", string>> = {
	freeReuse:
		FLANDERS?.licenceUrl ??
		"https://www.vlaanderen.be/digitaal-vlaanderen/onze-oplossingen/open-data/voorwaarden-voor-het-hergebruik-van-overheidsinformatie/modellicentie-gratis-hergebruik",
	ccBy: WALLONIA?.licenceUrl ?? "https://creativecommons.org/licenses/by/4.0/",
	inami: INAMI?.licenceUrl ?? "https://www.inami.fgov.be/fr/disclaimer",
};

/** INAMI's disclaimer in Dutch, for the Dutch pages. */
const INAMI_DISCLAIMER_NL = "https://www.riziv.fgov.be/nl/disclaimer";

/** Where a licence's text is, in the page's language where its publisher gives one. */
function licenceHref(licence: "freeReuse" | "ccBy" | "inami", language: "nl" | "fr"): string {
	return licence === "inami" && language === "nl" ? INAMI_DISCLAIMER_NL : LICENCE_HREF[licence];
}

/**
 * The lists published in one language only, whose name stays in it on both pages. INAMI's is
 * bilingual: the catalogs name it in the page's language (`Institutional.registries`).
 */
const SOURCE_LANGUAGE: Readonly<Record<string, "nl" | "fr">> = {
	"be-vazg-zorg": "nl",
	"be-aviq-aines": "fr",
};

/**
 * The attribution of a Belgian source, word for word, in the language its publisher words it in:
 * the page's where the publisher gives one in it (`attributions`), else the list's.
 */
function beAttribution(
	source: RegistrySource,
	language: "nl" | "fr",
): { text: string; lang: string } | null {
	const own = source.attributions?.[language];
	if (own) return { text: own, lang: language };
	if (!source.attribution) return null;
	return { text: source.attribution, lang: SOURCE_LANGUAGE[source.id] ?? "en" };
}

export const belgiumLegal: MarketLegal = {
	status: () => getImportStatus("be"),
	pages: {
		legal: {
			namespace: "LegalNoticeBe",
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
				{ id: "factual-pages", prose: "marketing" },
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
			namespace: "PrivacyBe",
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
							items: (ctx) =>
								belgium.registries.map((source) => ({
									id: source.id,
									name: source.name,
									publisher: source.publisher,
									url: source.url,
									...(SOURCE_LANGUAGE[source.id]
										? { lang: SOURCE_LANGUAGE[source.id] }
										: { lang: "en" }),
									attribution: beAttribution(source, beLanguage(ctx)),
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
							{ label: "fields.authority", value: "authorityAddress" },
						),
						{
							kind: "external",
							href: (ctx) => SUPERVISORY_AUTHORITY[beLanguage(ctx)],
							label: "authorityLink",
						},
					],
				},
				{ id: "changes", prose: "changes" },
			],
		},
		terms: {
			namespace: "TermsBe",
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
					blocks: [{ kind: "link", to: "/donnees", label: { ns: "DataBe", key: "title" } }],
				},
				{ id: "liability", prose: "liability" },
				{ id: "code-and-data", prose: "ip" },
				{ id: "law", prose: "law", blocks: [contactFacts()] },
			],
		},
		accessibility: {
			namespace: "AccessibilityBe",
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
						{
							kind: "external",
							href: (ctx) => ACCESSIBILITY_AUTHORITY[beLanguage(ctx)],
							label: "authorityLink",
						},
					],
				},
			],
		},
		data: {
			namespace: "DataBe",
			sections: [
				{
					id: "updates",
					prose: { heading: "status.heading", body: ["status.body"] },
					blocks: [
						facts(
							{
								label: "status.importedAt",
								importDate: "importedAt",
								empty: "status.notImportedValue",
							},
							{
								label: "status.checkedAt",
								importDate: "checkedAt",
								empty: "status.notImportedValue",
							},
							// The date the Walloon list's records were extracted, as the list gives it: an import
							// date alone would make a list its publisher no longer refreshes look current.
							{
								label: "status.walloniaDate",
								date: async () => (await getImportStatus("be"))?.listDates.wallonie ?? null,
								empty: "status.notImportedValue",
							},
							sourceDatesRow,
						),
						{ kind: "importStatus" },
					],
				},
				sourcesSection(
					sourcesTable((ctx) => [
						...belgium.registries.map((source) => {
							const licence = LICENCE_OF[source.id] ?? "ccBy";
							const lang = SOURCE_LANGUAGE[source.id];
							return {
								...registryRow(
									ctx,
									source,
									{
										name: ctx.t(`sources.${licence}`),
										href: licenceHref(licence, beLanguage(ctx)),
									},
									beAttribution(source, beLanguage(ctx)),
								),
								...(lang ? { lang } : { lang: "en" }),
							};
						}),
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
									href: LICENCE_HREF.freeReuse,
									label: "licence.freeReuseLink",
									inline: true,
								},
								{
									kind: "external",
									href: FLANDERS?.url ?? "https://metadata.vlaanderen.be",
									label: "licence.flandersLink",
									inline: true,
								},
								{
									kind: "external",
									href:
										WALLONIA?.url ??
										"https://geoportail.wallonie.be/catalogue/6bb4a41f-8477-4a0c-95f9-7d2807ee0589.html",
									label: "licence.walloniaLink",
									inline: true,
								},
								{
									kind: "external",
									href: (ctx) => licenceHref("inami", beLanguage(ctx)),
									label: "licence.inamiLink",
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
							items: BE_DEFAULT_PROFESSIONS.map((profession) => `coverage.kinds.${profession}`),
						},
						{
							kind: "subsection",
							id: "not-covered",
							heading: "coverage.notCoveredHeading",
							blocks: [{ kind: "paragraphs", texts: { raw: "coverage.notCovered" } }],
						},
					],
				}),
				dataSection("identifiers", "identifiers", { list: true }),
				...formSections(),
			],
		},
	},
};
