import { FR_COG_PASSAGE_DATE, FR_COG_PASSAGE_URL } from "@apercura/core/country";
import { LEGAL_REVIEW_PLACEHOLDERS } from "~/lib/legal";
import type { MarketLegal, SourceRow } from "~/lib/legal/pages";
import { LINKS } from "~/lib/links";
import { getRegistryStatus, type RegistryFile } from "~/server/queries/registry";
import {
	lettersPart,
	ownerStatements,
	privacyModules,
	recipientParts,
	termsModules,
	transfers,
	waitlistPart,
} from "./fr-modules";
import { audienceSection, errorLogsSection, noTrackingSection, postcodesRow } from "./shared";

/*
 * France's institutional pages, also shown in the interface translations (`/fr-en`, `/fr-de`,
 * `/fr-es`, `/fr-it`): the LCEN's legal notice (art. 6 III), the GDPR's privacy policy with
 * the CNIL, the terms with the conventionnement notice (order of 30 May 2018, art. 5), the
 * RGAA 4.1 statement with the Défenseur des droits, and the data page on the Licence Ouverte.
 */

type SourceKey = RegistryFile | "geo" | "cogPassage" | "geocoder" | "map";

/** The sources of the directory, in the order the import uses them. */
const SOURCES: { key: SourceKey; href: string; licence: "licenceOuverte" | "odbl" }[] = [
	{ key: "personneActivite", href: LINKS.annuaireSante, licence: "licenceOuverte" },
	{ key: "savoirFaire", href: LINKS.annuaireSante, licence: "licenceOuverte" },
	{ key: "diplomes", href: LINKS.annuaireSante, licence: "licenceOuverte" },
	{ key: "finess", href: LINKS.finess, licence: "licenceOuverte" },
	{ key: "ameli", href: LINKS.ameli, licence: "licenceOuverte" },
	{ key: "ameliCds", href: LINKS.ameli, licence: "licenceOuverte" },
	{ key: "geo", href: LINKS.geoApi, licence: "licenceOuverte" },
	{ key: "cogPassage", href: FR_COG_PASSAGE_URL, licence: "licenceOuverte" },
	{ key: "geocoder", href: LINKS.geocoder, licence: "licenceOuverte" },
	{ key: "map", href: LINKS.openStreetMap, licence: "odbl" },
];

const isFileKey = (key: SourceKey): key is RegistryFile =>
	key !== "geo" && key !== "cogPassage" && key !== "geocoder" && key !== "map";

export const franceLegal: MarketLegal = {
	status: getRegistryStatus,
	pages: {
		legal: {
			namespace: "LegalPage",
			mark: "draft",
			noteFacts: "all",
			sections: [
				{
					id: "editeur",
					prose: "publisher",
					blocks: [
						{
							kind: "facts",
							rows: [
								{ label: "fields.name", fact: "publisherName" },
								{ label: "fields.legalForm", fact: "publisherLegalForm" },
								{ label: "fields.address", fact: "publisherAddress" },
								{ label: "fields.phone", fact: "publisherPhone" },
								{ label: "fields.email", fact: "contactEmail", email: true },
								{ label: "fields.registration", fact: "publisherRegistration" },
							],
						},
					],
				},
				{
					id: "direction",
					prose: "director",
					blocks: [
						{ kind: "facts", rows: [{ label: "fields.director", fact: "publicationDirector" }] },
					],
				},
				{
					id: "hebergeur",
					prose: "hosting",
					blocks: [
						{
							kind: "facts",
							rows: [
								{ label: "fields.hostName", fact: "hostName" },
								{ label: "fields.hostAddress", fact: "hostAddress" },
								{ label: "fields.hostPhone", fact: "hostPhone" },
								// Hosting by an HDS-certified host is only stated where it is true (lib/pillars.ts).
								{
									label: "fields.healthData",
									value: (ctx) => ctx.t("hdsHosted", { host: ctx.env.hdsHost ?? "" }),
									when: (ctx) => Boolean(ctx.env.hdsHost),
								},
							],
						},
					],
				},
				{
					id: "code-et-donnees",
					prose: "ip",
					blocks: [{ kind: "link", to: "/donnees", label: "dataLink" }],
				},
				{ id: "statut", prose: "review", draftOnly: true },
			],
		},
		privacy: {
			namespace: "PrivacyPage",
			mark: "draft",
			noteFacts: "all",
			sections: [
				{
					id: "responsable",
					prose: "roles",
					blocks: [
						{
							kind: "facts",
							rows: [
								{ label: "fields.controller", fact: "publisherName" },
								{ label: "fields.address", fact: "publisherAddress" },
								{ label: "fields.dpo", fact: "dpoContact" },
								{ label: "fields.effectiveDate", fact: "effectiveDate" },
							],
						},
					],
				},
				{ id: "professionnels", prose: "practitioners" },
				ownerStatements,
				{ id: "comptes", prose: "accounts", blocks: [lettersPart] },
				{ id: "patients", prose: "patients", blocks: [waitlistPart] },
				...privacyModules,
				{ id: "signalements", prose: "reports" },
				{ id: "securite", prose: "security" },
				{
					id: "destinataires",
					prose: "recipients",
					blocks: [
						{
							kind: "facts",
							rows: [
								{ label: "fields.hostingProvider", fact: "hostName" },
								{
									label: "fields.hosting",
									value: (ctx) =>
										ctx.env.hdsHost ? ctx.t("hostedBy", { host: ctx.env.hdsHost }) : null,
								},
								{ label: "fields.smtp", fact: "smtpProvider" },
							],
						},
						...recipientParts,
					],
				},
				transfers,
				{ id: "cookies", prose: "cookies" },
				noTrackingSection("sans-pistage"),
				audienceSection("mesure-audience"),
				errorLogsSection("journaux-erreurs"),
				{
					id: "droits",
					prose: "rights",
					blocks: [
						{
							kind: "facts",
							rows: [{ label: "fields.contact", fact: "contactEmail", email: true }],
						},
						{ kind: "external", href: LINKS.cnilComplaint, label: "cnilLink" },
					],
				},
				{
					id: "opposition",
					prose: "objection",
					blocks: [{ kind: "link", to: "/donnees", hash: "retrait", label: "objectLink" }],
				},
				{ id: "mises-a-jour", prose: "changes" },
			],
		},
		terms: {
			namespace: "TermsPage",
			mark: "draft",
			noteFacts: "all",
			sections: [
				{
					id: "service",
					prose: "service",
					blocks: [
						{
							kind: "facts",
							rows: [
								{ label: "fields.publisher", fact: "publisherName" },
								{ label: "fields.effectiveDate", fact: "effectiveDate" },
								{ label: "fields.contact", fact: "contactEmail", email: true },
							],
						},
					],
				},
				{ id: "contenu", prose: "content" },
				{
					id: "honoraires",
					prose: "fees",
					blocks: [
						{
							kind: "facts",
							rows: [
								{
									label: "fields.conventionnementWording",
									placeholder: LEGAL_REVIEW_PLACEHOLDERS.conventionnementWording,
								},
							],
						},
					],
				},
				{ id: "rendez-vous", prose: "booking" },
				{ id: "avis-medical", prose: "health" },
				{ id: "professionnels", prose: "practitioners" },
				...termsModules,
				{ id: "retrait", prose: "removal" },
				{ id: "responsabilite", prose: "liability" },
				{ id: "code-et-donnees", prose: "ip" },
				{
					id: "droit-applicable",
					prose: "law",
					blocks: [{ kind: "facts", rows: [{ label: "fields.law", value: "fields.lawValue" }] }],
				},
			],
		},
		accessibility: {
			namespace: "AccessibilityPage",
			mark: "audit",
			noteFacts: ["contactEmail"],
			sections: [
				{ id: "engagement", prose: "commitment" },
				{
					id: "conformite",
					prose: "status",
					blocks: [
						{
							kind: "facts",
							rows: [
								{ label: "fields.framework", value: "fields.frameworkValue" },
								{ label: "fields.status", value: "fields.statusValue" },
								{ label: "fields.rate", value: "fields.rateValue" },
								{ label: "fields.date", statementDate: true },
							],
						},
					],
				},
				{ id: "tests", prose: "tests" },
				{ id: "a-verifier", prose: "pending" },
				{ id: "technologies", prose: "technologies" },
				{
					id: "signaler",
					prose: "feedback",
					blocks: [
						{
							kind: "facts",
							rows: [{ label: "fields.contact", fact: "contactEmail", email: true }],
						},
					],
				},
				{
					id: "recours",
					prose: "recourse",
					blocks: [{ kind: "external", href: LINKS.defenseurForm, label: "defenseurLink" }],
				},
			],
		},
		data: {
			namespace: "DataPage",
			sections: [
				{
					id: "mise-a-jour",
					prose: { heading: "status.heading", body: ["status.body"] },
					blocks: [
						{
							kind: "facts",
							rows: [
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
							],
						},
						{ kind: "importStatus" },
					],
				},
				{
					id: "sources",
					prose: { heading: "sources.heading", body: ["sources.body"] },
					blocks: [
						{
							kind: "sourcesTable",
							caption: "sources.caption",
							columns: {
								source: "sources.columns.source",
								use: "sources.columns.use",
								licence: "sources.columns.licence",
								last: "sources.columns.date",
							},
							rows: async (ctx) => {
								const registry = await getRegistryStatus();
								const rows = SOURCES.map((source): SourceRow => {
									const fileDate =
										source.key === "cogPassage"
											? FR_COG_PASSAGE_DATE
											: isFileKey(source.key)
												? registry?.files[source.key]
												: undefined;
									return {
										key: source.key,
										name: ctx.t(`sources.items.${source.key}.name`),
										publisher: ctx.t(`sources.items.${source.key}.producer`),
										href: source.href,
										use: ctx.t(`sources.items.${source.key}.use`),
										licence: ctx.t(`sources.${source.licence}`),
										licenceHref: source.licence === "odbl" ? LINKS.odbl : LINKS.licenceOuverte,
										last: fileDate ? { date: fileDate } : { none: ctx.t("sources.noDate") },
									};
								});
								return [...rows, postcodesRow(ctx)];
							},
						},
						{
							kind: "sourceNote",
							label: "sources.sourceLabel",
							text: "sources.attribution",
							href: LINKS.licenceOuverte,
							link: "sources.licenceLink",
						},
					],
				},
				{ id: "pages", prose: { raw: "rules" } },
				{
					id: "corriger",
					prose: {
						heading: "correct.heading",
						body: { raw: "correct.body" },
						list: { raw: "correct.list" },
					},
					blocks: [{ kind: "form", form: "report", prefix: "correct" }],
				},
				{
					id: "retrait",
					prose: { heading: "remove.heading", body: { raw: "remove.body" } },
					blocks: [{ kind: "form", form: "removal", prefix: "remove" }],
				},
			],
		},
	},
};
