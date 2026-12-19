import { defineConfig, devices } from "@playwright/test";
import { E2E_BOOKING_ENV } from "./e2e/booking-env";
import {
	E2E_NOTIFICATIONS_ENV,
	NOTIFICATIONS_PORT,
	NOTIFICATIONS_URL,
} from "./e2e/notifications-env";
import { E2E_PRACTICE_SITE_ENV } from "./e2e/practice-site-env";

/**
 * End-to-end and accessibility checks.
 *
 * - `production`: the built app (`next start`). Run `bun run test:e2e` from the
 *   repository root, which builds first.
 * - `sitemap`: every URL of the sitemaps, on the same built app.
 * - `development`: `next dev`, only for the component gallery (`/fr/_ui`), which
 *   production builds answer with 404.
 *
 * The auth flow (`auth.spec.ts`) needs PostgreSQL with migrations applied
 * (DATABASE_URL) and Mailpit (SMTP_URL, MAILPIT_URL for its API), e.g.
 * `docker compose -f docker/compose.yml up -d && bun run db:migrate`.
 * The claim and page specs also need the synthetic fixtures imported, MinIO
 * (S3_*), the encryption keys (ENCRYPTION_KEYS, ENCRYPTION_ACTIVE_KEY) and,
 * in the test process, DATABASE_URL to prepare their practitioners. Pro Santé
 * Connect is the local mock started below.
 * Booking (`booking.spec.ts`, `manage.spec.ts`) needs the synthetic fixtures too
 * (`bun run etl:fr --source-dir packages/etl/fixtures/fr --offline`): the global
 * setup opens agendas for four fictitious practitioners (`e2e/booking-seed.ts`).
 * That server runs without the notifications, the practice sites, the waiting list, the messages
 * with patients, the pages managed by their structure and the claims by post, as by default:
 * `notifications.spec.ts`, `practice-site.spec.ts`, `waitlist.spec.ts`, `patient-messages.spec.ts`,
 * `structures.spec.ts` and `claim-letter.spec.ts` have a second one, of the same build, where they
 * are on (`e2e/notifications-env.ts`, `e2e/practice-site-env.ts`).
 * E2E_PORT moves the servers (production on it, development and the second one on the next two).
 * `--shard=i/N` runs a share of the tests, the sitemap's parts dealt across the shards
 * (e2e/shard-reporter.ts): CI runs the shards in parallel, each with its own database (#191).
 */
const PROD_PORT = Number(process.env.E2E_PORT ?? 3100);
const DEV_PORT = PROD_PORT + 1;
/** The mock Pro Santé Connect provider (e2e/mock-psc.ts), never the real one. */
const PSC_PORT = PROD_PORT + 90;
const PSC = {
	PSC_ISSUER: `http://localhost:${PSC_PORT}`,
	PSC_CLIENT_ID: "apercura-e2e",
	PSC_CLIENT_SECRET: "e2e-only-secret-not-used-anywhere-else",
};
const PROD_URL = `http://localhost:${PROD_PORT}`;
/** The duty clock of the test server (e2e/duty.spec.ts): 18:00 in Nicosia, 14 December 2026. */
const E2E_DUTY_NOW = "2026-12-14T16:00:00Z";
/** The built app's environment. */
const PROD_ENV = {
	SKIP_ENV_VALIDATION: "1",
	// Auth checks the request origin against these.
	APP_URL: PROD_URL,
	BETTER_AUTH_URL: PROD_URL,
	// Booking tests send X-Forwarded-For so each one has its own rate-limit bucket;
	// requests without it share one bucket, as with no proxy.
	TRUSTED_PROXY_COUNT: "1",
	// The former hosts the redirect specs send as X-Forwarded-Host (seo.spec.ts).
	LEGACY_HOSTS: "apercura.fr,www.apercura.fr",
	// Mailpit catches the emails, without STARTTLS: allowed in tests only.
	SMTP_ALLOW_INSECURE: "true",
	// The administrators' alerts (claims, contact requests), read back from Mailpit.
	ADMIN_NOTIFY_EMAIL: "admin-alerts@example.test",
	// The synthetic rota of pharmacies on duty is December 2026's (`etl:duty --as-of
	// 2026-12-14`): its clock is pinned at 18:00 in Nicosia on Monday 14 December, inside
	// that day's duty, and a test moves it with the `x-apercura-duty-now` header
	// (src/server/duty-clock.ts). Test servers only: production reads the real time.
	DUTY_TEST_NOW: E2E_DUTY_NOW,
	// Announcements on the practitioner pages (announcements.spec.ts).
	FEATURE_ANNOUNCEMENTS: "true",
	// Replacements between practitioners (locum.spec.ts, which also starts a server of its
	// own with the feature off).
	FEATURE_LOCUM: "true",
	FEATURE_LOCUM_CONTRACTS: "true",
	// Collaborations and successions (openings.spec.ts, the same way).
	FEATURE_OPENINGS: "true",
	// Messages between professionals (messaging.spec.ts, the same way).
	FEATURE_MESSAGING: "true",
	// The API for professionals' software and its public forms (pro-api.spec.ts).
	FEATURE_PRO_API: "true",
	FEATURE_PRO_API_PAGE: "true",
	FEATURE_TERRITORIES: "true",
	// The directory's files (open-data.spec.ts, the same way).
	FEATURE_OPEN_DATA: "true",
	...PSC,
	...E2E_BOOKING_ENV,
};
const isCI = Boolean(process.env.CI);

export default defineConfig({
	testDir: "./e2e",
	fullyParallel: true,
	forbidOnly: isCI,
	retries: isCI ? 1 : 0,
	reporter: [
		// Splits `--shard=i/N` runs, dealing the sitemap's parts across the shards (#191).
		["./e2e/shard-reporter.ts", { spread: ["sitemap"] }],
		// On CI, also a blob report per shard, merged into one HTML report by the workflow.
		...(isCI ? ([["github"], ["list"], ["blob"]] as const) : ([["list"]] as const)),
	],
	timeout: 60_000,
	use: {
		...devices["Desktop Chrome"],
		// A French browser, as most visitors of the France pages (dates and numbers in the forms).
		locale: "fr-FR",
		trace: "retain-on-failure",
	},
	projects: [
		// First in the queue, so that the walk of every sitemap URL (e2e/sitemap.spec.ts), bound by
		// the server, runs on one worker from the start beside the browser tests (#157).
		{
			name: "sitemap",
			testMatch: /sitemap\.spec\.ts/,
			use: { baseURL: PROD_URL },
		},
		{
			name: "production",
			testIgnore: /gallery\.spec\.ts|sitemap\.spec\.ts/,
			use: { baseURL: PROD_URL },
		},
		{
			name: "development",
			testMatch: /gallery\.spec\.ts/,
			use: { baseURL: `http://localhost:${DEV_PORT}` },
		},
	],
	globalSetup: "./e2e/global-setup.ts",
	webServer: [
		{
			command: `bun run start --port ${PROD_PORT}`,
			url: `${PROD_URL}/`,
			env: PROD_ENV,
			reuseExistingServer: !isCI,
			timeout: 60_000,
		},
		{
			command: `bun run start --port ${NOTIFICATIONS_PORT}`,
			url: `${NOTIFICATIONS_URL}/`,
			env: { ...PROD_ENV, ...E2E_NOTIFICATIONS_ENV, ...E2E_PRACTICE_SITE_ENV },
			reuseExistingServer: !isCI,
			timeout: 60_000,
		},
		{
			command: "bun e2e/mock-psc.ts",
			url: `${PSC.PSC_ISSUER}/.well-known/openid-configuration`,
			env: { PSC_MOCK_PORT: String(PSC_PORT), ...PSC },
			reuseExistingServer: !isCI,
			timeout: 30_000,
		},
		{
			command: `bun run dev --port ${DEV_PORT}`,
			url: `http://localhost:${DEV_PORT}/fr/_ui`,
			env: { SKIP_ENV_VALIDATION: "1", SMTP_ALLOW_INSECURE: "true" },
			reuseExistingServer: !isCI,
			timeout: 180_000,
		},
	],
});
