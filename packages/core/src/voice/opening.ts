import { phrases, plainWords, type VoiceLanguage } from "./text";

/*
 * Regulation (EU) 2024/1689 (AI Act), article 50(1) and (5): people are told that they interact
 * with an AI system, clearly and at the latest at the time of the first interaction. Here: in the
 * first words, before the caller has said anything.
 */

/** The words within which the caller knows that a machine speaks. */
export const DISCLOSURE_WORDS = 12;

const DISCLOSURE: Record<VoiceLanguage, RegExp> = {
	fr: phrases(["(assistant|assistante) (automatique|automatise|automatisee)"]),
	en: phrases(["automated assistant"]),
	de: phrases(["(automatische|automatischer|automatischen) (assistent|assistentin|assistenten)"]),
	es: phrases(["asistente (automatico|automatica|automatizado)"]),
	it: phrases(["assistente (automatico|automatica|automatizzato)"]),
};

/**
 * Whether the opening sentence says in its first words that an automated assistant speaks. A
 * practice's name comes after: it can be long, and it must not push the disclosure back.
 */
export function disclosesAssistant(opening: string, language: VoiceLanguage): boolean {
	const first = plainWords(opening).split(" ").slice(0, DISCLOSURE_WORDS).join(" ");
	return DISCLOSURE[language].test(first);
}
