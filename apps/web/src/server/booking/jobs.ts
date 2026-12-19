import { COMPLETION_DELAY_MS } from "@apercura/core/booking";
import { instantToLocalDate, localToInstant } from "@apercura/core/time";
import type { Database } from "@apercura/db";
import { homeVisits, messageThreads } from "@apercura/db/schema";
import { inArray, sql } from "drizzle-orm";
import { cacheTags } from "~/server/cache-tags";
import { writeAudit } from "~/server/phi";
import { purgeExpiredRateLimits } from "~/server/rate-limit";
import { sendAdminAlerts } from "../admin-alerts";
import { refreshAnnouncements } from "../announcements/job";
import { runBillingJob } from "../billing/job";
import { runClaimLetters } from "../claims/letters/job";
import { purgeClaimDocuments } from "../claims/service";
import { runQueuedLandingRefresh } from "../gdpr/minimise";
import { runLocumJob } from "../locum/lifecycle";
import { runMessagingJob } from "../messaging/lifecycle";
import { runNewPatientAlerts } from "../new-patient-alerts/job";
import { type NotificationsJobOptions, runNotifications } from "../notifications/job";
import { runOpenData } from "../open-data/job";
import { runOpeningsJob } from "../openings/lifecycle";
import { purgeApiRequests } from "../pro-api/requests";
import { purgeAuditLogs, purgeClosedRequests, purgePageViews } from "../retention";
import { refreshAbsences, refreshDatedHours } from "../schedule/job";
import { refreshNewPatients } from "../schedule/new-patients-job";
import { runSms } from "../sms/job";
import type { SmsProvider } from "../sms/provider";
import { getStorage, type StorageDriver, storageConfigured } from "../storage";
import { closeLapsedCalls } from "../teleconsultation/job";
import { runVoiceJob } from "../voice/lifecycle";
import { purgeAccountRequests } from "./calendar-sync/accounts/connect";
import { processRevocations } from "./calendar-sync/accounts/revocations";
import { calendarSyncEnabled, SYNC_LIMITS } from "./calendar-sync/config";
import { purgePastBusy, syncDueCalendars } from "./calendar-sync/reader";
import { processCalendarWrites } from "./calendar-sync/writer";
import { finalizeClosures } from "./closure";
import { ROUTING_LIMITS, refreshTravelTimes } from "./home-rounds/routing";
import { practitionerTransaction } from "./locks";
import { refreshNextFree } from "./next-free";
import { enqueueOutbox } from "./outbox";
import { type MailTransport, processOutbox } from "./outbox-worker";
import { sendRevalidation } from "./revalidate-remote";
import { at } from "./sql-time";
import { type ExpiredEntry, recordEvents, recordExpiries } from "./transitions";
import { runWaitlist } from "./waitlist/job";

/*
 * Scheduled work, chained by `bun run jobs:tick`. Each sub-job runs under its
 * own Postgres advisory lock, so overlapping ticks never do the same work twice.
 * Correctness never depends on these jobs: expirations are also applied on
 * write and filtered on read.
 */

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
const BATCH = 500;

/** Local time of the day before the appointment from which its reminder goes out. */
export const REMINDER_LOCAL_MINUTES = 9 * 60;
/** No reminder for an appointment booked less than this long before it starts. */
export const REMINDER_MIN_LEAD_MS = 12 * HOUR_MS;
/** Unverified patient details are erased after this long. */
export const UNVERIFIED_RETENTION_MS = DAY_MS;
/** Processed outbox rows are kept this long (delivery questions), then deleted. */
export const OUTBOX_RETENTION_MS = 30 * DAY_MS;

/**
 * Runs `task` while holding the session advisory lock `name` on a reserved connection; returns
 * null without running it when another process holds the lock.
 */
export async function withAdvisoryLock<T>(
	db: Database,
	name: string,
	task: () => Promise<T>,
): Promise<T | null> {
	const reserved = await db.$client.reserve();
	try {
		const [row] = await reserved<{ locked: boolean }[]>`
			select pg_try_advisory_lock(hashtextextended(${`apercura:${name}`}, 0)) as locked
		`;
		if (!row?.locked) {
			return null;
		}
		try {
			return await task();
		} finally {
			await reserved`select pg_advisory_unlock(hashtextextended(${`apercura:${name}`}, 0))`;
		}
	} finally {
		reserved.release();
	}
}

/** Holds and requests past their deadline become `expired`; old confirmed ones `completed`. */
export async function expireLapsed(db: Database, nowMs: number) {
	const now = new Date(nowMs);
	const touched = new Set<number>();
	let expiredCount = 0;
	// One practitioner at a time, under the same advisory lock as every booking write.
	const due = await db.execute<{ practitioner_id: number }>(sql`
		select distinct practitioner_id from care.appointments
		where status in ('held', 'pending') and expires_at <= ${at(now)}
	`);
	for (const { practitioner_id: practitionerId } of due) {
		expiredCount += await practitionerTransaction(db, practitionerId, async (tx) => {
			const rows = await tx.execute<{
				id: string;
				organization_id: string;
				from_status: "held" | "pending";
				revision: number;
			}>(sql`
				with lapsed as (
					select id, status from care.appointments
					where practitioner_id = ${practitionerId}
						and status in ('held', 'pending') and expires_at <= ${at(now)}
					for update
				)
				update care.appointments a
				set status = 'expired',
					expiry_reason = case when lapsed.status = 'held' then 'hold_timeout' else 'validation_deadline' end,
					revision = a.revision + 1,
					updated_at = ${at(now)}
				from lapsed
				where a.id = lapsed.id
				returning a.id, a.organization_id, lapsed.status as from_status, a.revision
			`);
			const expired: ExpiredEntry[] = [...rows].map((row) => ({
				id: row.id,
				organizationId: row.organization_id,
				fromStatus: row.from_status,
				revision: row.revision,
			}));
			await recordExpiries(tx, expired, "system:sweep");
			return expired.length;
		});
		touched.add(practitionerId);
	}

	const completed = await db.transaction(async (tx) => {
		const rows = await tx.execute<{ id: string; organization_id: string; revision: number }>(sql`
			with done as (
				select id from care.appointments
				where status = 'confirmed' and kind = 'appointment'
					and ends_at <= ${at(nowMs - COMPLETION_DELAY_MS)}
				limit ${BATCH * 4}
				for update skip locked
			)
			update care.appointments a
			set status = 'completed', revision = a.revision + 1, updated_at = ${at(now)}
			from done where a.id = done.id
			returning a.id, a.organization_id, a.revision
		`);
		await recordEvents(
			tx,
			[...rows].map((row) => ({
				appointmentId: row.id,
				organizationId: row.organization_id,
				actor: "system:sweep",
				event: "complete",
				fromStatus: "confirmed",
				toStatus: "completed",
				revision: row.revision,
			})),
		);
		return rows.length;
	});
	return { expired: expiredCount, completed, practitionerIds: [...touched] };
}

/**
 * Reminders the day before, computed in each site's time zone: from 09:00 local time on the day
 * before the appointment. Skipped for appointments booked less than 12 hours before they start
 * and for addresses typed by the practice that were never confirmed. Dedupe key
 * `reminder:{id}:{revision}`: a moved appointment gets its own reminder.
 */
export async function enqueueReminders(db: Database, nowMs: number) {
	const now = new Date(nowMs);
	return db.transaction(async (tx) => {
		const rows = await tx.execute<{
			id: string;
			organization_id: string;
			revision: number;
			starts_at: Date;
			time_zone: string;
		}>(sql`
			select a.id, a.organization_id, a.revision, a.starts_at, c.time_zone
			from care.appointments a
			join care.calendars c on c.id = a.calendar_id
			where a.status = 'confirmed' and a.kind = 'appointment'
				and a.reminder_sent_at is null and a.purged_at is null
				and a.email_verified_at is not null and a.patient_email_enc is not null
				and a.starts_at > ${at(now)} and a.starts_at <= ${at(nowMs + 2 * DAY_MS)}
				and a.booked_at <= a.starts_at - interval '12 hours'
			for update of a skip locked
		`);
		const due = [...rows].filter((row) => {
			const startMs = new Date(row.starts_at).getTime();
			const dayBefore = instantToLocalDate(startMs, row.time_zone).subtract({ days: 1 });
			return nowMs >= localToInstant(dayBefore, REMINDER_LOCAL_MINUTES, row.time_zone);
		});
		if (due.length === 0) {
			return 0;
		}
		await enqueueOutbox(
			tx,
			due.map((row) => ({
				organizationId: row.organization_id,
				kind: "reminder" as const,
				appointmentId: row.id,
				revision: row.revision,
				expectedStatuses: ["confirmed"],
				dedupeKey: `reminder:${row.id}:${row.revision}`,
			})),
		);
		await tx.execute(sql`
			update care.appointments set reminder_sent_at = ${at(now)}
			where id in (${sql.join(
				due.map((row) => sql`${row.id}::uuid`),
				sql`, `,
			)})
		`);
		return due.length;
	});
}

const PATIENT_FIELDS_NULL = sql`
	patient_first_name_enc = null, patient_last_name_enc = null, patient_email_enc = null,
	patient_phone_enc = null, practice_message_enc = null, patient_address_enc = null,
	patient_commune_enc = null, email_bidx = null, phone_bidx = null,
	manage_token_hash = null, manage_token_nonce = null, hold_token_hash = null,
	browser_key_hash = null`;

/**
 * Erases patient data: details never verified after 24 hours, everything at `purge_after`
 * (end of the appointment + the calendar's retention). The rows stay, without identity, for the
 * agenda's history. Expired codes and old outbox rows are deleted. Backups keep data until
 * their own expiry (see docs).
 */
export async function purge(db: Database, nowMs: number) {
	const now = new Date(nowMs);
	const purged = await db.transaction(async (tx) => {
		const rows = await tx.execute<{ id: string; organization_id: string; reason: string }>(sql`
			with targets as (
				select id,
					case when purge_after is not null and purge_after <= ${at(now)} then 'retention' else 'unverified' end as reason
				from care.appointments
				where purged_at is null and kind = 'appointment'
					and (
						(purge_after is not null and purge_after <= ${at(now)})
						or (source = 'online' and email_verified_at is null
							and created_at <= ${at(nowMs - UNVERIFIED_RETENTION_MS)}
							and status not in ('held', 'pending', 'confirmed'))
						-- By phone, the caller's yes is the proof: a time held and never booked has none.
						or (source = 'phone' and booked_at is null and purge_after is null
							and created_at <= ${at(nowMs - UNVERIFIED_RETENTION_MS)}
							and status not in ('held', 'pending', 'confirmed'))
					)
				limit ${BATCH * 4}
				for update skip locked
			)
			update care.appointments a
			set ${PATIENT_FIELDS_NULL}, purged_at = ${at(now)}, updated_at = ${at(now)}
			from targets where a.id = targets.id
			returning a.id, a.organization_id, targets.reason
		`);
		if (rows.length > 0) {
			await tx.delete(homeVisits).where(
				inArray(
					homeVisits.appointmentId,
					[...rows].map((row) => row.id),
				),
			);
		}
		const byOrganization = new Map<string, string[]>();
		for (const row of rows) {
			byOrganization.set(row.organization_id, [
				...(byOrganization.get(row.organization_id) ?? []),
				row.id,
			]);
		}
		if (rows.length > 0) {
			// That someone consulted by video, and when the call began, is about them too.
			await tx.execute(sql`
				delete from care.video_consultations v using care.appointments a
				where a.id = v.appointment_id and a.purged_at = ${at(now)}
			`);
		}
		for (const [organizationId, ids] of byOrganization) {
			await writeAudit(
				tx,
				{ organizationId, actor: "system:purge", purpose: "retention" },
				{ action: "purge", subjectTable: "appointments", subjectIds: ids },
			);
		}
		if (rows.length > 0) {
			// What was written about these appointments is patient data too (messages go with threads).
			await tx.delete(messageThreads).where(
				inArray(
					messageThreads.appointmentId,
					rows.map((row) => row.id),
				),
			);
		}
		return rows.length;
	});
	const codes = await db.execute(sql`
		delete from care.otp_challenges
		where expires_at <= ${at(nowMs - UNVERIFIED_RETENTION_MS)}
	`);
	const mails = await db.execute(sql`
		delete from care.outbox
		where status in ('sent', 'skipped', 'dead') and created_at <= ${at(nowMs - OUTBOX_RETENTION_MS)}
	`);
	return { appointments: purged, codes: codes.count ?? 0, outbox: mails.count ?? 0 };
}

/**
 * Recomputes `next_free_at` of every practitioner with an open calendar (or the given ones), then
 * asks the web app to refresh the pages whose next free slot changed (see `sendRevalidation`).
 */
export async function refreshAllNextFree(db: Database, nowMs: number, ids?: readonly number[]) {
	const rows = ids
		? ids.map((id) => ({ practitioner_id: id }))
		: [
				...(await db.execute<{ practitioner_id: number }>(sql`
					select distinct practitioner_id from care.calendars where status = 'open'
					union
					select id from directory.practitioners
					where next_free_at is not null
						and id not in (select practitioner_id from care.calendars where status = 'open')
				`)),
			];
	const changed: number[] = [];
	for (const row of rows) {
		if (await refreshNextFree(db, row.practitioner_id, nowMs)) {
			changed.push(row.practitioner_id);
		}
	}
	const revalidated = await sendRevalidation(changed.map((id) => cacheTags.practitioner(id)));
	return { practitioners: rows.length, changed: changed.length, revalidated };
}

/** Sends every due outbox row, batch after batch. */
export async function drainOutbox(db: Database, nowMs: number, transport?: MailTransport) {
	const total = { sent: 0, skipped: 0, retried: 0, dead: 0 };
	for (let round = 0; round < 40; round += 1) {
		const result = await processOutbox(db, {
			nowMs,
			batchSize: 25,
			...(transport ? { transport } : {}),
		});
		total.sent += result.sent;
		total.skipped += result.skipped;
		total.retried += result.retried;
		total.dead += result.dead;
		if (result.sent + result.skipped + result.retried + result.dead < 25) {
			break;
		}
	}
	return total;
}

export interface TickOptions {
	nowMs?: () => number;
	transport?: MailTransport;
	/** Replaces the browsers' push services (tests); null sends no push. */
	sendPush?: NotificationsJobOptions["sendPush"];
	/** Object storage for the claim-document purge; defaults to S3 when configured, else skipped. */
	storage?: StorageDriver | null;
	/**
	 * Connection of the audit log retention (`apercura_jobs`, DATABASE_URL_JOBS); defaults to
	 * `db`, which may only run it when its role is allowed to (a superuser in development).
	 */
	auditDb?: Database;
}

/**
 * Deletes claim documents 30 days after their decision (plan §11), under its
 * own advisory lock. Skipped (null) when no object storage is configured.
 */
export async function purgeClaimDocumentsJob(
	db: Database,
	nowMs: number,
	storage: StorageDriver | null = storageConfigured() ? getStorage() : null,
) {
	if (!storage) return null;
	return withAdvisoryLock(db, "jobs:claim-documents", () =>
		purgeClaimDocuments(db, storage, new Date(nowMs)),
	);
}

/** Emails and push messages of the practitioner space's notifications, then their retention. */
export function notificationsJob(db: Database, options: NotificationsJobOptions) {
	return withAdvisoryLock(db, "jobs:notifications", () => runNotifications(db, options));
}

/** Practices being closed whose emails are out (or past their deadline) lose their booking data. */
export function closuresJob(db: Database, nowMs: number) {
	return withAdvisoryLock(db, "jobs:closures", () => finalizeClosures(db, nowMs));
}

/**
 * The practitioners' own calendars (FEATURE_CALENDAR_SYNC): the ones due are read, and the
 * appointments waiting for one are written to it. Bounded in time: what is left waits for the next
 * run. The accesses of removed links are given back first, with the feature on or off.
 */
export function calendarSyncJob(db: Database, nowMs: number) {
	return withAdvisoryLock(db, "jobs:calendar-sync", async () => {
		const purged = await purgePastBusy(db, nowMs);
		await purgeAccountRequests(db, nowMs);
		const revocations = await processRevocations(db, {
			nowMs,
			untilMs: Date.now() + SYNC_LIMITS.requestTimeoutMs,
		});
		if (!calendarSyncEnabled()) return { purged, revocations, reads: null, writes: null };
		const options = { nowMs, untilMs: Date.now() + SYNC_LIMITS.tickBudgetMs };
		const [reads, writes] = await Promise.all([
			syncDueCalendars(db, options),
			processCalendarWrites(db, options),
		]);
		return { purged, revocations, reads, writes };
	});
}

/** The video consultations nobody closed: their rooms, and what only served the call. */
export function videoCallsJob(db: Database, nowMs: number) {
	return withAdvisoryLock(db, "jobs:video-calls", () => closeLapsedCalls(db, nowMs));
}

/**
 * Travel times by road between the communes of the practices that count travel from the distance
 * (FEATURE_HOME_ROUNDS, ROUTING_URL): those missing or old are asked to the routing server.
 */
export function travelTimesJob(db: Database, nowMs: number) {
	return withAdvisoryLock(db, "jobs:travel-times", () =>
		refreshTravelTimes(db, { nowMs, untilMs: Date.now() + ROUTING_LIMITS.tickBudgetMs }),
	);
}

/**
 * The listing-count rebuilds the app left because an import held its lock (a removal confirmed
 * during an import, `refreshLandingCounts`): run once the lock is free, then their listings and
 * the sitemaps are expired in the app (`sendRevalidation`).
 */
export function landingCountsJob(
	db: Database,
	revalidate: (tags: readonly string[]) => Promise<number> = sendRevalidation,
) {
	return withAdvisoryLock(db, "jobs:landing-counts", () => runQueuedLandingRefresh(db, revalidate));
}

/**
 * The pages of practitioners whose absence is announced, starts or ends today, and those that
 * print hours by date at a place where a new day began, are expired in the app
 * (`sendRevalidation`); absences and dated exceptions long over are deleted.
 */
export function absencesJob(
	db: Database,
	nowMs: number,
	revalidate: (tags: readonly string[]) => Promise<number> = sendRevalidation,
) {
	return withAdvisoryLock(db, "jobs:absences", async () => ({
		...(await refreshAbsences(db, nowMs, revalidate)),
		hours: await refreshDatedHours(db, nowMs, revalidate),
	}));
}

/**
 * The pages of practitioners whose announcement starts today, or ended yesterday, are expired in
 * the app (`sendRevalidation`); announcements long over are deleted.
 */
export function announcementsJob(
	db: Database,
	nowMs: number,
	revalidate: (tags: readonly string[]) => Promise<number> = sendRevalidation,
) {
	return withAdvisoryLock(db, "jobs:announcements", () =>
		refreshAnnouncements(db, nowMs, revalidate),
	);
}

/**
 * Owners are told two weeks ahead that their statement about new patients needs a confirmation;
 * the pages that print one not confirmed for 90 days are expired in the app (`sendRevalidation`).
 */
export function newPatientsJob(
	db: Database,
	nowMs: number,
	revalidate: (tags: readonly string[]) => Promise<number> = sendRevalidation,
) {
	return withAdvisoryLock(db, "jobs:new-patients", () =>
		refreshNewPatients(db, nowMs, { revalidate }),
	);
}

/** Error reports, removal and contact requests past their retention are deleted. */
export function requestsJob(db: Database, nowMs: number) {
	return withAdvisoryLock(db, "jobs:requests", () => purgeClosedRequests(db, nowMs));
}

/**
 * Letters that prove a claim: codes past their 30 days end and old rows are deleted, whatever
 * FEATURE_CLAIM_BY_POST says; with the feature on, claimants are reminded before that.
 */
export function claimLettersJob(db: Database, nowMs: number) {
	return withAdvisoryLock(db, "jobs:claim-letters", () => runClaimLetters(db, nowMs));
}

/** Daily page-view counters older than their retention (13 months) are deleted. */
export function pageViewsJob(db: Database, nowMs: number) {
	return withAdvisoryLock(db, "jobs:page-views", () => purgePageViews(db, nowMs));
}

/**
 * Replacements: open missions past their first day expire, engagements past their last one are
 * completed, and both are deleted past their retention, whatever FEATURE_LOCUM says. With the
 * feature on, the missions and the locums are matched, and the people concerned told.
 */
export function locumJob(db: Database, nowMs: number) {
	return withAdvisoryLock(db, "jobs:locum", () => runLocumJob(db, nowMs));
}

/**
 * Openings of practices: those past their retention are deleted, whatever FEATURE_OPENINGS says;
 * with the feature on, a practice is told a week before one stops being shown.
 */
export function openingsJob(db: Database, nowMs: number) {
	return withAdvisoryLock(db, "jobs:openings", () => runOpeningsJob(db, nowMs));
}

/**
 * Messages between professionals: the conversations past their retention are deleted, whatever
 * FEATURE_MESSAGING says.
 */
export function messagingJob(db: Database, nowMs: number) {
	return withAdvisoryLock(db, "jobs:messaging", () => runMessagingJob(db, nowMs));
}

/**
 * The API for professionals' software: the requests for access sent 12 months ago are deleted,
 * whatever its flags say.
 */
export function proApiJob(db: Database, nowMs: number) {
	return withAdvisoryLock(db, "jobs:pro-api", () => purgeApiRequests(db, nowMs));
}

/**
 * Paid services: what Stripe said and what it must know (usage), whatever could not be done when it
 * happened. The subscriptions of closed practices are ended whatever FEATURE_BILLING says.
 */
export function billingJob(db: Database, nowMs: number) {
	return withAdvisoryLock(db, "jobs:billing", () => runBillingJob(db, nowMs));
}

/**
 * The phone assistant: calls nobody ended are ended, then transcripts, messages and calls past
 * their time are erased, whatever FEATURE_VOICE_ASSISTANT says.
 */
export function voiceJob(db: Database, nowMs: number) {
	return withAdvisoryLock(db, "jobs:voice", () => runVoiceJob(db, nowMs));
}

/**
 * The waiting list: what time ends is deleted whatever FEATURE_WAITLIST says, then the people
 * waiting are told of the starts that came free.
 */
export function waitlistJob(db: Database, nowMs: number) {
	return withAdvisoryLock(db, "jobs:waitlist", () => runWaitlist(db, nowMs));
}

/**
 * Reminders by text message (FEATURE_SMS): the ones due are queued and sent; what is over is
 * deleted with the feature off too.
 */
export function smsJob(db: Database, now: () => number, provider?: SmsProvider) {
	return withAdvisoryLock(db, "jobs:sms", () =>
		runSms(db, { now, ...(provider ? { provider } : {}) }),
	);
}

/**
 * The alerts about new patients: what time ends is erased whatever FEATURE_NEW_PATIENT_ALERTS
 * says, then the people who asked are told of the statements that turned to "yes" near them.
 */
export function newPatientAlertsJob(db: Database, nowMs: number, transport?: MailTransport) {
	return withAdvisoryLock(db, "jobs:new-patient-alerts", () =>
		runNewPatientAlerts(db, nowMs, transport ? { transport } : {}),
	);
}

/**
 * The administrators' alerts of new claims and contact requests, batched (one email per queue
 * and ADMIN_ALERT_INTERVAL_MINUTES at most): sends what arrived during the last interval.
 */
export function adminAlertsJob(db: Database, nowMs: number) {
	return withAdvisoryLock(db, "jobs:admin-alerts", () => sendAdminAlerts(db, nowMs));
}

/**
 * Rate-limit counters (`directory.rate_limits`, `directory.auth_rate_limit`) whose window has
 * elapsed are deleted. Runs with the app role (DATABASE_URL), the narrowest role with DELETE on
 * them (`apercura_jobs` holds no table privilege).
 */
export function rateLimitsJob(db: Database, nowMs: number) {
	return withAdvisoryLock(db, "jobs:rate-limits", () => purgeExpiredRateLimits(db, nowMs));
}

/**
 * The month's edition of the open data files (FEATURE_OPEN_DATA), once the directory has been
 * imported, and the deletion of the old ones. Nothing without the feature or an object storage.
 */
export function openDataJob(
	db: Database,
	nowMs: number,
	storage: StorageDriver | null = storageConfigured() ? getStorage() : null,
) {
	return withAdvisoryLock(db, "jobs:open-data", () => runOpenData(db, storage, nowMs));
}

/** Both access logs lose their rows past the retention, through `care.purge_audit_events()`. */
export function auditLogJob(db: Database) {
	return withAdvisoryLock(db, "jobs:audit-log", () => purgeAuditLogs(db));
}

/**
 * One `jobs:tick`: expirations, waiting list, reminders, outbox, text messages, notifications,
 * closed practices, absences, announcements, statements about new patients and their alerts,
 * external calendars, travel times, next free slots, video calls left open, purges, queued listing
 * counts, retention, replacements, openings, messages, the phone assistant's data, paid services,
 * expired rate-limit counters and open data.
 */
export async function runTick(db: Database, options: TickOptions = {}) {
	const now = options.nowMs ?? Date.now;
	const expirations = await withAdvisoryLock(db, "jobs:expire", () => expireLapsed(db, now()));
	// After the expirations, which free slots, and before the outbox, which sends its emails.
	const waitlist = await waitlistJob(db, now());
	const reminders = await withAdvisoryLock(db, "jobs:reminders", () => enqueueReminders(db, now()));
	const outbox = await withAdvisoryLock(db, "jobs:outbox", () =>
		drainOutbox(db, now(), options.transport),
	);
	const sms = await smsJob(db, now);
	// Before the notifications: what the matching has to tell leaves in the same tick.
	const locum = await locumJob(db, now());
	const openings = await openingsJob(db, now());
	const messaging = await messagingJob(db, now());
	const proApi = await proApiJob(db, now());
	const voice = await voiceJob(db, now());
	const notifications = await notificationsJob(db, {
		now,
		...(options.transport ? { transport: options.transport } : {}),
		...(options.sendPush === undefined ? {} : { sendPush: options.sendPush }),
	});
	// After the outbox, so a closed practice's cancellation emails usually leave first.
	const closures = await closuresJob(db, now());
	const billing = await billingJob(db, now());
	const absences = await absencesJob(db, now());
	const announcements = await announcementsJob(db, now());
	const newPatients = await newPatientsJob(db, now());
	const newPatientAlerts = await newPatientAlertsJob(db, now(), options.transport);
	// Before the next free slots, which its busy times change.
	const calendarSync = await calendarSyncJob(db, now());
	const travelTimes = await travelTimesJob(db, now());
	const nextFree = await withAdvisoryLock(db, "jobs:next-free", () =>
		refreshAllNextFree(db, now()),
	);
	const videoCalls = await videoCallsJob(db, now());
	const purged = await withAdvisoryLock(db, "jobs:purge", () => purge(db, now()));
	const claimDocuments = await purgeClaimDocumentsJob(db, now(), options.storage);
	const claimLetters = await claimLettersJob(db, now());
	const landingCounts = await landingCountsJob(db);
	const requests = await requestsJob(db, now());
	const pageViews = await pageViewsJob(db, now());
	const adminAlerts = await adminAlertsJob(db, now());
	const rateLimits = await rateLimitsJob(db, now());
	const auditLog = await auditLogJob(options.auditDb ?? db);
	// Last: it is the longest once a month, and its failure holds nothing else back.
	const openData = await openDataJob(db, now(), options.storage);
	return {
		expirations: expirations && {
			expired: expirations.expired,
			completed: expirations.completed,
		},
		waitlist,
		reminders,
		outbox,
		sms,
		notifications,
		closures: closures && {
			organizations: closures.organizations,
			appointments: closures.appointments,
		},
		absences,
		announcements,
		newPatients,
		newPatientAlerts,
		calendarSync,
		travelTimes,
		nextFree,
		videoCalls,
		purged,
		claimDocuments,
		claimLetters,
		landingCounts,
		requests,
		pageViews,
		locum,
		openings,
		messaging,
		proApi,
		billing,
		voice,
		adminAlerts,
		rateLimits,
		auditLog,
		openData,
	};
}
