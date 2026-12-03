import { netherlands } from "@apercura/core/country";
import { NL_DEFAULT_PROFESSIONS } from "@apercura/core/taxonomy";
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
 * The Dutch pages (`/nl/juridische-informatie`, `/nl/privacy`, `/nl/voorwaarden`,
 * `/nl/toegankelijkheid`, `/nl/gegevens`), written for Dutch law. The legal notice gives what
 * article 3:15d of the Civil Code (Burgerlijk Wetboek, the e-Commerce Directive's article 5) asks
 * of a service provider: its name, its address of establishment, its e-mail address, its trade
 * register and number and its VAT number; the hosting provider appears among the processors of the
 * privacy page. The privacy notice follows the GDPR with its Dutch implementing act (UAVG) and
 * names the Autoriteit Persoonsgegevens. The data page says what is kept from the Inspectorate's
 * register of established pharmacists (CC0 1.0) and RIVM's hospital locations and map of GP
 * out-of-hours posts ("Bron: VZinfo.nl, RIVM"), and why: one page per pharmacy site, never a pharmacist. Every text is a draft for the
 * owner's and a Dutch lawyer's review.
 */

/** The Autoriteit Persoonsgegevens, the supervisory authority (its complaint page). */
const SUPERVISORY_AUTHORITY =
	"https://www.autoriteitpersoonsgegevens.nl/een-tip-of-klacht-indienen-bij-de-ap";

/** Digitoegankelijk (Logius), which explains the accessibility rules of the Netherlands. */
const ACCESSIBILITY_AUTHORITY = "https://www.digitoegankelijk.nl/";

/** CC0 1.0, in Dutch: the IGJ register's and the BAG's licence. */
const CC0_1 =
	netherlands.registries.find((source) => source.id === "nl-igj-apotheken")?.licenceUrl ??
	"https://creativecommons.org/publicdomain/zero/1.0/deed.nl";

/** CC BY 4.0, in Dutch: CBS's and GeoNames' licence. */
const CC_BY_4 =
	netherlands.registries.find((source) => source.id === "nl-cbs-gebieden")?.licenceUrl ??
	"https://creativecommons.org/licenses/by/4.0/deed.nl";

/** RIVM's hospital locations, whose terms ask for the credit "Bron: VZinfo.nl, RIVM". */
const HOSPITALS = netherlands.registries.find((source) => source.id === "nl-rivm-ziekenhuizen");

/** The IGJ register's document page. */
const REGISTER =
	netherlands.registries.find((source) => source.id === "nl-igj-apotheken")?.url ??
	"https://www.igj.nl/documenten/2017/08/17/register-van-gevestigde-apothekers";

/** The licence of each Dutch source, as the data page names it. */
const LICENCE_OF: Readonly<Record<string, "cc0" | "ccBy" | "credit">> = {
	"nl-igj-apotheken": "cc0",
	"nl-rivm-ziekenhuizen": "credit",
	"nl-rivm-huisartsenposten": "credit",
	"nl-cbs-gebieden": "ccBy",
	"nl-pdok-bag": "cc0",
	geonames: "ccBy",
};

/**
 * Where a source's own terms are, when they are not its licence's: RIVM's map of GP out-of-hours
 * posts, whose terms are VZinfo.nl's ("Informatie uit VZinfo.nl is vrij te gebruiken mits duidelijk
 * wordt verwezen naar deze site").
 */
const TERMS_HREF: Readonly<Record<string, string>> = {
	"nl-rivm-huisartsenposten": "https://www.vzinfo.nl/over",
};

/** Where each licence's text is. */
const LICENCE_HREF: Readonly<Record<"cc0" | "ccBy" | "credit", string>> = {
	cc0: CC0_1,
	ccBy: CC_BY_4,
	credit: HOSPITALS?.url ?? "https://www.vzinfo.nl/documenten/ziekenhuislocaties-2026",
};

export const netherlandsLegal: MarketLegal = {
	status: () => getImportStatus("nl"),
	pages: {
		legal: {
			namespace: "LegalNoticeNl",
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
					id: "dienstverlener",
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
				{ id: "de-dienst", prose: "service" },
				{ id: "feitelijke-paginas", prose: "marketing" },
				{
					id: "verantwoordelijke",
					prose: "editor",
					blocks: [facts({ label: "fields.editor", fact: "publicationDirector" })],
				},
				{ id: "inhoud", prose: "liability" },
				{
					id: "code-en-gegevens",
					prose: "ip",
					blocks: [{ kind: "link", to: "/donnees", label: "dataLink" }],
				},
				{ id: "status", prose: "review", draftOnly: true },
			],
		},
		privacy: {
			namespace: "PrivacyNl",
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
								netherlands.registries.map((source) => ({
									id: source.id,
									name: source.name,
									publisher: source.publisher,
									url: source.url,
									lang: "nl",
									attribution: { text: source.attribution ?? "", lang: "nl" },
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
							{ label: "fields.authority", value: "authorityAddress", lang: "nl" },
						),
						{ kind: "external", href: SUPERVISORY_AUTHORITY, label: "authorityLink" },
					],
				},
				{ id: "changes", prose: "changes" },
			],
		},
		terms: {
			namespace: "TermsNl",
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
					blocks: [{ kind: "link", to: "/donnees", label: { ns: "DataNl", key: "title" } }],
				},
				{ id: "liability", prose: "liability" },
				{ id: "code-and-data", prose: "ip" },
				{ id: "law", prose: "law", blocks: [contactFacts()] },
			],
		},
		accessibility: {
			namespace: "AccessibilityNl",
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
			namespace: "DataNl",
			sections: [
				statusSection(),
				sourcesSection(
					sourcesTable((ctx) => [
						...netherlands.registries.map((source) => {
							const licence = LICENCE_OF[source.id] ?? "ccBy";
							return {
								...registryRow(
									ctx,
									source,
									{
										name: ctx.t(`sources.${licence}`),
										href: TERMS_HREF[source.id] ?? LICENCE_HREF[licence],
									},
									source.attribution ? { text: source.attribution, lang: "nl" } : null,
								),
								lang: "nl",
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
								{ kind: "external", href: CC0_1, label: "licence.licenceLink", inline: true },
								{ kind: "external", href: REGISTER, label: "licence.datasetLink", inline: true },
							],
						},
					],
				}),
				dataSection("coverage", "coverage", {
					blocks: [
						{
							kind: "list",
							heading: "coverage.kindsLabel",
							items: NL_DEFAULT_PROFESSIONS.map((profession) => `coverage.kinds.${profession}`),
						},
					],
				}),
				dataSection("identifiers", "identifiers", { list: true }),
				...formSections(),
			],
		},
	},
};
