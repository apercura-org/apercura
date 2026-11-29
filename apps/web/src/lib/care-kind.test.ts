import { describe, expect, it } from "vitest";
import { careKind } from "./care-kind";

describe("careKind", () => {
	it.each([
		["medecin-generaliste", "doctor"],
		["gp-practices", "doctor"],
		["druzinski-zdravnik", "doctor"],
		["chirurgien-dentiste", "dentist"],
		["zubni-lekar", "dentist"],
		["dental-practices", "dentist"],
		["sage-femme", "midwife"],
		["infirmier", "nurse"],
		["pielegniarki-i-polozne", "nurse"],
		["psychiatre", "mind"],
		["ophtalmologue", "eye"],
		["ocni-lekar", "eye"],
		["cardiologue", "heart"],
		["pediatre", "child"],
		["pharmacy", "pharmacy"],
		["apteegid", "pharmacy"],
		["lekarna", "pharmacy"],
		["nursing-homes", "facility"],
		["hospitals", "facility"],
		["krankenhaeuser", "facility"],
		["anesthesiste-reanimateur", "other"],
	] as const)("reads %s as %s", (slug, kind) => {
		expect(careKind(slug)).toBe(kind);
	});
});
