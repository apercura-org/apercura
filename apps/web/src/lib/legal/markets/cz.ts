import { czechia } from "@apercura/core/country";
import { CZ_FACILITY_KINDS } from "@apercura/core/taxonomy";
import type { LegalFact } from "~/lib/legal";
import type { MarketLegal } from "~/lib/legal/pages";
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
	registryList,
	registryRow,
	serviceFacts,
	sourcesSection,
	sourcesTable,
	statementFacts,
	statusSection,
	TERMS_FACTS,
} from "./shared";

/*
 * The Czech pages (`/cz/pravni-informace`…), written for Czech law: the legal information names
 * no hosting provider section, Czech law asking a business website for its own identification
 * only (§ 435 of the Civil Code); the hosting provider appears among the processors of the
 * privacy page. GDPR articles 13, 14 and 21 with the ÚOOÚ, a directory without booking, a
 * voluntary WCAG 2.2 AA statement, and the sources under CC BY 4.0.
 */

/** The complaint page of the Office for Personal Data Protection (ÚOOÚ), checked 2026-11-26. */
const UOOU_COMPLAINT = "https://uoou.gov.cz/verejnost/stiznost-na-spravce-nebo-zpracovatele";

/** ČÚZK's terms of its spatial open data (attribution „ČÚZK, [rok]“), checked 2026-11-26. */
const CUZK_TERMS =
	"https://www.cuzk.gov.cz/Predpisy/Podminky-poskytovani-prostor-dat-a-sitovych-sluzeb/Podminky-poskytovani-prostorovych-dat-CUZK.aspx";

/** The facts the legal information prints: no hosting section. */
const CZ_NOTICE_FACTS: LegalFact[] = [
	"publisherName",
	"publisherLegalForm",
	"publisherAddress",
	"publisherPhone",
	"contactEmail",
	"publisherRegistration",
	"publicationDirector",
];

export const czechiaLegal: MarketLegal = {
	status: () => getImportStatus("cz"),
	pages: {
		legal: {
			namespace: "LegalNoticeCz",
			mark: "draft",
			noteFacts: CZ_NOTICE_FACTS,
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
			namespace: "PrivacyCz",
			mark: "draft",
			noteFacts: PRIVACY_FACTS,
			sections: [
				{ id: "controller", prose: "controller", blocks: [controllerFacts] },
				{ id: "directory", prose: "directory" },
				{ id: "people", prose: "people" },
				{ id: "sources", prose: "sources", blocks: [registryList(czechia.registries)] },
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
						{ kind: "external", href: UOOU_COMPLAINT, label: "authorityLink" },
					],
				},
				{ id: "changes", prose: "changes" },
			],
		},
		terms: {
			namespace: "TermsCz",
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
					blocks: [{ kind: "link", to: "/donnees", label: { ns: "DataCz", key: "title" } }],
				},
				{ id: "liability", prose: "liability" },
				{ id: "code-and-data", prose: "ip" },
				{ id: "law", prose: "law", blocks: [contactFacts()] },
			],
		},
		accessibility: {
			namespace: "AccessibilityCz",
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
			namespace: "DataCz",
			sections: [
				statusSection(),
				sourcesSection(
					sourcesTable((ctx) => [
						...czechia.registries.map((source) =>
							registryRow(ctx, source, {
								name: ctx.t("sources.ccBy"),
								href: source.licenceUrl ?? LINKS.ccBy4,
							}),
						),
						mapRow(ctx),
						postcodesRow(ctx),
					]),
					[
						{
							kind: "subsection",
							heading: "sources.citationHeading",
							blocks: [
								{ kind: "paragraph", text: "sources.citation", lang: "cs", small: true },
								{ kind: "external", href: CUZK_TERMS, label: "sources.ruianTerms", inline: true },
							],
						},
					],
				),
				dataSection("coverage", "coverage", {
					blocks: [
						{
							kind: "list",
							heading: "coverage.kindsLabel",
							// The NRPZS facility kinds imported, by profession, in the register's code order.
							items: Object.values(CZ_FACILITY_KINDS).map(
								(profession) => `coverage.kinds.${profession}`,
							),
						},
					],
				}),
				dataSection("identifiers", "identifiers", { list: true }),
				...formSections(),
			],
		},
	},
};
