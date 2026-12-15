import { describe, expect, it } from "vitest";
import {
	hiddenNotificationsPage,
	notificationsEnabled,
	notificationsOffered,
	vapidKeys,
} from "./config";

const ON = { FEATURE_NOTIFICATIONS: "true" };

describe("the notifications' settings", () => {
	it("is off unless asked", () => {
		expect(notificationsEnabled({})).toBe(false);
		expect(notificationsEnabled({ FEATURE_NOTIFICATIONS: "false" })).toBe(false);
		expect(notificationsEnabled(ON)).toBe(true);
		expect(notificationsEnabled({ FEATURE_NOTIFICATIONS: "1" })).toBe(true);
	});

	it("needs the three VAPID variables to send push messages", () => {
		const all = { VAPID_PUBLIC_KEY: "p", VAPID_PRIVATE_KEY: "s", VAPID_SUBJECT: "mailto:a@b.c" };
		expect(vapidKeys(all)).toEqual({ publicKey: "p", privateKey: "s", subject: "mailto:a@b.c" });
		for (const name of Object.keys(all)) {
			expect(vapidKeys({ ...all, [name]: "" }), name).toBeNull();
		}
	});

	it("offers them where there is online booking", () => {
		for (const locale of ["fr", "en", "de", "es", "it"] as const) {
			expect(notificationsOffered(locale, ON), locale).toBe(true);
			expect(notificationsOffered(locale, {}), locale).toBe(false);
		}
		expect(notificationsOffered("de-AT", ON)).toBe(false);
		expect(notificationsOffered("en-GB", ON)).toBe(false);
	});

	it("names the pages that must answer 404", () => {
		expect(hiddenNotificationsPage("/fr/pro/notifications", {})).toBe("fr");
		expect(hiddenNotificationsPage("/fr-en/pro/notifications/desabonnement", {})).toBe("en");
		expect(hiddenNotificationsPage("/at/pro/notifications", ON)).toBe("de-AT");
		expect(hiddenNotificationsPage("/fr/pro/notifications", ON)).toBeNull();
		expect(hiddenNotificationsPage("/fr/pro/notifications-x", {})).toBeNull();
		expect(hiddenNotificationsPage("/fr/pro/agenda", {})).toBeNull();
		expect(hiddenNotificationsPage("/fr", {})).toBeNull();
	});
});
