import { generateKeyPairSync } from "node:crypto";

/**
 * A second server of the same build, with the notifications on (`notifications.spec.ts`): every
 * other spec runs on the first one, where the feature is off as by default.
 */
export const NOTIFICATIONS_PORT = Number(process.env.E2E_PORT ?? 3100) + 2;
export const NOTIFICATIONS_URL = `http://localhost:${NOTIFICATIONS_PORT}`;

/** Web Push keys drawn for the run: no push service is ever called, the spec stands in for it. */
function vapidKeys() {
	const { x, y, d } = generateKeyPairSync("ec", { namedCurve: "prime256v1" }).privateKey.export({
		format: "jwk",
	});
	const bytes = (value = "") => Buffer.from(value, "base64url");
	return {
		VAPID_PUBLIC_KEY: Buffer.concat([Buffer.of(4), bytes(x), bytes(y)]).toString("base64url"),
		VAPID_PRIVATE_KEY: d ?? "",
		VAPID_SUBJECT: "mailto:contact@apercura.example",
	};
}

export const E2E_NOTIFICATIONS_ENV = {
	APP_URL: NOTIFICATIONS_URL,
	BETTER_AUTH_URL: NOTIFICATIONS_URL,
	FEATURE_NOTIFICATIONS: "true",
	...vapidKeys(),
};
