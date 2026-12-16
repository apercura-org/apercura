import { describe, expect, it } from "vitest";
import { accessWindow, holdsSecret, wholeDayRuns } from "./handover";

describe("the window of a temporary access", () => {
	const engagement = { startsOn: "2027-03-22", endsOn: "2027-03-29", timeZone: "Europe/Paris" };

	it("runs from the first midnight to the end of the last day at the practice", () => {
		// The clocks change on 28 March 2027.
		expect(accessWindow({ ...engagement, marginDays: 0 })).toEqual({
			startsAt: new Date("2027-03-21T23:00:00Z"),
			expiresAt: new Date("2027-03-29T22:00:00Z"),
		});
	});

	it("adds the margin on both sides", () => {
		expect(accessWindow({ ...engagement, marginDays: 7, timeZone: "America/Martinique" })).toEqual({
			startsAt: new Date("2027-03-15T04:00:00Z"),
			expiresAt: new Date("2027-04-06T04:00:00Z"),
		});
	});
});

describe("the days printed on the page", () => {
	it("groups consecutive whole days and leaves the half-days out", () => {
		expect(
			wholeDayRuns([
				{ date: "2027-03-03", part: "full" },
				{ date: "2027-03-01", part: "full" },
				{ date: "2027-03-02", part: "full" },
				{ date: "2027-03-04", part: "morning" },
				{ date: "2027-03-08", part: "full" },
			]),
		).toEqual([
			{ startsOn: "2027-03-01", endsOn: "2027-03-03" },
			{ startsOn: "2027-03-08", endsOn: "2027-03-08" },
		]);
		expect(wholeDayRuns([{ date: "2027-03-04", part: "afternoon" }])).toEqual([]);
	});
});

describe("a code or a password in a note", () => {
	it.each([
		"code 4512",
		"Code de l’alarme : 45 12",
		"Le digicode est 12B34.",
		"code portail 1234A puis pousser",
		"mot de passe : soleil",
		"MDP=soleil",
		"Mot de passe du logiciel Exemple2027",
		"Passwort: geheim",
		"PIN 0000",
		"contraseña: sol",
		"codice 9876",
		"Demander à l’accueil, sinon code 2580 (01 99 00 00 01)",
	])("refuses %j", (text) => {
		expect(holdsSecret(text)).toBe(true);
	});

	it.each([
		"",
		"Le code est remis en main propre.",
		"Demander le code au secrétariat : 01 99 00 00 01",
		"Codes remis à 8 h 30 sur place",
		"Codes remis le 12 janvier 2027",
		"1 rue de l’Exemple, code postal 75011",
		"Les codes CCAM sont affichés, 12 au total",
		"Le mot de passe est donné le premier jour",
		"Ouverture à 8:30, fermeture à 19:00, salle 204",
		"Logiciel Exemple, version 2027",
	])("accepts %j", (text) => {
		expect(holdsSecret(text)).toBe(false);
	});
});
