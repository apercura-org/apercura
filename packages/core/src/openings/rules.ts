import type { LocumProfession } from "../locum/professions";
import type { OpeningKind } from "./kinds";

/*
 * What the texts ask of the contract that follows, by kind and profession: facts only, each with
 * its articles (Code de la santé publique), and the sentences in the catalogs (`OpeningRules`).
 * Checked in December 2026 on the pages of each Ordre. Where no official page confirmed a rule for
 * a kind and a profession, nothing is printed: add one only with its verified source.
 */

interface OpeningRule {
	/** Message key of the sentence. */
	key: "writtenAndSent" | "sent" | "collaborationTerms";
	/** Articles of the Code de la santé publique, as cited. */
	articles: readonly string[];
	/** Cited text that is not the Code: a message key under `OpeningRules.sources`. */
	source?: "collaborationLaw";
}

/** The contract of collaboration is void without these terms, whatever the profession. */
const TERMS: OpeningRule = { key: "collaborationTerms", articles: [], source: "collaborationLaw" };

const writtenAndSent = (...articles: string[]): OpeningRule => ({
	key: "writtenAndSent",
	articles,
});

const RULES: Record<LocumProfession, Partial<Record<OpeningKind, readonly OpeningRule[]>>> = {
	"10": {
		collaboration: [writtenAndSent("R.4127-87", "R.4127-91", "L.4113-9"), TERMS],
		association: [writtenAndSent("R.4127-91", "L.4113-9")],
	},
	"40": {
		collaboration: [writtenAndSent("R.4127-279", "L.4113-9"), TERMS],
	},
	"50": {
		collaboration: [writtenAndSent("R.4127-361", "L.4113-9"), TERMS],
		association: [writtenAndSent("R.4127-361", "L.4113-9")],
	},
	"60": {
		collaboration: [writtenAndSent("R.4312-73", "R.4312-88", "L.4113-9"), TERMS],
		association: [writtenAndSent("R.4312-73", "L.4113-9")],
	},
	"70": {
		// The code asks for the copy; the written form of a collaboration comes from the law.
		collaboration: [{ key: "sent", articles: ["R.4321-131", "L.4113-9"] }, TERMS],
		assistant: [{ key: "sent", articles: ["R.4321-131", "L.4113-9"] }],
		association: [writtenAndSent("R.4321-134", "L.4113-9")],
	},
};

export function openingRules(
	professionCode: LocumProfession,
	kind: OpeningKind,
): readonly OpeningRule[] {
	return RULES[professionCode][kind] ?? [];
}
