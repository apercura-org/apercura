import { describe, expect, it } from "vitest";
import { isNotificationPath, NOTIFICATION_KINDS } from "./kinds";
import { messageLocale, notificationText } from "./text";

const slot = { startsAt: Date.parse("2027-01-12T09:00:00Z"), timeZone: "Europe/Paris" };

describe("the sentences of a notification", () => {
	it("writes an appointment's date and time in the practice's time zone", () => {
		expect(notificationText("en", "booking_confirmed", slot)).toEqual({
			title: "New appointment",
			body: "A new appointment on 12 January at 10:00.",
		});
		expect(notificationText("fr", "booking_request", slot).body).toBe(
			"Une demande de rendez-vous pour le 12 janvier à 10:00 attend votre réponse.",
		);
	});

	it("names the practitioner of a claim", () => {
		expect(notificationText("de", "claim_approved", { practitioner: "Camille Exemple" }).body).toBe(
			"Sie verwalten jetzt die Seite von Camille Exemple.",
		);
	});

	it.each(["fr", "en", "de", "es", "it"] as const)("has every kind in %s", (locale) => {
		for (const kind of Object.keys(NOTIFICATION_KINDS)) {
			const params = kind.startsWith("claim") ? { practitioner: "Camille Exemple" } : slot;
			const { title, body } = notificationText(locale, kind, params);
			expect(title, kind).not.toMatch(/Notifications\.|\{/);
			expect(body, kind).toMatch(/Camille Exemple|10:00/);
		}
	});

	it("still reads when the kind or its parameters are unknown", () => {
		const unknown = notificationText("en", "from_the_future", {});
		expect(unknown.title).toBe("New notification");
		expect(notificationText("en", "booking_confirmed", { startsAt: "soon" })).toEqual(unknown);
		expect(notificationText("en", "toString", {})).toEqual(unknown);
	});

	it("writes to a reader of another market in their language when France's pages have it", () => {
		expect(messageLocale("de-AT")).toBe("de");
		expect(messageLocale("en")).toBe("en");
		expect(messageLocale("nonsense")).toBe("fr");
	});
});

describe("what a kind may carry", () => {
	it("refuses anything beyond its declared parameters", () => {
		const { params } = NOTIFICATION_KINDS.booking_confirmed;
		expect(params.safeParse(slot).success).toBe(true);
		expect(params.safeParse({ ...slot, patient: "Camille Exemple" }).success).toBe(false);
	});

	it("only opens pages of the practitioner space", () => {
		for (const path of ["/pro/agenda", "/pro/revendiquer/0a1b-2c", "/pro/agenda?jour=2027-01-12"]) {
			expect(isNotificationPath(path), path).toBe(true);
		}
		for (const path of [
			"/pro",
			"/praticien/x",
			"//example.org/pro/x",
			"https://example.org/pro/x",
			"/pro/../admin",
			"/pro/a\n",
			"/pro/a#b",
			"/pro//a",
		]) {
			expect(isNotificationPath(path), path).toBe(false);
		}
	});
});
