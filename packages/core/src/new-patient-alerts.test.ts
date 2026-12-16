import { describe, expect, it } from "vitest";
import {
	type FoundOpening,
	groupOpenings,
	hasNewPatientAlerts,
	NEW_PATIENT_ALERT_DAYS,
	NEW_PATIENT_ALERT_RENEWAL_DAYS,
	newPatientAlertEnd,
	newPatientAlertOverSince,
	newPatientAlertRenewalSince,
	peopleAskingRounded,
} from "./new-patient-alerts";

const DAY = 86_400_000;

describe("alerts about new patients", () => {
	it("never outlive six months, whatever the months", () => {
		for (const day of ["2026-08-31", "2027-01-01", "2027-02-28", "2027-07-01", "2028-02-29"]) {
			const confirmed = Date.parse(`${day}T09:00:00Z`);
			const sixMonths = new Date(confirmed);
			sixMonths.setUTCMonth(sixMonths.getUTCMonth() + 6);
			expect(newPatientAlertEnd(confirmed), day).toBeLessThanOrEqual(sixMonths.getTime());
		}
	});

	it("are over at their end, and offered to go on two weeks before", () => {
		const confirmed = Date.parse("2027-01-10T09:00:00Z");
		const end = newPatientAlertEnd(confirmed);
		expect(end - confirmed).toBe(NEW_PATIENT_ALERT_DAYS * DAY);
		expect(newPatientAlertOverSince(end)).toBe(confirmed);
		expect(newPatientAlertRenewalSince(end - NEW_PATIENT_ALERT_RENEWAL_DAYS * DAY)).toBe(confirmed);
	});

	it("exist for the practitioners who state it themselves, never for an establishment", () => {
		expect(hasNewPatientAlerts("medecin-generaliste")).toBe(true);
		for (const slug of ["hopital", "pharmacie", "no-such-listing", ""]) {
			expect(hasNewPatientAlerts(slug), slug).toBe(false);
		}
	});

	it("tell a practitioner a rounded number, and nothing under five", () => {
		expect([0, 1, 4, 5, 9, 10, 14, 101].map(peopleAskingRounded)).toEqual([
			null,
			null,
			null,
			5,
			5,
			10,
			10,
			100,
		]);
	});

	it("name each page once, nearest first, under the first alert that finds it", () => {
		const found = (alertId: string, practitionerId: number, meters: number): FoundOpening => ({
			alertId,
			practitionerId,
			meters,
		});
		expect(
			groupOpenings(
				["a", "b", "c"],
				[
					found("a", 1, 9_000),
					found("a", 2, 400),
					// The same practitioner's other place, further away.
					found("a", 2, 12_000),
					found("b", 1, 100),
					found("b", 3, 100),
					found("c", 3, 50),
				],
			),
		).toEqual([
			{ alertId: "a", pages: [found("a", 2, 400), found("a", 1, 9_000)] },
			{ alertId: "b", pages: [found("b", 3, 100)] },
		]);
		expect(groupOpenings(["a"], [])).toEqual([]);
	});
});
