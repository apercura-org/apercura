import { describe, expect, it } from "vitest";
import {
	holdsPatientList,
	NEW_PATIENTS_REMINDER_DAYS,
	NEW_PATIENTS_SHOWN_DAYS,
	newPatientsDueSince,
	newPatientsShownSince,
	newPatientsShownUntil,
	ownerStatesNewPatients,
	statesFamilyDoctor,
} from "./new-patients";

const DAY = 86_400_000;

describe("new patients", () => {
	it("shows a statement for 90 days, and calls it due 14 days before", () => {
		const confirmed = Date.parse("2027-03-01T09:00:00Z");
		const until = newPatientsShownUntil(confirmed);
		expect(new Date(until).toISOString()).toBe("2027-05-30T09:00:00.000Z");
		expect(newPatientsShownSince(until)).toBe(confirmed);
		expect(newPatientsDueSince(until - NEW_PATIENTS_REMINDER_DAYS * DAY)).toBe(confirmed);
		expect(NEW_PATIENTS_SHOWN_DAYS).toBe(90);
	});

	it("is not asked of a place that holds no list of patients", () => {
		for (const [country, slug] of [
			["FR", "pharmacie"],
			["FR", "laboratoire"],
			["FR", "ehpad"],
			["FR", "hopital"],
			["GB", "hospices"],
			["NO", "legevakter"],
			["HR", "ljekarne"],
		] as const) {
			expect(holdsPatientList(country, slug), slug).toBe(false);
		}
		for (const [country, slug] of [
			["FR", "medecin-generaliste"],
			["FR", "centre-de-sante"],
			["GB", "dental-practices"],
			["IE", null],
		] as const) {
			expect(ownerStatesNewPatients(country, slug), String(slug)).toBe(true);
		}
	});

	it("leaves Slovenia to its insurer's list, and the family doctor to France's GPs", () => {
		expect(holdsPatientList("SI", "druzinski-zdravnik")).toBe(true);
		expect(ownerStatesNewPatients("SI", "druzinski-zdravnik")).toBe(false);
		expect(statesFamilyDoctor("FR", "medecin-generaliste")).toBe(true);
		expect(statesFamilyDoctor("FR", "dermatologue")).toBe(false);
		expect(statesFamilyDoctor("GB", "gp-practices")).toBe(false);
	});
});
