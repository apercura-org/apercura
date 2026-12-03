import { AT_STATES, austria } from "@apercura/core/country";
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
	hostFacts,
	mapRow,
	NOTICE_FACTS,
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
 * Austria's pages (`/at/impressum`, `/at/datenschutz`, `/at/nutzungsbedingungen`,
 * `/at/barrierefreiheit`, `/at/daten`), written for Austrian law: ECG § 5 and MedienG § 25,
 * the GDPR with the Datenschutzbehörde, a directory without booking, an honest accessibility
 * statement, and the sources under CC BY 4.0.
 */

/** The Länder whose open data feeds the directory (Wien, Steiermark, Salzburg). */
export const AT_COVERED_STATES = ["9", "6", "5"] as const;

const covered = new Set<string>(AT_COVERED_STATES);

export const austriaLegal: MarketLegal = {
	status: () => getImportStatus("at"),
	pages: {
		legal: {
			namespace: "ImpressumAt",
			mark: "draft",
			noteFacts: NOTICE_FACTS,
			sections: [
				{ id: "medieninhaber", prose: "provider", blocks: [providerFacts] },
				{ id: "unternehmensgegenstand", prose: "purpose" },
				{
					id: "herausgeber",
					prose: "publisher",
					blocks: [facts({ label: "fields.publisher", fact: "publicationDirector" })],
				},
				{ id: "grundlegende-richtung", prose: "line" },
				{ id: "hosting", prose: "hosting", blocks: [hostFacts] },
				{ id: "inhalte", prose: "liability" },
				{
					id: "code-und-daten",
					prose: "ip",
					blocks: [{ kind: "link", to: "/donnees", label: "dataLink" }],
				},
				{ id: "stand", prose: "review", draftOnly: true },
			],
		},
		privacy: {
			namespace: "PrivacyAt",
			mark: "draft",
			noteFacts: PRIVACY_FACTS,
			sections: [
				{ id: "verantwortlicher", prose: "controller", blocks: [controllerFacts] },
				{ id: "verzeichnis", prose: "directory" },
				{ id: "quellen", prose: "sources", blocks: [registryList(austria.registries)] },
				{ id: "abwaegung", prose: "balancing" },
				{
					id: "widerspruch",
					prose: "objection",
					blocks: [{ kind: "link", to: "/donnees", hash: "entfernen", label: "objectLink" }],
				},
				{ id: "konten", prose: "accounts" },
				{ id: "anliegen", prose: "requests" },
				{ id: "technik", prose: "technical" },
				noTrackingSection("kein-tracking"),
				audienceSection("reichweitenmessung"),
				errorLogsSection("fehlerprotokolle"),
				{ id: "empfaenger", prose: "recipients", blocks: [recipientFacts] },
				{ id: "uebermittlung", prose: "transfers" },
				{
					id: "rechte",
					prose: "rights",
					blocks: [
						contactFacts("fields.email"),
						{ kind: "external", href: LINKS.dsbComplaint, label: "dsbLink" },
					],
				},
				{ id: "aenderungen", prose: "changes" },
			],
		},
		terms: {
			namespace: "TermsAt",
			mark: "draft",
			noteFacts: TERMS_FACTS,
			sections: [
				{ id: "dienst", prose: "service", blocks: [serviceFacts] },
				{ id: "inhalt", prose: "content" },
				{ id: "gesundheit", prose: "health" },
				{ id: "aerztinnen-und-aerzte", prose: "practitioners" },
				{
					id: "entfernung",
					prose: "removal",
					blocks: [{ kind: "link", to: "/donnees", label: { ns: "DataAt", key: "title" } }],
				},
				{ id: "haftung", prose: "liability" },
				{ id: "code-und-daten", prose: "ip" },
				{ id: "recht", prose: "law", blocks: [contactFacts()] },
			],
		},
		accessibility: {
			namespace: "AccessibilityAt",
			mark: "audit",
			noteFacts: ["contactEmail"],
			sections: [
				{ id: "geltungsbereich", prose: "scope" },
				{ id: "stand", prose: "status", blocks: [statementFacts] },
				{ id: "geprueft", prose: "tests" },
				{ id: "ausstehend", prose: "pending" },
				{ id: "melden", prose: "feedback", blocks: [contactFacts()] },
			],
		},
		data: {
			namespace: "DataAt",
			sections: [
				statusSection("aktualisierung"),
				sourcesSection(
					sourcesTable((ctx) => [
						...austria.registries.map((source) =>
							registryRow(ctx, source, {
								name: "CC BY 4.0",
								href: source.licenceUrl ?? LINKS.ccBy4,
							}),
						),
						mapRow(ctx),
						postcodesRow(ctx),
					]),
				),
				dataSection("bundeslaender", "coverage", {
					blocks: [
						facts(
							...Object.entries(AT_STATES)
								.sort(([, a], [, b]) => a.localeCompare(b, "de"))
								.map(([code, name]) => ({
									label: { literal: name },
									value: covered.has(code) ? "coverage.covered" : "coverage.claimedOnly",
								})),
						),
					],
				}),
				dataSection("berichtigen", "correct", {
					blocks: [{ kind: "form", form: "report", prefix: "correct" }],
				}),
				dataSection("entfernen", "remove", {
					blocks: [{ kind: "form", form: "removal", prefix: "remove" }],
				}),
			],
		},
	},
};
