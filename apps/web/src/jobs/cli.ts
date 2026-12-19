/**
 * Scheduled jobs, run by the host's scheduler (same image as the app):
 *
 *   bun run jobs:tick            expirations, waiting list, reminders, outbox, notifications,
 *                                closed practices, absences, announcements, new patients and
 *                                their alerts, external calendars, travel times, next free
 *                                slots, video calls left open, purges, queued listing counts,
 *                                retention, replacements, openings, messages, phone assistant,
 *                                paid services, admin alerts, expired rate-limit counters and the
 *                                monthly open data files
 *   bun run jobs:tick outbox     one sub-job only (expire | waitlist | reminders | outbox |
 *                                notifications | closures | absences | announcements |
 *                                new-patients | new-patient-alerts | calendar-sync |
 *                                travel-times | next-free | video-calls | purge |
 *                                claim-documents | claim-letters | landing-counts | requests |
 *                                page-views | locum | openings | messaging | voice | pro-api |
 *                                billing | admin-alerts | rate-limits | audit-log | open-data)
 *   bun run jobs:tick sms        reminders by text message (FEATURE_SMS), part of every tick
 *   bun run jobs:tick rotate-keys after a master key rotation, never scheduled: moves every
 *                                key and platform ciphertext to ENCRYPTION_ACTIVE_KEY
 *   bun run jobs:tick warm       the next slice of the cache warm-up (its own schedule; see
 *                                src/server/warm/run.ts); `warm --restart` starts it over
 *
 * Every sub-job takes its own Postgres advisory lock, so overlapping runs are harmless. Refuses
 * to run when the overlap constraint is missing (a schema created by `drizzle-kit push`), and in
 * production with an SMTP_URL that does not require TLS. The audit log retention connects with
 * DATABASE_URL_JOBS (role `apercura_jobs`), the rest with DATABASE_URL.
 */
import { loadRootEnv } from "../server/load-root-env";

const SUB_JOBS = [
	"tick",
	"expire",
	"waitlist",
	"reminders",
	"outbox",
	"sms",
	"notifications",
	"absences",
	"announcements",
	"new-patients",
	"new-patient-alerts",
	"calendar-sync",
	"travel-times",
	"next-free",
	"video-calls",
	"purge",
	"claim-documents",
	"claim-letters",
	"landing-counts",
	"closures",
	"requests",
	"page-views",
	"locum",
	"openings",
	"messaging",
	"pro-api",
	"billing",
	"voice",
	"admin-alerts",
	"rate-limits",
	"audit-log",
	"open-data",
	"rotate-keys",
	"warm",
] as const;
type SubJob = (typeof SUB_JOBS)[number];

async function main() {
	await loadRootEnv();
	const { initMonitoring } = await import("@apercura/monitoring/node");
	initMonitoring({ service: "jobs" });
	const command = (process.argv[2] ?? "tick") as SubJob;
	if (!SUB_JOBS.includes(command)) {
		console.error(`Unknown job "${command}". Use one of: ${SUB_JOBS.join(", ")}`);
		process.exitCode = 2;
		return;
	}
	const { smtpTransportOptions } = await import("../server/mail/smtp-options");
	// Same rule as the app's start: no patient email over an unencrypted connection.
	if (process.env.NODE_ENV === "production" && process.env.SMTP_URL) {
		smtpTransportOptions(process.env);
	}
	const { createDb } = await import("@apercura/db");
	const { assertBookingConstraints } = await import("../server/booking/constraints");
	const jobs = await import("../server/booking/jobs");
	const db = createDb({ max: 3, connectTimeout: 10 });
	const jobsUrl = process.env.DATABASE_URL_JOBS;
	// Two connections: the advisory lock holds one while the purge runs on the other.
	const auditDb = jobsUrl ? createDb({ url: jobsUrl, max: 2, connectTimeout: 10 }) : db;
	try {
		await assertBookingConstraints(db.$client);
		const now = Date.now;
		const run: Record<SubJob, () => Promise<unknown>> = {
			tick: () => jobs.runTick(db, { nowMs: now, auditDb }),
			expire: () => jobs.withAdvisoryLock(db, "jobs:expire", () => jobs.expireLapsed(db, now())),
			waitlist: () => jobs.waitlistJob(db, now()),
			reminders: () =>
				jobs.withAdvisoryLock(db, "jobs:reminders", () => jobs.enqueueReminders(db, now())),
			outbox: () => jobs.withAdvisoryLock(db, "jobs:outbox", () => jobs.drainOutbox(db, now())),
			sms: () => jobs.smsJob(db, now),
			notifications: () => jobs.notificationsJob(db, { now }),
			absences: () => jobs.absencesJob(db, now()),
			announcements: () => jobs.announcementsJob(db, now()),
			"new-patients": () => jobs.newPatientsJob(db, now()),
			"new-patient-alerts": () => jobs.newPatientAlertsJob(db, now()),
			"calendar-sync": () => jobs.calendarSyncJob(db, now()),
			"travel-times": () => jobs.travelTimesJob(db, now()),
			"next-free": () =>
				jobs.withAdvisoryLock(db, "jobs:next-free", () => jobs.refreshAllNextFree(db, now())),
			"video-calls": () => jobs.videoCallsJob(db, now()),
			purge: () => jobs.withAdvisoryLock(db, "jobs:purge", () => jobs.purge(db, now())),
			"claim-documents": () => jobs.purgeClaimDocumentsJob(db, now()),
			"claim-letters": () => jobs.claimLettersJob(db, now()),
			"landing-counts": () => jobs.landingCountsJob(db),
			closures: () => jobs.closuresJob(db, now()),
			requests: () => jobs.requestsJob(db, now()),
			"page-views": () => jobs.pageViewsJob(db, now()),
			locum: () => jobs.locumJob(db, now()),
			openings: () => jobs.openingsJob(db, now()),
			messaging: () => jobs.messagingJob(db, now()),
			"pro-api": () => jobs.proApiJob(db, now()),
			billing: () => jobs.billingJob(db, now()),
			voice: () => jobs.voiceJob(db, now()),
			"admin-alerts": () => jobs.adminAlertsJob(db, now()),
			"rate-limits": () => jobs.rateLimitsJob(db, now()),
			"audit-log": () => jobs.auditLogJob(auditDb),
			"open-data": () => jobs.openDataJob(db, now()),
			warm: async () => {
				const { runWarm } = await import("../server/warm/run");
				const { readBuildId, sqlWarmStore } = await import("../server/warm/store");
				const buildId = await readBuildId();
				return jobs.withAdvisoryLock(db, "jobs:warm", () =>
					runWarm({
						store: sqlWarmStore(db.$client),
						fetch: (input, init) => fetch(input, init),
						env: process.env,
						buildId,
						restart: process.argv.slice(3).includes("--restart"),
					}),
				);
			},
			"rotate-keys": async () => {
				const { rotateKeys } = await import("../server/keys/rotation");
				const { getStorage, storageConfigured } = await import("../server/storage");
				return jobs.withAdvisoryLock(db, "jobs:rotate-keys", () =>
					rotateKeys(db, storageConfigured() ? getStorage() : null),
				);
			},
		};
		const result = await run[command]();
		const skipped = (result as { auditLog?: { skipped?: string } } | null)?.auditLog?.skipped;
		if (skipped || (result as { skipped?: string } | null)?.skipped) {
			console.warn(
				"Audit log retention skipped: set DATABASE_URL_JOBS to the apercura_jobs role (docs/configuration.md).",
			);
		}
		console.log(JSON.stringify({ job: command, result: result ?? "locked" }));
	} finally {
		if (auditDb !== db) await auditDb.close();
		await db.close();
	}
}

// A failed job is reported to the error tracker when SENTRY_DSN is set (docs/monitoring.md).
main()
	.catch(async (error) => {
		console.error("Job failed:", error);
		process.exitCode = 1;
		const { captureError } = await import("@apercura/monitoring/node");
		captureError(error, { job: process.argv[2] ?? "tick" });
	})
	.finally(async () => {
		const { flushMonitoring } = await import("@apercura/monitoring/node");
		await flushMonitoring();
	});
