/**
 * The waiting list against a real, migrated database (DATABASE_URL_TEST): an address proved by a
 * code before anything is active, who is told of a freed slot and when, what ends an entry and
 * what is left of it. Synthetic data only. Skipped when the variable is unset; CI runs it in the
 * `migrations` job.
 */
import { randomBytes, randomUUID } from "node:crypto";
import { instantToLocalDate, localToInstant } from "@apercura/core/time";
import { createDb, type Database } from "@apercura/db";
import {
	activities,
	appointmentTypes,
	availabilityExceptions,
	calendars,
	member,
	organization,
	outbox,
	places,
	practitioners,
	session,
	sites,
	user,
	videoAppointmentTypes,
	waitlistAlerts,
	waitlistEndedCounts,
	waitlistEntries,
} from "@apercura/db/schema";
import { solveChallenge } from "altcha-lib";
import { deriveKey as sha } from "altcha-lib/algorithms/sha";
import { and, eq, like, sql } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { isolatedDatabase } from "~/test/isolated-database";
import {
	type Context,
	createCallerFactory,
	createTRPCRouter,
	type SessionContext,
} from "~/trpc/init";
import { agendaRouter } from "~/trpc/routers/agenda";
import { bookingRouter } from "~/trpc/routers/booking";
import { calendarRouter } from "~/trpc/routers/calendar";
import { BROWSER_COOKIE } from "../config";
import { waitlistJob } from "../jobs";
import type { RenderedMail } from "../mail-content";
import { configureMailTransport, PermanentMailError, processOutbox } from "../outbox-worker";
import { createProofChallenge, encodeProof } from "../proof";
import { runWaitlist } from "./job";
import { withdrawalToken } from "./withdraw";

const url = process.env.DATABASE_URL_TEST;

process.env.FEATURE_BOOKING = "true";
process.env.ENCRYPTION_KEYS = `1:${randomBytes(32).toString("base64")}`;
process.env.ENCRYPTION_ACTIVE_KEY = "1";
process.env.BLIND_INDEX_KEY = randomBytes(32).toString("base64");
process.env.ALTCHA_HMAC_KEY = randomBytes(32).toString("base64");
process.env.APP_URL = "https://apercura.example";
process.env.MAIL_FROM = "Apercura <no-reply@apercura.example>";

const SECOND = 1_000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const PARIS = "Europe/Paris";
/** A reason no email may name. */
const REASON = "Suivi synthétique confidentiel";

const shared = vi.hoisted(() => ({ db: null as unknown }));
// The withdrawal route opens the app's own pool: here, the database of this file.
vi.mock("~/server/db", () => ({ getDb: () => shared.db }));
vi.mock("next/server", () => ({ connection: async () => {} }));

const router = createTRPCRouter({
	booking: bookingRouter,
	agenda: agendaRouter,
	calendar: calendarRouter,
});
const createCaller = createCallerFactory(router);

interface TestCalendar {
	id: string;
	typeId: string;
	practitionerId: number;
}

describe.skipIf(!url)("waiting list (database)", { timeout: 30_000 }, () => {
	let db: Database;
	const isolated = isolatedDatabase("waitlist");
	const org = "waitlist-org";
	const owner = "waitlist-owner";
	const mails: RenderedMail[] = [];
	let failMail: Error | null = null;
	const deferred: Promise<unknown>[] = [];
	const clock = { now: 0 };
	let base = 0;
	let counter = 0;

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
	const practice = () => createCaller(ctxFor(owner));

	async function proof() {
		const challenge = await createProofChallenge(
			{ algorithm: "SHA-256", cost: 1, counterMin: 1, counterMax: 30, ttlSeconds: 600 },
			Date.now(),
		);
		const solution = await solveChallenge({ challenge, deriveKey: sha });
		if (!solution) {
			throw new Error("Proof of work not solved");
		}
		return encodeProof(challenge, solution);
	}

	const newEmail = (label: string) => {
		counter += 1;
		return `${label}-${counter}@example.test`;
	};

	/** The local day `offset` days after the test's Monday, `YYYY-MM-DD`. */
	const dayAt = (offset: number) => instantToLocalDate(base, PARIS).add({ days: offset });
	const startAt = (offset: number, time: string) => {
		const [hours = 0, minutes = 0] = time.split(":").map(Number);
		return new Date(localToInstant(dayAt(offset), hours * 60 + minutes, PARIS));
	};

	/** An open agenda that offers the waiting list and no slot at all. */
	async function fullCalendar(
		settings: Partial<typeof calendars.$inferInsert> = {},
	): Promise<TestCalendar> {
		counter += 1;
		const key = `waitlist-${counter}`;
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
				name: "Cabinet Exemple",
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
		if (!site || !practitioner) {
			throw new Error("Fixture insert failed");
		}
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
				waitlistEnabled: true,
				...settings,
			})
			.returning({ id: calendars.id });
		const [type] = await db
			.insert(appointmentTypes)
			.values({
				organizationId: org,
				calendarId: calendar?.id ?? "",
				name: REASON,
				durationMin: 30,
			})
			.returning({ id: appointmentTypes.id });
		return {
			id: calendar?.id ?? "",
			typeId: type?.id ?? "",
			practitionerId: practitioner.id,
		};
	}

	/** Opens `[from, until)` on a day: what wider hours or a removed block do to the offer. */
	async function free(calendar: TestCalendar, offset: number, from: string, until: string) {
		const day = dayAt(offset).toString();
		await db.insert(availabilityExceptions).values({
			organizationId: org,
			calendarId: calendar.id,
			kind: "open",
			span: "time",
			fromLocal: `${day}T${from}`,
			untilLocal: `${day}T${until}`,
		});
	}

	async function join(
		calendar: TestCalendar,
		email: string,
		criteria: {
			lastDate?: string;
			weekdays?: number[];
			dayHalves?: ("morning" | "afternoon")[];
		} = {},
	) {
		const result = await visitor().booking.waitlist.join({
			calendarId: calendar.id,
			typeId: calendar.typeId,
			email,
			lastDate: dayAt(30).toString(),
			weekdays: [1, 2, 3, 4, 5, 6, 7],
			dayHalves: ["morning", "afternoon"],
			...criteria,
			locale: "fr",
			altcha: await proof(),
		});
		await settle();
		return result;
	}

	const to = (email: string) => mails.filter((mail) => mail.to.includes(email));
	const alertsTo = (email: string) =>
		to(email).filter((mail) => mail.subject.startsWith("Un horaire s’est libéré"));

	function codeOf(email: string): string {
		const code = to(email)
			.map((mail) => mail.subject.match(/(\d{6})/)?.[1])
			.filter(Boolean)
			.at(-1);
		if (!code) {
			throw new Error(`No code email for ${email}`);
		}
		return code;
	}

	/** On the list, confirmed one second after the previous person. */
	async function register(
		calendar: TestCalendar,
		label = "patient",
		criteria: Parameters<typeof join>[2] = {},
	) {
		const email = newEmail(label);
		const { token } = await join(calendar, email, criteria);
		clock.now += SECOND;
		expect(await visitor().booking.waitlist.verify({ token, code: codeOf(email) })).toEqual({
			status: "active",
		});
		await settle();
		return { email, token, ...(await entryOf(token)) };
	}

	async function entryOf(token: string) {
		const { hashOpaqueToken } = await import("~/server/phi");
		const [entry] = await db
			.select()
			.from(waitlistEntries)
			.where(eq(waitlistEntries.accessTokenHash, hashOpaqueToken(token)));
		if (!entry) {
			throw new Error("No waiting-list entry");
		}
		return { entry };
	}

	const entriesOf = (calendar: TestCalendar) =>
		db.select().from(waitlistEntries).where(eq(waitlistEntries.calendarId, calendar.id));

	const countsOf = async (calendar: TestCalendar) =>
		Object.fromEntries(
			(
				await db
					.select()
					.from(waitlistEndedCounts)
					.where(eq(waitlistEndedCounts.calendarId, calendar.id))
			).map((row) => [row.reason, row.people]),
		);

	const send = () => processOutbox(db, { nowMs: clock.now, batchSize: 100 });

	/** One tick: the job, then the emails it queued. Returns how many alerts it queued. */
	async function tick() {
		const { alerts } = await runWaitlist(db, clock.now);
		await send();
		return alerts;
	}

	/** The entry the practice just wrote in its agenda. */
	function written(result: Awaited<ReturnType<ReturnType<typeof practice>["agenda"]["create"]>>) {
		if (!("appointmentId" in result)) {
			throw new Error(`Not written: ${result.status}`);
		}
		return result.appointmentId;
	}

	const book = async (calendar: TestCalendar, startsAt: Date, email: string | null = null) =>
		written(
			await practice().agenda.create({
				organizationId: org,
				calendarId: calendar.id,
				typeId: calendar.typeId,
				startsAt,
				patient: { firstName: "Alexis", lastName: "Synthetique", email },
				locale: "fr",
			}),
		);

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
			if (failMail) {
				throw failMail;
			}
			mails.push(mail);
		});
		// A Monday, 7:00 in Paris in winter or 8:00 in summer, at least a week ahead.
		const start = new Date(Date.now() + 7 * DAY);
		while (start.getUTCDay() !== 1) {
			start.setUTCDate(start.getUTCDate() + 1);
		}
		start.setUTCHours(6, 0, 0, 0);
		base = start.getTime();
		await db
			.insert(user)
			.values({ id: owner, name: owner, email: `${owner}@example.test`, emailVerified: true });
		await db.insert(organization).values({ id: org, name: "Cabinet Exemple", slug: org });
		await db.insert(member).values({
			id: "waitlist-member",
			organizationId: org,
			userId: owner,
			role: "owner",
		});
		await db.insert(session).values({
			id: `session-${owner}`,
			token: randomUUID(),
			userId: owner,
			expiresAt: new Date(Date.now() + HOUR),
			mfaVerifiedAt: new Date(),
		});
	});

	beforeEach(async () => {
		vi.stubEnv("FEATURE_WAITLIST", "true");
		clock.now = base;
		failMail = null;
		mails.length = 0;
		// The job reads every calendar: each test starts with empty lists.
		await db.execute(sql`delete from care.waitlist_entries`);
		await db.execute(sql`delete from care.waitlist_alerts`);
		await db.execute(sql`delete from care.outbox`);
	});

	afterEach(async () => {
		await settle();
		vi.unstubAllEnvs();
	});

	afterAll(async () => {
		configureMailTransport(undefined);
		await db?.close();
		await isolated.drop();
	});

	it("tells nobody before the code sent to the address is entered", async () => {
		const calendar = await fullCalendar();
		const email = newEmail("unconfirmed");
		const { token } = await join(calendar, email);
		await free(calendar, 2, "09:00", "09:30");
		expect(await tick()).toBe(0);
		expect((await entryOf(token)).entry).toMatchObject({
			status: "unconfirmed",
			confirmedAt: null,
		});

		const code = codeOf(email);
		const wrong = code === "000000" ? "000001" : "000000";
		expect(await visitor().booking.waitlist.verify({ token, code: wrong })).toEqual({
			status: "invalid_code",
			attemptsLeft: 4,
		});
		expect(await visitor().booking.waitlist.verify({ token, code })).toEqual({ status: "active" });
		// A double submit is answered the same.
		expect(await visitor().booking.waitlist.verify({ token, code })).toEqual({ status: "active" });
		await settle();
		expect(to(email).map((mail) => mail.subject)).toEqual([
			`Votre code : ${code}`,
			"Vous êtes sur la liste d’attente",
		]);
		expect(await tick()).toBe(1);
		expect(alertsTo(email)).toHaveLength(1);
	});

	it("erases an address after five wrong codes, and limits the codes sent", async () => {
		const calendar = await fullCalendar();
		const email = newEmail("wrong");
		const { token } = await join(calendar, email);
		clock.now += 2 * MINUTE;
		await visitor().booking.waitlist.resendCode({ token });
		await settle();
		const code = codeOf(email);
		const wrong = code === "000000" ? "000001" : "000000";
		for (let left = 4; left >= 0; left -= 1) {
			expect(await visitor().booking.waitlist.verify({ token, code: wrong })).toEqual({
				status: "invalid_code",
				attemptsLeft: left,
			});
		}
		expect(await entriesOf(calendar)).toEqual([]);
		expect((await errorOf(visitor().booking.waitlist.verify({ token, code })))?.message).toBe(
			"NOT_FOUND",
		);
	});

	it("answers the same for an address that already waits, which keeps its place", async () => {
		const calendar = await fullCalendar();
		const first = await register(calendar, "again");
		await register(calendar, "second");
		clock.now += HOUR;
		const second = await join(calendar, first.email, { dayHalves: ["afternoon"] });
		expect(Object.keys(second).sort()).toEqual(["codeExpiresAt", "token"]);
		// Nothing changes until the code is entered.
		expect(await entriesOf(calendar)).toHaveLength(3);
		expect(
			await visitor().booking.waitlist.verify({ token: second.token, code: codeOf(first.email) }),
		).toEqual({ status: "active" });
		const entries = await entriesOf(calendar);
		expect(entries).toHaveLength(2);
		expect(entries.find((entry) => entry.id === first.entry.id)).toMatchObject({
			dayHalves: ["afternoon"],
			confirmedAt: first.entry.confirmedAt,
		});
	});

	it("refuses dates and days that no slot could match", async () => {
		const calendar = await fullCalendar();
		const refused = async (criteria: Parameters<typeof join>[2]) =>
			(await errorOf(join(calendar, newEmail("refused"), criteria)))?.message;
		expect(await refused({ lastDate: dayAt(-1).toString() })).toBe("INVALID_INPUT");
		expect(await refused({ lastDate: dayAt(181).toString() })).toBe("INVALID_INPUT");
		// Sunday only, until Wednesday.
		expect(await refused({ lastDate: dayAt(2).toString(), weekdays: [7] })).toBe("INVALID_INPUT");
		expect(await entriesOf(calendar)).toEqual([]);
	});

	it("tells three people at a time, in order, and the next ones after 30 minutes", async () => {
		const calendar = await fullCalendar();
		const people: { email: string }[] = [];
		for (const label of ["a", "b", "c", "d", "e"]) {
			people.push(await register(calendar, label));
		}
		const told = () => people.map(({ email }) => alertsTo(email).length);
		await free(calendar, 2, "09:00", "09:30");
		const freedAt = clock.now;

		expect(await tick()).toBe(3);
		expect(told()).toEqual([1, 1, 1, 0, 0]);
		clock.now = freedAt + 29 * MINUTE;
		expect(await tick()).toBe(0);
		clock.now = freedAt + 30 * MINUTE;
		expect(await tick()).toBe(2);
		expect(told()).toEqual([1, 1, 1, 1, 1]);
		// Nobody hears of the same start twice, even once their six hours are over.
		clock.now = freedAt + 7 * HOUR;
		expect(await tick()).toBe(0);
	});

	it("does not tell the next people once the slot is booked", async () => {
		const calendar = await fullCalendar();
		for (const label of ["a", "b", "c", "d"]) {
			await register(calendar, label);
		}
		await free(calendar, 2, "09:00", "09:30");
		expect(await tick()).toBe(3);
		await book(calendar, startAt(2, "09:00"));
		clock.now += 31 * MINUTE;
		expect(await tick()).toBe(0);
	});

	it("queues each alert once when two runs overlap", async () => {
		const calendar = await fullCalendar();
		for (const label of ["a", "b", "c", "d"]) {
			await register(calendar, label);
		}
		await free(calendar, 2, "09:00", "09:30");
		const runs = await Promise.all([1, 2, 3, 4].map(() => runWaitlist(db, clock.now)));
		expect(runs.reduce((total, run) => total + run.alerts, 0)).toBe(3);
		expect(
			await db.select().from(waitlistAlerts).where(eq(waitlistAlerts.calendarId, calendar.id)),
		).toHaveLength(3);

		// And the scheduled job itself runs once at a time.
		const jobs = await Promise.all([waitlistJob(db, clock.now), waitlistJob(db, clock.now)]);
		expect(jobs.filter((job) => job === null).length).toBeLessThanOrEqual(1);
		await Promise.all([send(), send()]);
		expect(mails.filter((mail) => mail.subject.startsWith("Un horaire"))).toHaveLength(3);
	});

	it("sends nothing when the slot is taken before the email leaves, then tells of it again", async () => {
		const calendar = await fullCalendar();
		const { email, entry } = await register(calendar);
		await free(calendar, 2, "09:00", "09:30");
		expect((await runWaitlist(db, clock.now)).alerts).toBe(1);
		const taken = await book(calendar, startAt(2, "09:00"));
		expect(await send()).toMatchObject({ sent: 0, skipped: 1 });
		expect(alertsTo(email)).toEqual([]);
		// An alert that never left counts for nothing.
		const [current] = await entriesOf(calendar);
		expect(current).toMatchObject({ id: entry.id, alertsSent: 0, lastAlertAt: null });

		clock.now += MINUTE;
		await practice().agenda.cancel({ organizationId: org, appointmentId: taken });
		expect(await tick()).toBe(1);
		expect(alertsTo(email)).toHaveLength(1);
	});

	it("tells of a cancelled appointment, a declined request and a removed block", async () => {
		for (const how of ["cancel", "decline", "unblock"] as const) {
			const calendar = await fullCalendar({ manualValidation: how === "decline" });
			await free(calendar, 2, "09:00", "09:30");
			const startsAt = startAt(2, "09:00");
			let appointmentId = "";
			if (how === "cancel") {
				appointmentId = await book(calendar, startsAt);
			} else if (how === "unblock") {
				const block = await practice().agenda.block({
					organizationId: org,
					calendarId: calendar.id,
					startsAt,
					endsAt: new Date(startsAt.getTime() + 30 * MINUTE),
				});
				appointmentId = written(block);
			} else {
				appointmentId = (await bookOnline(calendar, startsAt, newEmail("asking"))).holdId;
			}
			const { email } = await register(calendar, how);
			expect(await tick()).toBe(0);
			if (how === "decline") {
				await practice().agenda.decide({
					organizationId: org,
					appointmentId,
					decision: "decline",
				});
			} else {
				await practice().agenda.cancel({ organizationId: org, appointmentId });
			}
			expect(await tick()).toBe(1);
			expect(alertsTo(email)).toHaveLength(1);
		}
	});

	async function bookOnline(calendar: TestCalendar, startsAt: Date, email: string) {
		const caller = visitor();
		const held = await caller.booking.hold({
			calendarId: calendar.id,
			typeId: calendar.typeId,
			startsAt,
			patient: {
				firstName: "Alexis",
				lastName: "Synthetique",
				email,
				phone: "06 12 34 56 00",
				isNew: true,
			},
			locale: "fr",
			idempotencyKey: randomUUID(),
			altcha: await proof(),
		});
		await settle();
		if (held.status !== "held") {
			throw new Error("Hold failed");
		}
		const verified = await caller.booking.verify({
			holdId: held.holdId,
			holdToken: held.holdToken,
			code: codeOf(email),
		});
		await settle();
		return { holdId: held.holdId, status: verified.status };
	}

	it("only tells of slots that suit the person and are earlier than what was already free", async () => {
		const calendar = await fullCalendar();
		// Thursday is free when they register: it is no news to them, nor is anything later.
		await free(calendar, 3, "09:00", "09:30");
		const any = await register(calendar, "any");
		const afternoon = await register(calendar, "afternoon", { dayHalves: ["afternoon"] });
		const monday = await register(calendar, "monday", { weekdays: [1] });
		const soon = await register(calendar, "soon", { lastDate: dayAt(1).toString() });
		expect(await tick()).toBe(0);
		await free(calendar, 4, "09:00", "09:30");
		expect(await tick()).toBe(0);
		await free(calendar, 2, "09:00", "09:30");
		expect(await tick()).toBe(1);
		expect(alertsTo(any.email)).toHaveLength(1);
		for (const { email } of [afternoon, monday, soon]) {
			expect(alertsTo(email)).toEqual([]);
		}
	});

	it("waits six hours between two alerts, and ends after the fifth", async () => {
		const calendar = await fullCalendar();
		const { email, entry } = await register(calendar);
		for (let sent = 1; sent <= 5; sent += 1) {
			await free(calendar, 10 + sent, "09:00", "09:30");
			expect(await tick()).toBe(1);
			expect(alertsTo(email)).toHaveLength(sent);
			if (sent < 5) {
				await free(calendar, 20 + sent, "09:00", "09:30");
				clock.now += 6 * HOUR - MINUTE;
				expect(await tick()).toBe(0);
				clock.now += MINUTE;
				// Leaves only the slot of the next turn.
				await db
					.delete(availabilityExceptions)
					.where(eq(availabilityExceptions.calendarId, calendar.id));
			}
		}
		expect(alertsTo(email)[3]?.text).not.toContain("cinquième et dernier message");
		expect(alertsTo(email)[4]?.text).toContain("cinquième et dernier message");
		expect(await entriesOf(calendar)).toEqual([]);
		expect(await countsOf(calendar)).toEqual({ alert_limit: 1 });
		expect(await db.select().from(outbox).where(eq(outbox.waitlistEntryId, entry.id))).toEqual([]);
	});

	it("says the day, the hour, who and where, and never the reason nor the person", async () => {
		const calendar = await fullCalendar();
		const { email, entry } = await register(calendar);
		await free(calendar, 2, "09:00", "09:30");
		await tick();
		const [alert] = alertsTo(email);
		expect(alert?.text).toContain("09:00");
		expect(alert?.text).toContain("Camille Exemple");
		expect(alert?.text).toContain("D’autres personnes");
		const link = alert?.text.match(/https:\/\/apercura\.example\/\S*agenda=\S+/)?.[0] ?? "";
		const query = new URL(link).searchParams;
		expect(Object.fromEntries(query)).toEqual({
			rdv: "1",
			agenda: calendar.id,
			motif: calendar.typeId,
			creneau: startAt(2, "09:00").toISOString(),
		});
		for (const mail of to(email)) {
			for (const body of [mail.subject, mail.text, mail.html]) {
				expect(body).not.toContain(REASON);
				expect(body).not.toContain(email);
			}
		}
		const action = `https://apercura.example/api/waitlist/withdraw?`;
		expect(alert?.headers?.["List-Unsubscribe"]).toContain(`<${action}`);
		expect(alert?.headers?.["List-Unsubscribe"]).toContain(entry.id);
		expect(alert?.headers?.["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");
	});

	it("never gives the practice's address for a reason held by video", async () => {
		const atPractice = await fullCalendar();
		const going = await register(atPractice);
		expect(to(going.email).at(-1)?.text).toContain("1 rue de l’Exemple");

		vi.stubEnv("FEATURE_TELECONSULTATION", "true");
		vi.stubEnv("LIVEKIT_URL", "wss://media.example.org");
		vi.stubEnv("LIVEKIT_API_KEY", "synthetic-key");
		vi.stubEnv("LIVEKIT_API_SECRET", "synthetic-secret-used-in-tests-only");
		const calendar = await fullCalendar();
		await db
			.insert(videoAppointmentTypes)
			.values({ appointmentTypeId: calendar.typeId, organizationId: org });
		const { email } = await register(calendar);
		await free(calendar, 2, "09:00", "09:30");
		await tick();
		const [joined, alert] = [to(email).at(-2), alertsTo(email)[0]];
		for (const mail of [joined, alert]) {
			expect(mail?.text).toContain("En vidéo");
			expect(mail?.text).not.toContain("rue de l’Exemple");
		}
	});

	it("ends the entries of an address that books in the same calendar, and no other", async () => {
		const calendar = await fullCalendar();
		const elsewhere = await fullCalendar();
		const person = await register(calendar, "books");
		const other = await register(calendar, "waits");
		const { token } = await join(elsewhere, person.email);
		await visitor().booking.waitlist.verify({ token, code: codeOf(person.email) });
		await settle();
		await free(calendar, 2, "09:00", "10:30");

		expect((await bookOnline(calendar, startAt(2, "09:00"), person.email)).status).toBe(
			"confirmed",
		);
		expect((await entriesOf(calendar)).map((entry) => entry.id)).toEqual([other.entry.id]);
		expect(await entriesOf(elsewhere)).toHaveLength(1);
		expect(await countsOf(calendar)).toEqual({ booked: 1 });

		// The same when the practice takes the appointment by phone.
		await book(calendar, startAt(2, "09:30"), other.email);
		expect(await entriesOf(calendar)).toEqual([]);
	});

	it("keeps quiet while a request waits for the practice, and ends when it is approved", async () => {
		const calendar = await fullCalendar({ manualValidation: true });
		const { email } = await register(calendar);
		await free(calendar, 3, "09:00", "09:30");
		clock.now += MINUTE;
		const request = await bookOnline(calendar, startAt(3, "09:00"), email);
		expect(request.status).toBe("pending");
		await free(calendar, 2, "09:00", "09:30");
		expect(await tick()).toBe(0);
		expect(await entriesOf(calendar)).toHaveLength(1);
		await practice().agenda.decide({
			organizationId: org,
			appointmentId: request.holdId,
			decision: "approve",
		});
		expect(await entriesOf(calendar)).toEqual([]);
	});

	it("tells nobody while the agenda is paused, and empties the list when it is switched off", async () => {
		const calendar = await fullCalendar();
		const { email } = await register(calendar);
		await free(calendar, 2, "09:00", "09:30");
		// Queued while open, paused before it leaves.
		expect((await runWaitlist(db, clock.now)).alerts).toBe(1);
		const pause = { organizationId: org, calendarId: calendar.id, status: "paused" as const };
		await practice().calendar.setStatus(pause);
		await send();
		expect(await tick()).toBe(0);
		expect(alertsTo(email)).toEqual([]);
		expect(await entriesOf(calendar)).toHaveLength(1);
		expect((await errorOf(join(calendar, newEmail("paused"))))?.message).toBe("NOT_FOUND");

		await practice().calendar.update({
			organizationId: org,
			calendarId: calendar.id,
			settings: { waitlistEnabled: false },
		});
		expect(await entriesOf(calendar)).toEqual([]);
		expect(await countsOf(calendar)).toEqual({ calendar_closed: 1 });
		await db.update(calendars).set({ status: "open" }).where(eq(calendars.id, calendar.id));
		expect((await errorOf(join(calendar, newEmail("off"))))?.message).toBe("NOT_FOUND");
	});

	it("refuses a code entered after the practice switched the list off", async () => {
		const calendar = await fullCalendar();
		const email = newEmail("late");
		const { token } = await join(calendar, email);
		await practice().calendar.update({
			organizationId: org,
			calendarId: calendar.id,
			settings: { waitlistEnabled: false },
		});
		const error = await errorOf(visitor().booking.waitlist.verify({ token, code: codeOf(email) }));
		expect(error?.message).toBe("NOT_FOUND");
		expect(await entriesOf(calendar)).toEqual([]);
	});

	it("takes someone off the list on a POST of the signed link, never on a GET", async () => {
		const { GET, POST } = await import("~/app/api/waitlist/withdraw/route");
		const calendar = await fullCalendar();
		const { email, entry } = await register(calendar);
		const header = to(email).at(-1)?.headers?.["List-Unsubscribe"] ?? "";
		const link = header.slice(1, -1);
		expect(new URL(link).searchParams.get("token")).toBe(withdrawalToken(entry.id));

		const page = await GET(new Request(link));
		expect(page.status).toBe(303);
		expect(page.headers.get("location")).toContain("/rdv/liste-attente?token=");
		expect(await entriesOf(calendar)).toHaveLength(1);

		const post = (target: string) =>
			POST(
				new Request(target, {
					method: "POST",
					body: new URLSearchParams({ "List-Unsubscribe": "One-Click" }),
				}),
			);
		const forged = link.replace(entry.id, randomUUID());
		expect((await post(forged)).status).toBe(400);
		expect(await entriesOf(calendar)).toHaveLength(1);

		expect((await post(link)).status).toBe(200);
		expect(await entriesOf(calendar)).toEqual([]);
		expect(await countsOf(calendar)).toEqual({ withdrawn: 1 });
		// Pressed twice: the same answer, counted once.
		expect((await post(link)).status).toBe(200);
		expect(await countsOf(calendar)).toEqual({ withdrawn: 1 });
	});

	it("erases addresses never confirmed after a day, entries past their date and old alerts", async () => {
		const calendar = await fullCalendar();
		await join(calendar, newEmail("never"));
		await register(calendar, "today", { lastDate: dayAt(0).toString() });
		const later = await register(calendar, "later");
		await free(calendar, 1, "09:00", "09:30");
		await tick();
		clock.now = base + DAY - 1;
		await runWaitlist(db, clock.now);
		// The latest date is over in the calendar's time zone, not a day later.
		expect((await entriesOf(calendar)).map((entry) => entry.status).sort()).toEqual([
			"active",
			"unconfirmed",
		]);
		clock.now = base + DAY + MINUTE;
		await runWaitlist(db, clock.now);
		expect((await entriesOf(calendar)).map((entry) => entry.id)).toEqual([later.entry.id]);
		expect(await countsOf(calendar)).toEqual({ expired: 1 });

		const alerts = () =>
			db.select().from(waitlistAlerts).where(eq(waitlistAlerts.calendarId, calendar.id));
		expect(await alerts()).toHaveLength(1);
		clock.now = startAt(2, "09:00").getTime();
		await runWaitlist(db, clock.now);
		expect(await alerts()).toEqual([]);
	});

	it("takes an address that does not exist off the list, not one the mail server missed", async () => {
		const calendar = await fullCalendar();
		const { email } = await register(calendar);
		await free(calendar, 2, "09:00", "09:30");
		failMail = new PermanentMailError("550 no such user");
		expect(await tick()).toBe(1);
		expect(alertsTo(email)).toEqual([]);
		expect(await entriesOf(calendar)).toEqual([]);
		expect(await countsOf(calendar)).toEqual({ undeliverable: 1 });

		failMail = null;
		const second = await register(calendar, "outage");
		await free(calendar, 1, "09:00", "09:30");
		failMail = new Error("connection refused");
		expect(await tick()).toBe(1);
		expect(await entriesOf(calendar)).toHaveLength(1);
		failMail = null;
		clock.now += 10 * MINUTE;
		await send();
		expect(alertsTo(second.email)).toHaveLength(1);
	});

	it("stores no address in clear, and binds each to its own row", async () => {
		const calendar = await fullCalendar();
		const first = await register(calendar, "secret");
		const second = await register(calendar, "other");
		await free(calendar, 2, "09:00", "09:30");
		await tick();
		const tables = await db.execute<{ name: string }>(sql`
			select format('%I.%I', schemaname, tablename) as name from pg_tables
			where schemaname in ('care', 'directory')
		`);
		for (const { name } of tables) {
			const [found] = await db.execute<{ n: number }>(sql`
				select count(*)::int as n from ${sql.raw(name)} as t
				where t::text ilike ${`%${first.email}%`}
			`);
			expect({ name, n: found?.n }).toEqual({ name, n: 0 });
		}

		const audit = { organizationId: org, actor: "system:test", purpose: "test", requestId: null };
		const { readWaitlistEmail } = await import("~/server/phi");
		expect(await readWaitlistEmail(db, audit as never, first.entry.id)).toBe(first.email);
		await db
			.update(waitlistEntries)
			.set({ emailEnc: first.entry.emailEnc })
			.where(eq(waitlistEntries.id, second.entry.id));
		await expect(readWaitlistEmail(db, audit as never, second.entry.id)).rejects.toThrow();
	});

	it("gives the practice the number of people by reason, and nothing else", async () => {
		const calendar = await fullCalendar();
		const { email } = await register(calendar);
		await register(calendar);
		await join(calendar, newEmail("unconfirmed"));
		const list = await practice().agenda.calendars({ organizationId: org });
		const seen = JSON.stringify(list);
		expect(seen).not.toContain(email);
		const own = list.find((item) => item.id === calendar.id);
		expect(own?.waitlist).toEqual([{ typeId: calendar.typeId, name: REASON, people: 2 }]);
	});

	it("does nothing with FEATURE_WAITLIST off, except erase what is due", async () => {
		const calendar = await fullCalendar();
		const { token } = await register(calendar, "before", { lastDate: dayAt(1).toString() });
		await free(calendar, 1, "15:00", "15:30");
		vi.stubEnv("FEATURE_WAITLIST", "");

		expect((await errorOf(join(calendar, newEmail("flag"))))?.code).toBe("NOT_FOUND");
		for (const call of [
			visitor().booking.waitlist.verify({ token, code: "123456" }),
			visitor().booking.waitlist.resendCode({ token }),
			practice().calendar.update({
				organizationId: org,
				calendarId: calendar.id,
				settings: { waitlistEnabled: true },
			}),
		]) {
			expect((await errorOf(call))?.code).toBe("NOT_FOUND");
		}
		const options = await visitor().booking.options({ practitionerId: calendar.practitionerId });
		expect(options.calendars.map((item) => item.waitlist)).toEqual([false]);
		const [own] = (await practice().agenda.calendars({ organizationId: org })).filter(
			(item) => item.id === calendar.id,
		);
		expect(own?.waitlist).toBeNull();

		expect(await tick()).toBe(0);
		expect(await entriesOf(calendar)).toHaveLength(1);
		clock.now += 3 * DAY;
		expect(await tick()).toBe(0);
		expect(await entriesOf(calendar)).toEqual([]);
		const queued = await db
			.select()
			.from(outbox)
			.where(and(eq(outbox.organizationId, org), like(outbox.kind, "waitlist_alert")));
		expect(queued).toEqual([]);
	});
});
