import { describe, expect, it } from "vitest";
import { clientSchema, describeEnvIssues, LEGAL_REQUIRED_IN_PRODUCTION, serverSchema } from "./env";

const VALID = {
	APP_URL: "https://apercura.example",
	DATABASE_URL: "postgres://user:password@localhost:5432/apercura",
};
const LONG_SECRET = "x".repeat(32);
/** Fictitious publisher and host: a production environment needs them all. */
const LEGAL = {
	LEGAL_PUBLISHER_NAME: "Association Exemple",
	LEGAL_PUBLISHER_LEGAL_FORM: "Association loi 1901",
	LEGAL_PUBLISHER_ADDRESS: "1 rue de l’Exemple, 75000 Paris",
	LEGAL_PUBLISHER_PHONE: "01 00 00 00 00",
	LEGAL_PUBLISHER_REGISTRATION: "RNA W000000000",
	LEGAL_PUBLICATION_DIRECTOR: "Camille Exemple",
	LEGAL_CONTACT_EMAIL: "contact@apercura.example",
	LEGAL_HOST_NAME: "Hébergeur Exemple",
	LEGAL_HOST_ADDRESS: "2 rue de l’Exemple, 75000 Paris",
	LEGAL_HOST_PHONE: "01 00 00 00 01",
	LEGAL_SMTP_PROVIDER: "Courrier Exemple",
	LEGAL_EFFECTIVE_DATE: "2026-12-01",
};
const PRODUCTION = { ...VALID, ...LEGAL, NODE_ENV: "production", BETTER_AUTH_SECRET: LONG_SECRET };

function issuesOf(schema: typeof serverSchema | typeof clientSchema, values: object): string[] {
	const result = schema.safeParse(values);
	if (result.success) return [];
	return describeEnvIssues(result.error);
}

describe("environment validation messages", () => {
	it("accepts a complete production environment", () => {
		expect(issuesOf(serverSchema, PRODUCTION)).toEqual([]);
	});

	it("asks for a whole media server, over TLS in production, for video consultations", () => {
		expect(issuesOf(serverSchema, { ...VALID, FEATURE_TELECONSULTATION: "true" })).toEqual(
			["LIVEKIT_URL", "LIVEKIT_API_KEY", "LIVEKIT_API_SECRET"].map((name) =>
				expect.stringContaining(`${name} is required when FEATURE_TELECONSULTATION is on`),
			),
		);
		const media = {
			FEATURE_TELECONSULTATION: "true",
			LIVEKIT_URL: "ws://localhost:7880",
			LIVEKIT_API_KEY: "synthetic-key",
			LIVEKIT_API_SECRET: LONG_SECRET,
		};
		expect(issuesOf(serverSchema, { ...VALID, ...media })).toEqual([]);
		expect(issuesOf(serverSchema, { ...PRODUCTION, ...media })).toEqual([
			expect.stringContaining("LIVEKIT_URL must start with wss:// in production"),
		]);
	});

	it("names the secret that is too short in production", () => {
		expect(issuesOf(serverSchema, { ...PRODUCTION, JOBS_SECRET: "short" })).toEqual([
			"JOBS_SECRET must be at least 32 characters in production",
		]);
	});

	it.each([
		"BETTER_AUTH_SECRET",
		"ALTCHA_HMAC_KEY",
		"RATE_LIMIT_KEY",
		"REVALIDATE_SECRET",
		"JOBS_SECRET",
	])("names %s when it is too short", (name) => {
		const issues = issuesOf(serverSchema, { ...PRODUCTION, [name]: "short" });
		expect(issues).toEqual([`${name} must be at least 32 characters in production`]);
	});

	it("names the session secret when production lacks it", () => {
		expect(issuesOf(serverSchema, { ...VALID, ...LEGAL, NODE_ENV: "production" })).toEqual([
			"BETTER_AUTH_SECRET is required in production (bun run keys:generate)",
		]);
	});

	it.each(LEGAL_REQUIRED_IN_PRODUCTION)("names %s when production lacks it", (name) => {
		expect(issuesOf(serverSchema, { ...PRODUCTION, [name]: undefined })).toEqual([
			`${name} is required in production (legal pages, docs/launch-checklist.md)`,
		]);
	});

	it("leaves error tracking off by default and checks its DSN and rate in production", () => {
		const parsed = serverSchema.parse(PRODUCTION);
		expect(parsed.SENTRY_DSN).toBeUndefined();
		expect(parsed.SENTRY_TRACES_SAMPLE_RATE).toBe(0);
		expect(parsed.SENTRY_BROWSER_ERRORS).toBe(true);
		const dsn = "https://0123abcd@errors.apercura.example/1";
		expect(issuesOf(serverSchema, { ...PRODUCTION, SENTRY_DSN: dsn })).toEqual([]);
		expect(
			issuesOf(serverSchema, { ...PRODUCTION, SENTRY_DSN: "http://0123abcd@localhost:8000/1" }),
		).toEqual([]);
		expect(
			issuesOf(serverSchema, {
				...PRODUCTION,
				SENTRY_DSN: "http://0123abcd@errors.apercura.example/1",
			}),
		).toEqual([
			"SENTRY_DSN must use https:// in production (error reports cross to another server)",
		]);
		expect(
			issuesOf(serverSchema, { ...PRODUCTION, SENTRY_DSN: "https://errors.apercura.example/" }),
		).toEqual([
			"SENTRY_DSN must look like https://<key>@<host>/<project id> (Bugsink: the project's settings)",
		]);
		expect(issuesOf(serverSchema, { ...PRODUCTION, SENTRY_TRACES_SAMPLE_RATE: "2" })).toHaveLength(
			1,
		);
	});

	it("leaves the legal variables optional outside production", () => {
		expect(issuesOf(serverSchema, VALID)).toEqual([]);
	});

	it("takes the host's name from PUBLIC_HDS_HOST when LEGAL_HOST_NAME is unset", () => {
		const { LEGAL_HOST_NAME: _, ...withoutHost } = PRODUCTION;
		expect(issuesOf(serverSchema, withoutHost)).toEqual([
			"LEGAL_HOST_NAME (or PUBLIC_HDS_HOST) is required in production (legal notice)",
		]);
		expect(
			issuesOf(serverSchema, { ...withoutHost, PUBLIC_HDS_HOST: "Hébergeur Exemple" }),
		).toEqual([]);
	});

	it("asks for the DPO's contact once booking is on in production", () => {
		expect(issuesOf(serverSchema, { ...PRODUCTION, FEATURE_BOOKING: "true" })).toEqual([
			"LEGAL_DPO_CONTACT is required in production when FEATURE_BOOKING is on (GDPR art. 37)",
		]);
		expect(
			issuesOf(serverSchema, {
				...PRODUCTION,
				FEATURE_BOOKING: "true",
				LEGAL_DPO_CONTACT: "dpo@apercura.example",
			}),
		).toEqual([]);
	});

	it("checks the formats of the contact, the date and the security contact", () => {
		expect(
			issuesOf(serverSchema, {
				...VALID,
				LEGAL_CONTACT_EMAIL: "not an email",
				LEGAL_EFFECTIVE_DATE: "1 December 2026",
				SECURITY_CONTACT: "security@apercura.example",
			}).map((line) => line.split(":")[0]),
		).toEqual(["LEGAL_CONTACT_EMAIL", "LEGAL_EFFECTIVE_DATE", "SECURITY_CONTACT"]);
	});

	it("names the variable of every type and format rule", () => {
		const issues = issuesOf(serverSchema, {
			APP_URL: "not a url",
			NODE_ENV: "staging",
			BETTER_AUTH_URL: "nope",
			TRUSTED_PROXY_COUNT: "-1",
			FEATURE_BOOKING: "yes",
		});
		const named = (name: string) => issues.filter((line) => line.startsWith(`${name}: `));
		for (const name of [
			"APP_URL",
			"DATABASE_URL",
			"NODE_ENV",
			"BETTER_AUTH_URL",
			"TRUSTED_PROXY_COUNT",
			"FEATURE_BOOKING",
		]) {
			expect(named(name), name).toHaveLength(1);
		}
		expect(issues).toHaveLength(6);
	});

	it("refuses an SMTP_URL that weakens TLS in production, unless SMTP_ALLOW_INSECURE", () => {
		const insecure = { ...PRODUCTION, SMTP_URL: "smtp://mail.apercura.example:25?ignoreTLS=true" };
		expect(issuesOf(serverSchema, insecure)).toEqual([
			'SMTP_URL may not set "ignoreTLS" in production: TLS comes from the scheme (smtps:// implicit TLS, smtp:// STARTTLS required)',
		]);
		expect(issuesOf(serverSchema, { ...insecure, SMTP_ALLOW_INSECURE: "true" })).toEqual([]);
		expect(
			issuesOf(serverSchema, { ...PRODUCTION, SMTP_URL: "smtps://u:p@mail.apercura.example:465" }),
		).toEqual([]);
		expect(
			issuesOf(serverSchema, { ...PRODUCTION, SMTP_URL: "smtp://u:p@mail.apercura.example:587" }),
		).toEqual([]);
		expect(
			issuesOf(serverSchema, { ...VALID, SMTP_URL: "smtp://localhost:1025?ignoreTLS=true" }),
		).toEqual([]);
	});

	it("keeps the retention periods within their bounds", () => {
		const parsed = serverSchema.parse(VALID);
		expect([
			parsed.AUDIT_LOG_RETENTION_MONTHS,
			parsed.REPORT_RETENTION_MONTHS,
			parsed.REMOVAL_REQUEST_RETENTION_MONTHS,
		]).toEqual([12, 6, 12]);
		expect(
			issuesOf(serverSchema, { ...VALID, AUDIT_LOG_RETENTION_MONTHS: "3" }).map(
				(line) => line.split(":")[0],
			),
		).toEqual(["AUDIT_LOG_RETENTION_MONTHS"]);
		expect(issuesOf(serverSchema, { ...VALID, REPORT_RETENTION_MONTHS: "24" })).toEqual([]);
	});

	it("takes the audience measurement's two variables together, or neither", () => {
		const umami = {
			UMAMI_URL: "https://stats.apercura.example",
			UMAMI_WEBSITE_ID: "4f2b8c1e-3a5d-4e6f-9a0b-1c2d3e4f5a6b",
		};
		expect(issuesOf(serverSchema, VALID)).toEqual([]);
		expect(issuesOf(serverSchema, { ...PRODUCTION, ...umami })).toEqual([]);
		expect(issuesOf(serverSchema, { ...VALID, UMAMI_URL: umami.UMAMI_URL })).toEqual([
			"UMAMI_WEBSITE_ID is required with UMAMI_URL (audience measurement, docs/monitoring.md)",
		]);
		expect(issuesOf(serverSchema, { ...VALID, UMAMI_WEBSITE_ID: umami.UMAMI_WEBSITE_ID })).toEqual([
			"UMAMI_URL is required with UMAMI_WEBSITE_ID (audience measurement, docs/monitoring.md)",
		]);
		expect(
			issuesOf(serverSchema, { ...VALID, ...umami, UMAMI_WEBSITE_ID: "my-site" }).map(
				(line) => line.split(":")[0],
			),
		).toEqual(["UMAMI_WEBSITE_ID"]);
	});

	it("takes a calendar client's identifier and secret together, or neither", () => {
		const google = {
			CALENDAR_GOOGLE_CLIENT_ID: "synthetic-client",
			CALENDAR_GOOGLE_CLIENT_SECRET: "synthetic-secret",
		};
		expect(issuesOf(serverSchema, { ...VALID, ...google })).toEqual([]);
		expect(
			issuesOf(serverSchema, { ...VALID, CALENDAR_GOOGLE_CLIENT_ID: "synthetic-client" }),
		).toEqual([
			"CALENDAR_GOOGLE_CLIENT_SECRET is required with CALENDAR_GOOGLE_CLIENT_ID (docs/calendar-accounts.md)",
		]);
		expect(
			issuesOf(serverSchema, { ...VALID, CALENDAR_MICROSOFT_CLIENT_SECRET: "synthetic-secret" }),
		).toEqual([
			"CALENDAR_MICROSOFT_CLIENT_ID is required with CALENDAR_MICROSOFT_CLIENT_SECRET (docs/calendar-accounts.md)",
		]);
		const tenant = (CALENDAR_MICROSOFT_TENANT: string) =>
			issuesOf(serverSchema, { ...VALID, CALENDAR_MICROSOFT_TENANT });
		expect(tenant("organizations")).toEqual([]);
		expect(tenant("8d1f3c52-0000-4000-8000-000000000000")).toEqual([]);
		expect(tenant("common/../other")).toHaveLength(1);
	});

	it("lets structures manage their page only when asked", () => {
		expect(serverSchema.parse(VALID).FEATURE_CLAIM_BY_POST).toBe(false);
		expect(serverSchema.parse(VALID).FEATURE_STRUCTURES).toBe(false);
		expect(
			serverSchema.parse({ ...VALID, FEATURE_CLAIM_BY_POST: "true" }).FEATURE_CLAIM_BY_POST,
		).toBe(true);
		expect(serverSchema.parse({ ...VALID, FEATURE_STRUCTURES: "true" }).FEATURE_STRUCTURES).toBe(
			true,
		);
	});

	it("serves practice sites only when asked, never on the app's own host", () => {
		expect(serverSchema.parse(VALID).FEATURE_PRACTICE_SITES).toBe(false);
		const domain = (PRACTICE_SITE_DOMAIN: string, APP_URL = "https://apercura.example.org") =>
			issuesOf(serverSchema, {
				...PRODUCTION,
				APP_URL,
				FEATURE_PRACTICE_SITES: "true",
				PRACTICE_SITE_DOMAIN,
			});
		expect(domain("sites.example.org")).toEqual([]);
		expect(domain("example.net")).toEqual([]);
		expect(domain("*.sites.example.org")).toHaveLength(1);
		expect(domain("https://sites.example.org")).toHaveLength(1);
		const refused = [
			"PRACTICE_SITE_DOMAIN must not hold the host of APP_URL: only sites answer there",
		];
		expect(domain("example.org")).toEqual(refused);
		expect(domain("apercura.example.org")).toEqual(refused);
	});

	it("needs all a text message provider asks for, over https in production", () => {
		expect(serverSchema.parse(VALID)).toMatchObject({ FEATURE_SMS: false, SMS_MONTHLY_CAP: 500 });
		expect(issuesOf(serverSchema, { ...PRODUCTION, FEATURE_SMS: "true" })).toEqual([]);
		const missing = (provider: string) =>
			issuesOf(serverSchema, { ...VALID, SMS_PROVIDER: provider }).map(
				(line) => line.split(" ")[0],
			);
		expect(missing("gateway")).toEqual(["SMS_GATEWAY_URL", "SMS_GATEWAY_SECRET"]);
		expect(missing("ovhcloud")).toEqual([
			"SMS_OVH_CLIENT_ID",
			"SMS_OVH_CLIENT_SECRET",
			"SMS_OVH_SERVICE_NAME",
			"SMS_OVH_SENDER",
		]);
		expect(missing("another")).toHaveLength(1);

		const gateway = { SMS_PROVIDER: "gateway", SMS_GATEWAY_SECRET: LONG_SECRET };
		const local = { ...gateway, SMS_GATEWAY_URL: "http://10.0.0.5:8080/messages" };
		expect(
			issuesOf(serverSchema, {
				...PRODUCTION,
				...gateway,
				SMS_GATEWAY_URL: "https://sms.example.org/messages",
			}),
		).toEqual([]);
		expect(issuesOf(serverSchema, { ...VALID, ...local })).toEqual([]);
		expect(issuesOf(serverSchema, { ...PRODUCTION, ...local })).toHaveLength(1);
		expect(
			issuesOf(serverSchema, { ...PRODUCTION, ...local, SMS_GATEWAY_ALLOW_INSECURE: "true" }),
		).toEqual([]);
		for (const cap of ["0", "100001", "many"]) {
			expect(issuesOf(serverSchema, { ...VALID, SMS_MONTHLY_CAP: cap }), cap).toHaveLength(1);
		}
	});

	it("takes the three VAPID variables together, or none, and checks their format", () => {
		const vapid = {
			VAPID_PUBLIC_KEY: `B${"a".repeat(86)}`,
			VAPID_PRIVATE_KEY: "a".repeat(43),
			VAPID_SUBJECT: "mailto:contact@apercura.example",
		};
		expect(serverSchema.parse(VALID).FEATURE_NOTIFICATIONS).toBe(false);
		expect(issuesOf(serverSchema, { ...PRODUCTION, FEATURE_NOTIFICATIONS: "true" })).toEqual([]);
		expect(issuesOf(serverSchema, { ...PRODUCTION, ...vapid })).toEqual([]);
		expect(issuesOf(serverSchema, { ...VALID, ...vapid, VAPID_SUBJECT: undefined })).toEqual([
			"VAPID_SUBJECT is required with the other VAPID variables (Web Push, docs/configuration.md)",
		]);
		expect(
			issuesOf(serverSchema, { ...VALID, VAPID_PUBLIC_KEY: vapid.VAPID_PUBLIC_KEY }),
		).toHaveLength(2);
		expect(
			issuesOf(serverSchema, {
				VAPID_PUBLIC_KEY: "a".repeat(87),
				VAPID_PRIVATE_KEY: "short",
				VAPID_SUBJECT: "contact@apercura.example",
				...VALID,
			}).map((line) => line.split(":")[0]),
		).toEqual(["VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY", "VAPID_SUBJECT"]);
	});

	it("asks for Stripe's settings only when paid services are on, and reads the plans", () => {
		const billing = {
			FEATURE_BILLING: "true",
			STRIPE_SECRET_KEY: "rk_test_synthetic",
			STRIPE_WEBHOOK_SECRET: "whsec_synthetic",
			BILLING_PLANS: "messages:price_1+price_2:sms",
		};
		expect(serverSchema.parse(VALID).FEATURE_BILLING).toBe(false);
		expect(issuesOf(serverSchema, { ...VALID, ...billing })).toEqual([]);
		expect(issuesOf(serverSchema, { ...VALID, FEATURE_BILLING: "true" })).toEqual([
			"STRIPE_SECRET_KEY is required when FEATURE_BILLING is on (docs/billing.md)",
			"STRIPE_WEBHOOK_SECRET is required when FEATURE_BILLING is on (docs/billing.md)",
			"BILLING_PLANS is required when FEATURE_BILLING is on (docs/billing.md)",
		]);
		expect(
			issuesOf(serverSchema, { ...VALID, ...billing, BILLING_PLANS: "messages:price_1:ranking" }),
		).toEqual(["BILLING_PLANS cannot be read (docs/billing.md)"]);
		// A publishable key cannot do the work, and may have been pasted by mistake.
		expect(
			issuesOf(serverSchema, { ...VALID, ...billing, STRIPE_SECRET_KEY: "pk_test_synthetic" }),
		).toEqual(["STRIPE_SECRET_KEY must be a secret or restricted key"]);
	});

	it("asks for the address and the name of a phone assistant's own model", () => {
		expect(serverSchema.parse(VALID)).toMatchObject({
			FEATURE_VOICE_ASSISTANT: false,
			VOICE_AI_PROVIDER: "anthropic",
		});
		const local = { ...VALID, VOICE_AI_PROVIDER: "openai-compatible" };
		expect(issuesOf(serverSchema, local)).toHaveLength(2);
		expect(
			issuesOf(serverSchema, {
				...local,
				VOICE_AI_BASE_URL: "http://localhost:11434/v1",
				VOICE_AI_MODEL: "local-model",
			}),
		).toEqual([]);
		expect(issuesOf(serverSchema, { ...PRODUCTION, VOICE_WORKER_SECRET: "short" })).toEqual([
			"VOICE_WORKER_SECRET must be at least 32 characters in production",
		]);
	});

	it.each([
		["push.example.org, *.push.example.net", 0],
		["https://push.example.org", 1],
		["*", 1],
		["127.0.0.1", 1],
		["push.example.org:8443", 1],
	])("checks the extra push services: %s", (hosts, issues) => {
		expect(issuesOf(serverSchema, { ...VALID, PUSH_EXTRA_HOSTS: hosts })).toHaveLength(issues);
	});

	it("names the client variables too", () => {
		expect(issuesOf(clientSchema, { NEXT_PUBLIC_MAP_STYLE_URL: "tiles" })).toEqual([
			"NEXT_PUBLIC_MAP_STYLE_URL: Invalid URL",
		]);
	});
});
