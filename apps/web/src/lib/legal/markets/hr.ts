import { croatia, HR_LIST_IDS, type RegistrySource } from "@apercura/core/country";
import { HR_PROFESSIONS } from "@apercura/core/taxonomy";
import type { LegalContext, MarketLegal, SourceItem, SourceRow } from "~/lib/legal/pages";
import { LINKS } from "~/lib/links";
import { croatianAttribution, HR_PLACES_SOURCE_ID } from "~/lib/market";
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
	PRIVACY_FACTS,
	providerFacts,
	recipientFacts,
	serviceFacts,
	sourcesSection,
	sourcesTable,
	statementFacts,
	TERMS_FACTS,
} from "./shared";

/*
 * Croatia's pages (`/hr/impresum`, `/hr/zastita-osobnih-podataka`, `/hr/uvjeti-koristenja`,
 * `/hr/pristupacnost`, `/hr/podaci`), written for Croatian law: the legal notice gives the
 * information article 6 of the Electronic Commerce Act (Zakon o elektroničkoj trgovini) asks a
 * service provider to make permanently available; the privacy notice carries, as Slovenia's
 * does, the legitimate-interest assessment, the article 14 notice and the article 21 objection a
 * directory of named doctors, and of private practices named after their holders, needs; the
 * hosting provider appears among the processors of the privacy page, never with a location.
 * Every text is a draft for the owner's and a Croatian lawyer's review.
 */

/**
 * The Personal Data Protection Agency's page on lodging a complaint (zahtjev za utvrđivanje
 * povrede prava), its address (Selska cesta 136, 10000 Zagreb) and e-mail (azop@azop.hr).
 * To be checked again at the legal review.
 */
const AZOP_COMPLAINT = "https://azop.hr/zahtjev-za-utvrdivanje-povrede-prava/";

/** HZZO's open licence for the reuse of its information (Otvorena dozvola). */
const HZZO_LICENCE =
	"https://hzzo.hr/pravo-na-pristup-informacijama/otvorena-dozvola-za-ponovnu-uporabu-informacija-hrvatskog-zavoda";

/** The key of the one credit line the HZZO lists share. */
const HZZO_CREDIT = "hr-hzzo";

/** The kinds of doctor and institution listed, in the taxonomy's order. */
const LISTED_KINDS = Object.keys(HR_PROFESSIONS);

/**
 * The date (`YYYY-MM-DD`) of the data of the HZZO lists: the newest publication date the last
 * Croatian import recorded for their files (keyed by registry id), else the day of that import;
 * null before any import.
 */
function listsDate(status: ImportStatus | null): string | null {
	if (!status) return null;
	const dates = HR_LIST_IDS.map((id) => status.files[id]).filter((date): date is string =>
		Boolean(date),
	);
	return dates.sort().at(-1) ?? status.importedAt;
}

const isListSource = (source: RegistrySource) =>
	(HR_LIST_IDS as readonly string[]).includes(source.id);

type Credit = {
	key: string;
	name: string;
	publisher: string;
	href: string;
	licenceHref: string;
	/** The attribution word for word: HZZO's with the date of its data and the page's address. */
	attribution: string;
};

/**
 * Every distinct credit of the Croatian sources, once each: the HZZO lists share the
 * sentence HZZO's open licence asks for, dated by the newest list's data and followed by the page
 * they are published on; GeoNames keeps its own line.
 */
function croatianCredits(status: ImportStatus | null): Credit[] {
	const lists = croatia.registries.filter(isListSource);
	const first = lists[0];
	const credits: Credit[] = [];
	if (first) {
		credits.push({
			key: HZZO_CREDIT,
			name: "Popisi ugovornih subjekata HZZO-a",
			publisher: first.publisher,
			href: first.url,
			licenceHref: first.licenceUrl ?? HZZO_LICENCE,
			attribution: croatianAttribution(first.id, listsDate(status)),
		});
	}
	for (const source of croatia.registries.filter((item) => item.id === HR_PLACES_SOURCE_ID)) {
		credits.push({
			key: source.id,
			name: source.name,
			publisher: source.publisher,
			href: source.url,
			licenceHref: source.licenceUrl ?? LINKS.ccBy4,
			attribution: source.attribution ?? "",
		});
	}
	return credits;
}

/** The licence of a Croatian source, as the data page names it. */
const licenceKeyOf = (source: RegistrySource) =>
	isListSource(source) ? "sources.openLicence" : "sources.ccBy";

export const croatiaLegal: MarketLegal = {
	status: () => getImportStatus("hr"),
	pages: {
		legal: {
			namespace: "LegalNoticeHr",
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
			namespace: "PrivacyHr",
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
							// Every credit with its attribution, word for word, dated.
							items: async () =>
								croatianCredits(await getImportStatus("hr")).map(
									(credit): SourceItem => ({
										id: credit.key,
										name: credit.name,
										publisher: credit.publisher,
										url: credit.href,
										attribution: { text: credit.attribution, lang: "hr" },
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
						{ kind: "external", href: AZOP_COMPLAINT, label: "authorityLink" },
					],
				},
				{ id: "changes", prose: "changes" },
			],
		},
		terms: {
			namespace: "TermsHr",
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
					blocks: [{ kind: "link", to: "/donnees", label: { ns: "DataHr", key: "title" } }],
				},
				{ id: "liability", prose: "liability" },
				{ id: "code-and-data", prose: "ip" },
				{ id: "law", prose: "law", blocks: [contactFacts()] },
			],
		},
		accessibility: {
			namespace: "AccessibilityHr",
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
			namespace: "DataHr",
			sections: [
				{
					id: "updates",
					prose: { heading: "status.heading", body: ["status.body"] },
					blocks: [
						facts(
							{
								label: "status.listDate",
								date: async () => listsDate(await getImportStatus("hr")),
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
					sourcesTable(async (ctx: LegalContext) => {
						const credits = croatianCredits(await getImportStatus("hr"));
						const creditOf = (source: RegistrySource) =>
							credits.find(
								(credit) => credit.key === (isListSource(source) ? HZZO_CREDIT : source.id),
							);
						return [
							...croatia.registries.map((source): SourceRow => {
								const credit = creditOf(source);
								const attribution = credit?.attribution ?? source.attribution ?? null;
								return {
									key: source.id,
									name: source.name,
									publisher: source.publisher,
									href: source.url,
									use: ctx.t(`sources.items.${source.id}.use`),
									licence: ctx.t(licenceKeyOf(source)),
									licenceHref:
										credit?.licenceHref ??
										source.licenceUrl ??
										(isListSource(source) ? HZZO_LICENCE : LINKS.ccBy4),
									attribution: attribution
										? { text: attribution, lang: isListSource(source) ? "hr" : "en" }
										: null,
									last: ctx.t(`sources.items.${source.id}.frequency`),
									lang: "hr",
								};
							}),
							mapRow(ctx),
						];
					}),
					[
						{
							kind: "subsection",
							heading: "sources.changesHeading",
							blocks: [
								{ kind: "paragraph", text: "sources.changes" },
								{
									kind: "external",
									href: HZZO_LICENCE,
									label: "sources.licenceTerms",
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
							items: (ctx) =>
								LISTED_KINDS.map((profession) => ctx.t(`coverage.kinds.${profession}`)),
						},
					],
				}),
				dataSection("pages", "pages", { list: true }),
				dataSection("chamber", "chamber"),
				dataSection("identifiers", "identifiers", { list: true }),
				...formSections(),
			],
		},
	},
};
