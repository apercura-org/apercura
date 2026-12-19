import { parsePracticeSiteDomain } from "@apercura/core/practice-site";
import { z } from "zod";
import { parseBillingPlans } from "./server/billing/plans";
import { smtpUrlProblem } from "./server/mail/smtp-options";
import { isPushHostPattern } from "./server/notifications/push-endpoint";
import {
	ADMIN_ALERT_INTERVAL,
	AUDIT_LOG_RETENTION,
	CONTACT_REQUEST_RETENTION,
	LOCUM_RETENTION,
	MESSAGING_RETENTION,
	OPENINGS_RETENTION,
	PAGE_VIEW_RETENTION,
	REMOVAL_REQUEST_RETENTION,
	REPORT_RETENTION,
	type RetentionSetting,
} from "./server/retention-config";
import { SMS_CAP } from "./server/sms/cap";

/**
 * Typed environment variables.
 *
 * Server variables are only readable on the server. Client variables must be
 * prefixed with NEXT_PUBLIC_ and referenced literally so Next.js can inline them.
 * Set SKIP_ENV_VALIDATION=1 to skip validation (CI builds, Docker image builds).
 */

const optionalString = z.string().min(1).optional();
const optionalUrl = z.url().optional();
const months = (setting: RetentionSetting) =>
	z.coerce.number().int().min(setting.min).max(setting.max).default(setting.fallback);

const serverFields = z.object({
	NODE_ENV: z.enum(["development", "test", "production"]).default("development"),

	APP_URL: z.url(),
	DATABASE_URL: z.url(),
	DATABASE_URL_ETL: optionalUrl,
	DATABASE_URL_MIGRATE: optionalUrl,
	/**
	 * Connection of the `apercura_jobs` role (migration 0016), used by `jobs:tick` for the audit
	 * log retention only: that role may call `care.purge_audit_events()` and nothing else.
	 */
	DATABASE_URL_JOBS: optionalUrl,

	BETTER_AUTH_SECRET: optionalString,
	BETTER_AUTH_URL: optionalUrl,
	/**
	 * Pro Santé Connect (OpenID Connect, client_secret_post, scope
	 * `openid scope_all`). The three are needed together; unset, the claim and
	 * sign-in pages do not offer it. PSC_ISSUER is the issuer URL whose
	 * `/.well-known/openid-configuration` is read at start, e.g. the ANS
	 * sandbox realm.
	 */
	PSC_CLIENT_ID: optionalString,
	PSC_CLIENT_SECRET: optionalString,
	PSC_ISSUER: optionalUrl,

	ENCRYPTION_KEYS: optionalString,
	ENCRYPTION_ACTIVE_KEY: optionalString,
	BLIND_INDEX_KEY: optionalString,
	/**
	 * Secret that signs the ALTCHA proof-of-work challenges of the booking form
	 * (self-hosted, no third-party service). Any random string of 32 bytes or more
	 * (`bun run keys:generate`). Optional: when unset each process draws a random
	 * key at start, so a challenge fetched from one instance fails on another.
	 */
	ALTCHA_HMAC_KEY: optionalString,

	SMTP_URL: optionalUrl,
	MAIL_FROM: optionalString,
	/**
	 * Lifts the production TLS requirement of SMTP_URL (server/mail/smtp-options.ts): for a local
	 * catcher such as Mailpit only (development, a self-hosted trial), never a real provider.
	 */
	SMTP_ALLOW_INSECURE: z
		.enum(["true", "false", "1", "0"])
		.default("false")
		.transform((value) => value === "true" || value === "1"),

	/**
	 * Retention, in months: the access logs (`care.audit_events`, `platform_audit_events`, 6 at
	 * least), error reports after they are closed, removal requests after their decision. The
	 * privacy policy states the defaults: update it if you change them.
	 */
	AUDIT_LOG_RETENTION_MONTHS: months(AUDIT_LOG_RETENTION),
	REPORT_RETENTION_MONTHS: months(REPORT_RETENTION),
	REMOVAL_REQUEST_RETENTION_MONTHS: months(REMOVAL_REQUEST_RETENTION),
	/** "I am this practitioner" contact requests, after their last change (12 by default). */
	CONTACT_REQUEST_RETENTION_MONTHS: months(CONTACT_REQUEST_RETENTION),
	/** Daily view counters of claimed pages (13 by default). */
	PAGE_VIEW_RETENTION_MONTHS: months(PAGE_VIEW_RETENTION),
	/** Replacements, missions and applications, after their last day (24 by default). */
	LOCUM_RETENTION_MONTHS: months(LOCUM_RETENTION),
	/** Openings of practices and the answers to them, after their end (12 by default). */
	OPENINGS_RETENTION_MONTHS: months(OPENINGS_RETENTION),
	/** Messages between professionals, after the last one of a conversation (24 by default). */
	MESSAGING_RETENTION_MONTHS: months(MESSAGING_RETENTION),

	S3_ENDPOINT: optionalUrl,
	S3_BUCKET: optionalString,
	S3_ACCESS_KEY_ID: optionalString,
	S3_SECRET_ACCESS_KEY: optionalString,
	/** Base URL photos are served from (a CDN or a public bucket); unset, the app serves them. */
	S3_PUBLIC_URL: optionalUrl,
	/** Signing region of the S3 API (MinIO and most hosts accept the default). */
	S3_REGION: z.string().min(1).default("us-east-1"),

	JOBS_SECRET: optionalString,
	REVALIDATE_SECRET: optionalString,
	TRUSTED_PROXY_COUNT: z.coerce.number().int().min(0).default(0),
	/**
	 * Former hosts of the French site, comma-separated (`apercura.fr,www.apercura.fr`). In
	 * production every URL they receive, robots.txt, sitemaps and images included, answers a
	 * permanent redirect to the same page on APP_URL under the current scheme, their home to
	 * France's (`/fr`). Any other host still has its pages redirected (CANONICAL_HOST_REDIRECT).
	 */
	LEGACY_HOSTS: optionalString,
	/**
	 * Secret HMAC-SHA256 key that turns client IP addresses into rate-limit keys
	 * (public search suggestions, Better Auth's limits), so neither
	 * `directory.rate_limits` nor `directory.auth_rate_limit` stores a raw IP. Any random string of at least 32 bytes, e.g. base64 of 32 random bytes:
	 * `bun run keys:generate` prints one, or `openssl rand -base64 32`. Optional:
	 * when unset each process draws a random key at start, which works but resets
	 * the counters on restart and splits them across instances (Better Auth's
	 * counters then use a key derived from BETTER_AUTH_SECRET). Rotating it only
	 * resets the counters.
	 */
	RATE_LIMIT_KEY: optionalString,

	ETL_PROFESSIONS: z
		.string()
		.default("10,40,50,60,70,71,72,73,80,82,91,92,93,94,95,96")
		.transform((value) =>
			value
				.split(",")
				.map((code) => code.trim())
				.filter(Boolean),
		),
	/**
	 * Name of the HDS-certified host that runs production (e.g. "Clever Cloud").
	 * Set it only where health data really is hosted there: the public pages then
	 * say so, naming the host. Unset (development, demos, forks, directory-only
	 * deployments), they only promise application-level encryption.
	 */
	PUBLIC_HDS_HOST: optionalString,

	/**
	 * The publisher and host named by the legal notice, the privacy policy, the terms and the
	 * accessibility statement (LCEN art. 6 III, GDPR art. 13). Unset, the pages print a visible
	 * placeholder such as `{{PUBLISHER_NAME}}`; production refuses to start or build without the
	 * required ones (LEGAL_REQUIRED_IN_PRODUCTION). Never invent them: they come from the legal
	 * entity's documents and the hosting contract (docs/launch-checklist.md).
	 */
	LEGAL_PUBLISHER_NAME: optionalString,
	LEGAL_PUBLISHER_LEGAL_FORM: optionalString,
	LEGAL_PUBLISHER_ADDRESS: optionalString,
	LEGAL_PUBLISHER_PHONE: optionalString,
	/** Trade register (RCS + SIREN) for a company, RNA number (and SIREN) for an association. */
	LEGAL_PUBLISHER_REGISTRATION: optionalString,
	LEGAL_PUBLICATION_DIRECTOR: optionalString,
	/**
	 * VAT identification number of the publisher, printed by the Austrian legal notice when it
	 * exists (ECG § 5 (1) 6: "sofern vorhanden"). Optional: an entity without one leaves it unset.
	 */
	LEGAL_PUBLISHER_VAT_ID: optionalString,
	/** Address of every request: legal, privacy rights, accessibility feedback. */
	LEGAL_CONTACT_EMAIL: z.email().optional(),
	/**
	 * Where the administrators' alerts go (a claim sent for review, an "I am this practitioner"
	 * contact request). Falls back to LEGAL_CONTACT_EMAIL; with neither, no alert is sent (the
	 * queues in the practitioner space still list everything).
	 */
	ADMIN_NOTIFY_EMAIL: z.email().optional(),
	/** At most one alert per queue in this many minutes (15 by default, 1 to 1440). */
	ADMIN_ALERT_INTERVAL_MINUTES: z.coerce
		.number()
		.int()
		.min(ADMIN_ALERT_INTERVAL.min)
		.max(ADMIN_ALERT_INTERVAL.max)
		.default(ADMIN_ALERT_INTERVAL.fallback),
	/** The data protection officer's contact (email or postal address). */
	LEGAL_DPO_CONTACT: optionalString,
	/** The host of the whole production (falls back to PUBLIC_HDS_HOST). */
	LEGAL_HOST_NAME: optionalString,
	LEGAL_HOST_ADDRESS: optionalString,
	LEGAL_HOST_PHONE: optionalString,
	/** The email provider, listed among the processors on the privacy page. */
	LEGAL_SMTP_PROVIDER: optionalString,
	/** Date the privacy policy and the terms take effect, `YYYY-MM-DD`. */
	LEGAL_EFFECTIVE_DATE: z.iso.date().optional(),

	/**
	 * `/.well-known/security.txt` (RFC 9116): where to report a vulnerability (`mailto:` or
	 * `https:` URI; defaults to `mailto:` LEGAL_CONTACT_EMAIL) and the disclosure policy (defaults
	 * to the repository's security policy).
	 */
	SECURITY_CONTACT: z
		.string()
		.regex(/^(mailto:|https:\/\/)\S+$/, "must be a mailto: or https:// URI")
		.optional(),
	SECURITY_POLICY_URL: optionalUrl,
	/**
	 * Adds `preload` to the production HSTS header. Only once the production domain and all its
	 * subdomains serve HTTPS for good: submitting a domain to the preload list is hard to undo.
	 */
	HSTS_PRELOAD: z
		.enum(["true", "false", "1", "0"])
		.default("false")
		.transform((value) => value === "true" || value === "1"),
	/** Search Console and Bing Webmaster Tools ownership tokens, printed as meta tags when set. */
	GOOGLE_SITE_VERIFICATION: optionalString,
	BING_SITE_VERIFICATION: optionalString,

	/**
	 * Audience measurement with a self-hosted Umami (~/lib/audience, docs/monitoring.md): its
	 * address (`https://stats.example.org`) and the id of the website created there. Both or
	 * neither: unset, no page loads the tracker and nothing is sent. Read at build time by the
	 * static pages (whether they load the tracker) and at run time by `/api/pulse` (where it
	 * forwards): set them in both places.
	 */
	UMAMI_URL: optionalUrl,
	UMAMI_WEBSITE_ID: z.uuid().optional(),

	/**
	 * Error tracking (docs/monitoring.md): the DSN of a project on a self-hosted Bugsink (or any
	 * server that speaks Sentry's protocol), `https://<key>@errors.example.org/<project>`. Unset,
	 * nothing is started and no report leaves: the server SDK, the browser reporter in /theme.js
	 * and /api/monitoring/error are all off. Reports are scrubbed of personal data before they
	 * leave (packages/monitoring).
	 */
	SENTRY_DSN: optionalUrl,
	/** The reports' environment (`production` by default, e.g. `staging`). */
	SENTRY_ENVIRONMENT: optionalString,
	/** The release the reports are tagged with; defaults to SOURCE_COMMIT (the image's commit). */
	SENTRY_RELEASE: optionalString,
	/** The commit the image was built from, set by the build (docker/Dockerfile). */
	SOURCE_COMMIT: optionalString,
	/** Share of requests traced, 0 (the default: errors only) to 1; keep it low (0.01 to 0.05). */
	SENTRY_TRACES_SAMPLE_RATE: z.coerce.number().min(0).max(1).default(0),
	/** `false` keeps the browser reporter out of /theme.js while the server still reports. */
	SENTRY_BROWSER_ERRORS: z
		.enum(["true", "false", "1", "0"])
		.default("true")
		.transform((value) => value === "true" || value === "1"),

	FEATURE_BOOKING: z
		.enum(["true", "false", "1", "0"])
		.default("false")
		.transform((value) => value === "true" || value === "1"),
	/**
	 * Replacements between practitioners (France, docs/locum.md). Off by default: the pages answer
	 * 404 and the procedures NOT_FOUND; the cleanup of existing rows runs either way.
	 */
	FEATURE_LOCUM: z
		.enum(["true", "false", "1", "0"])
		.default("false")
		.transform((value) => value === "true" || value === "1"),
	/**
	 * Collaborations, associations and practices to take over (France, docs/openings.md), with or
	 * without FEATURE_LOCUM. Off by default: the pages answer 404 and the procedures NOT_FOUND; the
	 * cleanup of existing rows runs either way.
	 */
	FEATURE_OPENINGS: z
		.enum(["true", "false", "1", "0"])
		.default("false")
		.transform((value) => value === "true" || value === "1"),
	/**
	 * Messages between professionals who claimed their page (France, docs/messaging.md). Off by
	 * default: the pages answer 404 and the procedures NOT_FOUND; the cleanup of existing rows runs
	 * either way.
	 */
	FEATURE_MESSAGING: z
		.enum(["true", "false", "1", "0"])
		.default("false")
		.transform((value) => value === "true" || value === "1"),
	/**
	 * Paid services of a practice in France, billed on Stripe's own pages (docs/billing.md). Off by
	 * default: everything this instance runs is free, the page answers 404 and no usage is kept.
	 */
	FEATURE_BILLING: z
		.enum(["true", "false", "1", "0"])
		.default("false")
		.transform((value) => value === "true" || value === "1"),
	/** A restricted key is enough (docs/billing.md lists its permissions). */
	STRIPE_SECRET_KEY: z
		.string()
		.regex(/^(?:sk|rk)_(?:test|live)_/, "STRIPE_SECRET_KEY must be a secret or restricted key")
		.optional(),
	STRIPE_WEBHOOK_SECRET: z
		.string()
		.startsWith("whsec_", "STRIPE_WEBHOOK_SECRET must start with whsec_")
		.optional(),
	/** What can be subscribed to: `key:price_…+price_…:sms+phone_assistant`, separated by commas. */
	BILLING_PLANS: z
		.string()
		.refine(
			(value) => parseBillingPlans(value) !== null,
			"BILLING_PLANS cannot be read (docs/billing.md)",
		)
		.optional(),
	/** Event names of the Stripe meters that count the usage. */
	STRIPE_METER_VOICE_MINUTE: z.string().min(1).max(100).default("apercura_voice_minute"),
	STRIPE_METER_SMS: z.string().min(1).max(100).default("apercura_sms"),
	/** Stripe Tax works out the VAT at checkout. Off by default. */
	STRIPE_AUTOMATIC_TAX: z
		.enum(["true", "false", "1", "0"])
		.default("false")
		.transform((value) => value === "true" || value === "1"),
	/**
	 * "Tell me when a practitioner nearby takes new patients" (France, docs/new-patient-alerts.md):
	 * an email address, a specialty, a town and a radius, without an account. Needs the encryption
	 * and index keys. Off by default: no link, the pages answer 404 and the procedure NOT_FOUND; the
	 * clean-up of existing addresses runs either way.
	 */
	FEATURE_NEW_PATIENT_ALERTS: z
		.enum(["true", "false", "1", "0"])
		.default("false")
		.transform((value) => value === "true" || value === "1"),
	/**
	 * Announcements: short practical notices the owner of a claimed page in France posts for
	 * patients, on the page and its practice site (docs/public-site.md#announcements). Off by
	 * default: no editor, nothing printed, the procedures NOT_FOUND. Those already written stay
	 * until the job deletes them after their last day.
	 */
	FEATURE_ANNOUNCEMENTS: z
		.enum(["true", "false", "1", "0"])
		.default("false")
		.transform((value) => value === "true" || value === "1"),
	/**
	 * Pages of territories (France, docs/territories.md): a department, an intercommunal body or a
	 * CPTS pays for the page of its area. Off by default: the pages answer 404 and the procedures
	 * NOT_FOUND.
	 */
	FEATURE_TERRITORIES: z
		.enum(["true", "false", "1", "0"])
		.default("false")
		.transform((value) => value === "true" || value === "1"),
	/**
	 * The directory's establishments given back as open data files (France, docs/open-data.md). Off
	 * by default: no file is written, the page and the downloads answer 404. Needs the S3 storage.
	 */
	FEATURE_OPEN_DATA: z
		.enum(["true", "false", "1", "0"])
		.default("false")
		.transform((value) => value === "true" || value === "1"),
	/**
	 * Waiting list of online booking, a switch of each calendar (docs/self-hosting.md). Off by
	 * default: nothing is offered nor sent; the clean-up of existing entries runs either way.
	 */
	FEATURE_WAITLIST: z
		.enum(["true", "false", "1", "0"])
		.default("false")
		.transform((value) => value === "true" || value === "1"),
	/**
	 * Messages between a practice and the patient of an appointment (docs/patient-messages.md).
	 * Nothing without FEATURE_BOOKING. They are health data: switch it on only where the hosting is
	 * certified for them (HDS in France). Off by default: the page answers 404, the procedures
	 * NOT_FOUND; the erasure of existing messages runs either way.
	 */
	FEATURE_PATIENT_MESSAGES: z
		.enum(["true", "false", "1", "0"])
		.default("false")
		.transform((value) => value === "true" || value === "1"),
	/**
	 * Practitioners may link their own calendar (iCalendar address or CalDAV account): its busy
	 * times block bookings. Off by default: the section is hidden, the procedures answer NOT_FOUND
	 * and the busy times already read stop blocking.
	 */
	FEATURE_CALENDAR_SYNC: z
		.enum(["true", "false", "1", "0"])
		.default("false")
		.transform((value) => value === "true" || value === "1"),
	/**
	 * Lets those calendars live on a private network (10/8, 172.16/12, 192.168/16, fc00::/7), for a
	 * self-hosted Nextcloud next to the app. Off by default: any practitioner could otherwise make
	 * the server call the machines around it.
	 */
	CALENDAR_SYNC_ALLOW_PRIVATE_HOSTS: z
		.enum(["true", "false", "1", "0"])
		.default("false")
		.transform((value) => value === "true" || value === "1"),
	/**
	 * Clients of this server at Google and Microsoft, to read and write a practitioner's calendar
	 * with an access they give (docs/calendar-accounts.md). Each provider is offered with
	 * FEATURE_CALENDAR_SYNC once its two variables are set. Unrelated to signing in.
	 */
	CALENDAR_GOOGLE_CLIENT_ID: optionalString,
	CALENDAR_GOOGLE_CLIENT_SECRET: optionalString,
	CALENDAR_MICROSOFT_CLIENT_ID: optionalString,
	CALENDAR_MICROSOFT_CLIENT_SECRET: optionalString,
	/**
	 * Which Microsoft accounts may be connected: `common` (the default: work, school and personal),
	 * `organizations`, `consumers`, or the identifier of one tenant.
	 */
	CALENDAR_MICROSOFT_TENANT: optionalString.refine(
		(value) => value === undefined || /^[A-Za-z0-9][A-Za-z0-9.-]*$/.test(value),
		"must be common, organizations, consumers, or a tenant's identifier or domain",
	),
	/**
	 * Reminders of appointments by text message (docs/sms.md), a choice of each practice and of each
	 * patient. Off by default, nothing without FEATURE_BOOKING nor without a provider below: the
	 * setting and the box are not shown, the procedures answer NOT_FOUND and nothing is sent.
	 */
	FEATURE_SMS: z
		.enum(["true", "false", "1", "0"])
		.default("false")
		.transform((value) => value === "true" || value === "1"),
	/** Who sends them: a gateway of your own (`gateway`) or OVHcloud (`ovhcloud`). */
	SMS_PROVIDER: z.enum(["gateway", "ovhcloud"]).optional(),
	/** The gateway's address, and the secret that signs the requests and its delivery reports. */
	SMS_GATEWAY_URL: z.url({ protocol: /^https?$/ }).optional(),
	SMS_GATEWAY_SECRET: z.string().min(32).optional(),
	/** Lets that address be http:// in production, for a gateway on the server's own network. */
	SMS_GATEWAY_ALLOW_INSECURE: z
		.enum(["true", "false", "1", "0"])
		.default("false")
		.transform((value) => value === "true" || value === "1"),
	/** OVHcloud's service account, the SMS account (`sms-xx00000-1`) and a sender it validated. */
	SMS_OVH_CLIENT_ID: optionalString,
	SMS_OVH_CLIENT_SECRET: optionalString,
	SMS_OVH_SERVICE_NAME: optionalString,
	SMS_OVH_SENDER: optionalString,
	/** Key its delivery reports carry in their address; unset, none is accepted. */
	SMS_OVH_REPORT_KEY: z.string().min(32).optional(),
	/** Message parts one practice may send in a month (500 by default). */
	SMS_MONTHLY_CAP: z.coerce
		.number()
		.int()
		.min(SMS_CAP.min)
		.max(SMS_CAP.max)
		.default(SMS_CAP.fallback),
	/**
	 * Rounds of home visits (docs/home-rounds.md): travel times from the distance and the day's
	 * round. Off by default, nothing without FEATURE_BOOKING: the page answers 404, the procedures
	 * NOT_FOUND, and only the fixed travel times count.
	 */
	FEATURE_HOME_ROUNDS: z
		.enum(["true", "false", "1", "0"])
		.default("false")
		.transform((value) => value === "true" || value === "1"),
	/**
	 * Base address of a self-hosted OSRM server, asked for travel times between commune centres
	 * only. Unset, they come from the straight line.
	 */
	ROUTING_URL: z.url({ protocol: /^https?$/ }).optional(),
	/**
	 * Consultations by video for the appointment types a practice chooses
	 * (docs/teleconsultation.md), on a LiveKit server the instance runs itself. Needs
	 * FEATURE_BOOKING and the three LIVEKIT variables. Off by default, and to be left off until the
	 * app and the media server are hosted by a certified host of health data (HDS, in France).
	 */
	FEATURE_TELECONSULTATION: z
		.enum(["true", "false", "1", "0"])
		.default("false")
		.transform((value) => value === "true" || value === "1"),
	/** Address of the media server as browsers reach it, e.g. `wss://media.example.org`. */
	LIVEKIT_URL: z.url({ protocol: /^wss?$/, error: "must be a ws:// or wss:// address" }).optional(),
	/** The key pair of its configuration: the secret signs every access token. */
	LIVEKIT_API_KEY: optionalString,
	LIVEKIT_API_SECRET: optionalString,
	/**
	 * Contracts of those replacements: prepared, signed and followed up in the practitioner space,
	 * and the public generator `/remplacement/contrat`. Off by default, nothing without
	 * FEATURE_LOCUM. Signing needs S3 storage and the encryption keys.
	 */
	FEATURE_LOCUM_CONTRACTS: z
		.enum(["true", "false", "1", "0"])
		.default("false")
		.transform((value) => value === "true" || value === "1"),
	/**
	 * Corrections of the statements of those replacements: the days worked before a cancellation are
	 * settled once both sides agree on them, and a credit note cancels an issued fee note. Off by
	 * default, nothing without FEATURE_LOCUM.
	 */
	FEATURE_LOCUM_CORRECTIONS: z
		.enum(["true", "false", "1", "0"])
		.default("false")
		.transform((value) => value === "true" || value === "1"),
	/**
	 * Claims by documents and registry phone callback (needs S3 storage and the
	 * encryption keys). On by default; `false` leaves Pro Santé Connect and the
	 * registry email only.
	 */
	FEATURE_CLAIM_DOCUMENTS: z
		.enum(["true", "false", "1", "0"])
		.default("true")
		.transform((value) => value === "true" || value === "1"),
	/**
	 * Notifications of the practitioner space: the bell, `/pro/notifications`, their emails and
	 * Web Push (docs/configuration.md). Off by default: no event is even recorded.
	 */
	FEATURE_NOTIFICATIONS: z
		.enum(["true", "false", "1", "0"])
		.default("false")
		.transform((value) => value === "true" || value === "1"),
	/**
	 * Practice sites: a practitioner publishes a small web site from their claimed page
	 * (`/pro/site`, `/site/{address}`, docs/configuration.md). Off by default: none of these pages
	 * exists.
	 */
	FEATURE_PRACTICE_SITES: z
		.enum(["true", "false", "1", "0"])
		.default("false")
		.transform((value) => value === "true" || value === "1"),
	/**
	 * Pages managed by their structure (France): a health centre or a maison de santé claims its
	 * establishment page (docs/public-site.md). Off by default: the pages answer 404, the
	 * procedures NOT_FOUND, and the public pages show the register's facts only.
	 */
	FEATURE_STRUCTURES: z
		.enum(["true", "false", "1", "0"])
		.default("false")
		.transform((value) => value === "true" || value === "1"),
	/**
	 * The read-only API for professionals' software, `/api/v1` (docs/pro-api.md), for the keys an
	 * administrator creates. Off by default: every address of it answers 404.
	 */
	FEATURE_PRO_API: z
		.enum(["true", "false", "1", "0"])
		.default("false")
		.transform((value) => value === "true" || value === "1"),
	/**
	 * France's page that explains that API and takes requests for it, and the form to object to
	 * commercial contact, on its own without FEATURE_PRO_API. Off by default: the pages answer 404
	 * and the forms NOT_FOUND; requests are erased after 12 months either way.
	 */
	FEATURE_PRO_API_PAGE: z
		.enum(["true", "false", "1", "0"])
		.default("false")
		.transform((value) => value === "true" || value === "1"),
	/**
	 * Claiming a page with a code sent by post to the register's address, in France
	 * (docs/claim-by-post.md). Off by default: the pages answer 404 and the procedures NOT_FOUND.
	 * Needs ENCRYPTION_KEYS and BLIND_INDEX_KEY, and administrators who print and post the letters.
	 */
	FEATURE_CLAIM_BY_POST: z
		.enum(["true", "false", "1", "0"])
		.default("false")
		.transform((value) => value === "true" || value === "1"),
	/**
	 * Domain the sites are also served under, each on its own host: `sites.example.org` gives
	 * `cabinet-exemple.sites.example.org`. Needs a wildcard DNS record and certificate
	 * (docs/self-hosting.md), and never holds the app itself. Unset: by path only.
	 */
	PRACTICE_SITE_DOMAIN: optionalString.refine(
		(value) => value === undefined || parsePracticeSiteDomain(value) !== null,
		"must be a domain name alone, such as sites.example.org",
	),
	/**
	 * Phone assistant of practices in France (docs/voice-assistant.md), on top of FEATURE_BOOKING.
	 * Off by default: the page answers 404, the procedures and the worker's API NOT_FOUND; the
	 * clean-up of what it kept runs either way.
	 */
	FEATURE_VOICE_ASSISTANT: z
		.enum(["true", "false", "1", "0"])
		.default("false")
		.transform((value) => value === "true" || value === "1"),
	/** The language model behind it: Anthropic's Messages API, or any OpenAI-compatible server. */
	VOICE_AI_PROVIDER: z.enum(["anthropic", "openai-compatible"]).default("anthropic"),
	/** Required by `anthropic`; some self-hosted servers want none. */
	VOICE_AI_API_KEY: optionalString,
	/** Default with `anthropic`: claude-opus-5-5. Required by `openai-compatible`. */
	VOICE_AI_MODEL: optionalString,
	/** Required by `openai-compatible`, up to the version: http://localhost:11434/v1 */
	VOICE_AI_BASE_URL: z.url().optional(),
	/** HMAC secret of `/api/internal/voice/*`. Unset: no telephony worker, so no real call. */
	VOICE_WORKER_SECRET: optionalString,
	/**
	 * Keys that identify this server to the browsers' push services (RFC 8292), from
	 * `bun run keys:generate`, and the contact they may use (`mailto:` or `https:`). All three or
	 * none: without them notifications stay in the app and in emails. Changing the pair makes
	 * every device already registered unreachable until its owner turns notifications on again.
	 */
	VAPID_PUBLIC_KEY: z
		.string()
		.regex(/^B[A-Za-z0-9_-]{86}$/, "must be an uncompressed P-256 point in base64url")
		.optional(),
	VAPID_PRIVATE_KEY: z
		.string()
		.regex(/^[A-Za-z0-9_-]{43}$/, "must be 32 bytes in base64url")
		.optional(),
	VAPID_SUBJECT: z
		.string()
		.regex(/^(mailto:|https:\/\/)\S+$/, "must be a mailto: or https:// URI")
		.optional(),
	/**
	 * Push services accepted besides the ones built in (server/notifications/push-endpoint.ts),
	 * comma-separated host names (`push.example.org`, or `*.push.example.org` for its subdomains).
	 * The server sends requests there: add only hosts you trust.
	 */
	PUSH_EXTRA_HOSTS: z
		.string()
		.refine(
			(value) => value.split(",").every((host) => isPushHostPattern(host.trim().toLowerCase())),
			"must be host names separated by commas",
		)
		.optional(),
});

const LOOPBACK_HOST = /^(?:localhost|127\.\d+\.\d+\.\d+|\[::1\])$/;

/**
 * Why a production SENTRY_DSN cannot be used, or null: it must name a public key and a numeric
 * project, and reach the tracker over HTTPS (reports cross to another server), unless the
 * tracker runs on this machine.
 */
export function sentryDsnProblem(dsn: string | undefined): string | null {
	if (!dsn) return null;
	let url: URL;
	try {
		url = new URL(dsn);
	} catch {
		return "SENTRY_DSN must be a URL";
	}
	if (!/^\w+$/.test(url.username) || !/^\/(?:[^?#]*\/)?\d+$/.test(url.pathname)) {
		return "SENTRY_DSN must look like https://<key>@<host>/<project id> (Bugsink: the project's settings)";
	}
	if (url.protocol !== "https:" && !LOOPBACK_HOST.test(url.hostname)) {
		return "SENTRY_DSN must use https:// in production (error reports cross to another server)";
	}
	return null;
}

/** Secrets that sign or derive keys: guessable values would make them pointless. */
const SECRETS = [
	"BETTER_AUTH_SECRET",
	"ALTCHA_HMAC_KEY",
	"RATE_LIMIT_KEY",
	"REVALIDATE_SECRET",
	"JOBS_SECRET",
	"VOICE_WORKER_SECRET",
	"LIVEKIT_API_SECRET",
] as const;
const MIN_SECRET_LENGTH = 32;
/** A calendar client is an identifier and its secret, or nothing. */
const CALENDAR_CLIENTS = [
	["CALENDAR_GOOGLE_CLIENT_ID", "CALENDAR_GOOGLE_CLIENT_SECRET"],
	["CALENDAR_MICROSOFT_CLIENT_ID", "CALENDAR_MICROSOFT_CLIENT_SECRET"],
] as const;
/** What each text message provider cannot do without. */
const SMS_REQUIRED = {
	gateway: ["SMS_GATEWAY_URL", "SMS_GATEWAY_SECRET"],
	ovhcloud: [
		"SMS_OVH_CLIENT_ID",
		"SMS_OVH_CLIENT_SECRET",
		"SMS_OVH_SERVICE_NAME",
		"SMS_OVH_SENDER",
	],
} as const;
const BILLING_REQUIRED = ["STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET", "BILLING_PLANS"] as const;
const VAPID = ["VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY", "VAPID_SUBJECT"] as const;

/** What the legal notice and the privacy policy cannot do without (LCEN art. 6 III, GDPR art. 13). */
export const LEGAL_REQUIRED_IN_PRODUCTION = [
	"LEGAL_PUBLISHER_NAME",
	"LEGAL_PUBLISHER_LEGAL_FORM",
	"LEGAL_PUBLISHER_ADDRESS",
	"LEGAL_PUBLISHER_PHONE",
	"LEGAL_PUBLISHER_REGISTRATION",
	"LEGAL_PUBLICATION_DIRECTOR",
	"LEGAL_CONTACT_EMAIL",
	"LEGAL_HOST_ADDRESS",
	"LEGAL_HOST_PHONE",
	"LEGAL_SMTP_PROVIDER",
	"LEGAL_EFFECTIVE_DATE",
] as const;

/**
 * Production refuses to start without the session secret, or with any secret
 * shorter than 32 characters (`bun run keys:generate` prints 44), and without
 * the publisher and host the legal pages must name. `next build` loads this
 * schema too (next.config.ts), so a production build fails the same way unless
 * SKIP_ENV_VALIDATION is set (CI, image builds: the check then runs at start).
 */
export const serverSchema = serverFields.superRefine((env, context) => {
	if (Boolean(env.UMAMI_URL) !== Boolean(env.UMAMI_WEBSITE_ID)) {
		const missing = env.UMAMI_URL ? "UMAMI_WEBSITE_ID" : "UMAMI_URL";
		context.addIssue({
			code: "custom",
			path: [missing],
			message: `${missing} is required with ${missing === "UMAMI_URL" ? "UMAMI_WEBSITE_ID" : "UMAMI_URL"} (audience measurement, docs/monitoring.md)`,
		});
	}
	for (const pair of CALENDAR_CLIENTS) {
		const missing = pair.find((name) => !env[name]);
		if (missing && pair.some((name) => env[name])) {
			context.addIssue({
				code: "custom",
				path: [missing],
				message: `${missing} is required with ${pair.find((name) => name !== missing)} (docs/calendar-accounts.md)`,
			});
		}
	}
	const vapidMissing = VAPID.filter((name) => !env[name]);
	if (vapidMissing.length < VAPID.length) {
		for (const name of vapidMissing) {
			context.addIssue({
				code: "custom",
				path: [name],
				message: `${name} is required with the other VAPID variables (Web Push, docs/configuration.md)`,
			});
		}
	}
	for (const name of env.SMS_PROVIDER ? SMS_REQUIRED[env.SMS_PROVIDER] : []) {
		if (!env[name]) {
			context.addIssue({
				code: "custom",
				path: [name],
				message: `${name} is required with SMS_PROVIDER=${env.SMS_PROVIDER} (text messages, docs/sms.md)`,
			});
		}
	}
	if (
		env.NODE_ENV === "production" &&
		env.SMS_PROVIDER === "gateway" &&
		env.SMS_GATEWAY_URL?.startsWith("http://") &&
		!env.SMS_GATEWAY_ALLOW_INSECURE
	) {
		context.addIssue({
			code: "custom",
			path: ["SMS_GATEWAY_URL"],
			message:
				"SMS_GATEWAY_URL must use https:// in production: it carries patients' numbers (SMS_GATEWAY_ALLOW_INSECURE=true for a gateway on the server's own network)",
		});
	}
	for (const name of BILLING_REQUIRED) {
		if (env.FEATURE_BILLING && !env[name]) {
			context.addIssue({
				code: "custom",
				path: [name],
				message: `${name} is required when FEATURE_BILLING is on (docs/billing.md)`,
			});
		}
	}
	if (env.FEATURE_TELECONSULTATION) {
		for (const name of ["LIVEKIT_URL", "LIVEKIT_API_KEY", "LIVEKIT_API_SECRET"] as const) {
			if (!env[name]) {
				context.addIssue({
					code: "custom",
					path: [name],
					message: `${name} is required when FEATURE_TELECONSULTATION is on (docs/teleconsultation.md)`,
				});
			}
		}
	}
	const siteDomain = parsePracticeSiteDomain(env.PRACTICE_SITE_DOMAIN);
	const appHost = env.APP_URL ? new URL(env.APP_URL).hostname : null;
	if (siteDomain && appHost && `.${appHost}`.endsWith(`.${siteDomain}`)) {
		context.addIssue({
			code: "custom",
			path: ["PRACTICE_SITE_DOMAIN"],
			message: "PRACTICE_SITE_DOMAIN must not hold the host of APP_URL: only sites answer there",
		});
	}
	if (env.VOICE_AI_PROVIDER === "openai-compatible") {
		for (const name of ["VOICE_AI_BASE_URL", "VOICE_AI_MODEL"] as const) {
			if (env[name]) continue;
			context.addIssue({
				code: "custom",
				path: [name],
				message: `${name} is required with VOICE_AI_PROVIDER=openai-compatible (docs/voice-assistant.md)`,
			});
		}
	}
	if (env.NODE_ENV !== "production") return;
	if (!env.BETTER_AUTH_SECRET) {
		context.addIssue({
			code: "custom",
			path: ["BETTER_AUTH_SECRET"],
			message: "BETTER_AUTH_SECRET is required in production (bun run keys:generate)",
		});
	}
	for (const name of LEGAL_REQUIRED_IN_PRODUCTION) {
		if (!env[name]) {
			context.addIssue({
				code: "custom",
				path: [name],
				message: `${name} is required in production (legal pages, docs/launch-checklist.md)`,
			});
		}
	}
	if (!env.LEGAL_HOST_NAME && !env.PUBLIC_HDS_HOST) {
		context.addIssue({
			code: "custom",
			path: ["LEGAL_HOST_NAME"],
			message: "LEGAL_HOST_NAME (or PUBLIC_HDS_HOST) is required in production (legal notice)",
		});
	}
	if (env.FEATURE_BOOKING && !env.LEGAL_DPO_CONTACT) {
		context.addIssue({
			code: "custom",
			path: ["LEGAL_DPO_CONTACT"],
			message:
				"LEGAL_DPO_CONTACT is required in production when FEATURE_BOOKING is on (GDPR art. 37)",
		});
	}
	if (env.LIVEKIT_URL?.startsWith("ws://")) {
		context.addIssue({
			code: "custom",
			path: ["LIVEKIT_URL"],
			message: "LIVEKIT_URL must start with wss:// in production",
		});
	}
	const dsnProblem = sentryDsnProblem(env.SENTRY_DSN);
	if (dsnProblem) {
		context.addIssue({ code: "custom", path: ["SENTRY_DSN"], message: dsnProblem });
	}
	const smtp = smtpUrlProblem(env);
	if (smtp) {
		context.addIssue({ code: "custom", path: ["SMTP_URL"], message: smtp });
	}
	for (const name of SECRETS) {
		const value = env[name];
		if (value !== undefined && value.length < MIN_SECRET_LENGTH) {
			context.addIssue({
				code: "custom",
				path: [name],
				message: `${name} must be at least ${MIN_SECRET_LENGTH} characters in production`,
			});
		}
	}
});

export const clientSchema = z.object({
	NEXT_PUBLIC_MAP_STYLE_URL: z.url().default("https://tiles.openfreemap.org/styles/positron"),
});

export type ServerEnv = z.infer<typeof serverSchema>;
export type ClientEnv = z.infer<typeof clientSchema>;

const skipValidation =
	process.env.SKIP_ENV_VALIDATION === "1" || process.env.SKIP_ENV_VALIDATION === "true";
const isServer = typeof window === "undefined";

/** Treats empty strings (e.g. `FOO=` copied from .env.example) as unset. */
function withoutEmptyStrings(values: Record<string, string | undefined>) {
	return Object.fromEntries(
		Object.entries(values).map(([key, value]) => [key, value === "" ? undefined : value]),
	);
}

/**
 * One line per invalid variable, each naming it: "JOBS_SECRET must be at least
 * 32 characters in production", "APP_URL: Invalid URL". Messages written for a
 * rule already name their variable; Zod's own ("Invalid URL") get it in front.
 */
export function describeEnvIssues(error: z.ZodError): string[] {
	return error.issues.map((issue) => {
		const name = issue.path.map(String).join(".") || "(environment)";
		return issue.message.startsWith(`${name} `) ? issue.message : `${name}: ${issue.message}`;
	});
}

function parseEnv<Schema extends z.ZodType>(
	schema: Schema,
	values: Record<string, string | undefined>,
	scope: string,
): z.infer<Schema> {
	const result = schema.safeParse(withoutEmptyStrings(values));
	if (result.success) {
		return result.data;
	}
	if (skipValidation) {
		return values as z.infer<Schema>;
	}
	const lines = describeEnvIssues(result.error).map((line) => `  ✖ ${line}`);
	throw new Error(`Invalid ${scope} environment variables:\n${lines.join("\n")}`);
}

export const clientEnv: ClientEnv = parseEnv(
	clientSchema,
	{ NEXT_PUBLIC_MAP_STYLE_URL: process.env.NEXT_PUBLIC_MAP_STYLE_URL },
	"client",
);

export const serverEnv: ServerEnv = isServer
	? parseEnv(serverSchema, process.env, "server")
	: new Proxy({} as ServerEnv, {
			get(_target, key) {
				throw new Error(`Server environment variable ${String(key)} accessed on the client`);
			},
		});
