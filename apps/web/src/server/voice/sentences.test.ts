import {
	disclosesAssistant,
	givesEmergencyNumbers,
	inventedFigures,
	soundsLikeAdvice,
	VOICE_LANGUAGES,
} from "@apercura/core/voice";
import { describe, expect, it } from "vitest";
import { voiceSentences } from "./sentences";

const PARIS = "Europe/Paris";
const STARTS_AT = "2026-12-18T08:30:00.000Z";
const sentences = (language: (typeof VOICE_LANGUAGES)[number], keptDays: number | null = null) =>
	voiceSentences({ language, practiceName: "Camille Exemple", timeZone: PARIS, keptDays });

describe.each(VOICE_LANGUAGES)("what the assistant says in %s", (language) => {
	it("opens by saying that an automated assistant speaks, then names the practice", () => {
		const { opening } = sentences(language);
		expect(disclosesAssistant(opening, language)).toBe(true);
		expect(opening).toContain("Camille Exemple");
	});

	it("says at the start that a transcript is kept, and for how long", () => {
		expect(sentences(language, 7).opening).toContain("7");
		expect(sentences(language).opening).not.toContain("7");
	});

	it("gives 15 and 112 in an emergency, and when it cannot go on", () => {
		expect(givesEmergencyNumbers(sentences(language).emergency)).toBe(true);
		expect(givesEmergencyNumbers(sentences(language).failed)).toBe(true);
		expect(givesEmergencyNumbers(sentences(language).unavailable)).toBe(true);
		expect(givesEmergencyNumbers(sentences(language).dictate)).toBe(true);
		expect(givesEmergencyNumbers(sentences(language).opening)).toBe(true);
	});

	it("reads a time back in the practice's time zone, with the name and the place", () => {
		const said = sentences(language).readBack({
			type: "Consultation",
			place: "1 rue de l’Exemple",
			startsAt: STARTS_AT,
			patient: "Alex Exemple",
		});
		for (const part of ["Consultation", "1 rue de l’Exemple", "Alex Exemple", "18"]) {
			expect(said).toContain(part);
		}
		expect(inventedFigures(said, { facts: ["09:30"], heard: [] })).toEqual([]);
	});

	it("gives a code one digit at a time, twice, and only when there is one", () => {
		const { booked } = sentences(language);
		const withCode = booked({ startsAt: STARTS_AT, pending: false, code: "480213" });
		expect(withCode.split("4, 8, 0, 2, 1, 3")).toHaveLength(3);
		const without = booked({ startsAt: STARTS_AT, pending: false, code: null });
		expect(without.length).toBeLessThan(withCode.length);
	});

	it("never says booked of a request the practice still has to answer", () => {
		const { booked } = sentences(language);
		expect(booked({ startsAt: STARTS_AT, pending: true, code: null })).not.toBe(
			booked({ startsAt: STARTS_AT, pending: false, code: null }),
		);
	});

	it("gives no advice in its own sentences", () => {
		for (const said of Object.values(sentences(language))) {
			if (typeof said === "string") expect(soundsLikeAdvice(said), said).toBe(false);
		}
	});
});
