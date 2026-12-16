/**
 * Messages between a practice and a locum against a real, migrated database (DATABASE_URL_TEST):
 * who may open, read and write a conversation, what the database, the alerts and the logs hold of
 * its text, two people writing or closing at once, and what is left when someone leaves.
 * Synthetic data only, in a database of its own (it runs global jobs). Skipped when the variable
 * is unset.
 */
import { randomBytes, randomUUID } from "node:crypto";
import { createDb, type Database } from "@apercura/db";
import {
	locumConversationReads,
	locumConversations,
	locumMessages,
	locumProfiles,
	member,
	notificationDeliveries,
	notifications,
	reports,
} from "@apercura/db/schema";
import { and, asc, eq, sql } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { isolatedDatabase } from "~/test/isolated-database";
import { locumWorld, type Person } from "~/test/locum-world";

const url = process.env.DATABASE_URL_TEST;
process.env.FEATURE_LOCUM = "true";
process.env.FEATURE_NOTIFICATIONS = "true";
const oldKey = `old:${randomBytes(32).toString("base64")}`;
const newKey = `new:${randomBytes(32).toString("base64")}`;
process.env.ENCRYPTION_KEYS = oldKey;
process.env.ENCRYPTION_ACTIVE_KEY = "old";
process.env.BLIND_INDEX_KEY ??= randomBytes(32).toString("base64");
// The links of the e-mails, the unsubscribe one included, are signed.
process.env.APP_URL = "https://apercura.example";
process.env.BETTER_AUTH_SECRET = randomBytes(32).toString("base64");

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const SECRET = "Le code du portail est 4271B";
const LEVELS = ["debug", "info", "log", "warn", "error"] as const;

describe.skipIf(!url)("locum messages (database)", { timeout: 60_000 }, async () => {
	const { deleteAccount, exportAccount } = await import("~/server/account/service");
	const { readReport, reportQueue } = await import("~/server/gdpr/service");
	const { rotateKeys } = await import("~/server/keys/rotation");
	const { runNotifications } = await import("~/server/notifications/job");
	const { memoryDriver } = await import("~/server/storage");
	const { describeError } = await import("~/trpc/error-redaction");
	const { eraseLocumProfile, runLocumJob } = await import("./lifecycle");

	const database = isolatedDatabase("locum_messages");
	let db: Database;
	const world = locumWorld(() => db);
	const { clock, limits, day, as, codeOf, addUser, practitioner, locum, saveProfile } = world;
	const { published, apply, accept, engaged } = world;
	const start = clock.now;
	const storage = memoryDriver();

	beforeAll(async () => {
		db = createDb({ url: await database.create(), max: 8 });
	}, 60_000);
	afterAll(async () => {
		await db?.close();
		await database.drop();
	});
	afterEach(() => {
		process.env.FEATURE_LOCUM = "true";
		process.env.ENCRYPTION_KEYS = oldKey;
		process.env.ENCRYPTION_ACTIVE_KEY = "old";
		limits.allowed = true;
		clock.now = start;
		vi.restoreAllMocks();
	});

	const messages = (userId: string) => as(userId).messages;
	const read = (userId: string, conversationId: string) => messages(userId).get({ conversationId });
	const texts = async (userId: string, conversationId: string) =>
		(await read(userId, conversationId)).messages.map((message) => message.text);
	const send = (userId: string, conversationId: string, text = "Bonjour.") =>
		messages(userId).send({ conversationId, text });
	const alerts = (userId: string) =>
		db
			.select({
				kind: notifications.kind,
				params: notifications.params,
				path: notifications.path,
				readAt: notifications.readAt,
			})
			.from(notifications)
			.where(and(eq(notifications.userId, userId), eq(notifications.kind, "locum_message")))
			.orderBy(asc(notifications.createdAt));

	const join = async (practice: Person, role: string) => {
		const userId = await addUser(role);
		await db
			.insert(member)
			.values({ id: `member-${userId}`, organizationId: practice.orgId, userId, role });
		return userId;
	};

	/** A practice and a locum who applied to its mission, and their conversation. */
	async function met(label: string) {
		const practice = await practitioner(label);
		const person = await locum(`${label}-locum`);
		const mission = await published(practice);
		const application = await apply(person, mission);
		const { id } = await messages(person.userId).open({ link: "application", id: application.id });
		return { practice, person, mission, application, id };
	}

	const closedAt = async (id: string) =>
		(await db.select().from(locumConversations).where(eq(locumConversations.id, id)))[0]?.closedAt;

	describe("who takes part", () => {
		it("opens from an application for the locum and each member who may write, for nobody else", async () => {
			const { practice, person, application, id } = await met("open");
			const link = { link: "application", id: application.id } as const;
			for (const role of ["owner", "practitioner", "assistant"]) {
				const userId = await join(practice, role);
				expect(await messages(userId).open(link), role).toEqual({ id });
				expect((await read(userId, id)).side, role).toBe("practice");
				expect(await codeOf(send(userId, id)), role).toBe("OK");
			}
			expect((await read(person.userId, id)).side).toBe("locum");

			const otherPractice = await practitioner("open-other");
			const otherLocum = await locum("open-other-locum");
			const unknownRole = await join(practice, "visitor");
			const outsiders = [otherPractice.userId, otherLocum.userId, unknownRole, await addUser("x")];
			const [message] = (await read(person.userId, id)).messages;
			const messageId = message?.id ?? "";
			for (const userId of outsiders) {
				const theirs = messages(userId);
				for (const attempt of [
					() => theirs.open(link),
					() => theirs.get({ conversationId: id }),
					() => theirs.send({ conversationId: id, text: "Bonjour." }),
					() => theirs.read({ conversationId: id, upTo: 1 }),
					() => theirs.close({ conversationId: id }),
					() => theirs.report({ conversationId: id, text: "Un motif fictif." }),
					() => theirs.remove({ messageId }),
				]) {
					expect(await codeOf(attempt()), `${userId} ${attempt}`).toBe("NOT_FOUND");
				}
			}
			expect(
				await codeOf(messages(otherPractice.userId).ofPractice({ organizationId: practice.orgId })),
			).toBe("FORBIDDEN");
			expect((await messages(otherLocum.userId).mine({})).items).toEqual([]);
			expect(await codeOf(messages(person.userId).get({ conversationId: randomUUID() }))).toBe(
				"NOT_FOUND",
			);
			// The practice lost a member: so did the conversation.
			const left = await join(practice, "assistant");
			await db.delete(member).where(eq(member.userId, left));
			expect(await codeOf(read(left, id))).toBe("NOT_FOUND");
		});

		it("never starts without something in common", async () => {
			const practice = await practitioner("cold");
			const person = await locum("cold-locum", { findable: true });
			const mission = await published(practice);
			// Neither a mission that suits nor a name in a list opens anything.
			const [profile] = await db
				.select({ id: locumProfiles.id })
				.from(locumProfiles)
				.where(eq(locumProfiles.userId, person.userId));
			for (const link of ["application", "proposal", "engagement"] as const) {
				for (const id of [mission.id, profile?.id ?? "", randomUUID()]) {
					expect(await codeOf(messages(practice.userId).open({ link, id }))).toBe("NOT_FOUND");
					expect(await codeOf(messages(person.userId).open({ link, id }))).toBe("NOT_FOUND");
				}
			}
			const sent = await as(practice.userId).proposals.send({
				organizationId: practice.orgId,
				missionId: mission.id,
				revision: mission.revision,
				profileIds: [profile?.id ?? ""],
				delayHours: 48,
			});
			expect(sent.sent).toBe(1);
			const [proposal] = (await as(person.userId).proposals.mine({})).items;
			const asked = { link: "proposal", id: proposal?.id ?? "" } as const;
			const { id } = await messages(practice.userId).open(asked);
			expect(await messages(person.userId).open(asked)).toEqual({ id });
		});

		it("is one conversation per pair, whatever it is opened from and by how many at once", async () => {
			const practice = await practitioner("pair");
			const person = await locum("pair-locum");
			const { engagementId } = await engaged(practice, person, { days: [day(10)] });
			const mission = await published(practice, { days: [day(20)] });
			const application = await apply(person, mission);
			const opened = await Promise.all([
				messages(person.userId).open({ link: "engagement", id: engagementId }),
				messages(practice.userId).open({ link: "engagement", id: engagementId }),
				messages(person.userId).open({ link: "application", id: application.id }),
				messages(practice.userId).open({ link: "application", id: application.id }),
			]);
			expect(new Set(opened.map(({ id }) => id)).size).toBe(1);
		});

		it("does not exist with the feature off", async () => {
			const { practice, person, id } = await met("off");
			process.env.FEATURE_LOCUM = "false";
			expect(await codeOf(read(person.userId, id))).toBe("LOCUM_DISABLED");
			expect(await codeOf(send(person.userId, id))).toBe("LOCUM_DISABLED");
			expect(
				await codeOf(messages(practice.userId).ofPractice({ organizationId: practice.orgId })),
			).toBe("LOCUM_DISABLED");
		});
	});

	describe("an exchange", () => {
		it("names its authors and counts what each person has not read", async () => {
			const { practice, person, id } = await met("talk");
			const assistant = await join(practice, "assistant");
			const ofPractice = (userId: string) =>
				messages(userId).ofPractice({ organizationId: practice.orgId });
			// Opened and empty: in nobody's list yet.
			expect((await messages(person.userId).mine({})).items).toEqual([]);
			await send(person.userId, id, "Bonjour,\n\nles clés sont-elles à l’accueil ?");
			await send(assistant, id, "Oui, dès 8 h.");
			await send(practice.userId, id, "À lundi.");

			const theirs = await read(person.userId, id);
			expect(theirs).toMatchObject({
				side: "locum",
				other: "Camille Exemple-talk",
				state: "open",
				closedBy: null,
				timeZone: "Europe/Paris",
				readUpTo: 0,
				nextCursor: null,
			});
			expect(theirs.messages).toMatchObject([
				{ number: 3, side: "practice", mine: false, author: practice.userId, text: "À lundi." },
				{ number: 2, side: "practice", mine: false, author: assistant, text: "Oui, dès 8 h." },
				{
					number: 1,
					side: "locum",
					mine: true,
					author: "Camille Exemple-talk-locum",
					text: "Bonjour,\n\nles clés sont-elles à l’accueil ?",
				},
			]);
			expect((await messages(person.userId).mine({})).items).toEqual([
				expect.objectContaining({ id, other: "Camille Exemple-talk", unread: 2, state: "open" }),
			]);

			// Each member of the practice reads for themselves, and reading never goes back.
			await messages(assistant).read({ conversationId: id, upTo: 3 });
			await messages(assistant).read({ conversationId: id, upTo: 1 });
			expect((await ofPractice(assistant)).items[0]).toMatchObject({
				other: "Camille Exemple-talk-locum",
				unread: 0,
			});
			expect((await ofPractice(practice.userId)).items[0]?.unread).toBe(1);
			expect((await read(assistant, id)).readUpTo).toBe(3);
			// No further than what was written.
			await messages(person.userId).read({ conversationId: id, upTo: 900 });
			expect((await read(person.userId, id)).readUpTo).toBe(3);
		});

		it("takes plain text of 2,000 characters at most, 60 times an hour", async () => {
			const { person, id } = await met("field");
			const attempt = (text: string) => codeOf(send(person.userId, id, text));
			expect(await attempt("a".repeat(2000))).toBe("OK");
			for (const text of ["", "   \n ", "a".repeat(2001), "<b>Bonjour</b>"]) {
				expect(await attempt(text), text.slice(0, 20)).not.toBe("OK");
			}
			limits.keys.length = 0;
			limits.allowed = false;
			await expect(send(person.userId, id)).rejects.toMatchObject({ code: "TOO_MANY_REQUESTS" });
			expect(limits.keys).toEqual([`locum-message:${person.userId}`]);
			const { LOCUM_LIMITS } = await import("./config");
			expect(LOCUM_LIMITS.messagesPerUser).toEqual({ max: 60, windowSeconds: 3600 });
		});

		it("is read page by page, without a gap when messages arrive at once", async () => {
			const { practice, person, id } = await met("pages");
			// Both sides at once: every message has its own number.
			await Promise.all(
				Array.from({ length: 35 }, (_, index) =>
					send(index % 2 ? person.userId : practice.userId, id, `Message ${index}`),
				),
			);
			const first = await read(person.userId, id);
			expect(first.messages.map(({ number }) => number)).toEqual(
				Array.from({ length: 30 }, (_, index) => 35 - index),
			);
			expect(first.nextCursor).toBe(6);
			await send(practice.userId, id, "Encore un");
			const second = await messages(person.userId).get({
				conversationId: id,
				cursor: first.nextCursor,
			});
			expect(second.messages.map(({ number }) => number)).toEqual([5, 4, 3, 2, 1]);
			expect(second.nextCursor).toBeNull();
		});

		it("lets only its author delete a message, and says that one was there", async () => {
			const { practice, person, id } = await met("delete");
			const { id: messageId } = await send(person.userId, id, SECRET);
			await send(practice.userId, id, "Merci.");
			expect(await codeOf(messages(practice.userId).remove({ messageId }))).toBe("NOT_FOUND");
			await messages(person.userId).remove({ messageId });
			await messages(person.userId).remove({ messageId });
			const seen = (await read(practice.userId, id)).messages;
			expect(seen).toMatchObject([
				{ text: "Merci." },
				{ number: 1, text: null, author: "Camille Exemple-delete-locum" },
			]);
			const [row] = await db.select().from(locumMessages).where(eq(locumMessages.id, messageId));
			expect(row).toMatchObject({ bodyEnc: null });
			expect(row?.deletedAt).toBeInstanceOf(Date);
			// Nothing left to read in it.
			expect(
				(await messages(practice.userId).ofPractice({ organizationId: practice.orgId })).items[0],
			).toMatchObject({ unread: 0 });
		});
	});

	describe("its text", () => {
		it("is encrypted in the table, and in no alert, e-mail, log or error", async () => {
			const printed: unknown[] = [];
			for (const level of LEVELS) {
				vi.spyOn(console, level).mockImplementation((...args) => void printed.push(args));
			}
			const { practice, person, id } = await met("secret");
			const { id: messageId } = await send(person.userId, id, SECRET);
			expect(await texts(practice.userId, id)).toEqual([SECRET]);

			const [row] = await db.select().from(locumMessages).where(eq(locumMessages.id, messageId));
			expect(row?.bodyEnc).toBeTruthy();
			const everywhere = JSON.stringify([
				await db.execute(sql`select * from locum.messages`),
				await db.execute(sql`select * from locum.conversations`),
				await db.execute(sql`select * from directory.notifications`),
				await db.execute(sql`select * from directory.notification_deliveries`),
			]);
			expect(everywhere).not.toContain("4271B");
			expect(everywhere).not.toContain(Buffer.from(SECRET).toString("base64").slice(0, 20));
			// The same text twice is not the same ciphertext, and one cannot stand for another.
			const { id: twin } = await send(person.userId, id, SECRET);
			const [copy] = await db.select().from(locumMessages).where(eq(locumMessages.id, twin));
			expect(copy?.bodyEnc).not.toBe(row?.bodyEnc);
			const { openMessage } = await import("./message-text");
			expect(() => openMessage(row?.bodyEnc ?? "", twin)).toThrow();

			const mails: string[] = [];
			await runNotifications(db, {
				// The rows are written at the real time, whatever the tests' clock says.
				now: () => Date.now() + 1_000,
				transport: async (mail) => void mails.push(JSON.stringify(mail)),
				sendPush: null,
			});
			const mail = mails.find((text) => text.includes("Exemple-secret-locum"));
			expect(mail).toBeTruthy();
			expect(mails.join()).not.toContain("4271B");

			// A refusal, a broken query and a missing key: none of them repeats what was typed.
			const failures: unknown[] = [];
			const fail = () => send(person.userId, id, SECRET).catch((error) => failures.push(error));
			await db
				.update(locumConversations)
				.set({ lastNumber: 0 })
				.where(eq(locumConversations.id, id));
			await fail();
			process.env.ENCRYPTION_KEYS = "";
			await fail();
			process.env.ENCRYPTION_KEYS = oldKey;
			await messages(practice.userId).close({ conversationId: id });
			await fail();
			expect(failures).toHaveLength(3);
			for (const error of failures) {
				const { message, stack, cause } = error as Error;
				expect(
					[message, stack, describeError(error), String(cause), (cause as Error)?.stack].join(),
				).not.toContain("4271B");
			}
			expect(JSON.stringify(printed)).not.toContain("4271B");
		});

		it("moves to a new master key, never bringing a deleted one back", async () => {
			const { practice, person, id } = await met("rotation");
			await send(person.userId, id, SECRET);
			const { id: deleted } = await send(person.userId, id, "À oublier");
			await messages(person.userId).remove({ messageId: deleted });
			process.env.ENCRYPTION_KEYS = `${oldKey},${newKey}`;
			process.env.ENCRYPTION_ACTIVE_KEY = "new";
			expect((await rotateKeys(db, null)).texts).toBeGreaterThanOrEqual(1);
			expect((await rotateKeys(db, null)).texts).toBe(0);
			process.env.ENCRYPTION_KEYS = newKey;
			expect(await texts(practice.userId, id)).toEqual([null, SECRET]);
			// The tests that follow still write and read under the old key.
			process.env.ENCRYPTION_KEYS = `${oldKey},${newKey}`;
			process.env.ENCRYPTION_ACTIVE_KEY = "old";
			await rotateKeys(db, null);
		});
	});

	describe("alerts", () => {
		it("tells each person of the other side once, until they have read", async () => {
			const { practice, person, id } = await met("alert");
			const assistant = await join(practice, "assistant");
			const visitor = await join(practice, "visitor");
			const path = `/pro/remplacements/messages/${id}`;
			await send(person.userId, id, SECRET);
			await send(person.userId, id);
			for (const userId of [practice.userId, assistant]) {
				expect(await alerts(userId)).toEqual([
					{
						kind: "locum_message",
						params: { sender: "Camille Exemple-alert-locum" },
						path,
						readAt: null,
					},
				]);
			}
			expect(await alerts(visitor)).toEqual([]);
			expect(await alerts(person.userId)).toEqual([]);

			// One of them reads: the next message alerts that person again, not the other.
			await messages(assistant).read({ conversationId: id, upTo: 2 });
			expect((await alerts(assistant))[0]?.readAt).toBeInstanceOf(Date);
			await send(person.userId, id);
			expect(await alerts(assistant)).toHaveLength(2);
			expect(await alerts(practice.userId)).toHaveLength(1);

			// The practice answers under its page's name, whoever writes.
			await send(assistant, id);
			expect(await alerts(person.userId)).toEqual([
				expect.objectContaining({ params: { sender: "Camille Exemple-alert" }, path }),
			]);
		});

		it("sends no e-mail about what was read meanwhile, and keeps the alert of what was not", async () => {
			const { practice, person, id } = await met("meanwhile");
			await send(practice.userId, id);
			await send(practice.userId, id);
			// The second message came while the first was on screen.
			await messages(person.userId).read({ conversationId: id, upTo: 1 });
			expect((await alerts(person.userId))[0]?.readAt).toBeNull();
			await messages(person.userId).read({ conversationId: id, upTo: 2 });
			expect((await alerts(person.userId))[0]?.readAt).toBeInstanceOf(Date);
			await runNotifications(db, {
				now: () => Date.now() + 1_000,
				transport: async () => {},
				sendPush: null,
			});
			const deliveries = await db
				.select({ status: notificationDeliveries.status })
				.from(notificationDeliveries)
				.innerJoin(notifications, eq(notifications.id, notificationDeliveries.notificationId))
				.where(
					and(eq(notifications.userId, person.userId), eq(notifications.kind, "locum_message")),
				);
			expect(deliveries).toEqual([{ status: "skipped" }]);
		});
	});

	describe("closing", () => {
		it("stops both sides until they share a newer application or replacement", async () => {
			const { practice, person, application, mission, id } = await met("close");
			await send(practice.userId, id, "Bonjour.");
			await messages(person.userId).close({ conversationId: id });
			const first = await closedAt(id);
			// Again, by the other side: the first one stands.
			await messages(practice.userId).close({ conversationId: id });
			expect(await closedAt(id)).toEqual(first);
			for (const userId of [practice.userId, person.userId]) {
				expect(await codeOf(send(userId, id))).toBe("CONVERSATION_CLOSED");
				expect(await read(userId, id)).toMatchObject({
					state: "closed",
					closedBy: "locum",
					messages: [{ text: "Bonjour." }],
				});
			}
			// The application it was opened from does not open it again, nor does a proposal.
			await messages(practice.userId).open({ link: "application", id: application.id });
			await saveProfile(person, { findable: true });
			const other = await published(practice, { days: [day(30)] });
			const [profile] = await db
				.select({ id: locumProfiles.id })
				.from(locumProfiles)
				.where(eq(locumProfiles.userId, person.userId));
			await as(practice.userId).proposals.send({
				organizationId: practice.orgId,
				missionId: other.id,
				revision: other.revision,
				profileIds: [profile?.id ?? ""],
				delayHours: 48,
			});
			expect((await read(practice.userId, id)).state).toBe("closed");

			const result = await accept(practice, application.id, mission.revision);
			expect(result.status).toBe("confirmed");
			expect(await read(practice.userId, id)).toMatchObject({ state: "open", closedBy: null });
			expect(await codeOf(send(person.userId, id))).toBe("OK");

			await messages(practice.userId).close({ conversationId: id });
			expect((await read(person.userId, id)).closedBy).toBe("practice");
			await apply(person, await published(practice, { days: [day(40)] }));
			expect(await codeOf(send(practice.userId, id))).toBe("OK");
		});

		it("lets nothing in after it, whoever was writing at that moment", async () => {
			const { practice, person, id } = await met("race");
			for (let round = 0; round < 8; round += 1) {
				const before = (await read(person.userId, id)).messages[0]?.number ?? 0;
				const codes = await Promise.all([
					codeOf(send(person.userId, id)),
					codeOf(send(practice.userId, id)),
					codeOf(messages(practice.userId).close({ conversationId: id })),
					codeOf(messages(person.userId).close({ conversationId: id })),
					codeOf(send(person.userId, id)),
				]);
				const sent = codes.filter((code) => code === "OK").length - 2;
				expect(codes.filter((code) => code === "CONVERSATION_CLOSED")).toHaveLength(3 - sent);
				const now = await read(person.userId, id);
				expect(now.state).toBe("closed");
				expect(now.messages[0]?.number ?? 0).toBe(before + sent);
				expect(await codeOf(send(person.userId, id))).toBe("CONVERSATION_CLOSED");
				await db
					.update(locumConversations)
					.set({ closedAt: null, closedBy: null })
					.where(eq(locumConversations.id, id));
			}
		});
	});

	it("reports a conversation to the administrators, without its messages", async () => {
		const { practice, person, id } = await met("report");
		await send(practice.userId, id, SECRET);
		limits.keys.length = 0;
		await messages(person.userId).report({
			conversationId: id,
			text: "Des propos fictifs déplacés.",
		});
		expect(limits.keys).toEqual([`locum-report:${person.userId}`]);
		const report = (await reportQueue(db, "open")).find((row) => row.kind === "conversation");
		expect(report).toMatchObject({ lastName: "Exemple-report" });
		const [stored] = await db
			.select()
			.from(reports)
			.where(eq(reports.id, report?.id ?? ""));
		expect(stored?.contentEnc).not.toContain("fictifs");
		expect(await readReport(db, { id: report?.id ?? "", adminId: "admin" })).toMatchObject({
			message: "Des propos fictifs déplacés.",
			contact: `${person.userId}@example.test`,
		});
	});

	describe("when someone leaves", () => {
		it("erases what a locum wrote with their account, and leaves the practice its own", async () => {
			const { practice, person, id } = await met("gone");
			await send(person.userId, id, SECRET);
			await send(practice.userId, id, "Merci.");
			const exported = (await exportAccount(db, person.userId)).locum.messages;
			expect(exported).toEqual({
				written: [
					expect.objectContaining({
						conversationId: id,
						as: "locum",
						text: SECRET,
						deletedAt: null,
					}),
				],
				receivedAsLocum: 1,
			});

			await deleteAccount(db, storage, {
				userId: person.userId,
				practices: {},
				nowMs: clock.now,
			});
			const left = await read(practice.userId, id);
			expect(left).toMatchObject({ state: "left", other: null });
			expect(left.messages).toMatchObject([
				{ text: "Merci.", mine: true },
				{ text: null, author: null, side: "locum" },
			]);
			expect(await codeOf(send(practice.userId, id))).toBe("CONVERSATION_CLOSED");
			// The alert that named them is gone, and so is what they had read.
			expect(await alerts(practice.userId)).toEqual([]);
			expect(
				(await messages(practice.userId).ofPractice({ organizationId: practice.orgId })).items,
			).toEqual([expect.objectContaining({ id, other: null, unread: 0 })]);

			// Nobody is left to read it once the practice goes too.
			await deleteAccount(db, storage, {
				userId: practice.userId,
				practices: {},
				nowMs: clock.now,
			});
			expect(
				await db.select().from(locumConversations).where(eq(locumConversations.id, id)),
			).toEqual([]);
			expect(
				await db.select().from(locumMessages).where(eq(locumMessages.conversationId, id)),
			).toEqual([]);
		});

		it("does the same for a locum who loses their page", async () => {
			const { practice, person, id } = await met("page-lost");
			await send(person.userId, id, SECRET);
			await db.transaction((tx) =>
				eraseLocumProfile(tx, {
					userId: person.userId,
					cause: "page_transferred",
					nowMs: clock.now,
				}),
			);
			expect(await read(practice.userId, id)).toMatchObject({
				state: "left",
				messages: [{ text: null, author: null }],
			});
			expect(await codeOf(read(person.userId, id))).toBe("NOT_FOUND");
		});

		it("erases what a practice wrote when it closes, whoever wrote it", async () => {
			const { practice, person, application, id } = await met("shut");
			const assistant = await join(practice, "assistant");
			await send(assistant, id, SECRET);
			await send(person.userId, id, "Merci.");
			await deleteAccount(db, storage, {
				userId: practice.userId,
				practices: { [practice.orgId]: { kind: "close" } },
				nowMs: clock.now,
			});
			expect(await read(person.userId, id)).toMatchObject({
				state: "left",
				other: null,
				messages: [{ text: "Merci." }, { text: null, author: null, side: "practice" }],
			});
			expect((await messages(person.userId).mine({})).items).toHaveLength(1);
			expect(await codeOf(read(assistant, id))).toBe("NOT_FOUND");
			expect(
				await codeOf(messages(person.userId).open({ link: "application", id: application.id })),
			).toBe("NOT_FOUND");
		});

		it("erases only its author's when the practice goes on without them", async () => {
			const { practice, person, id } = await met("handed");
			const colleague = await join(practice, "practitioner");
			await send(practice.userId, id, SECRET);
			await send(colleague, id, "Je prends la suite.");
			await messages(practice.userId).read({ conversationId: id, upTo: 2 });
			await deleteAccount(db, storage, {
				userId: practice.userId,
				practices: { [practice.orgId]: { kind: "transfer", memberUserId: colleague } },
				nowMs: clock.now,
			});
			const seen = await read(person.userId, id);
			expect(seen.state).toBe("open");
			expect(seen.messages).toMatchObject([
				{ text: "Je prends la suite.", author: colleague },
				{ text: null, author: null },
			]);
			expect(
				await db
					.select()
					.from(locumConversationReads)
					.where(eq(locumConversationReads.userId, practice.userId)),
			).toEqual([]);
			expect(await codeOf(send(person.userId, id))).toBe("OK");
		});

		it("leaves no text behind a message sent while its author leaves", async () => {
			const { practice, person, id } = await met("last-word");
			await Promise.allSettled([
				send(person.userId, id, SECRET),
				send(person.userId, id, SECRET),
				deleteAccount(db, storage, { userId: person.userId, practices: {}, nowMs: clock.now }),
				send(person.userId, id, SECRET),
			]);
			const rows = await db
				.select()
				.from(locumMessages)
				.where(eq(locumMessages.conversationId, id));
			expect(rows.filter((row) => row.bodyEnc !== null || row.authorUserId !== null)).toEqual([]);
			expect((await read(practice.userId, id)).state).toBe("left");
		});
	});

	it("keeps a conversation for the retention after its last message, then deletes it", async () => {
		const { person, id } = await met("retention");
		await send(person.userId, id);
		clock.now = start + 300 * DAY;
		await send(person.userId, id);
		clock.now = start + 1000 * DAY;
		await runLocumJob(db, clock.now);
		// The mission went with its application; what was written last is not two years old.
		expect((await read(person.userId, id)).messages).toHaveLength(2);
		clock.now = start + 1035 * DAY;
		expect((await runLocumJob(db, clock.now)).conversations).toBeGreaterThanOrEqual(1);
		expect(await codeOf(read(person.userId, id))).toBe("NOT_FOUND");
		expect(
			await db.select().from(locumMessages).where(eq(locumMessages.conversationId, id)),
		).toEqual([]);
	});
});
