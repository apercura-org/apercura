import { SK_COVERED_REGIONS, SK_REGIONS, slovakia } from "@apercura/core/country";
import { SK_DEFAULT_PROFESSIONS } from "@apercura/core/taxonomy";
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
	sourceDatesRow,
	sourcesSection,
	sourcesTable,
	statementFacts,
	TERMS_FACTS,
} from "./shared";

/*
 * The Slovak pages (`/sk/pravne-informacie`, `/sk/ochrana-osobnych-udajov`,
 * `/sk/podmienky-pouzivania`, `/sk/pristupnost`, `/sk/udaje`), written for Slovak law. The legal
 * notice gives what § 4 of the Electronic Commerce Act (zákon č. 22/2004 Z. z., the e-Commerce
 * Directive's article 5) asks of a service provider: its name, its address, its e-mail address,
 * its registration and its VAT number; the hosting provider appears among the processors of the
 * privacy page. The privacy notice follows the GDPR with the Personal Data Protection Act (zákon
 * č. 18/2018 Z. z.) and names the Office for Personal Data Protection (Úrad na ochranu osobných
 * údajov, ÚOOÚ); like Slovenia's and Croatia's, it carries the legitimate-interest assessment,
 * the article 14 notice and the article 21 objection that facility names holding a doctor's name
 * need (docs/legal/lia-slovakia-facilities.md). The data page says what is kept from the two
 * regions' eVÚC layers, and that only two of Slovakia's eight regions are covered. Every text is
 * a draft for the owner's and a Slovak lawyer's review.
 */

/** The Office for Personal Data Protection of the Slovak Republic (ÚOOÚ), the supervisory authority. */
const SUPERVISORY_AUTHORITY = "https://dataprotection.gov.sk/sk/";

/** CC BY 4.0: the regions' layers and GeoNames. */
const CC_BY_4 = "https://creativecommons.org/licenses/by/4.0/deed.sk";

/** The ArcGIS items of the regions' layers, which state their licence. */
const LAYER_ITEMS: readonly { id: string; href: string }[] = [
	{
		id: "bbsk-zariadenia",
		href: "https://www.arcgis.com/home/item.html?id=d15b09a04fb74996bfb0dcd9d9a64e3e",
	},
	{
		id: "bbsk-lekarne",
		href: "https://www.arcgis.com/home/item.html?id=a82de9e420844bab862dcf968a0abc57",
	},
	{
		id: "ttsk-zariadenia",
		href: "https://www.arcgis.com/home/item.html?id=217f47baebc64d4398db32cd4a281cca",
	},
	{
		id: "ttsk-lekarne",
		href: "https://www.arcgis.com/home/item.html?id=7b5f88d39eb94da292f6e957d8245845",
	},
];

/** The regions whose registers are not open yet, by their names. */
const UNCOVERED_REGIONS = Object.entries(SK_REGIONS)
	.filter(([code]) => !SK_COVERED_REGIONS.includes(code))
	.map(([, region]) => region.name);

export const slovakiaLegal: MarketLegal = {
	status: () => getImportStatus("sk"),
	pages: {
		legal: {
			namespace: "LegalNoticeSk",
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
					id: "poskytovatel",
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
				{ id: "sluzba", prose: "service" },
				{ id: "vecne-stranky", prose: "marketing" },
				{
					id: "zodpovedna-osoba",
					prose: "editor",
					blocks: [facts({ label: "fields.editor", fact: "publicationDirector" })],
				},
				{ id: "obsah", prose: "liability" },
				{
					id: "kod-a-udaje",
					prose: "ip",
					blocks: [{ kind: "link", to: "/donnees", label: "dataLink" }],
				},
				{ id: "stav", prose: "review", draftOnly: true },
			],
		},
		privacy: {
			namespace: "PrivacySk",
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
								slovakia.registries.map((source) => ({
									id: source.id,
									name: source.name,
									publisher: source.publisher,
									url: source.url,
									lang: "sk",
									attribution: source.attribution
										? { text: source.attribution, lang: source.id === "geonames" ? "en" : "sk" }
										: null,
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
							{ label: "fields.authority", value: "authorityAddress", lang: "sk" },
						),
						{ kind: "external", href: SUPERVISORY_AUTHORITY, label: "authorityLink" },
					],
				},
				{ id: "changes", prose: "changes" },
			],
		},
		terms: {
			namespace: "TermsSk",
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
					blocks: [{ kind: "link", to: "/donnees", label: { ns: "DataSk", key: "title" } }],
				},
				{ id: "liability", prose: "liability" },
				{ id: "code-and-data", prose: "ip" },
				{ id: "law", prose: "law", blocks: [contactFacts()] },
			],
		},
		accessibility: {
			namespace: "AccessibilitySk",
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
			namespace: "DataSk",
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
							// The Trnava region's facilities: every row of its layer is dated 3 August 2023, an
							// import date alone would make them look current.
							{
								label: "status.trnavaDate",
								date: async () =>
									(await getImportStatus("sk"))?.listDates["ttsk-zariadenia"] ?? null,
								empty: "status.notImportedValue",
							},
							sourceDatesRow,
						),
						{ kind: "importStatus" },
					],
				},
				dataSection("coverage", "coverage", {
					blocks: [
						{
							kind: "list",
							heading: "coverage.regionsLabel",
							items: SK_COVERED_REGIONS.map((code) => `coverage.regions.${code}`),
						},
						{
							kind: "paragraph",
							text: (ctx) => ctx.t("coverage.uncovered", { regions: UNCOVERED_REGIONS.join(", ") }),
						},
						{
							kind: "list",
							heading: "coverage.kindsLabel",
							items: SK_DEFAULT_PROFESSIONS.map((profession) => `coverage.kinds.${profession}`),
						},
					],
				}),
				sourcesSection(
					sourcesTable((ctx) => [
						...slovakia.registries.map((source) => ({
							...registryRow(
								ctx,
								source,
								{
									name: ctx.t(
										source.id === "sk-bbsk-zariadenia" || source.id === "sk-bbsk-lekarne"
											? "sources.ccByRegion"
											: "sources.ccBy",
									),
									href: source.licenceUrl ?? CC_BY_4,
								},
								source.attribution
									? { text: source.attribution, lang: source.id === "geonames" ? "en" : "sk" }
									: null,
							),
							lang: "sk",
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
							heading: "licence.itemsHeading",
							blocks: LAYER_ITEMS.map((item) => ({
								kind: "external" as const,
								href: item.href,
								label: `licence.items.${item.id}`,
								inline: true,
							})),
						},
					],
				}),
				dataSection("pages", "pages", { list: true }),
				dataSection("identifiers", "identifiers", { list: true }),
				...formSections(),
			],
		},
	},
};
