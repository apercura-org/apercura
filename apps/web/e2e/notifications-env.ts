import { generateKeyPairSync } from "node:crypto";

/**
 * A second server of the same build, with the notifications (`notifications.spec.ts`), the waiting
 * list (`waitlist.spec.ts`), the alerts about new patients (`new-patient-alerts.spec.ts`), the
 * messages with patients (`patient-messages.spec.ts`), the reminders by text message
 * (`sms.spec.ts`), the pages managed by their structure (`structures.spec.ts`), the claims by post
 * (`claim-letter.spec.ts`) and the practice sites (`practice-site-env.ts`) on: every other spec
 * runs on the first one, where they are off as by default.
 */
export const NOTIFICATIONS_PORT = Number(process.env.E2E_PORT ?? 3100) + 2;
export const NOTIFICATIONS_URL = `http://localhost:${NOTIFICATIONS_PORT}`;

/**
 * Where the text messages of `sms.spec.ts` go: the spec itself listens there, nothing is sent.
 * Away from the ports just above `E2E_PORT`, where other specs start servers of their own.
 */
export const SMS_GATEWAY_PORT = NOTIFICATIONS_PORT + 20;

export const E2E_SMS_ENV = {
	FEATURE_SMS: "true",
	SMS_PROVIDER: "gateway",
	SMS_GATEWAY_URL: `http://127.0.0.1:${SMS_GATEWAY_PORT}/messages`,
	SMS_GATEWAY_ALLOW_INSECURE: "true",
	SMS_GATEWAY_SECRET: "e2e-only-sms-gateway-secret-not-used-elsewhere",
};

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
	// Both servers read the same build: a page this one renders again, with its own origin, must
	// not replace the first one's on the disk. No disk has that much room, so it writes none.
	CACHE_DISK_MIN_FREE_MB: "10000000",
	FEATURE_WAITLIST: "true",
	FEATURE_PATIENT_MESSAGES: "true",
	FEATURE_STRUCTURES: "true",
	// locum-corrections.spec.ts, which reads the first server to see the feature off.
	FEATURE_LOCUM_CORRECTIONS: "true",
	...E2E_SMS_ENV,
	FEATURE_NEW_PATIENT_ALERTS: "true",
	FEATURE_CLAIM_BY_POST: "true",
	...vapidKeys(),
};
