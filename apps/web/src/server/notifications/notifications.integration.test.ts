/**
 * Notifications against a real, migrated database (DATABASE_URL_TEST): what `notify()` writes in
 * its caller's transaction, the emails gathered by the hour, the push messages and their
 * retries, two workers at once, what a person sees and chooses, retention, export and deletion.
 * Nothing is sent: both transports are replaced. Synthetic data only; skipped when the variable
 * is unset.
 */
import { createECDH, randomBytes, randomUUID } from "node:crypto";
import { createDb, type Database } from "@apercura/db";
import {
	claims,
	member,
	notificationDeliveries,
	notificationPreferences,
	notifications,
	organization,
	practitioners,
	pushSubscriptions,
	user,
} from "@apercura/db/schema";
import { and, count, eq, sql } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { RenderedMail } from "~/server/booking/mail-content";
import { PermanentMailError } from "~/server/booking/outbox-worker";
import { isolatedDatabase } from "~/test/isolated-database";
import type { NotifyInput } from "./notify";
import type { PushAnswer, PushMessage } from "./push-sender";

const url = process.env.DATABASE_URL_TEST;

process.env.APP_URL = "https://apercura.example";
process.env.BETTER_AUTH_SECRET = randomBytes(32).toString("base64");
process.env.ENCRYPTION_KEYS = `1:${randomBytes(32).toString("base64")}`;
process.env.ENCRYPTION_ACTIVE_KEY = "1";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const SLOT = { startsAt: Date.parse("2027-01-12T09:00:00Z"), timeZone: "Europe/Paris" };

describe.skipIf(!url)("notifications (database)", { timeout: 30_000 }, async () => {
	const { notify } = await import("./notify");
	const { runNotifications } = await import("./job");
	const { deliverEmails } = await import("./email");
	const { deliverPushes } = await import("./push");
	const { registerDevice, UnknownPushServiceError } = await import("./devices");
	const { stopTopicEmails, readUnsubscribeToken } = await import("./unsubscribe");
	const { deleteAccount, exportAccount } = await import("../account/service");
	const { freezeAccount, approveClaim, rejectClaim } = await import("../claims/service");
	const { closeOrganization, finalizeClosures } = await import("../booking/closure");
	const { memoryDriver } = await import("../storage");
	const { createCallerFactory, createTRPCRouter } = await import("~/trpc/init");
	const { notificationsRouter } = await import("~/trpc/routers/notifications");
	const { POST, GET } = await import("~/app/api/notifications/unsubscribe/route");

	let db: Database;
	// A database of its own: the job sends and purges for every account.
	const isolated = isolatedDatabase("notifications");
	let counter = 0;
	/** The workers' clock; rows are written at the real time. */
	const clock = { now: 0 };
	const mails: RenderedMail[] = [];
	const pushes: PushMessage[] = [];
	let answerPush: (message: PushMessage) => Promise<PushAnswer>;
	let failMail: Error | null = null;

	const options = {
		now: () => clock.now,
		transport: async (mail: RenderedMail) => {
			if (failMail) throw failMail;
			mails.push(mail);
		},
		sendPush: async (message: PushMessage) => {
			pushes.push(message);
			return answerPush(message);
		},
		random: () => 0.5,
	};
	const run = () => runNotifications(db, options);

	async function account(values: Partial<typeof user.$inferInsert> = {}) {
		counter += 1;
		const id = `user-${counter}-${randomUUID().slice(0, 8)}`;
		await db.insert(user).values({
			id,
			name: "Camille Exemple",
			email: `${id}@example.test`,
			emailVerified: true,
			locale: "en",
			...values,
		});
		return id;
	}

	async function practice(members: Record<string, string>) {
		const id = `org-${randomUUID()}`;
		await db.insert(organization).values({ id, name: "Cabinet Exemple", slug: id });
		for (const [userId, role] of Object.entries(members)) {
			await db.insert(member).values({ id: randomUUID(), organizationId: id, userId, role });
		}
		return id;
	}

	function subscription() {
		const ecdh = createECDH("prime256v1");
		return {
			endpoint: `https://updates.push.services.mozilla.com/wpush/v2/${randomUUID()}`,
			keys: {
				p256dh: ecdh.generateKeys().toString("base64url"),
				auth: randomBytes(16).toString("base64url"),
			},
		};
	}

	const FIREFOX = "Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0";
	const device = (userId: string, keys = subscription()) =>
		registerDevice(db, userId, keys, FIREFOX).then(() => keys);

	/** An event of the agenda, told to `to`. */
	const tell = (to: NotifyInput["to"], more: Partial<NotifyInput> = {}) =>
		db.transaction((tx) =>
			notify(tx, {
				to,
				kind: "booking_confirmed",
				params: SLOT,
				path: "/pro/agenda",
				dedupeKey: `test:${randomUUID()}`,
				...more,
			} as NotifyInput),
		);

	const wantEmails = (userId: string) =>
		db.insert(notificationPreferences).values({
			userId,
			topic: "bookings",
			email: true,
			push: true,
		});

	const deliveriesOf = (userId: string, channel: "email" | "push") =>
		db
			.select({
				status: notificationDeliveries.status,
				attempts: notificationDeliveries.attempts,
				nextAttemptAt: notificationDeliveries.nextAttemptAt,
				lastError: notificationDeliveries.lastError,
				finishedAt: notificationDeliveries.finishedAt,
			})
			.from(notificationDeliveries)
			.innerJoin(notifications, eq(notifications.id, notificationDeliveries.notificationId))
			.where(and(eq(notifications.userId, userId), eq(notificationDeliveries.channel, channel)))
			.orderBy(notifications.createdAt);

	const statuses = async (userId: string, channel: "email" | "push") =>
		(await deliveriesOf(userId, channel)).map((row) => row.status);

	const createCaller = createCallerFactory(
		createTRPCRouter({ notifications: notificationsRouter }),
	);
	const caller = (userId: string) =>
		createCaller({
			headers: new Headers({ "user-agent": FIREFOX }),
			db: () => db,
			getSession: async () => ({
				session: {
					id: `session-${userId}`,
					userId,
					expiresAt: new Date(Date.now() + HOUR),
					mfaVerifiedAt: new Date(),
				},
				user: { id: userId, email: `${userId}@example.test`, name: userId, emailVerified: true },
			}),
			rateLimit: async () => true,
		}).notifications;

	beforeAll(async () => {
		db = createDb({ url: await isolated.create(), max: 6 });
	});

	afterAll(async () => {
		await db?.close();
		await isolated.drop();
	});

	beforeEach(() => {
		process.env.FEATURE_NOTIFICATIONS = "true";
		// Only their presence matters here: nothing is encrypted nor signed.
		process.env.VAPID_PUBLIC_KEY = "public";
		process.env.VAPID_PRIVATE_KEY = "private";
		process.env.VAPID_SUBJECT = "mailto:contact@apercura.example";
		clock.now = Date.now() + MINUTE;
		mails.length = 0;
		pushes.length = 0;
		failMail = null;
		answerPush = async () => ({ status: 201, retryAfterMs: null });
	});

	afterEach(async () => {
		await db.delete(user);
		await db.delete(organization);
	});

	describe("writing", () => {
		it("writes one row per account and per device, once", async () => {
			const ada = await account();
			const bea = await account();
			await device(ada);
			await device(ada);
			await tell([ada, bea, "nobody"], { dedupeKey: "same" });
			await tell([ada, bea], { dedupeKey: "same" });
			const rows = await db.select().from(notifications);
			expect(rows.map((row) => row.userId).sort()).toEqual([ada, bea].sort());
			expect(rows[0]).toMatchObject({ topic: "bookings", params: SLOT, readAt: null });
			expect(await statuses(ada, "push")).toEqual(["pending", "pending"]);
			// Bookings already have an email of their own.
			expect(await statuses(ada, "email")).toEqual([]);
			expect(await statuses(bea, "push")).toEqual([]);
		});

		it("exists only if the event does", async () => {
			const ada = await account();
			await expect(
				db.transaction(async (tx) => {
					await notify(tx, {
						to: [ada],
						kind: "booking_confirmed",
						params: SLOT,
						path: "/pro/agenda",
						dedupeKey: "rolled-back",
					});
					throw new Error("The booking failed");
				}),
			).rejects.toThrow("The booking failed");
			expect(await db.$count(notifications)).toBe(0);
		});

		it("does nothing with the feature off, and no push without the VAPID keys", async () => {
			const ada = await account();
			await device(ada);
			process.env.FEATURE_NOTIFICATIONS = "false";
			await tell([ada]);
			expect(await db.$count(notifications)).toBe(0);
			process.env.FEATURE_NOTIFICATIONS = "true";
			process.env.VAPID_SUBJECT = "";
			await tell([ada]);
			expect(await db.$count(notifications)).toBe(1);
			expect(await statuses(ada, "push")).toEqual([]);
		});

		it("refuses a path outside the practitioner space and undeclared parameters", async () => {
			const ada = await account();
			await expect(tell([ada], { path: "https://example.org/pro/x" })).rejects.toThrow();
			const params = { ...SLOT, patient: "Alexis" } as typeof SLOT;
			await expect(tell([ada], { params } as Partial<NotifyInput>)).rejects.toThrow();
			// The database holds the same rule, whatever writes to it.
			await expect(
				db.insert(notifications).values({
					userId: ada,
					topic: "bookings",
					kind: "booking_confirmed",
					path: "//example.org/pro/x",
					dedupeKey: "direct",
				}),
			).rejects.toThrow();
			expect(await db.$count(notifications)).toBe(0);
		});

		it("tells the members of a practice who may act, and hides it from those who leave", async () => {
			const owner = await account();
			const assistant = await account();
			const outsider = await account();
			const organizationId = await practice({ [owner]: "owner", [assistant]: "assistant" });
			await practice({ [outsider]: "owner" });
			const about = (permissions: object) =>
				tell({ membersWho: permissions }, { organizationId } as Partial<NotifyInput>);
			await about({ agenda: ["write"] });
			expect(await caller(owner).unread()).toBe(1);
			expect(await caller(assistant).unread()).toBe(1);
			expect(await caller(outsider).unread()).toBe(0);
			await about({ page: ["update"] });
			expect(await caller(assistant).unread()).toBe(1);

			await device(assistant);
			await about({ agenda: ["write"] });
			await db.delete(member).where(eq(member.userId, assistant));
			expect(await caller(assistant).unread()).toBe(0);
			expect((await caller(assistant).list({ locale: "en" })).items).toEqual([]);
			await run();
			expect(pushes).toEqual([]);
			expect(await statuses(assistant, "push")).toEqual(["skipped"]);
		});
	});

	describe("emails", () => {
		it("gathers what is due in one email, then waits for an hour", async () => {
			const ada = await account();
			await wantEmails(ada);
			await tell([ada]);
			await tell([ada], { kind: "booking_request", path: "/pro/aujourdhui" } as never);
			expect((await run()).emails).toMatchObject({ sent: 1 });
			expect(mails).toHaveLength(1);
			const [mail] = mails;
			expect(mail?.to).toEqual([`${ada}@example.test`]);
			expect(mail?.subject).toBe("2 notifications: Appointments");
			expect(mail?.text).toContain("A new appointment on 12 January at 10:00.");
			expect(mail?.text).toContain("https://apercura.example/fr-en/pro/notifications#reglages");
			expect(await statuses(ada, "email")).toEqual(["sent", "sent"]);

			await tell([ada]);
			await tell([ada]);
			clock.now += 10 * MINUTE;
			expect((await run()).emails).toMatchObject({ sent: 0 });
			clock.now += 49 * MINUTE;
			await run();
			expect(mails).toHaveLength(1);
			clock.now += 2 * MINUTE;
			await run();
			expect(mails).toHaveLength(2);
			expect(await statuses(ada, "email")).toEqual(["sent", "sent", "sent", "sent"]);
		});

		it("sends an urgent one at once, with what was waiting", async () => {
			const ada = await account({ locale: "fr" });
			await wantEmails(ada);
			await tell([ada]);
			await run();
			expect(mails[0]?.subject).toBe("Nouveau rendez-vous");
			expect(mails[0]?.text).toContain("https://apercura.example/fr/pro/agenda");
			await tell([ada]);
			clock.now += 5 * MINUTE;
			await run();
			expect(mails).toHaveLength(1);
			await tell([ada], { urgent: true });
			await run();
			expect(mails).toHaveLength(2);
			expect(mails[1]?.subject).toBe("2 notifications : Rendez-vous");
		});

		it("checks again before sending: frozen, unverified, opted out, already read", async () => {
			const accounts = {
				frozen: await account(),
				unverified: await account({ emailVerified: false }),
				optedOut: await account(),
				read: await account(),
			};
			for (const id of Object.values(accounts)) {
				await wantEmails(id);
				await device(id);
			}
			await tell(Object.values(accounts));
			await db.transaction((tx) => freezeAccount(tx, accounts.frozen));
			await caller(accounts.optedOut).setPreference({
				topic: "bookings",
				email: false,
				push: false,
			});
			await caller(accounts.read).markRead({});
			const result = await run();
			expect(mails).toEqual([]);
			expect(result.emails).toMatchObject({ sent: 0, skipped: 4 });
			// Push does not depend on the address.
			expect(pushes).toHaveLength(1);
			for (const name of ["frozen", "optedOut", "read"] as const) {
				expect(await statuses(accounts[name], "push"), name).toEqual(["skipped"]);
			}
			// Nobody is told once frozen.
			await tell([accounts.frozen]);
			expect(await db.$count(notifications, eq(notifications.userId, accounts.frozen))).toBe(1);
		});

		it("retries, then gives up, without ever storing the address", async () => {
			const ada = await account();
			await wantEmails(ada);
			await tell([ada]);
			await tell([ada]);
			failMail = Object.assign(new Error(`450 <${ada}@example.test> busy`), { responseCode: 450 });
			for (let attempt = 1; attempt <= 6; attempt += 1) {
				await run();
				const rows = await deliveriesOf(ada, "email");
				expect(rows.map((row) => row.attempts)).toEqual([attempt, attempt]);
				expect(rows.map((row) => row.lastError)).toEqual(["Error SMTP 450", "Error SMTP 450"]);
				expect(rows[0]?.status).toBe(attempt < 6 ? "pending" : "dead");
				clock.now += 5 * HOUR;
			}
			failMail = null;
			await run();
			expect(mails).toEqual([]);

			await tell([ada]);
			failMail = new PermanentMailError();
			await run();
			expect((await statuses(ada, "email")).at(-1)).toBe("dead");
		});

		it("sends once with two workers, one email for the hour", async () => {
			const people = await Promise.all(Array.from({ length: 6 }, () => account()));
			for (const id of people) await wantEmails(id);
			for (let event = 0; event < 3; event += 1) await tell(people);
			const slow = {
				now: options.now,
				transport: async (mail: RenderedMail) => {
					await new Promise((resolve) => setTimeout(resolve, 20));
					mails.push(mail);
				},
			};
			const results = await Promise.all([1, 2, 3].map(() => deliverEmails(db, slow)));
			expect(results.reduce((total, result) => total + result.sent, 0)).toBe(6);
			expect(mails.map((mail) => mail.to[0]).sort()).toEqual(
				people.map((id) => `${id}@example.test`).sort(),
			);
			for (const id of people) expect(await statuses(id, "email")).toEqual(Array(3).fill("sent"));
		});

		it("takes back what a worker that died was sending", async () => {
			const ada = await account();
			await wantEmails(ada);
			await tell([ada]);
			await db.update(notificationDeliveries).set({
				status: "sending",
				attempts: 1,
				leaseToken: randomUUID(),
				leaseUntil: new Date(clock.now + MINUTE),
			});
			await run();
			expect(mails).toHaveLength(0);
			clock.now += 2 * MINUTE;
			await run();
			expect(mails).toHaveLength(1);
			expect(await statuses(ada, "email")).toEqual(["sent"]);
		});
	});

	describe("unsubscribing", () => {
		async function email() {
			const ada = await account();
			await wantEmails(ada);
			await tell([ada]);
			await run();
			const header = mails[0]?.headers?.["List-Unsubscribe"] ?? "";
			return { ada, link: header.replace(/^<|>$/g, "") };
		}

		it("gives a mail client one click, which only a POST makes", async () => {
			const { ada, link } = await email();
			expect(mails[0]?.headers?.["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");
			const target = readUnsubscribeToken(new URL(link).searchParams.get("token") ?? "");
			expect(target).toEqual({ userId: ada, topic: "bookings" });

			// The route reads the app's own pool: here, what it does with the token is what counts.
			await stopTopicEmails(db, { userId: ada, topic: "bookings" });
			await stopTopicEmails(db, { userId: ada, topic: "bookings" });
			expect((await caller(ada).settings()).preferences).toContainEqual({
				topic: "bookings",
				email: false,
				push: true,
			});
			await stopTopicEmails(db, { userId: "nobody", topic: "bookings" });
			expect(await db.$count(notificationPreferences)).toBe(1);
		});

		it("answers an altered link without changing anything", async () => {
			const { link } = await email();
			const altered = `${link}x`;
			const oneClick = await POST(
				new Request(altered, {
					method: "POST",
					body: new URLSearchParams({ "List-Unsubscribe": "One-Click" }),
				}),
			);
			expect(oneClick.status).toBe(400);
			const form = await POST(
				new Request(altered, { method: "POST", body: new URLSearchParams() }),
			);
			expect(form.status).toBe(303);
			expect(form.headers.get("location")).toMatch(
				/^https:\/\/apercura\.example\/fr-en\/pro\/notifications\/desabonnement\?token=/,
			);
			expect(GET).toBeTypeOf("function");
			const [row] = await db.select().from(notificationPreferences);
			expect(row?.email).toBe(true);
		});
	});

	describe("push", () => {
		it("sends to each device, in the account's language, and nothing about the patient", async () => {
			const ada = await account({ locale: "de" });
			const keys = await device(ada);
			await tell([ada], { urgent: true });
			expect((await run()).pushes).toMatchObject({ sent: 1 });
			const [message] = pushes;
			expect(message).toMatchObject({ endpoint: keys.endpoint, urgent: true, ...keys.keys });
			expect(JSON.parse(message?.payload ?? "{}")).toEqual({
				title: "Neuer Termin",
				body: "Ein neuer Termin am 12. Januar um 10:00.",
				lang: "de",
				tag: expect.any(String),
				url: "/fr-de/pro/agenda",
			});
			await run();
			expect(pushes).toHaveLength(1);
		});

		it.each([404, 410])("forgets a device the service no longer knows (%i)", async (status) => {
			const ada = await account();
			await device(ada);
			await tell([ada]);
			await tell([ada]);
			answerPush = async () => ({ status, retryAfterMs: null });
			await run();
			expect(await db.$count(pushSubscriptions)).toBe(0);
			expect(await statuses(ada, "push")).toEqual(["dead", "dead"]);
		});

		it("retries a busy service, as late as it asks, without bothering the other device", async () => {
			const ada = await account();
			const busy = await device(ada);
			await device(ada);
			await tell([ada]);
			answerPush = async ({ endpoint }) =>
				endpoint === busy.endpoint
					? { status: 429, retryAfterMs: 30 * MINUTE }
					: { status: 201, retryAfterMs: null };
			expect((await run()).pushes).toMatchObject({ sent: 1, retried: 1 });
			const waiting = (await deliveriesOf(ada, "push")).find((row) => row.status === "pending");
			expect(waiting?.nextAttemptAt.getTime()).toBe(clock.now + 30 * MINUTE);
			expect(waiting?.lastError).toBe("HTTP 429");
			clock.now += 31 * MINUTE;
			answerPush = async () => ({ status: 201, retryAfterMs: null });
			await run();
			expect(pushes.map((push) => push.endpoint === busy.endpoint).sort()).toEqual([
				false,
				true,
				true,
			]);
		});

		it("gives up after the last retry, and keeps the device", async () => {
			const ada = await account();
			await device(ada);
			await tell([ada]);
			answerPush = async () => {
				throw Object.assign(new Error(`connect to ${pushes[0]?.endpoint}`), {
					cause: { code: "ECONNREFUSED" },
				});
			};
			for (let attempt = 1; attempt <= 6; attempt += 1) {
				await run();
				clock.now += 3 * HOUR + (attempt > 4 ? 2 * HOUR : 0);
			}
			const [row] = await deliveriesOf(ada, "push");
			expect(row).toMatchObject({ status: "dead", attempts: 6, lastError: "Error ECONNREFUSED" });
			expect(await db.$count(pushSubscriptions)).toBe(1);
		});

		it("drops an event of the day before", async () => {
			const ada = await account();
			await device(ada);
			await tell([ada]);
			clock.now += DAY;
			await run();
			expect(pushes).toEqual([]);
			expect(await statuses(ada, "push")).toEqual(["skipped"]);
		});

		it("sends each message once with several workers", async () => {
			const people = await Promise.all(Array.from({ length: 30 }, () => account()));
			for (const id of people) await device(id);
			await tell(people);
			const results = await Promise.all(
				[1, 2, 3].map(() => deliverPushes(db, { now: options.now, send: options.sendPush })),
			);
			expect(results.reduce((total, result) => total + result.sent, 0)).toBe(30);
			expect(new Set(pushes.map((push) => push.endpoint)).size).toBe(30);
			expect(pushes).toHaveLength(30);
		});
	});

	describe("devices", () => {
		it("registers a browser once, gives it to the person signed in, and hides its secrets", async () => {
			const ada = await account();
			const bea = await account();
			const keys = subscription();
			await caller(ada).registerDevice(keys);
			await caller(ada).registerDevice(keys);
			const [mine, ...others] = (await caller(ada).settings()).devices;
			expect(others).toEqual([]);
			expect(mine).toMatchObject({ label: "Firefox, Linux" });
			expect(Object.keys(mine ?? {}).sort()).toEqual(["createdAt", "fingerprint", "id", "label"]);

			// What waited for Ada must not reach the browser once it is Bea's.
			await tell([ada]);
			await caller(bea).registerDevice(keys);
			expect((await caller(ada).settings()).devices).toEqual([]);
			expect((await caller(bea).settings()).devices).toHaveLength(1);
			await run();
			expect(pushes).toEqual([]);

			const id = (await caller(bea).settings()).devices[0]?.id ?? "";
			await caller(ada).removeDevice({ id });
			expect(await db.$count(pushSubscriptions)).toBe(1);
			await caller(bea).removeDevice({ id });
			expect(await db.$count(pushSubscriptions)).toBe(0);
		});

		it("refuses other hosts and malformed keys", async () => {
			const ada = await account();
			const keys = subscription();
			await expect(
				registerDevice(db, ada, { ...keys, endpoint: "https://127.0.0.1/x" }, null),
			).rejects.toBeInstanceOf(UnknownPushServiceError);
			await expect(
				caller(ada).registerDevice({ ...keys, endpoint: "https://push.example.org/x" }),
			).rejects.toMatchObject({ code: "BAD_REQUEST", message: "UNKNOWN_PUSH_SERVICE" });
			const point = Buffer.alloc(65, 7).toString("base64url");
			await expect(
				caller(ada).registerDevice({ ...keys, keys: { ...keys.keys, p256dh: point } }),
			).rejects.toMatchObject({ code: "BAD_REQUEST" });
			expect(await db.$count(pushSubscriptions)).toBe(0);
		});

		it("keeps the ten most recently used", async () => {
			const ada = await account();
			const first = await device(ada);
			for (let index = 0; index < 10; index += 1) await device(ada);
			const endpoints = await db
				.select({ endpoint: pushSubscriptions.endpoint })
				.from(pushSubscriptions);
			expect(endpoints).toHaveLength(10);
			expect(endpoints.some((row) => row.endpoint === first.endpoint)).toBe(false);
		});
	});

	describe("reading", () => {
		it("lists page by page, marks one or all read, and only one's own", async () => {
			const ada = await account();
			const bea = await account();
			for (let index = 0; index < 32; index += 1) await tell([ada]);
			await tell([bea]);
			const first = await caller(ada).list({ locale: "en" });
			expect(first.items).toHaveLength(30);
			expect(first.items[0]).toMatchObject({ title: "New appointment", path: "/pro/agenda" });
			const second = await caller(ada).list({ locale: "en", cursor: first.next ?? "" });
			expect(second).toMatchObject({ next: null });
			expect(second.items).toHaveLength(2);
			const ids = [...first.items, ...second.items].map((item) => item.id);
			expect(new Set(ids).size).toBe(32);

			await caller(bea).markRead({ id: ids[0] ?? "" });
			expect(await caller(ada).unread()).toBe(32);
			await caller(ada).markRead({ id: ids[0] ?? "" });
			expect(await caller(ada).unread()).toBe(31);
			await caller(ada).markRead({});
			expect(await caller(ada).unread()).toBe(0);
			expect(await caller(bea).unread()).toBe(1);
		});

		it("answers NOT_FOUND to everything with the feature off", async () => {
			const ada = await account();
			process.env.FEATURE_NOTIFICATIONS = "false";
			const id = randomUUID();
			for (const call of [
				caller(ada).unread(),
				caller(ada).list({ locale: "en" }),
				caller(ada).markRead({}),
				caller(ada).settings(),
				caller(ada).setPreference({ topic: "bookings", email: true, push: true }),
				caller(ada).registerDevice(subscription()),
				caller(ada).removeDevice({ id }),
			]) {
				await expect(call).rejects.toMatchObject({ code: "NOT_FOUND" });
			}
		});
	});

	describe("claims", () => {
		async function claim(userId: string) {
			const key = randomUUID().slice(0, 8);
			const [person] = await db.$client<{ id: number }[]>`
				INSERT INTO directory.practitioners (national_id, first_name, last_name, first_name_source,
					last_name_source, profession_code, slug)
				VALUES (${key}, 'Camille', 'Exemple', 'CAMILLE', 'EXEMPLE', '10', ${`camille-exemple-${key}`})
				RETURNING id
			`;
			const id = `claim-${key}`;
			await db
				.insert(claims)
				.values({ id, practitionerId: person?.id ?? 0, userId, status: "in_review" });
			return { id, practitionerId: person?.id ?? 0 };
		}
		const deletePerson = (id: number) => db.delete(practitioners).where(eq(practitioners.id, id));

		it("tells the claimant it was refused, never the reason", async () => {
			const ada = await account();
			const admin = await account({ isPlatformAdmin: true });
			const { id, practitionerId } = await claim(ada);
			await rejectClaim(db, id, admin, "A private remark");
			const { items } = await caller(ada).list({ locale: "en" });
			expect(items).toMatchObject([
				{
					title: "Your claim was not accepted",
					body: "The reason is shown with your claim of the page of Camille Exemple.",
					path: `/pro/revendiquer/${id}`,
				},
			]);
			const [row] = await db.select().from(notifications);
			expect(JSON.stringify(row)).not.toContain("private remark");
			expect(await caller(admin).unread()).toBe(0);
			await deletePerson(practitionerId);
		});

		it("tells the new owner it was accepted", async () => {
			const ada = await account();
			const admin = await account({ isPlatformAdmin: true });
			const { id, practitionerId } = await claim(ada);
			await db.$client`
				INSERT INTO directory.claim_checks (claim_id, method, status, passed_at)
				VALUES (${id}, 'document', 'passed', now()),
					(${id}, 'phone_callback', 'passed', now())
			`;
			await approveClaim(db, id, admin, null);
			const { items } = await caller(ada).list({ locale: "fr" });
			expect(items).toMatchObject([
				{ body: "Vous gérez désormais la page de Camille Exemple.", path: "/pro/bienvenue" },
			]);
			await db
				.update(practitioners)
				.set({ ownerOrgId: null })
				.where(eq(practitioners.id, practitionerId));
			await deletePerson(practitionerId);
		});
	});

	describe("keeping and forgetting", () => {
		it("applies each retention, with the feature off too", async () => {
			const ada = await account();
			const old = await device(ada);
			await device(ada);
			await tell([ada], { dedupeKey: "old" });
			await run();
			await tell([ada], { dedupeKey: "recent" });
			const now = clock.now;
			const ago = (days: number) => new Date(now - days * DAY);
			await db.update(notificationDeliveries).set({ finishedAt: ago(29) });
			await db
				.update(notifications)
				.set({ createdAt: ago(91) })
				.where(eq(notifications.dedupeKey, "old"));
			await db
				.update(pushSubscriptions)
				.set({ lastUsedAt: ago(181) })
				.where(eq(pushSubscriptions.endpoint, old.endpoint));
			process.env.FEATURE_NOTIFICATIONS = "false";
			const result = await run();
			expect(result).toEqual({
				emails: null,
				pushes: null,
				purged: { notifications: 1, deliveries: 0, devices: 1 },
			});
			expect(await db.$count(notifications)).toBe(1);
			await db.update(notificationDeliveries).set({ finishedAt: ago(31) });
			expect((await run()).purged.deliveries).toBe(2);
			expect(await db.$count(notifications)).toBe(1);
		});

		it("exports everything but the devices' secrets, and deletes with the account", async () => {
			const ada = await account();
			const keys = await device(ada);
			await wantEmails(ada);
			await tell([ada]);
			const copy = await exportAccount(db, ada);
			expect(copy.notifications).toMatchObject([{ kind: "booking_confirmed", params: SLOT }]);
			expect(copy.notificationPreferences).toMatchObject([{ topic: "bookings", email: true }]);
			expect(copy.notificationDevices).toMatchObject([{ label: "Firefox, Linux" }]);
			const text = JSON.stringify(copy);
			for (const secret of [keys.endpoint, keys.keys.p256dh, keys.keys.auth]) {
				expect(text).not.toContain(secret);
			}

			await deleteAccount(db, memoryDriver(), { userId: ada, practices: {} });
			for (const table of [
				notifications,
				notificationDeliveries,
				notificationPreferences,
				pushSubscriptions,
			]) {
				expect((await db.select({ rows: count() }).from(table))[0]?.rows).toBe(0);
			}
		});

		it("loses a practice's notifications with the practice", async () => {
			const owner = await account();
			const organizationId = await practice({ [owner]: "owner" });
			await tell([owner], { organizationId });
			await tell([owner]);
			await db.transaction((tx) =>
				closeOrganization(tx, { organizationId, actor: `user:${owner}`, nowMs: Date.now() }),
			);
			expect(await caller(owner).unread()).toBe(1);
			await finalizeClosures(db, Date.now() + DAY, [organizationId]);
			expect(await db.$count(notifications, sql`organization_id is not null`)).toBe(0);
			expect(await db.$count(notifications)).toBe(1);
		});
	});
});
