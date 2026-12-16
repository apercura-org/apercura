/**
 * Reminders by text message against a real, migrated database (DATABASE_URL_TEST): who agreed, when
 * a message leaves, what keeps it from leaving, and that none leaves twice. The provider is a
 * stand-in: nothing is sent. Synthetic data only. Skipped when the variable is unset; CI runs it in
 * the `migrations` job.
 */
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { smsLength } from "@apercura/core/sms";
import { instantToLocalDate, localToInstant } from "@apercura/core/time";
import { createDb, type Database } from "@apercura/db";
import {
	activities,
	appointmentTypes,
	auditEvents,
	availabilityExceptions,
	billingCustomers,
	billingSubscriptions,
	billingUsage,
	calendars,
	member,
	notifications,
	organization,
	places,
	practitioners,
	session,
	sites,
	smsConsents,
	smsOutbox,
	smsSettings,
	user,
	videoAppointmentTypes,
} from "@apercura/db/schema";
import { solveChallenge } from "altcha-lib";
import { deriveKey as sha } from "altcha-lib/algorithms/sha";
import { and, eq, sql } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { GET, POST } from "~/app/api/sms/report/route";
import { exportAccount } from "~/server/account/service";
import { FAKE_KEY, FAKE_PLANS, fakeStripe } from "~/test/fake-stripe";
import { isolatedDatabase } from "~/test/isolated-database";
import {
	type Context,
	createCallerFactory,
	createTRPCRouter,
	type SessionContext,
} from "~/trpc/init";
import { agendaRouter } from "~/trpc/routers/agenda";
import { bookingRouter } from "~/trpc/routers/booking";
import { smsRouter } from "~/trpc/routers/sms";
import { reportUsage } from "../billing/report";
import { billingRuntime } from "../billing/runtime";
import { releaseUsage } from "../billing/usage";
import { BROWSER_COOKIE } from "../booking/config";
import { purge, smsJob } from "../booking/jobs";
import type { RenderedMail } from "../booking/mail-content";
import { configureMailTransport } from "../booking/outbox-worker";
import { createProofChallenge, encodeProof } from "../booking/proof";
import { smsBilling } from "./billing";
import { runSms } from "./job";
import { enqueueSmsReminders, sendDueSms } from "./outbox";
import { SmsError, type SmsMessage, type SmsProvider } from "./provider";

const url = process.env.DATABASE_URL_TEST;

const SECRET = randomBytes(32).toString("hex");
process.env.FEATURE_BOOKING = "true";
process.env.ENCRYPTION_KEYS = `1:${randomBytes(32).toString("base64")}`;
process.env.ENCRYPTION_ACTIVE_KEY = "1";
process.env.BLIND_INDEX_KEY = randomBytes(32).toString("base64");
process.env.ALTCHA_HMAC_KEY = randomBytes(32).toString("base64");
process.env.APP_URL = "https://apercura.example";
process.env.MAIL_FROM = "Apercura <no-reply@apercura.example>";
process.env.SMS_PROVIDER = "gateway";
process.env.SMS_GATEWAY_URL = "https://sms.example.org/messages";
process.env.SMS_GATEWAY_SECRET = SECRET;

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const PARIS = "Europe/Paris";
const PRACTICE = "Cabinet Exemple";
/** A reason no text message may name. */
const REASON = "Suivi synthétique confidentiel";
const MOBILE = "06 12 34 56 78";
const MOBILE_E164 = "+33612345678";

const shared = vi.hoisted(() => ({ db: null as unknown }));
// The report route opens the app's own pool: here, the database of this file.
vi.mock("~/server/db", () => ({ getDb: () => shared.db }));
vi.mock("next/server", () => ({ connection: async () => {} }));

const router = createTRPCRouter({ booking: bookingRouter, agenda: agendaRouter, sms: smsRouter });
const createCaller = createCallerFactory(router);

describe.skipIf(!url)("reminders by text message (database)", { timeout: 30_000 }, () => {
	let db: Database;
	const isolated = isolatedDatabase("sms");
	const org = "sms-org";
	const owner = "sms-owner";
	const assistant = "sms-assistant";
	const mails: RenderedMail[] = [];
	const deferred: Promise<unknown>[] = [];
	const clock = { now: 0 };
	let base = 0;
	let counter = 0;

	/** What the provider was handed, and what it answers. */
	const taken: SmsMessage[] = [];
	let answer: (message: SmsMessage) => Promise<string | null> = async () => null;
	const provider: SmsProvider = {
		name: "gateway",
		async send(message) {
			taken.push(message);
			return { providerMessageId: await answer(message) };
		},
		readReport: () => ({ kind: "invalid" }),
	};

	async function settle() {
		while (deferred.length > 0) {
			await Promise.allSettled(deferred.splice(0));
		}
	}

	function ctxFor(userId?: string): Context {
		const headers = new Headers();
		headers.set("cookie", `${BROWSER_COOKIE}=${randomBytes(24).toString("base64url")}`);
		const current: SessionContext | null = userId
			? {
					session: {
						id: `session-${userId}`,
						userId,
						expiresAt: new Date(Date.now() + HOUR),
						mfaVerifiedAt: new Date(),
					},
					user: { id: userId, email: `${userId}@example.test`, name: userId, emailVerified: true },
				}
			: null;
		return {
			headers,
			db: () => db,
			getSession: async () => current,
			rateLimit: async () => true,
			resHeaders: new Headers(),
			defer: (task) => {
				deferred.push(task());
			},
			now: () => clock.now,
		};
	}

	const visitor = () => createCaller(ctxFor());
	const practice = (userId = owner) => createCaller(ctxFor(userId));

	async function proof() {
		const challenge = await createProofChallenge(
			{ algorithm: "SHA-256", cost: 1, counterMin: 1, counterMax: 30, ttlSeconds: 600 },
			Date.now(),
		);
		const solution = await solveChallenge({ challenge, deriveKey: sha });
		if (!solution) throw new Error("Proof of work not solved");
		return encodeProof(challenge, solution);
	}

	/** The local day `offset` days after the test's Monday, at `time` in Paris. */
	const at = (offset: number, time: string) => {
		const [hours = 0, minutes = 0] = time.split(":").map(Number);
		const day = instantToLocalDate(base, PARIS).add({ days: offset });
		return localToInstant(day, hours * 60 + minutes, PARIS);
	};

	interface TestCalendar {
		id: string;
		typeId: string;
		practitionerId: number;
	}

	/** An agenda open from 7:00 to 23:00 on every day of the test's week and the next. */
	async function openCalendar(): Promise<TestCalendar> {
		counter += 1;
		const key = `sms-${counter}`;
		const [place] = await db
			.insert(places)
			.values({
				kind: "commune",
				code: key,
				name: "Ville Exemple",
				slug: key,
				departmentCode: "75",
			})
			.returning({ id: places.id });
		const [site] = await db
			.insert(sites)
			.values({
				source: "owner",
				sourceKey: key,
				kind: "office",
				name: PRACTICE,
				addressLine: "1 rue de l’Exemple",
				postcode: "75011",
				communeLabel: "Paris",
				placeId: place?.id,
			})
			.returning({ id: sites.id });
		const [practitioner] = await db
			.insert(practitioners)
			.values({
				nationalId: key,
				titleCode: "DR",
				firstName: "Camille",
				lastName: "Exemple",
				firstNameSource: "CAMILLE",
				lastNameSource: "EXEMPLE",
				professionCode: "10",
				listingSlug: "medecin-generaliste",
				slug: `camille-exemple-${key}`,
				claimStatus: "claimed",
				ownerOrgId: org,
			})
			.returning({ id: practitioners.id });
		if (!site || !practitioner) throw new Error("Fixture insert failed");
		await db.insert(activities).values({
			practitionerId: practitioner.id,
			siteId: site.id,
			source: "owner",
			sourceKey: key,
			practiceKind: "office",
		});
		const [calendar] = await db
			.insert(calendars)
			.values({
				organizationId: org,
				practitionerId: practitioner.id,
				siteId: site.id,
				timeZone: PARIS,
				status: "open",
				minNoticeMin: 60,
				cancellationCutoffMin: 60,
			})
			.returning({ id: calendars.id });
		if (!calendar) throw new Error("Fixture insert failed");
		const [type] = await db
			.insert(appointmentTypes)
			.values({ organizationId: org, calendarId: calendar.id, name: REASON, durationMin: 30 })
			.returning({ id: appointmentTypes.id });
		await db.insert(availabilityExceptions).values(
			Array.from({ length: 14 }, (_, offset) => {
				const day = instantToLocalDate(base, PARIS).add({ days: offset }).toString();
				return {
					organizationId: org,
					calendarId: calendar.id,
					kind: "open" as const,
					span: "time" as const,
					fromLocal: `${day}T07:00`,
					untilLocal: `${day}T23:00`,
				};
			}),
		);
		return { id: calendar.id, typeId: type?.id ?? "", practitionerId: practitioner.id };
	}

	/** Books like a patient does: the form, the emailed code, the link. */
	async function book(
		calendar: TestCalendar,
		startsAtMs: number,
		choice: { phone?: string; smsReminder?: boolean; locale?: "fr" | "en" } = {},
	) {
		counter += 1;
		const email = `patient-${counter}@example.test`;
		const caller = visitor();
		const held = await caller.booking.hold({
			calendarId: calendar.id,
			typeId: calendar.typeId,
			startsAt: new Date(startsAtMs),
			patient: {
				firstName: "Alexis",
				lastName: "Synthetique",
				email,
				phone: choice.phone ?? MOBILE,
				isNew: true,
			},
			smsReminder: choice.smsReminder ?? true,
			locale: choice.locale ?? "fr",
			idempotencyKey: randomUUID(),
			altcha: await proof(),
		});
		await settle();
		if (held.status !== "held") throw new Error(`Hold failed: ${held.status}`);
		const code = mails
			.filter((mail) => mail.to.includes(email))
			.map((mail) => mail.subject.match(/(\d{6})/)?.[1])
			.filter(Boolean)
			.at(-1);
		const verified = await caller.booking.verify({
			holdId: held.holdId,
			holdToken: held.holdToken,
			code: code ?? "",
		});
		await settle();
		if (verified.status !== "confirmed") throw new Error(`Verify failed: ${verified.status}`);
		return { id: held.holdId, token: verified.manageToken };
	}

	const consentOf = async (appointmentId: string) =>
		(await db.select().from(smsConsents).where(eq(smsConsents.appointmentId, appointmentId)))[0] ??
		null;
	const messagesOf = (appointmentId: string) =>
		db.select().from(smsOutbox).where(eq(smsOutbox.appointmentId, appointmentId));
	const messageOf = async (appointmentId: string) => (await messagesOf(appointmentId))[0] ?? null;

	/** One tick of the job, at the test's clock. */
	const tick = () => runSms(db, { now: () => clock.now, provider });
	const send = () => sendDueSms(db, { now: () => clock.now, provider, random: () => 0.5 });

	const offer = (values: Partial<typeof smsSettings.$inferInsert> = {}) => {
		const row = { enabled: true, delayHours: 24, monthlyCap: 500, ...values };
		return db
			.insert(smsSettings)
			.values({ organizationId: org, ...row })
			.onConflictDoUpdate({ target: smsSettings.organizationId, set: row });
	};

	async function errorOf(promise: Promise<unknown>) {
		try {
			await promise;
			return null;
		} catch (error) {
			const { code, message } = error as { code?: string; message?: string };
			return { code, message };
		}
	}

	beforeAll(async () => {
		db = createDb({ url: await isolated.create(), max: 10 });
		shared.db = db;
		configureMailTransport(async (mail) => {
			mails.push(mail);
		});
		// A Monday, 7:00 in Paris in winter or 8:00 in summer, at least a week ahead.
		const start = new Date(Date.now() + 7 * DAY);
		while (start.getUTCDay() !== 1) {
			start.setUTCDate(start.getUTCDate() + 1);
		}
		start.setUTCHours(6, 0, 0, 0);
		base = start.getTime();
		await db.insert(user).values(
			[owner, assistant].map((id) => ({
				id,
				name: id,
				email: `${id}@example.test`,
				emailVerified: true,
			})),
		);
		await db.insert(organization).values({ id: org, name: PRACTICE, slug: org });
		await db.insert(member).values([
			{ id: "sms-member-1", organizationId: org, userId: owner, role: "owner" },
			{ id: "sms-member-2", organizationId: org, userId: assistant, role: "assistant" },
		]);
		await db.insert(session).values(
			[owner, assistant].map((id) => ({
				id: `session-${id}`,
				token: randomUUID(),
				userId: id,
				expiresAt: new Date(Date.now() + HOUR),
				mfaVerifiedAt: new Date(),
			})),
		);
	});

	beforeEach(async () => {
		vi.stubEnv("FEATURE_SMS", "true");
		clock.now = base;
		mails.length = 0;
		taken.length = 0;
		answer = async () => `gateway-${randomUUID()}`;
		// The job reads every practice: each test starts with nothing to send.
		await db.execute(sql`delete from care.sms_outbox`);
		await db.execute(sql`delete from care.sms_consents`);
		await offer();
	});

	afterEach(async () => {
		await settle();
		vi.unstubAllEnvs();
		vi.restoreAllMocks();
	});

	afterAll(async () => {
		configureMailTransport(undefined);
		await db?.close();
		await isolated.drop();
	});

	describe("consent", () => {
		it("offers the box where the practice does, and keeps the answer with the appointment", async () => {
			const calendar = await openCalendar();
			const offered = async () =>
				(
					await visitor().booking.options({ practitionerId: calendar.practitionerId })
				).calendars.map((item) => item.smsReminderHours);
			await offer({ delayHours: 48 });
			expect(await offered()).toEqual([48]);

			const agreed = await book(calendar, at(3, "10:00"));
			expect(await consentOf(agreed.id)).toMatchObject({
				organizationId: org,
				consentedAt: new Date(base),
				withdrawnAt: null,
			});
			const silent = await book(calendar, at(3, "11:00"), { smsReminder: false });
			expect(await consentOf(silent.id)).toBeNull();

			await offer({ enabled: false });
			expect(await offered()).toEqual([null]);
			// A form opened before the practice changed its mind: the booking goes on without it.
			const late = await book(calendar, at(3, "12:00"));
			expect(await consentOf(late.id)).toBeNull();
		});

		it("keeps none for a landline or a number of another country", async () => {
			const calendar = await openCalendar();
			for (const [index, phone] of ["01 23 45 67 89", "+32 470 12 34 56"].entries()) {
				const { id } = await book(calendar, at(3, `1${index}:00`), { phone });
				expect(await consentOf(id)).toBeNull();
			}
			clock.now = at(2, "15:00");
			expect((await tick()).queued).toBe(0);
		});

		it("can be withdrawn from the appointment's page until the message has left", async () => {
			const calendar = await openCalendar();
			const { id, token } = await book(calendar, at(3, "10:00"));
			const shown = async () => (await visitor().booking.manage.get({ token })).smsReminder;
			expect(await shown()).toBe(true);
			// Queued, and withdrawn before it is sent.
			clock.now = at(2, "10:01");
			expect(await enqueueSmsReminders(db, clock.now)).toBe(1);
			expect(await visitor().booking.manage.declineSms({ token })).toEqual({ smsReminder: false });
			expect(await shown()).toBe(false);
			expect(await consentOf(id)).toMatchObject({ withdrawnAt: new Date(clock.now) });
			await tick();
			expect(taken).toEqual([]);
			expect(await messageOf(id)).toMatchObject({
				status: "skipped",
				lastError: "CONSENT_WITHDRAWN",
			});

			const other = await book(calendar, at(4, "10:00"));
			clock.now = at(3, "10:01");
			await tick();
			expect(taken).toHaveLength(1);
			expect((await visitor().booking.manage.get({ token: other.token })).smsReminder).toBe(false);
		});

		it("is not asked for an appointment that no reminder was agreed to", async () => {
			const calendar = await openCalendar();
			const { id, token } = await book(calendar, at(3, "10:00"), { smsReminder: false });
			expect((await visitor().booking.manage.get({ token })).smsReminder).toBe(false);
			await visitor().booking.manage.declineSms({ token });
			expect(await consentOf(id)).toBeNull();
			clock.now = at(2, "10:01");
			expect((await tick()).queued).toBe(0);
		});
	});

	describe("sending", () => {
		it("sends one message a day before, with the date, the time, the practice and the link", async () => {
			const calendar = await openCalendar();
			const { id, token } = await book(calendar, at(3, "14:30"));
			clock.now = at(2, "14:29");
			expect(await tick()).toMatchObject({ queued: 0 });
			clock.now = at(2, "14:31");
			expect(await tick()).toMatchObject({
				queued: 1,
				messages: { sent: 1, skipped: 0, waiting: 0, failed: 0 },
			});

			const [message] = taken;
			expect(message?.to).toBe(MOBILE_E164);
			expect(message?.text).toContain("14:30");
			expect(message?.text).toContain(PRACTICE);
			expect(message?.text.endsWith(`/rdv#t=${token}`)).toBe(true);
			for (const secret of [REASON, "Alexis", "Synthetique", "Camille", "@"]) {
				expect(message?.text).not.toContain(secret);
			}
			expect(smsLength(message?.text ?? "")).toMatchObject({ encoding: "gsm7", segments: 1 });

			const sent = await messageOf(id);
			expect(sent).toMatchObject({
				status: "sent",
				attempts: 1,
				segments: 1,
				provider: "gateway",
				leaseToken: null,
				sentAt: new Date(clock.now),
			});
			expect(message?.reference).toBe(sent?.id);
			// Neither the number nor the text stays in the table.
			const stored = JSON.stringify(await db.execute(sql`select * from care.sms_outbox`));
			for (const secret of ["612345678", "Rappel", token]) {
				expect(stored).not.toContain(secret);
			}
			// Reading the number is in the access log.
			const reads = await db
				.select()
				.from(auditEvents)
				.where(
					and(eq(auditEvents.organizationId, org), eq(auditEvents.purpose, "notify:sms_reminder")),
				);
			expect(reads.some((row) => row.subjectIds.includes(id))).toBe(true);
		});

		it("writes in the language of the appointment", async () => {
			const calendar = await openCalendar();
			await book(calendar, at(3, "14:30"), { locale: "en" });
			clock.now = at(2, "14:31");
			await tick();
			expect(taken[0]?.text).toContain("Appointment:");
		});

		it("says that an appointment is held by video", async () => {
			vi.stubEnv("FEATURE_TELECONSULTATION", "true");
			vi.stubEnv("LIVEKIT_URL", "wss://media.example.org");
			vi.stubEnv("LIVEKIT_API_KEY", "synthetic-key");
			vi.stubEnv("LIVEKIT_API_SECRET", "synthetic-secret-used-in-tests-only");
			const calendar = await openCalendar();
			await db
				.insert(videoAppointmentTypes)
				.values({ appointmentTypeId: calendar.typeId, organizationId: org });
			const { token } = await book(calendar, at(3, "14:30"));
			clock.now = at(2, "14:31");
			await tick();
			expect(taken[0]?.text).toContain("RDV en vidéo");
			expect(taken[0]?.text.endsWith(`/rdv#t=${token}`)).toBe(true);
		});

		it("follows the practice's delay of 48 hours", async () => {
			await offer({ delayHours: 48 });
			const calendar = await openCalendar();
			await book(calendar, at(4, "14:30"));
			clock.now = at(2, "14:29");
			await tick();
			expect(taken).toHaveLength(0);
			clock.now = at(2, "14:31");
			await tick();
			expect(taken).toHaveLength(1);
		});

		it("sends nothing more when the job runs again, or twice at once", async () => {
			const calendar = await openCalendar();
			const ids = [];
			for (const time of ["10:00", "10:30", "11:00", "11:30"]) {
				ids.push((await book(calendar, at(3, time))).id);
			}
			clock.now = at(2, "12:00");
			answer = async () => {
				await new Promise((resolve) => setTimeout(resolve, 20));
				return null;
			};
			const queued = await Promise.all([
				enqueueSmsReminders(db, clock.now),
				enqueueSmsReminders(db, clock.now),
			]);
			expect(queued.reduce((total, count) => total + count, 0)).toBe(4);
			const results = await Promise.all([send(), send(), send()]);
			expect(results.reduce((total, result) => total + result.sent, 0)).toBe(4);
			expect(new Set(taken.map((message) => message.reference)).size).toBe(4);
			expect(taken).toHaveLength(4);

			clock.now += 10 * MINUTE;
			expect(await tick()).toMatchObject({ queued: 0, messages: { sent: 0 } });
			expect(taken).toHaveLength(4);
			for (const id of ids) {
				expect(await messagesOf(id)).toHaveLength(1);
			}
			// The whole job has one runner at a time.
			await expect(smsJob(db, () => clock.now, provider)).resolves.toMatchObject({ queued: 0 });
		});

		it("never leaves at night: earlier, or at 8:00 when the job was late", async () => {
			const calendar = await openCalendar();
			// Due at 21:00 the day before, so at 19:30.
			const { id } = await book(calendar, at(3, "21:00"));
			clock.now = at(2, "19:29");
			expect((await tick()).queued).toBe(0);
			clock.now = at(2, "23:00");
			expect(await tick()).toMatchObject({ queued: 1, messages: { sent: 0, waiting: 1 } });
			expect(taken).toEqual([]);
			expect(await messageOf(id)).toMatchObject({
				status: "pending",
				attempts: 0,
				nextAttemptAt: new Date(at(3, "08:00")),
			});
			clock.now = at(3, "07:59");
			await tick();
			expect(taken).toEqual([]);
			clock.now = at(3, "08:00");
			await tick();
			expect(taken).toHaveLength(1);
		});

		it("sends the reminder of an early appointment the evening before the night", async () => {
			const calendar = await openCalendar();
			await book(calendar, at(3, "07:30"));
			clock.now = at(1, "19:31");
			expect(await tick()).toMatchObject({ messages: { sent: 1 } });
		});

		it("sends nothing for an appointment booked after its reminder's time", async () => {
			const calendar = await openCalendar();
			clock.now = at(2, "15:00");
			await book(calendar, at(3, "14:30"));
			for (const time of ["15:05", "19:00"]) {
				clock.now = at(2, time);
				expect((await tick()).queued).toBe(0);
			}
		});

		it("gives up a message that became useless while the jobs were stopped", async () => {
			const calendar = await openCalendar();
			const { id } = await book(calendar, at(3, "14:30"));
			clock.now = at(2, "14:31");
			await enqueueSmsReminders(db, clock.now);
			clock.now = at(3, "12:00");
			expect(await send()).toMatchObject({ sent: 0, skipped: 1 });
			expect(await messageOf(id)).toMatchObject({ status: "skipped", lastError: "TOO_LATE" });
		});
	});

	describe("what changes in between", () => {
		const cancel = (appointmentId: string) =>
			practice().agenda.cancel({ organizationId: org, appointmentId });

		it("sends nothing after a cancellation", async () => {
			const calendar = await openCalendar();
			const before = await book(calendar, at(3, "10:00"));
			const queued = await book(calendar, at(3, "11:00"));
			await cancel(before.id);
			clock.now = at(2, "11:01");
			expect(await enqueueSmsReminders(db, clock.now)).toBe(1);
			await visitor().booking.manage.cancel({ token: queued.token });
			expect(await send()).toMatchObject({ sent: 0, skipped: 1 });
			expect(await messageOf(queued.id)).toMatchObject({
				status: "skipped",
				lastError: "NOT_CONFIRMED",
				segments: null,
			});
			expect(taken).toEqual([]);
		});

		it("sees a cancellation written while the message is being prepared", async () => {
			const calendar = await openCalendar();
			const { id } = await book(calendar, at(3, "10:00"));
			clock.now = at(2, "10:01");
			await enqueueSmsReminders(db, clock.now);
			// The appointment was read as confirmed; it is cancelled before the message leaves.
			vi.spyOn(smsBilling, "allowed").mockImplementationOnce(async () => {
				await cancel(id);
				return true;
			});
			expect(await send()).toMatchObject({ sent: 0, skipped: 1 });
			expect(taken).toEqual([]);
			expect(await messageOf(id)).toMatchObject({ lastError: "NOT_CONFIRMED", attempts: 1 });
		});

		it("follows an appointment moved before its reminder, and sends no second one after", async () => {
			const calendar = await openCalendar();
			const { id, token } = await book(calendar, at(3, "10:00"));
			clock.now = at(2, "10:01");
			await enqueueSmsReminders(db, clock.now);
			await visitor().booking.manage.reschedule({ token, startsAt: new Date(at(8, "16:00")) });
			expect(await send()).toMatchObject({ sent: 0, waiting: 1 });
			expect(await messagesOf(id)).toEqual([]);
			clock.now = at(7, "16:01");
			expect(await tick()).toMatchObject({ queued: 1, messages: { sent: 1 } });
			expect(taken[0]?.text).toContain("16:00");

			await visitor().booking.manage.reschedule({ token, startsAt: new Date(at(10, "16:00")) });
			clock.now = at(9, "16:01");
			expect((await tick()).queued).toBe(0);
			expect(taken).toHaveLength(1);
		});

		it("stops when the practice turns the reminders off", async () => {
			const calendar = await openCalendar();
			const { id } = await book(calendar, at(3, "10:00"));
			clock.now = at(2, "10:01");
			await enqueueSmsReminders(db, clock.now);
			await offer({ enabled: false });
			await send();
			expect(taken).toEqual([]);
			expect(await messageOf(id)).toMatchObject({ status: "skipped", lastError: "TURNED_OFF" });
		});
	});

	describe("failures", () => {
		async function queuedMessage() {
			const calendar = await openCalendar();
			const { id } = await book(calendar, at(3, "14:30"));
			clock.now = at(2, "14:31");
			await enqueueSmsReminders(db, clock.now);
			return id;
		}

		it("tries again, later each time, a message the provider did not take", async () => {
			const id = await queuedMessage();
			answer = async () => {
				throw new SmsError("retry", "HTTP_503");
			};
			expect(await send()).toMatchObject({ waiting: 1 });
			expect(await messageOf(id)).toMatchObject({
				status: "pending",
				attempts: 1,
				lastError: "HTTP_503",
				nextAttemptAt: new Date(clock.now + MINUTE),
				// Nothing left: nothing is counted.
				segments: null,
			});
			clock.now += MINUTE - 1;
			expect(await send()).toEqual({ sent: 0, skipped: 0, waiting: 0, failed: 0 });
			clock.now += 1;
			await send();
			expect(await messageOf(id)).toMatchObject({
				attempts: 2,
				nextAttemptAt: new Date(clock.now + 5 * MINUTE),
			});
			answer = async () => "taken";
			clock.now += 5 * MINUTE;
			expect(await send()).toMatchObject({ sent: 1 });
			expect(await messageOf(id)).toMatchObject({ status: "sent", attempts: 3, segments: 1 });
		});

		it.each([
			["unknown", "NO_ANSWER", 1],
			["refused", "HTTP_400", null],
		] as const)("never sends again one whose failure is “%s”", async (failure, code, segments) => {
			const id = await queuedMessage();
			answer = async () => {
				throw new SmsError(failure, code);
			};
			expect(await send()).toMatchObject({ failed: 1 });
			expect(await messageOf(id)).toMatchObject({ status: "failed", lastError: code, segments });
			clock.now += HOUR;
			await tick();
			expect(taken).toHaveLength(1);
		});

		it("never sends again one whose worker stopped", async () => {
			const id = await queuedMessage();
			await db
				.update(smsOutbox)
				.set({
					status: "sending",
					attempts: 1,
					leaseToken: randomUUID(),
					leaseUntil: new Date(clock.now + MINUTE),
				})
				.where(eq(smsOutbox.appointmentId, id));
			expect(await send()).toEqual({ sent: 0, skipped: 0, waiting: 0, failed: 0 });
			clock.now += 2 * MINUTE;
			expect(await send()).toMatchObject({ failed: 1 });
			expect(await messageOf(id)).toMatchObject({ status: "failed", lastError: "INTERRUPTED" });
			await tick();
			expect(taken).toEqual([]);
		});
	});

	describe("what the practice pays for (FEATURE_BILLING)", () => {
		const stripe = fakeStripe();
		const RATE = {
			mode: "graduated",
			tiers: [{ upTo: null, unitAmount: "10", flatAmount: "0" }],
		};

		beforeEach(async () => {
			vi.stubEnv("FEATURE_BILLING", "true");
			vi.stubEnv("FEATURE_NOTIFICATIONS", "true");
			vi.stubEnv("STRIPE_SECRET_KEY", FAKE_KEY);
			vi.stubEnv("BILLING_PLANS", FAKE_PLANS);
			vi.stubEnv("STRIPE_METER_SMS", "apercura_sms");
			vi.stubGlobal("fetch", stripe.fetch);
			stripe.reset();
			stripe.meterEvents.clear();
			await db.delete(billingCustomers);
			await db.delete(notifications);
		});
		afterEach(async () => {
			vi.unstubAllGlobals();
			await db.update(organization).set({ name: PRACTICE }).where(eq(organization.id, org));
		});

		/** The practice pays ten cents a part, over the weeks of these tests. */
		async function subscribe(capCents: number | null = null) {
			const [customer] = await db
				.insert(billingCustomers)
				.values({ organizationId: org, stripeCustomerId: "cus_sms", spendingCapCents: capCents })
				.returning({ id: billingCustomers.id });
			await db.insert(billingSubscriptions).values({
				id: "sub_sms",
				customerId: customer?.id ?? "",
				planKey: "messages",
				status: "active",
				rates: { sms: RATE },
				currentPeriodStart: new Date(base - DAY),
				currentPeriodEnd: new Date(base + 29 * DAY),
				startedAt: new Date(base - DAY),
				syncedAt: new Date(base),
			});
		}

		const lines = () => db.select().from(billingUsage).orderBy(billingUsage.occurredAt);
		const notices = async () =>
			(await db.select().from(notifications)).filter(({ kind }) => kind === "billing_cap_reached");

		async function queued(times: readonly string[], practiceName = PRACTICE) {
			await db.update(organization).set({ name: practiceName }).where(eq(organization.id, org));
			const calendar = await openCalendar();
			const ids = [];
			for (const time of times) ids.push((await book(calendar, at(3, time))).id);
			clock.now = at(2, times.at(-1) ?? "") + MINUTE;
			await enqueueSmsReminders(db, clock.now);
			return ids;
		}

		it("sends nothing for a practice without a subscription", async () => {
			await subscribe();
			const [id = ""] = await queued(["10:00"]);
			await db.update(billingSubscriptions).set({ status: "canceled" });
			expect(await send()).toMatchObject({ sent: 0, skipped: 1 });
			expect(taken).toEqual([]);
			expect(await messageOf(id)).toMatchObject({
				status: "skipped",
				lastError: "BILLING_REFUSED",
				segments: null,
			});
			expect(await lines()).toEqual([]);
		});

		it("sends up to the spending cap, then nothing, and tells the owner", async () => {
			await subscribe(20);
			const [, , third = ""] = await queued(["10:00", "10:30", "11:00"]);
			expect(await send()).toMatchObject({ sent: 2, skipped: 1 });
			expect(taken).toHaveLength(2);
			expect(await lines()).toHaveLength(2);
			expect(await messageOf(third)).toMatchObject({ lastError: "BILLING_REFUSED" });
			expect(await notices()).toMatchObject([{ userId: owner }]);
		});

		it("keeps the notice of a refusal decided as the message was about to leave", async () => {
			// One part fits, this message takes two.
			await subscribe(10);
			const [id = ""] = await queued(["10:00"], "Cabinet Exemple du Grand Parc des Essais");
			expect(await send()).toMatchObject({ sent: 0, skipped: 1 });
			expect(taken).toEqual([]);
			expect(await messageOf(id)).toMatchObject({
				status: "skipped",
				lastError: "BILLING_REFUSED",
				segments: null,
			});
			expect(await lines()).toEqual([]);
			expect(await notices()).toHaveLength(1);
		});

		it("records a message once, and tells Stripe once it cannot be given back", async () => {
			await subscribe();
			const [id = ""] = await queued(["10:00"]);
			const runtime = billingRuntime();
			if (!runtime) throw new Error("The fake has a key");
			answer = async () => {
				// Counted before it leaves, and the report job leaves it alone meanwhile.
				expect(await lines()).toHaveLength(1);
				expect(await reportUsage(db, runtime, clock.now)).toMatchObject({ reported: 0 });
				return null;
			};
			expect(await send()).toMatchObject({ sent: 1 });
			await tick();
			const message = await messageOf(id);
			expect(message).toMatchObject({ status: "sent", segments: 1 });
			expect(await lines()).toMatchObject([
				{ kind: "sms", quantity: 1, idempotencyKey: `sms:${message?.id}`, reportedAt: null },
			]);
			expect(await reportUsage(db, runtime, clock.now + 10 * MINUTE)).toMatchObject({
				reported: 1,
			});
			expect([...stripe.meterEvents.values()]).toEqual([
				{ name: "apercura_sms", customer: "cus_sms", value: 1 },
			]);
		});

		it("gives back a message refused for good, not one that may have left", async () => {
			await subscribe();
			await queued(["10:00"]);
			answer = async () => {
				throw new SmsError("refused", "HTTP_400");
			};
			expect(await send()).toMatchObject({ failed: 1 });
			expect(await lines()).toEqual([]);

			clock.now = base;
			await queued(["11:00"]);
			answer = async () => {
				throw new SmsError("unknown", "NO_ANSWER");
			};
			expect(await send()).toMatchObject({ failed: 1 });
			expect(await lines()).toHaveLength(1);
		});

		it("counts a message tried again once, at the size it leaves with", async () => {
			await subscribe();
			const [id = ""] = await queued(["14:30"]);
			answer = async () => {
				expect(await lines()).toMatchObject([{ quantity: 1 }]);
				throw new SmsError("retry", "HTTP_503");
			};
			expect(await send()).toMatchObject({ waiting: 1 });
			expect(await lines()).toEqual([]);

			// Two parts, now that the practice's name is longer.
			const name = "Cabinet Exemple du Grand Parc des Essais";
			await db.update(organization).set({ name }).where(eq(organization.id, org));
			answer = async () => null;
			clock.now += MINUTE;
			expect(await send()).toMatchObject({ sent: 1 });
			expect(await messageOf(id)).toMatchObject({ attempts: 2, segments: 2 });
			expect(await lines()).toMatchObject([{ quantity: 2 }]);
		});

		it("never takes back a line Stripe was told of", async () => {
			await subscribe();
			await queued(["10:00"]);
			await send();
			const [line] = await lines();
			const release = () =>
				db.transaction((tx) =>
					releaseUsage(tx, { organizationId: org, idempotencyKey: line?.idempotencyKey ?? "" }),
				);
			await db.update(billingUsage).set({ attempts: 1 });
			await release();
			expect(await lines()).toHaveLength(1);
			await db.update(billingUsage).set({ attempts: 0 });
			await release();
			expect(await lines()).toEqual([]);
		});

		it("records nothing, and holds nothing back, once it is off", async () => {
			vi.stubEnv("FEATURE_BILLING", "false");
			await queued(["10:00"]);
			expect(await send()).toMatchObject({ sent: 1 });
			expect(await lines()).toEqual([]);
		});
	});

	describe("cap and settings", () => {
		const settings = (userId = owner) =>
			practice(userId).sms.settings({ organizationId: org, locale: "fr" });

		it("stops at the practice's cap, and says so with the month's count", async () => {
			await offer({ monthlyCap: 2 });
			const calendar = await openCalendar();
			for (const time of ["10:00", "10:30", "11:00"]) {
				await book(calendar, at(3, time));
			}
			clock.now = at(2, "11:01");
			expect(await tick()).toMatchObject({ messages: { sent: 2, skipped: 1 } });
			expect(taken).toHaveLength(2);
			expect(await settings()).toMatchObject({
				enabled: true,
				delayHours: 24,
				monthlyCap: 2,
				maxMonthlyCap: 500,
				month: { segments: 2, sent: 2, undelivered: 0, capped: 1 },
			});
		});

		it("holds the cap against several workers", async () => {
			await offer({ monthlyCap: 2 });
			const calendar = await openCalendar();
			for (const time of ["10:00", "10:30", "11:00", "11:30", "12:00"]) {
				await book(calendar, at(3, time));
			}
			clock.now = at(2, "12:01");
			await enqueueSmsReminders(db, clock.now);
			await Promise.all([send(), send(), send()]);
			expect(taken).toHaveLength(2);
		});

		it("applies the server's cap over the practice's", async () => {
			vi.stubEnv("SMS_MONTHLY_CAP", "1");
			const calendar = await openCalendar();
			for (const time of ["10:00", "10:30"]) {
				await book(calendar, at(3, time));
			}
			clock.now = at(2, "11:01");
			expect(await tick()).toMatchObject({ messages: { sent: 1, skipped: 1 } });
			expect(await settings()).toMatchObject({ monthlyCap: 1, maxMonthlyCap: 1 });
			const refused = practice().sms.update({
				organizationId: org,
				enabled: true,
				delayHours: 24,
				monthlyCap: 2,
			});
			expect((await errorOf(refused))?.code).toBe("BAD_REQUEST");
		});

		it("is off until the owner turns it on, and shows the message patients receive", async () => {
			await db.execute(sql`delete from care.sms_settings`);
			const first = await settings();
			expect(first).toMatchObject({
				enabled: false,
				delayHours: 24,
				monthlyCap: 500,
				allowed: true,
				month: { segments: 0, sent: 0, undelivered: 0, capped: 0 },
			});
			expect(first.example).toContain(PRACTICE);
			const choice = {
				organizationId: org,
				enabled: true,
				delayHours: 48 as const,
				monthlyCap: 80,
			};
			expect(await practice().sms.update(choice)).toEqual({ saved: true });
			expect(await settings()).toMatchObject({ enabled: true, delayHours: 48, monthlyCap: 80 });

			expect((await errorOf(settings(assistant)))?.code).toBe("FORBIDDEN");
			expect((await errorOf(practice(assistant).sms.update(choice)))?.code).toBe("FORBIDDEN");
			const exported = await exportAccount(db, owner);
			expect(exported).toMatchObject({
				smsReminders: [{ enabled: true, delayHours: 48, monthlyCap: 80 }],
			});
		});

		it("lets what a practice pays for close the feature to it, and lets it turn it off", async () => {
			vi.spyOn(smsBilling, "allowed").mockResolvedValue(false);
			const calendar = await openCalendar();
			const { id } = await book(calendar, at(3, "10:00"));
			expect(await consentOf(id)).toBeNull();
			expect(await settings()).toMatchObject({ allowed: false });
			const choice = { organizationId: org, delayHours: 24 as const, monthlyCap: 10 };
			expect(await errorOf(practice().sms.update({ ...choice, enabled: true }))).toEqual({
				code: "FORBIDDEN",
				message: "SMS_NOT_INCLUDED",
			});
			expect(await practice().sms.update({ ...choice, enabled: false })).toEqual({ saved: true });
		});
	});

	describe("delivery reports", () => {
		function report(payload: object, secret = SECRET, atMs = Date.now()) {
			const body = JSON.stringify(payload);
			const timestamp = String(Math.floor(atMs / 1000));
			return new Request("https://apercura.example/api/sms/report", {
				method: "POST",
				body,
				headers: {
					"x-apercura-timestamp": timestamp,
					"x-apercura-signature": createHmac("sha256", secret)
						.update(`${timestamp}.${body}`)
						.digest("hex"),
				},
			});
		}

		async function sentMessage() {
			const calendar = await openCalendar();
			const { id } = await book(calendar, at(3, "14:30"));
			clock.now = at(2, "14:31");
			await tick();
			return { id, reference: (await messageOf(id))?.id ?? "" };
		}

		it("keeps what a signed report says, and a delivered message stays so", async () => {
			const { id, reference } = await sentMessage();
			const response = await POST(report({ reference, status: "undelivered" }));
			expect(response.status).toBe(200);
			expect(response.headers.get("cache-control")).toContain("no-store");
			expect(await messageOf(id)).toMatchObject({ status: "sent", delivery: "undelivered" });
			const { month } = await practice().sms.settings({ organizationId: org, locale: "fr" });
			expect(month).toMatchObject({ sent: 1, undelivered: 1 });

			await POST(report({ reference, status: "delivered" }));
			await POST(report({ reference, status: "undelivered" }));
			expect(await messageOf(id)).toMatchObject({ delivery: "delivered" });
			// A message nobody knows changes nothing, and is not repeated by the provider.
			const unknown = report({ reference: randomUUID(), status: "delivered" });
			expect((await POST(unknown)).status).toBe(200);
		});

		it("refuses a wrong signature and an old one, and changes nothing", async () => {
			const { id, reference } = await sentMessage();
			const payload = { reference, status: "delivered" };
			for (const request of [
				report(payload, "x".repeat(64)),
				report(payload, SECRET, Date.now() - 10 * MINUTE),
				new Request("https://apercura.example/api/sms/report", {
					method: "POST",
					body: JSON.stringify(payload),
				}),
			]) {
				expect((await POST(request)).status).toBe(401);
			}
			expect((await POST(report({ status: "delivered" }))).status).toBe(400);
			expect(await messageOf(id)).toMatchObject({ delivery: null, reportedAt: null });
		});
	});

	it("erases the consent with the patient's data, and the messages two months after", async () => {
		const calendar = await openCalendar();
		const { id } = await book(calendar, at(3, "14:30"));
		clock.now = at(2, "14:31");
		await tick();
		clock.now = at(4, "09:00");
		expect((await tick()).purged).toEqual({ consents: 0, messages: 0 });
		await db.execute(
			sql`update care.appointments set purge_after = starts_at where id = ${id}::uuid`,
		);
		await purge(db, clock.now);
		// The clean-up goes on with the feature off.
		vi.stubEnv("FEATURE_SMS", "");
		expect((await tick()).purged).toEqual({ consents: 1, messages: 0 });
		expect(await consentOf(id)).toBeNull();
		clock.now += 62 * DAY;
		expect((await tick()).purged).toEqual({ consents: 0, messages: 1 });
	});

	it("does not exist with FEATURE_SMS off or without a provider", async () => {
		const calendar = await openCalendar();
		const before = await book(calendar, at(3, "10:00"));
		for (const [name, value] of [
			["FEATURE_SMS", ""],
			["SMS_GATEWAY_SECRET", ""],
		] as const) {
			vi.stubEnv("FEATURE_SMS", "true");
			vi.stubEnv(name, value);
			const { calendars: shown } = await visitor().booking.options({
				practitionerId: calendar.practitionerId,
			});
			expect(shown.map((item) => item.smsReminderHours)).toEqual([null]);
			const refusals = await Promise.all([
				errorOf(practice().sms.settings({ organizationId: org, locale: "fr" })),
				errorOf(
					practice().sms.update({
						organizationId: org,
						enabled: true,
						delayHours: 24,
						monthlyCap: 10,
					}),
				),
				errorOf(visitor().booking.manage.declineSms({ token: before.token })),
			]);
			expect(refusals.map((error) => error?.code)).toEqual(["NOT_FOUND", "NOT_FOUND", "NOT_FOUND"]);
			expect((await visitor().booking.manage.get({ token: before.token })).smsReminder).toBe(false);
			for (const handler of [GET, POST]) {
				const request = new Request("https://apercura.example/api/sms/report");
				await expect(handler(request)).rejects.toMatchObject({
					digest: expect.stringContaining("404"),
				});
			}
			clock.now = at(2, "10:01");
			expect(await tick()).toMatchObject({ queued: null, messages: null });
		}
		expect(taken).toEqual([]);
	});
});
