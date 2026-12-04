import {
	type RegistrySource,
	SI_LIST_IDS,
	SI_LOCATIONS_ID,
	slovenia,
} from "@apercura/core/country";
import { SI_PROFESSIONS } from "@apercura/core/taxonomy";
import type { LegalContext, MarketLegal, SourceItem, SourceRow } from "~/lib/legal/pages";
import { LINKS } from "~/lib/links";
import { getImportStatus, type ImportStatus } from "~/server/queries/registry";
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
	serviceFacts,
	sourcesSection,
	sourcesTable,
	statementFacts,
	TERMS_FACTS,
} from "./shared";

/*
 * Slovenia's pages (`/si/pravno-obvestilo`, `/si/varstvo-osebnih-podatkov`, `/si/pogoji-uporabe`,
 * `/si/dostopnost`, `/si/podatki`), written for Slovenian law: the legal notice gives the general
 * information of article 5 of the Electronic Commerce Market Act (ZEPT); the privacy notice
 * carries, as Austria's does, the legitimate-interest assessment, the article 14 notice and the
 * article 21 objection a directory of named doctors needs; the hosting provider appears among the
 * processors of the privacy page, never with a location.
 */

/** The Information Commissioner's page for filing a complaint (vložitev prijave), checked 2026-11-27. */
const IP_COMPLAINT =
	"https://www.ip-rs.si/varstvo-osebnih-podatkov/pravice-posameznika/vlo%C5%BEitev-prijave";

/**
 * GURS's terms of its public data (CC BY 4.0: credit the authority, the kind of data and the date
 * of its state), checked 2026-11-27.
 */
const GURS_TERMS = "https://www.e-prostor.gov.si/dostopi/javni-dostop/?acitem=1821-1822";

/**
 * ZZZS's legal notices, whose "Avtorske pravice" govern the workbook of the doctors' locations,
 * published without a licence (checked 2026-12-02).
 */
const ZZZS_TERMS = "https://www.zzzs.si/pravna-obvestila-in-varovanje-zasebnosti/";

/** The GURS register of spatial units, whose credit carries the date of the data's state. */
const PLACES_SOURCE_ID = "si-rpe";

/** The key of the one credit line the three ZZZS lists share. */
const ZZZS_CREDIT = "si-zzzs";

/** The kinds of doctor listed, in the taxonomy's order. */
const LISTED_KINDS = Object.keys(SI_PROFESSIONS);

/**
 * The date (`YYYY-MM-DD`) of the data of some Slovenian sources: the newest publication date the
 * last Slovenian import recorded for their files (keyed by registry id), else the day of that
 * import (the ZZZS lists are published daily); null before any import.
 */
function sourcesDate(status: ImportStatus | null, ids: readonly string[]): string | null {
	if (!status) return null;
	const dates = ids.map((id) => status.files[id]).filter((date): date is string => Boolean(date));
	return dates.sort().at(-1) ?? status.importedAt;
}

const isListSource = (source: RegistrySource) =>
	(SI_LIST_IDS as readonly string[]).includes(source.id);

type Credit = {
	key: string;
	name: string;
	publisher: string;
	href: string;
	licenceHref: string;
	attribution: string;
	/** The date of the data, printed after the attribution (`YYYY-MM-DD`). */
	date: string | null;
};

/**
 * Every distinct credit of the Slovenian sources, once each: the three ZZZS lists share the
 * insurer's line, dated by the list's data; ZZZS's workbook of the doctors' locations has its own
 * (no licence stated: the insurer and the file), dated by the workbook; GURS's register keeps its
 * own, whose date of state GURS asks to be part of the line.
 */
function slovenianCredits(status: ImportStatus | null): Credit[] {
	const lists = slovenia.registries.filter(isListSource);
	const places = slovenia.registries.filter(
		(source) => source.id === SI_LOCATIONS_ID || source.id === PLACES_SOURCE_ID,
	);
	const first = lists[0];
	const credits: Credit[] = [];
	if (first) {
		credits.push({
			key: ZZZS_CREDIT,
			name: "Poimenski seznami zdravnikov, ki so lahko osebni zdravniki",
			publisher: first.publisher,
			href: first.url,
			licenceHref: first.licenceUrl ?? LINKS.ccBy4,
			attribution: first.attribution ?? "",
			date: sourcesDate(status, SI_LIST_IDS),
		});
	}
	for (const source of places) {
		credits.push({
			key: source.id,
			name: source.name,
			publisher: source.publisher,
			href: source.url,
			licenceHref: source.licenceUrl ?? (source.id === SI_LOCATIONS_ID ? ZZZS_TERMS : LINKS.ccBy4),
			attribution: source.attribution ?? "",
			date: status ? (status.files[source.id] ?? null) : null,
		});
	}
	return credits;
}

/** The line "state of <date>" printed after a credit (GURS asks for the date of the data's state). */
const stateOf = (ctx: LegalContext, key: string, date: string | null) =>
	date ? ctx.t(key, { date: ctx.importDate(date) }) : null;

export const sloveniaLegal: MarketLegal = {
	status: () => getImportStatus("si"),
	pages: {
		legal: {
			namespace: "LegalNoticeSi",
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
			namespace: "PrivacySi",
			mark: "draft",
			noteFacts: PRIVACY_FACTS,
			sections: [
				{ id: "controller", prose: "controller", blocks: [controllerFacts] },
				{ id: "directory", prose: "directory" },
				{
					id: "sources",
					prose: "sources",
					blocks: [
						{
							kind: "sourceList",
							// Every credit with its attribution, word for word (CC BY 4.0), dated.
							items: async (ctx) =>
								slovenianCredits(await getImportStatus("si")).map(
									(credit): SourceItem => ({
										id: credit.key,
										name: credit.name,
										publisher: credit.publisher,
										url: credit.href,
										attribution: { text: credit.attribution, lang: "sl" },
										note: stateOf(ctx, "stateOf", credit.date),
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
						{ kind: "external", href: IP_COMPLAINT, label: "authorityLink" },
					],
				},
				{ id: "changes", prose: "changes" },
			],
		},
		terms: {
			namespace: "TermsSi",
			mark: "draft",
			noteFacts: TERMS_FACTS,
			sections: [
				{ id: "service", prose: "service", blocks: [serviceFacts] },
				{ id: "content", prose: "content" },
				{ id: "health", prose: "health" },
				{ id: "doctors", prose: "practitioners" },
				{
					id: "removal",
					prose: "removal",
					blocks: [{ kind: "link", to: "/donnees", label: { ns: "DataSi", key: "title" } }],
				},
				{ id: "liability", prose: "liability" },
				{ id: "code-and-data", prose: "ip" },
				{ id: "law", prose: "law", blocks: [contactFacts()] },
			],
		},
		accessibility: {
			namespace: "AccessibilitySi",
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
			namespace: "DataSi",
			sections: [
				{
					id: "updates",
					prose: { heading: "status.heading", body: ["status.body"] },
					blocks: [
						facts(
							{
								label: "status.listDate",
								date: async () => sourcesDate(await getImportStatus("si"), SI_LIST_IDS),
								empty: "status.notImportedValue",
							},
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
						),
						{ kind: "importStatus" },
					],
				},
				sourcesSection(
					sourcesTable(async (ctx) => {
						const credits = slovenianCredits(await getImportStatus("si"));
						const creditOf = (source: RegistrySource) =>
							credits.find(
								(credit) => credit.key === (isListSource(source) ? ZZZS_CREDIT : source.id),
							);
						return [
							...slovenia.registries.map((source): SourceRow => {
								const credit = creditOf(source);
								const attribution = credit?.attribution ?? source.attribution ?? null;
								return {
									key: source.id,
									name: source.name,
									publisher: source.publisher,
									href: source.url,
									use: ctx.t(`sources.items.${source.id}.use`),
									// The workbook of locations states no licence; its re-use was requested.
									licence:
										source.id === SI_LOCATIONS_ID
											? ctx.t("sources.locationsLicence")
											: ctx.t("sources.ccBy"),
									licenceHref: credit?.licenceHref ?? source.licenceUrl ?? LINKS.ccBy4,
									attribution: attribution ? { text: attribution, lang: "sl" } : null,
									last: ctx.t(`sources.items.${source.id}.frequency`),
									lang: "sl",
									note: stateOf(ctx, "sources.stateOf", credit?.date ?? null),
								};
							}),
							mapRow(ctx),
							postcodesRow(ctx),
						];
					}),
					[
						{
							kind: "subsection",
							blocks: [
								{ kind: "external", href: GURS_TERMS, label: "sources.gursTerms", inline: true },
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
								LISTED_KINDS.map((profession) => ctx.t(`coverage.kinds.${profession}`)),
						},
					],
				}),
				dataSection("pages", "pages", { list: true }),
				dataSection("new-patients", "acceptance"),
				dataSection("chamber", "chamber"),
				dataSection("identifiers", "identifiers", { list: true }),
				...formSections(),
			],
		},
	},
};
