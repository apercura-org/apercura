import { germany } from "@apercura/core/country";
import { DE_DEFAULT_PROFESSIONS } from "@apercura/core/taxonomy";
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
 * The German pages (`/de/impressum`, `/de/datenschutz`, `/de/nutzungsbedingungen`,
 * `/de/barrierefreiheit`, `/de/daten`), written for German law. The Impressum names the provider
 * as § 5 of the Digitale-Dienste-Gesetz (DDG) asks and the person responsible for the editorial
 * content as § 18(2) of the Medienstaatsvertrag (MStV) asks; the hosting provider appears among
 * the processors of the privacy page.
 */

/**
 * The data protection supervisory authorities of the Federation and the Länder, as the
 * Datenschutzkonferenz lists them (checked 2026-11-26).
 */
const SUPERVISORY_AUTHORITIES =
	"https://www.datenschutzkonferenz-online.de/datenschutzaufsichtsbehoerden.html";

/** The Data licence Germany – Attribution – Version 2.0. */
const DL_DE_BY_2 = "https://www.govdata.de/dl-de/by-2-0";

/** Brandenburg's pharmacy dataset, the URI dl-de/by-2-0 asks to name. */
const BRANDENBURG_DATASET =
	germany.registries.find((source) => source.id === "de-apo-bb")?.url ?? DL_DE_BY_2;

/** The licence of each German source, as the data page names it. */
const LICENCE_OF: Readonly<Record<string, "destatis" | "ccBy" | "dlDeBy" | "dlDeZero" | "odbl">> = {
	"de-destatis-khv": "destatis",
	"de-destatis-gv": "destatis",
	"de-apo-th": "ccBy",
	"de-apo-bb": "dlDeBy",
	"de-apo-be": "dlDeZero",
	"de-pfl-nw": "dlDeBy",
	"de-pfl-be": "dlDeZero",
	"de-hos-be": "dlDeZero",
	"de-pfl-bb": "dlDeZero",
	"de-pfl-hh": "dlDeBy",
	"de-pfl-th": "ccBy",
	"de-hos-th": "ccBy",
	"de-osm": "odbl",
};

/**
 * The export of the practices taken from OpenStreetMap (#376): a derivative database of
 * OpenStreetMap's, offered under the ODbL as its share-alike clause asks
 * (`app/exports/de-openstreetmap.csv/route.ts`).
 */
export const DE_OSM_EXPORT = "/exports/de-openstreetmap.csv";

/** The Impressum's facts (no host: it appears among the privacy page's processors). */
const IMPRESSUM_FACTS = [
	"publisherName",
	"publisherLegalForm",
	"publisherAddress",
	"publisherPhone",
	"contactEmail",
	"publisherRegistration",
	"publicationDirector",
] as const;

export const germanyLegal: MarketLegal = {
	status: () => getImportStatus("de"),
	pages: {
		legal: {
			namespace: "ImpressumDe",
			mark: "draft",
			noteFacts: [...IMPRESSUM_FACTS],
			sections: [
				{ id: "anbieter", prose: "provider", blocks: [providerFacts] },
				{ id: "dienst", prose: "service" },
				{
					id: "verantwortlich",
					prose: "editor",
					blocks: [facts({ label: "fields.editor", fact: "publicationDirector" })],
				},
				{ id: "inhalte", prose: "liability" },
				{
					id: "code-und-daten",
					prose: "ip",
					blocks: [{ kind: "link", to: "/donnees", label: "dataLink" }],
				},
				{ id: "streitbeilegung", prose: "dispute" },
				{ id: "stand", prose: "review", draftOnly: true },
			],
		},
		privacy: {
			namespace: "PrivacyDe",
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
								germany.registries.map(
									(source): SourceItem => ({
										id: source.id,
										name: source.name,
										publisher: source.publisher,
										url: source.url,
										attribution: source.attribution
											? { text: source.attribution, lang: "de" }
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
						{ kind: "external", href: SUPERVISORY_AUTHORITIES, label: "authorityLink" },
					],
				},
				{ id: "changes", prose: "changes" },
			],
		},
		terms: {
			namespace: "TermsDe",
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
					blocks: [{ kind: "link", to: "/donnees", label: { ns: "DataDe", key: "title" } }],
				},
				{ id: "liability", prose: "liability" },
				{ id: "code-and-data", prose: "ip" },
				{ id: "law", prose: "law", blocks: [contactFacts()] },
			],
		},
		accessibility: {
			namespace: "AccessibilityDe",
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
			namespace: "DataDe",
			sections: [
				statusSection(),
				sourcesSection(
					sourcesTable((ctx) => [
						...germany.registries.map((source) =>
							registryRow(
								ctx,
								source,
								{
									name: ctx.t(`sources.${LICENCE_OF[source.id] ?? "destatis"}`),
									href: source.licenceUrl ?? LINKS.ccBy4,
								},
								source.attribution ? { text: source.attribution, lang: "de" } : null,
							),
						),
						mapRow(ctx),
						postcodesRow(ctx),
					]),
					[
						{
							kind: "subsection",
							heading: "sources.conditionsHeading",
							blocks: [
								{ kind: "paragraphs", texts: ["sources.conditions", "sources.changes"] },
								{ kind: "external", href: DL_DE_BY_2, label: "sources.licenceLink", inline: true },
								{
									kind: "external",
									href: BRANDENBURG_DATASET,
									label: "sources.datasetLink",
									inline: true,
								},
							],
						},
						{
							// #376: the practices are OpenStreetMap's, a derivative database under the ODbL.
							kind: "subsection",
							id: "openstreetmap",
							heading: "sources.osmHeading",
							blocks: [
								{ kind: "paragraphs", texts: { raw: "sources.osm" } },
								{ kind: "download", href: DE_OSM_EXPORT, label: "sources.osmExport" },
								{ kind: "external", href: LINKS.odbl, label: "sources.odblLink", inline: true },
							],
						},
					],
				),
				dataSection("coverage", "coverage", {
					blocks: [
						{
							kind: "list",
							heading: "coverage.kindsLabel",
							items: DE_DEFAULT_PROFESSIONS.map((profession) => `coverage.kinds.${profession}`),
						},
					],
				}),
				dataSection("identifiers", "identifiers", { list: true }),
				...formSections(),
			],
		},
	},
};
