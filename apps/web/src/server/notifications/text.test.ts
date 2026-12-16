import { describe, expect, it } from "vitest";
import { isNotificationPath, NOTIFICATION_KINDS, type NotificationKind } from "./kinds";
import { messageLocale, notificationText } from "./text";

const replacement = { startsOn: "2027-01-12" };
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

	it("writes the first day of a replacement, and one mission or several", () => {
		expect(notificationText("en", "locum_proposal_received", replacement).body).toBe(
			"A practice offers you a replacement that starts on 12 January.",
		);
		expect(notificationText("fr", "locum_missions", { count: 1 }).body).toBe(
			"1 nouveau remplacement correspond à votre profil.",
		);
		expect(notificationText("fr", "locum_missions", { count: 4 }).body).toBe(
			"4 nouveaux remplacements correspondent à votre profil.",
		);
	});

	it("says what became of a statement of fees by the replacement's first day alone", () => {
		expect(notificationText("en", "locum_statement_sent", replacement)).toEqual({
			title: "A statement to check",
			body: "The fee statement for the replacement that started on 12 January awaits your answer.",
		});
		expect(notificationText("fr", "locum_statement_contested", replacement).body).toBe(
			"L’autre partie conteste votre relevé de rétrocession pour le remplacement commencé le 12 janvier. Le motif est sur la page du relevé.",
		);
		expect(notificationText("en", "locum_credit_note_issued", replacement)).toEqual({
			title: "A fee note is cancelled",
			body: "A credit note cancels a fee note for the replacement that started on 12 January. It can be downloaded.",
		});
		for (const kind of [
			"locum_statement_sent",
			"locum_statement_accepted",
			"locum_statement_contested",
			"locum_fee_note_issued",
			"locum_statement_corrected",
			"locum_credit_note_issued",
			"locum_worked_days_proposed",
			"locum_worked_days_agreed",
		] as const) {
			const { params } = NOTIFICATION_KINDS[kind];
			expect(params.safeParse({ ...replacement, dueCents: 178_516 }).success, kind).toBe(false);
			expect(params.safeParse({ ...replacement, reason: "a day is missing" }).success, kind).toBe(
				false,
			);
		}
	});

	it("says when the appointment a patient wrote about is, never who wrote nor what", () => {
		expect(notificationText("en", "patient_message", slot)).toEqual({
			title: "New message from a patient",
			body: "A patient wrote about their appointment on 12 January at 10:00.",
		});
		const { params } = NOTIFICATION_KINDS.patient_message;
		expect(params.safeParse({ ...slot, patient: "Alexis Synthetique" }).success).toBe(false);
		expect(params.safeParse({ ...slot, text: "synthetic" }).success).toBe(false);
	});

	it("names the practitioner of a claim", () => {
		expect(notificationText("de", "claim_approved", { practitioner: "Camille Exemple" }).body).toBe(
			"Sie verwalten jetzt die Seite von Camille Exemple.",
		);
	});

	it("says who wrote a message, and never what", () => {
		const sender = "Camille Exemple";
		const withText = { sender, text: "The code is 4271B" };
		for (const kind of ["locum_message", "message_received"] as const) {
			expect(notificationText("en", kind, { sender })).toEqual({
				title: "New message",
				body: "New message from Camille Exemple.",
			});
			expect(NOTIFICATION_KINDS[kind].params.safeParse(withText).success).toBe(false);
		}
		expect(notificationText("en", "message_request", { sender }).body).toBe(
			"Camille Exemple writes to you for the first time. Accept or decline the request.",
		);
	});

	it.each(["fr", "en", "de", "es", "it"] as const)("has every kind in %s", (locale) => {
		const unknown = notificationText(locale, "from_the_future", {});
		for (const kind of Object.keys(NOTIFICATION_KINDS)) {
			if (
				["licence_approved", "licence_refused", "licence_revoked", "billing_cap_reached"].includes(
					kind,
				) ||
				kind.startsWith("calendar_sync_") ||
				kind.startsWith("opening_") ||
				kind.startsWith("voice_")
			) {
				// About the account itself, an opening or a phone message: it carries nothing.
				const text = notificationText(locale, kind, {});
				expect(text.title).not.toMatch(/Notifications\.|\{/);
				expect(text.body).not.toBe(unknown.body);
				continue;
			}
			const params = [
				{ practitioner: "Camille Exemple" },
				slot,
				{ count: 3 },
				replacement,
				{ sender: "Camille Exemple" },
				{ structure: "Camille Exemple" },
				{ name: "Camille Exemple" },
				{ until: "2027-01-12" },
			].find(
				(candidate) =>
					NOTIFICATION_KINDS[kind as NotificationKind].params.safeParse(candidate).success,
			);
			const { title, body } = notificationText(locale, kind, params);
			expect(title, kind).not.toMatch(/Notifications\.|\{/);
			expect(body, kind).toMatch(/Camille Exemple|10:00|\b3\b|\b12\b/);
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

	it("never carries a name, a place or a reason about a replacement", () => {
		const { params } = NOTIFICATION_KINDS.locum_engagement_cancelled;
		expect(params.safeParse(replacement).success).toBe(true);
		expect(params.safeParse({ ...replacement, reason: "ill" }).success).toBe(false);
		expect(params.safeParse({ ...replacement, practice: "Cabinet Exemple" }).success).toBe(false);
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
