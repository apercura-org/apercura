import { DK_COPYRIGHT_PAGE, DK_PHARMACIES_PAGE, denmark } from "@apercura/core/country";
import { DK_DEFAULT_PROFESSIONS } from "@apercura/core/taxonomy";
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
 * The Danish pages (`/dk/juridisk-information`, `/dk/privatliv`, `/dk/vilkaar`,
 * `/dk/tilgaengelighed`, `/dk/data`), written for Danish law. The legal notice gives what § 7 of
 * the e-Commerce Act (e-handelsloven, the e-Commerce Directive's article 5) asks of a service
 * provider: its name, its geographical address, its e-mail address, its business register number
 * and its VAT number; the hosting provider appears among the processors of the privacy page. The
 * privacy notice follows the GDPR with the Danish Data Protection Act (databeskyttelsesloven) and
 * names Datatilsynet. The data page says what is kept from the Danish Medicines Agency's list of
 * the units that dispense prescriptions, reused under the agency's permission with the agency
 * named as the source ("Kilde: Lægemiddelstyrelsen"), and why: one page per pharmacy or branch,
 * never a pharmacist. Every text is a draft for the owner's and a Danish lawyer's review.
 */

/** Datatilsynet, the supervisory authority (its complaint page). */
const SUPERVISORY_AUTHORITY = "https://www.datatilsynet.dk/borger/klage/saadan-klager-du";

/** Digitaliseringsstyrelsen's guidance on web accessibility in Denmark. */
const ACCESSIBILITY_AUTHORITY = "https://digst.dk/digital-inklusion/webtilgaengelighed/";

/** CC BY 4.0, in Danish: GeoNames' licence. */
const CC_BY_4 =
	denmark.registries.find((source) => source.id === "dk-geonames")?.licenceUrl ??
	"https://creativecommons.org/licenses/by/4.0/deed.da";

/** The licence of each Danish source, as the data page names it. */
const LICENCE_OF: Readonly<Record<string, "permission" | "ccBy">> = {
	"dk-lmst-apoteker": "permission",
	"dk-geonames": "ccBy",
	geonames: "ccBy",
};

/** Where each licence's text is. */
const LICENCE_HREF: Readonly<Record<"permission" | "ccBy", string>> = {
	permission: DK_COPYRIGHT_PAGE,
	ccBy: CC_BY_4,
};

export const denmarkLegal: MarketLegal = {
	status: () => getImportStatus("dk"),
	pages: {
		legal: {
			namespace: "LegalNoticeDk",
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
					id: "tjenesteyder",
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
				{ id: "faktuelle-sider", prose: "marketing" },
				{
					id: "ansvarlig",
					prose: "editor",
					blocks: [facts({ label: "fields.editor", fact: "publicationDirector" })],
				},
				{ id: "indhold", prose: "liability" },
				{
					id: "kode-og-data",
					prose: "ip",
					blocks: [{ kind: "link", to: "/donnees", label: "dataLink" }],
				},
				{ id: "status", prose: "review", draftOnly: true },
			],
		},
		privacy: {
			namespace: "PrivacyDk",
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
								denmark.registries.map((source) => ({
									id: source.id,
									name: source.name,
									publisher: source.publisher,
									url: source.url,
									lang: "da",
									attribution: { text: source.attribution ?? "", lang: "da" },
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
							{ label: "fields.authority", value: "authorityAddress", lang: "da" },
						),
						{ kind: "external", href: SUPERVISORY_AUTHORITY, label: "authorityLink" },
					],
				},
				{ id: "changes", prose: "changes" },
			],
		},
		terms: {
			namespace: "TermsDk",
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
					blocks: [{ kind: "link", to: "/donnees", label: { ns: "DataDk", key: "title" } }],
				},
				{ id: "liability", prose: "liability" },
				{ id: "code-and-data", prose: "ip" },
				{ id: "law", prose: "law", blocks: [contactFacts()] },
			],
		},
		accessibility: {
			namespace: "AccessibilityDk",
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
			namespace: "DataDk",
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
							// The day the agency dates the list it publishes ("pr. 1. oktober 2026"): an
							// import date alone would make an edition of months ago look current.
							{
								label: "status.listDate",
								date: async () => (await getImportStatus("dk"))?.listDates.apoteker ?? null,
								empty: "status.notImportedValue",
							},
							sourceDatesRow,
						),
						{ kind: "importStatus" },
					],
				},
				sourcesSection(
					sourcesTable((ctx) => [
						...denmark.registries.map((source) => {
							const licence = LICENCE_OF[source.id] ?? "ccBy";
							return {
								...registryRow(
									ctx,
									source,
									{ name: ctx.t(`sources.${licence}`), href: LICENCE_HREF[licence] },
									source.attribution ? { text: source.attribution, lang: "da" } : null,
								),
								lang: "da",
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
									href: DK_COPYRIGHT_PAGE,
									label: "licence.licenceLink",
									inline: true,
								},
								{
									kind: "external",
									href: DK_PHARMACIES_PAGE,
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
							items: DK_DEFAULT_PROFESSIONS.map((profession) => `coverage.kinds.${profession}`),
						},
					],
				}),
				dataSection("identifiers", "identifiers", { list: true }),
				...formSections(),
			],
		},
	},
};
