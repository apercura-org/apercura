import { describe, expect, it } from "vitest";
import { LOCUM_PROFESSIONS } from "../locum/professions";
import { HOUR_MS } from "../time";
import {
	ANSWER_STATUSES,
	answerContactsVisible,
	answerRefusal,
	holdsContact,
	namesPractitioner,
	OPENING_KINDS,
	type OpeningEvent,
	type OpeningStatus,
	openingAfter,
	openingExpiry,
	openingKinds,
	openingRules,
	openingStatusAt,
	statesCosts,
} from "./index";

const DAY = 24 * HOUR_MS;
const NOW = Date.UTC(2026, 11, 16, 9);

describe("kinds", () => {
	it("offers the assistant's contract to physiotherapists only", () => {
		expect(openingKinds("70")).toEqual([...OPENING_KINDS]);
		for (const code of LOCUM_PROFESSIONS.filter((code) => code !== "70")) {
			expect(openingKinds(code), code).not.toContain("assistant");
			expect(openingKinds(code), code).toHaveLength(OPENING_KINDS.length - 1);
		}
	});

	it("lets no amount stand next to a succession", () => {
		expect(OPENING_KINDS.filter((kind) => !statesCosts(kind))).toEqual(["succession"]);
	});

	it("keeps work within the profession, and opens premises and associations to the others", () => {
		const person = { professionCode: "60", organizationIds: ["mine"] };
		const opening = { professionCode: "70", organizationId: "theirs" };
		const refused = OPENING_KINDS.filter(
			(kind) => answerRefusal(person, { ...opening, kind }) === "profession",
		);
		expect(refused).toEqual(["collaboration", "assistant", "succession"]);
		for (const kind of OPENING_KINDS) {
			expect(answerRefusal(person, { ...opening, professionCode: "60", kind })).toBeNull();
			// Their own practice, whatever the kind.
			expect(answerRefusal(person, { ...opening, organizationId: "mine", kind })).toBe(
				"own_practice",
			);
		}
	});
});

describe("status", () => {
	const published = { status: "published", confirmedAt: NOW } as const;

	it("expires 90 days after the last confirmation, to the instant", () => {
		expect(openingExpiry(NOW)).toBe(NOW + 90 * DAY);
		expect(openingStatusAt(published, NOW + 90 * DAY - 1)).toBe("published");
		expect(openingStatusAt(published, NOW + 90 * DAY)).toBe("expired");
	});

	it("never expires what is not on show", () => {
		for (const status of ["draft", "filled", "withdrawn"] as const) {
			expect(openingStatusAt({ status, confirmedAt: NOW }, NOW + 900 * DAY)).toBe(status);
		}
		expect(openingStatusAt({ status: "draft", confirmedAt: null }, NOW)).toBe("draft");
	});

	it("allows each event from its own statuses only", () => {
		const allowed: Record<OpeningEvent, Partial<Record<OpeningStatus, string>>> = {
			edit: { draft: "draft", published: "published", expired: "published" },
			publish: { draft: "published" },
			confirm: { published: "published", expired: "published" },
			fill: { published: "filled", expired: "filled" },
			withdraw: { draft: "withdrawn", published: "withdrawn", expired: "withdrawn" },
		};
		for (const event of Object.keys(allowed) as OpeningEvent[]) {
			for (const status of ["draft", "published", "expired", "filled", "withdrawn"] as const) {
				expect(openingAfter(status, event), `${event} from ${status}`).toBe(
					allowed[event][status] ?? null,
				);
			}
		}
	});

	it("shows the e-mail addresses after the acceptance only, until 30 days after the end", () => {
		const live = { ...published, endedAt: null };
		for (const status of ANSWER_STATUSES) {
			expect(answerContactsVisible({ status }, live, NOW), status).toBe(status === "accepted");
		}
		const accepted = { status: "accepted" } as const;
		// Never confirmed again: the end is the day it stopped being shown.
		expect(answerContactsVisible(accepted, live, NOW + 120 * DAY - 1)).toBe(true);
		expect(answerContactsVisible(accepted, live, NOW + 120 * DAY)).toBe(false);
		const filled = { status: "filled", confirmedAt: NOW, endedAt: NOW + DAY } as const;
		expect(answerContactsVisible(accepted, filled, NOW + 31 * DAY - 1)).toBe(true);
		expect(answerContactsVisible(accepted, filled, NOW + 31 * DAY)).toBe(false);
	});
});

describe("an opening without its practitioner's name", () => {
	const person = { firstName: "Anaïs", lastName: "Le Goff-Durand" };

	it("finds the name whatever its case, accents and hyphens", () => {
		for (const text of [
			"Cabinet du Dr Le Goff-Durand",
			"LE GOFF DURAND",
			"contactez anais",
			"le cabinet Durand, en centre-ville",
			"Reprise de l’activité de Goff.",
		]) {
			expect(namesPractitioner(text, person), text).toBe(true);
		}
	});

	it("leaves other words alone", () => {
		for (const text of [
			"",
			"Le cabinet est au rez-de-chaussée, avec deux salles.",
			"Durandal, Goffman et Anaïse ne comptent pas.",
		]) {
			expect(namesPractitioner(text, person), text).toBe(false);
		}
		expect(namesPractitioner("Un cabinet calme", { firstName: "", lastName: "Exemple" })).toBe(
			false,
		);
	});

	it("finds an e-mail address, a link and a phone number", () => {
		for (const text of [
			"écrivez à cabinet@exemple.test",
			"voir https://exemple.test",
			"www.exemple.test",
			"exemple.fr, rubrique contact",
			"01 99 00 00 01",
			"+33 1 99 00 00 01",
			"0199000001",
		]) {
			expect(holdsContact(text), text).toBe(true);
		}
		for (const text of [
			"Ouvert de 9 h à 18 h, 25 patients par jour.",
			"Départ en 2027. Formation possible",
			"2 salles de 18,5 m2, loyer de 1 200 euros",
		]) {
			expect(holdsContact(text), text).toBe(false);
		}
	});
});

describe("rules", () => {
	it("gives every rule its source, and none where no Ordre's page confirms one", () => {
		for (const profession of LOCUM_PROFESSIONS) {
			for (const kind of OPENING_KINDS) {
				for (const rule of openingRules(profession, kind)) {
					expect(rule.articles.length > 0 || rule.source, `${profession} ${kind}`).toBeTruthy();
				}
			}
			expect(openingRules(profession, "succession")).toEqual([]);
			expect(openingRules(profession, "premises")).toEqual([]);
			expect(openingRules(profession, "collaboration")).toHaveLength(2);
		}
		expect(openingRules("40", "association")).toEqual([]);
	});
});
