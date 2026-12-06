import {
	IS_DISCLAIMER_PAGE,
	IS_MEDICAL_CENTRES_PAGE,
	IS_PHARMACIES_PAGE,
	iceland,
} from "@apercura/core/country";
import { IS_DEFAULT_PROFESSIONS } from "@apercura/core/taxonomy";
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
 * The Icelandic pages (`/is/lagalegar-upplysingar`, `/is/personuvernd`, `/is/skilmalar`,
 * `/is/adgengi`, `/is/gogn`), written for Icelandic law. The legal notice gives what the act on
 * electronic commerce (lög nr. 30/2002 um rafræn viðskipti og aðra rafræna þjónustu, the
 * e-Commerce Directive in the EEA Agreement) asks of a service provider: its name, its
 * geographical address, its e-mail address, its business register number and its VAT number; the
 * hosting provider appears among the processors of the privacy page. The privacy notice follows
 * the GDPR, part of the EEA Agreement, with the Icelandic Data Protection Act (lög nr. 90/2018)
 * and names Persónuvernd. The data page says what is kept from the Icelandic Medicines Agency's
 * lists of pharmacies and medical centres, reused under the permission of its legal disclaimer
 * with the sources cited by their subpages ("Heimild: Lyfjastofnun"), and why: one page per
 * pharmacy, branch or medical centre, never a person. Every text is a draft for the owner's and
 * an Icelandic lawyer's review.
 */

/** Persónuvernd, the supervisory authority. */
const SUPERVISORY_AUTHORITY = "https://www.personuvernd.is";

/** The Government of Iceland's digital services (island.is), whose pages cover web accessibility. */
const ACCESSIBILITY_AUTHORITY = "https://island.is/s/stafraent-island";

/** CC BY 4.0, in Icelandic: GeoNames' licence. */
const CC_BY_4 =
	iceland.registries.find((source) => source.id === "is-geonames")?.licenceUrl ??
	"https://creativecommons.org/licenses/by/4.0/deed.is";

/** The licence of each Icelandic source, as the data page names it. */
const LICENCE_OF: Readonly<Record<string, "permission" | "ccBy" | "odbl">> = {
	"is-lyfjastofnun-apotek": "permission",
	"is-lyfjastofnun-laeknastodvar": "permission",
	"is-geonames": "ccBy",
	"is-osm": "odbl",
	geonames: "ccBy",
};

/** Where each licence's text is. */
const LICENCE_HREF: Readonly<Record<"permission" | "ccBy" | "odbl", string>> = {
	permission: IS_DISCLAIMER_PAGE,
	ccBy: CC_BY_4,
	odbl: "https://opendatacommons.org/licenses/odbl/1-0/",
};

export const icelandLegal: MarketLegal = {
	status: () => getImportStatus("is"),
	pages: {
		legal: {
			namespace: "LegalNoticeIs",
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
					id: "thjonustuveitandi",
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
				{ id: "thjonustan", prose: "service" },
				{ id: "stadreyndir", prose: "marketing" },
				{
					id: "abyrgdarmadur",
					prose: "editor",
					blocks: [facts({ label: "fields.editor", fact: "publicationDirector" })],
				},
				{ id: "efni", prose: "liability" },
				{
					id: "kodi-og-gogn",
					prose: "ip",
					blocks: [{ kind: "link", to: "/donnees", label: "dataLink" }],
				},
				{ id: "stada", prose: "review", draftOnly: true },
			],
		},
		privacy: {
			namespace: "PrivacyIs",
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
								iceland.registries.map((source) => ({
									id: source.id,
									name: source.name,
									publisher: source.publisher,
									url: source.url,
									lang: "is",
									attribution: { text: source.attribution ?? "", lang: "is" },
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
							{ label: "fields.authority", value: "authorityAddress", lang: "is" },
						),
						{ kind: "external", href: SUPERVISORY_AUTHORITY, label: "authorityLink" },
					],
				},
				{ id: "changes", prose: "changes" },
			],
		},
		terms: {
			namespace: "TermsIs",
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
					blocks: [{ kind: "link", to: "/donnees", label: { ns: "DataIs", key: "title" } }],
				},
				{ id: "liability", prose: "liability" },
				{ id: "code-and-data", prose: "ip" },
				{ id: "law", prose: "law", blocks: [contactFacts()] },
			],
		},
		accessibility: {
			namespace: "AccessibilityIs",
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
			namespace: "DataIs",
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
							sourceDatesRow,
						),
						{ kind: "importStatus" },
					],
				},
				sourcesSection(
					sourcesTable((ctx) => [
						...iceland.registries.map((source) => {
							const licence = LICENCE_OF[source.id] ?? "ccBy";
							return {
								...registryRow(
									ctx,
									source,
									{ name: ctx.t(`sources.${licence}`), href: LICENCE_HREF[licence] },
									source.attribution ? { text: source.attribution, lang: "is" } : null,
								),
								lang: "is",
							};
						}),
						mapRow(ctx),
						postcodesRow(ctx),
					]),
				),
				dataSection("licence", "licence", {
					list: true,
					blocks: [
						{ kind: "download", href: "/exports/is-openstreetmap.csv", label: "sources.osmExport" },
						{
							kind: "subsection",
							heading: "licence.changesHeading",
							blocks: [
								{ kind: "paragraph", text: "licence.changes" },
								{
									kind: "external",
									href: IS_DISCLAIMER_PAGE,
									label: "licence.licenceLink",
									inline: true,
								},
								{
									kind: "external",
									href: IS_PHARMACIES_PAGE,
									label: "licence.datasetLink",
									inline: true,
								},
								{
									kind: "external",
									href: IS_MEDICAL_CENTRES_PAGE,
									label: "licence.centresLink",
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
							items: IS_DEFAULT_PROFESSIONS.map((profession) => `coverage.kinds.${profession}`),
						},
					],
				}),
				dataSection("identifiers", "identifiers", { list: true }),
				...formSections(),
			],
		},
	},
};
