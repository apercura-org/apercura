/**
 * Messages between professionals against a real, migrated database (DATABASE_URL_TEST): who may be
 * found and written to, the request and its answers, blocks, limits, what each side is told and
 * never is, two people writing at once, the one inbox over both modules, and what is left when
 * someone leaves, loses their page, or after the retention. Synthetic data only, in a database of
 * its own (it runs global jobs). Skipped when the variable is unset.
 */
import { randomBytes, randomUUID } from "node:crypto";
import { createDb, type Database } from "@apercura/db";
import {
	claimChecks,
	claims,
	locumConversations,
	locumMessages,
	member,
	messagingConversations,
	messagingMessages,
	messagingSettings,
	notifications,
	user,
} from "@apercura/db/schema";
import { and, eq, sql } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { consumeRateLimit } from "~/server/rate-limit";
import { isolatedDatabase } from "~/test/isolated-database";
import { locumWorld, type Person } from "~/test/locum-world";
import { createCallerFactory } from "~/trpc/init";
import { messagingRouter } from "~/trpc/routers/messaging";
import { openingsRouter } from "~/trpc/routers/openings";

const url = process.env.DATABASE_URL_TEST;
process.env.FEATURE_MESSAGING = "true";
process.env.FEATURE_LOCUM = "true";
process.env.FEATURE_OPENINGS = "true";
process.env.FEATURE_NOTIFICATIONS = "true";
const oldKey = `old:${randomBytes(32).toString("base64")}`;
const newKey = `new:${randomBytes(32).toString("base64")}`;
process.env.ENCRYPTION_KEYS = oldKey;
process.env.ENCRYPTION_ACTIVE_KEY = "old";
process.env.BLIND_INDEX_KEY ??= randomBytes(32).toString("base64");

const DAY = 86_400_000;
const SECRET = "Le code du portail est 4271B";

const createCaller = createCallerFactory(messagingRouter);
const createOpenings = createCallerFactory(openingsRouter);

describe.skipIf(!url)(
	"messages between professionals (database)",
	{ timeout: 60_000 },
	async () => {
		const { deleteAccount, exportAccount } = await import("~/server/account/service");
		const { approveClaim } = await import("~/server/claims/service");
		const { readReport, reportQueue } = await import("~/server/gdpr/service");
		const { rotateKeys } = await import("~/server/keys/rotation");
		const { releasePage } = await import("~/server/profile/release");
		const { memoryDriver } = await import("~/server/storage");
		const { runMessagingJob } = await import("./lifecycle");

		const database = isolatedDatabase("messaging");
		let db: Database;
		const world = locumWorld(() => db);
		const { clock, codeOf, addUser, practitioner, contextOf } = world;
		const start = clock.now;
		/** The real limiter, for the tests of the limits only. */
		let limited = false;
		const storage = memoryDriver();

		beforeAll(async () => {
			db = createDb({ url: await database.create(), max: 8 });
		}, 60_000);
		afterAll(async () => {
			await db?.close();
			await database.drop();
		});
		afterEach(() => {
			process.env.FEATURE_MESSAGING = "true";
			process.env.FEATURE_LOCUM = "true";
			process.env.ENCRYPTION_KEYS = oldKey;
			process.env.ENCRYPTION_ACTIVE_KEY = "old";
			limited = false;
			clock.now = start;
		});

		const as = (userId: string) =>
			createCaller({
				...contextOf(userId),
				rateLimit: (key, rule) =>
					limited ? consumeRateLimit(db, key, rule) : Promise.resolve(true),
			});
		const slugOf = (person: Person) => `camille-${person.userId}`;
		const write = (from: Person, to: Person, text = "Bonjour.") =>
			as(from.userId).start({ slug: slugOf(to), text });
		const read = (person: { userId: string }, conversationId: string) =>
			as(person.userId).get({ conversationId });
		const stateOf = async (person: Person, conversationId: string) =>
			(await read(person, conversationId)).state;
		const send = (person: { userId: string }, conversationId: string, text = "Entendu.") =>
			as(person.userId).send({ conversationId, text });
		const found = async (person: Person, q: string) =>
			(await as(person.userId).search({ q })).map((row) => row.slug);
		const alerts = (userId: string) =>
			db
				.select({
					kind: notifications.kind,
					params: notifications.params,
					path: notifications.path,
					readAt: notifications.readAt,
				})
				.from(notifications)
				.where(and(eq(notifications.userId, userId), eq(notifications.topic, "messages")))
				.orderBy(notifications.createdAt);
		const conversationsOf = (a: Person, b: Person) =>
			db.execute<{ id: string; status: string }>(sql`
			select id, status from messaging.conversations
			where (requester_user_id, recipient_user_id) in ((${a.userId}, ${b.userId}), (${b.userId}, ${a.userId}))
		`);

		/** Two people whose request waits for the second one's answer. */
		async function asked(label: string) {
			const asker = await practitioner(`${label}-a`);
			const other = await practitioner(`${label}-b`);
			const { conversationId: id } = await write(asker, other);
			return { asker, other, id };
		}
		/** Two people who write to each other. */
		async function open(label: string) {
			const pair = await asked(label);
			await as(pair.other.userId).accept({ conversationId: pair.id });
			return pair;
		}
		const close = (person: Person) =>
			deleteAccount(db, storage, { userId: person.userId, practices: {}, nowMs: clock.now });

		it("answers NOT_FOUND to everything while the feature is off", async () => {
			const { asker, other, id } = await open("off");
			process.env.FEATURE_MESSAGING = "false";
			const caller = as(asker.userId);
			const conversation = { conversationId: id };
			const calls = [
				caller.inbox({}),
				caller.towns({ q: "Ville" }),
				caller.search({ q: "Exemple" }),
				caller.colleague({ slug: slugOf(other) }),
				caller.start({ slug: slugOf(other), text: "Bonjour." }),
				caller.get(conversation),
				caller.send({ ...conversation, text: "Bonjour." }),
				caller.remove({ messageId: randomUUID() }),
				caller.read({ ...conversation, upTo: 1 }),
				caller.accept(conversation),
				caller.decline(conversation),
				caller.block(conversation),
				caller.unblock(conversation),
				caller.report({ ...conversation, text: "Bonjour." }),
				caller.settings(),
				caller.saveSettings({ acceptsRequests: false }),
				caller.openingContacts({ openingId: randomUUID() }),
				caller.openFromAnswer({ answerId: randomUUID() }),
			];
			expect(new Set(await Promise.all(calls.map(codeOf)))).toEqual(
				new Set(["MESSAGING_DISABLED"]),
			);
		});

		describe("the first message", () => {
			it("asks, and its author waits for the answer", async () => {
				const { asker, other, id } = await asked("ask");
				expect(await read(asker, id)).toMatchObject({
					state: "waiting",
					other: { name: "Camille Exemple-ask-b", slug: slugOf(other) },
					messages: [{ mine: true, text: "Bonjour." }],
				});
				expect(await read(other, id)).toMatchObject({
					state: "request",
					messages: [{ mine: false, author: "Camille Exemple-ask-a", text: "Bonjour." }],
				});
				expect(await codeOf(send(asker, id))).toBe("ALREADY_ASKED");
				expect(await codeOf(write(asker, other))).toBe("ALREADY_ASKED");
				expect((await read(other, id)).messages).toHaveLength(1);
				expect(await alerts(other.userId)).toEqual([
					{
						kind: "message_request",
						params: { sender: "Camille Exemple-ask-a" },
						path: `/pro/messagerie/${id}`,
						readAt: null,
					},
				]);
			});

			it("is one conversation when both write at the same moment", async () => {
				for (let round = 0; round < 8; round += 1) {
					const a = await practitioner(`both-a${round}`);
					const b = await practitioner(`both-b${round}`);
					const [one, two] = await Promise.all([write(a, b, "De A."), write(b, a, "De B.")]);
					expect(one.conversationId).toBe(two.conversationId);
					expect([...(await conversationsOf(a, b))]).toEqual([
						{ id: one.conversationId, status: "open" },
					]);
					const { state, messages } = await read(a, one.conversationId);
					expect(state).toBe("open");
					expect(messages.map(({ text }) => text).sort()).toEqual(["De A.", "De B."]);
					expect(messages.map(({ number }) => number)).toEqual([2, 1]);
				}
			});

			it("is sent once, however many times at once", async () => {
				const a = await practitioner("twice-a");
				const b = await practitioner("twice-b");
				const codes = await Promise.all([1, 2, 3].map(() => codeOf(write(a, b))));
				expect(codes.sort()).toEqual(["ALREADY_ASKED", "ALREADY_ASKED", "OK"]);
				expect([...(await conversationsOf(a, b))]).toMatchObject([{ status: "pending" }]);
			});

			it("is accepted by the button, which the sender is told, or by answering", async () => {
				const { asker, other, id } = await open("accept");
				expect(await stateOf(asker, id)).toBe("open");
				expect(await stateOf(other, id)).toBe("open");
				expect(await alerts(asker.userId)).toMatchObject([
					{ kind: "message_request_accepted", params: { sender: "Camille Exemple-accept-b" } },
				]);
				// Twice at once, or again: nothing more.
				await as(other.userId).accept({ conversationId: id });
				expect(await alerts(asker.userId)).toHaveLength(1);
				expect(await codeOf(as(other.userId).decline({ conversationId: id }))).toBe("ALREADY_OPEN");
				expect(await codeOf(send(asker, id))).toBe("OK");

				const answered = await asked("answer");
				await send(answered.other, answered.id);
				expect(await stateOf(answered.asker, answered.id)).toBe("open");
				expect(await alerts(answered.asker.userId)).toMatchObject([{ kind: "message_received" }]);
				// Only the one who was written to accepts.
				const own = await asked("own");
				expect(await codeOf(as(own.asker.userId).accept({ conversationId: own.id }))).toBe(
					"CONVERSATION_CLOSED",
				);
			});

			it("declined, tells its author nothing: they go on waiting and cannot ask again", async () => {
				const { asker, other, id } = await asked("decline");
				const before = await read(asker, id);
				await as(other.userId).decline({ conversationId: id });
				await as(other.userId).decline({ conversationId: id });
				expect(await read(asker, id)).toEqual(before);
				expect((await as(asker.userId).inbox({})).items).toMatchObject([{ id, state: "waiting" }]);
				expect(await alerts(asker.userId)).toEqual([]);
				expect(await codeOf(send(asker, id))).toBe("ALREADY_ASKED");
				expect(await codeOf(write(asker, other))).toBe("ALREADY_ASKED");
				const exported = (await exportAccount(db, asker.userId)).messaging;
				expect(exported.conversations).toMatchObject([{ state: "waiting" }]);
				expect(await stateOf(other, id)).toBe("declined");
				// Their alert is settled, and they may still change their mind.
				expect((await alerts(other.userId))[0]?.readAt).not.toBeNull();
				await as(other.userId).accept({ conversationId: id });
				expect(await stateOf(asker, id)).toBe("open");
			});
		});

		describe("a block", () => {
			it("stops both sides, and only its author undoes it", async () => {
				const { asker, other, id } = await open("block");
				await as(asker.userId).block({ conversationId: id });
				expect(await stateOf(asker, id)).toBe("blocked");
				expect(await stateOf(other, id)).toBe("closed");
				expect(await codeOf(send(asker, id))).toBe("CONVERSATION_CLOSED");
				expect(await codeOf(send(other, id))).toBe("CONVERSATION_CLOSED");
				expect(await codeOf(write(other, asker))).toBe("CONVERSATION_CLOSED");
				// The other side's "unblock" undoes its own block only.
				await as(other.userId).unblock({ conversationId: id });
				expect(await stateOf(other, id)).toBe("closed");
				expect(await found(asker, "Exemple-block-b")).toEqual([]);
				expect(await found(other, "Exemple-block-a")).toEqual([]);

				await as(other.userId).block({ conversationId: id });
				await as(asker.userId).unblock({ conversationId: id });
				expect(await stateOf(asker, id)).toBe("closed");
				await as(other.userId).unblock({ conversationId: id });
				expect(await stateOf(asker, id)).toBe("open");
				expect(await codeOf(send(other, id))).toBe("OK");
				expect(await found(asker, "Exemple-block-b")).toEqual([slugOf(other)]);
			});

			it("put on a request, looks like no answer to its author", async () => {
				const { asker, other, id } = await asked("block-request");
				const before = await read(asker, id);
				await as(other.userId).block({ conversationId: id });
				expect(await read(asker, id)).toEqual(before);
				expect(await codeOf(send(asker, id))).toBe("ALREADY_ASKED");
				await as(other.userId).unblock({ conversationId: id });
				expect(await stateOf(other, id)).toBe("request");
			});

			it("lets nothing in after it, whoever was writing at that moment", async () => {
				const { asker, other, id } = await open("block-race");
				const codes = await Promise.all([
					codeOf(send(other, id)),
					codeOf(as(asker.userId).block({ conversationId: id })),
					codeOf(send(other, id)),
					codeOf(send(other, id)),
				]);
				expect(codes[1]).toBe("OK");
				const sent = codes.filter((code, index) => index !== 1 && code === "OK").length;
				expect((await read(asker, id)).messages).toHaveLength(1 + sent);
				expect(await codeOf(send(other, id))).toBe("CONVERSATION_CLOSED");
			});
		});

		it("stops first messages when the person turns them off, and nothing else", async () => {
			const { asker, other, id } = await open("opt-out");
			const stranger = await practitioner("opt-out-c");
			expect(await as(other.userId).settings()).toEqual({ acceptsRequests: true });
			await as(other.userId).saveSettings({ acceptsRequests: false });
			expect(await as(other.userId).settings()).toEqual({ acceptsRequests: false });
			expect(await found(stranger, "Exemple-opt-out-b")).toEqual([]);
			expect(await codeOf(write(stranger, other))).toBe("UNAVAILABLE");
			expect(await codeOf(as(stranger.userId).colleague({ slug: slugOf(other) }))).toBe(
				"UNAVAILABLE",
			);
			// What is open goes on, and they still write to others.
			expect(await codeOf(send(asker, id))).toBe("OK");
			expect(await codeOf(write(other, stranger))).toBe("OK");
			await as(other.userId).saveSettings({ acceptsRequests: true });
			expect(await found(stranger, "Exemple-opt-out-b")).toEqual([slugOf(other)]);
		});

		describe("the search", () => {
			it("finds by the start of each word, accents aside, and prints the public page", async () => {
				const me = await practitioner("seeker");
				const other = await practitioner("Éléonore", {
					profession: "40",
					listing: "chirurgien-dentiste",
				});
				await db.$client`
				UPDATE directory.practitioners SET primary_place_id = ${other.placeId}
				WHERE id = ${other.practitionerId}
			`;
				const [row] = await as(me.userId).search({ q: "eleo cam" });
				expect(row).toEqual({
					name: "Camille Exemple-Éléonore",
					slug: slugOf(other),
					listingSlug: "chirurgien-dentiste",
					town: "Ville-Éléonore",
				});
				const search = as(me.userId).search;
				expect(await search({ q: "eleonore", professionCode: "40" })).toHaveLength(1);
				expect(await search({ q: "eleonore", professionCode: "10" })).toEqual([]);
				expect(await search({ q: "eleonore", placeId: other.placeId })).toHaveLength(1);
				expect(await search({ q: "eleonore", placeId: me.placeId })).toEqual([]);
				expect(await search({ q: "leonore" })).toEqual([]);
				// Two characters typed, one once written as names are compared; and nothing but marks.
				expect(await search({ q: "é-" })).toEqual([]);
				expect(await search({ q: "%%" })).toEqual([]);
			});

			it("never returns who cannot be written to, and the composer says the same of them all", async () => {
				const me = await practitioner("hidden-me");
				const self = await found(me, "Exemple-hidden-me");
				expect(self).toEqual([]);
				const set = (person: Person, change: ReturnType<typeof sql>) =>
					db.execute(
						sql`update directory.practitioners set ${change} where id = ${person.practitionerId}`,
					);
				const cases: Record<string, (person: Person) => Promise<unknown>> = {
					withheld: (person) => set(person, sql`withheld_at = now()`),
					removed: (person) => set(person, sql`status = 'removed'`),
					abroad: (person) => set(person, sql`country = 'BE'`),
					establishment: (person) => set(person, sql`id_scheme = 'FR-FINESS'`),
					unclaimed: (person) =>
						db.update(claims).set({ status: "superseded" }).where(eq(claims.userId, person.userId)),
					"not-owner": (person) =>
						db.update(member).set({ role: "practitioner" }).where(eq(member.userId, person.userId)),
					frozen: (person) =>
						db.update(user).set({ frozenAt: new Date() }).where(eq(user.id, person.userId)),
				};
				for (const [label, hide] of Object.entries(cases)) {
					const other = await practitioner(`hidden-${label}`);
					expect(await found(me, `Exemple-hidden-${label}`), label).toEqual([slugOf(other)]);
					await hide(other);
					expect(await found(me, `Exemple-hidden-${label}`), label).toEqual([]);
					expect(await codeOf(write(me, other)), label).toBe("UNAVAILABLE");
					// Nor do they take part themselves.
					expect(await codeOf(as(other.userId).search({ q: "Exemple" })), label).toBe(
						"NOT_ELIGIBLE",
					);
					expect(await codeOf(write(other, me)), label).toBe("NOT_ELIGIBLE");
				}
				expect(await codeOf(write(me, me))).toBe("UNAVAILABLE");
				expect(await codeOf(as(me.userId).colleague({ slug: "nobody" }))).toBe("UNAVAILABLE");
			});

			it("returns 20 people at most, a student and a member of a team none", async () => {
				const me = await practitioner("many-me");
				for (let index = 0; index < 21; index += 1) await practitioner(`many${index}`);
				expect(await found(me, "Exemple many")).toHaveLength(20);
				expect(await codeOf(as(await addUser("student")).search({ q: "Exemple" }))).toBe(
					"NOT_ELIGIBLE",
				);
			});
		});

		it("is for its two people only: not a third, an administrator, nor a former owner", async () => {
			const { asker, other, id } = await open("private");
			const third = await practitioner("private-c");
			const admin = await practitioner("private-admin");
			await db.update(user).set({ isPlatformAdmin: true }).where(eq(user.id, admin.userId));
			const assistant = await addUser("private-assistant");
			await db.insert(member).values({
				id: randomUUID(),
				organizationId: other.orgId,
				userId: assistant,
				role: "assistant",
			});
			const [message] = (await read(other, id)).messages;
			for (const userId of [third.userId, admin.userId, assistant]) {
				const conversation = { conversationId: id };
				const caller = as(userId);
				const calls = [
					caller.get(conversation),
					caller.send({ ...conversation, text: "Bonjour." }),
					caller.read({ ...conversation, upTo: 1 }),
					caller.accept(conversation),
					caller.decline(conversation),
					caller.block(conversation),
					caller.unblock(conversation),
					caller.report({ ...conversation, text: "Bonjour." }),
					caller.remove({ messageId: message?.id ?? "" }),
				];
				expect(new Set(await Promise.all(calls.map(codeOf)))).toEqual(new Set(["NOT_FOUND"]));
			}
			// The other side's message is not the reader's to delete either.
			expect(await codeOf(as(other.userId).remove({ messageId: message?.id ?? "" }))).toBe(
				"NOT_FOUND",
			);

			// A former owner: someone else now runs the practice of the page.
			await db.update(member).set({ role: "assistant" }).where(eq(member.userId, other.userId));
			expect(await codeOf(read(other, id))).toBe("NOT_FOUND");
			expect(await codeOf(send(other, id))).toBe("NOT_FOUND");
			expect(await read(asker, id)).toMatchObject({
				state: "left",
				other: null,
				messages: [{ text: "Bonjour." }],
			});
			expect(await codeOf(send(asker, id))).toBe("CONVERSATION_CLOSED");
		});

		it("holds people to the limits the documentation gives", async () => {
			const { asker, other, id } = await open("limits");
			limited = true;
			for (let index = 0; index < 10; index += 1) {
				const colleague = await practitioner(`limit${index}`);
				expect(await codeOf(write(asker, colleague))).toBe("OK");
			}
			const last = await practitioner("limit-last");
			expect(await codeOf(write(asker, last))).toBe("TOO_MANY_REQUESTS");
			// A conversation that exists is no new request. The hour holds 60 messages, those included.
			for (let index = 0; index < 49; index += 1) await send(asker, id);
			expect(await codeOf(send(asker, id))).toBe("TOO_MANY_REQUESTS");
			expect(await codeOf(send(other, id))).toBe("OK");
			const report = () => as(other.userId).report({ conversationId: id, text: "Fictif." });
			for (let index = 0; index < 5; index += 1) await report();
			expect(await codeOf(report())).toBe("TOO_MANY_REQUESTS");
			expect(await codeOf(send(other, id, "a".repeat(2000)))).toBe("OK");
			expect(await codeOf(send(other, id, "a".repeat(2001)))).not.toBe("OK");
			expect(await codeOf(send(other, id, "  \n "))).not.toBe("OK");
		});

		it("pages the messages, and counts what is unread until it is read", async () => {
			const { asker, other, id } = await open("read");
			for (let index = 2; index <= 33; index += 1) await send(asker, id, `Message ${index}`);
			const first = await read(other, id);
			expect(first.messages).toHaveLength(30);
			const second = await as(other.userId).get({
				conversationId: id,
				cursor: first.nextCursor,
			});
			expect(second.messages.map(({ number }) => number)).toEqual([3, 2, 1]);
			expect(second.nextCursor).toBeNull();

			const unread = async () => (await as(other.userId).inbox({})).items[0]?.unread;
			expect(await unread()).toBe(33);
			// One alert for all of them, the request's: they have not read it yet.
			expect(await alerts(other.userId)).toHaveLength(1);
			await as(other.userId).read({ conversationId: id, upTo: 20 });
			expect(await unread()).toBe(13);
			expect((await alerts(other.userId))[0]?.readAt).toBeNull();
			await as(other.userId).read({ conversationId: id, upTo: 999 });
			await as(other.userId).read({ conversationId: id, upTo: 1 });
			expect(await unread()).toBe(0);
			expect((await alerts(other.userId))[0]?.readAt).not.toBeNull();
			await send(asker, id);
			await send(asker, id);
			expect((await alerts(other.userId)).map(({ kind }) => kind)).toEqual([
				"message_request",
				"message_received",
			]);

			const [own] = (await read(asker, id)).messages;
			await as(asker.userId).remove({ messageId: own?.id ?? "" });
			expect((await read(other, id)).messages[0]).toMatchObject({ text: null, mine: false });
			expect(await unread()).toBe(1);
		});

		it("never stores nor tells the text in clear, and moves it to a new master key", async () => {
			const { asker, other, id } = await open("secret");
			await send(asker, id, SECRET);
			await as(other.userId).report({ conversationId: id, text: "Un signalement fictif." });
			const stored = await db.execute(sql`
			select to_jsonb(x)::text as row from messaging.messages x
			union all select to_jsonb(n)::text from directory.notifications n
			union all select to_jsonb(r)::text from directory.reports r
		`);
			expect(JSON.stringify([...stored])).not.toContain("4271B");
			const reported = (await reportQueue(db, "open")).at(-1);
			expect(reported).toMatchObject({
				kind: "conversation",
				practitionerId: asker.practitionerId,
			});
			const content = await readReport(db, { id: reported?.id ?? "", adminId: "admin" });
			expect(JSON.stringify(content)).toContain("Un signalement fictif.");
			expect(JSON.stringify(content)).toContain(`${other.userId}@example.test`);
			expect(JSON.stringify(content)).not.toContain("4271B");

			process.env.ENCRYPTION_KEYS = `${oldKey},${newKey}`;
			process.env.ENCRYPTION_ACTIVE_KEY = "new";
			expect((await rotateKeys(db, null)).texts).toBeGreaterThanOrEqual(2);
			expect((await rotateKeys(db, null)).texts).toBe(0);
			process.env.ENCRYPTION_KEYS = newKey;
			expect((await read(other, id)).messages[0]?.text).toBe(SECRET);
			// The tests that follow read and write under the old key.
			process.env.ENCRYPTION_KEYS = `${oldKey},${newKey}`;
			process.env.ENCRYPTION_ACTIVE_KEY = "old";
			await rotateKeys(db, null);
		});

		describe("the inbox", () => {
			/** Every page of it, one after the other. */
			async function pages(userId: string) {
				const items = [];
				let cursor: Awaited<ReturnType<ReturnType<typeof as>["inbox"]>>["nextCursor"] = null;
				do {
					const page = await as(userId).inbox({ cursor });
					expect(page.items.length).toBeLessThanOrEqual(20);
					items.push(...page.items);
					cursor = page.nextCursor;
				} while (cursor);
				return items;
			}

			it("lists both modules in one order, page after page, without a gap nor a repeat", async () => {
				const me = await world.locum("inbox-me");
				const [profile] = await db.execute<{ id: string }>(
					sql`select id from locum.profiles where user_id = ${me.userId}`,
				);
				const expected: { id: string; at: number; request: boolean }[] = [];
				// 45 conversations of each module: two thirds share their date, across modules too.
				for (let index = 0; index < 45; index += 1) {
					const at = new Date(start - Math.floor(index / 3) * 60_000);
					const other = await practitioner(`inbox${index}`);
					const request = index % 9 === 0;
					const [direct] = await db
						.insert(messagingConversations)
						.values({
							requesterUserId: other.userId,
							recipientUserId: me.userId,
							status: request ? "pending" : "open",
							lastNumber: 1,
							lastMessageAt: at,
						})
						.returning({ id: messagingConversations.id });
					// As a locum, then as the one who runs a practice.
					const [locum] = await db
						.insert(locumConversations)
						.values({
							organizationId: other.orgId,
							profileId: profile?.id ?? "",
							lastNumber: 1,
							lastMessageAt: at,
						})
						.returning({ id: locumConversations.id });
					expected.push({ id: direct?.id ?? "", at: at.getTime(), request });
					expected.push({ id: locum?.id ?? "", at: at.getTime(), request: false });
				}
				const passing = await world.locum("inbox-passing");
				const [theirs] = await db.execute<{ id: string }>(
					sql`select id from locum.profiles where user_id = ${passing.userId}`,
				);
				const at = new Date(start - 60_000);
				const [ofPractice] = await db
					.insert(locumConversations)
					.values({
						organizationId: me.orgId,
						profileId: theirs?.id ?? "",
						lastNumber: 1,
						lastMessageAt: at,
					})
					.returning({ id: locumConversations.id });
				await db.insert(locumMessages).values({
					conversationId: ofPractice?.id ?? "",
					number: 1,
					side: "locum",
					bodyEnc: "x",
				});
				expected.push({ id: ofPractice?.id ?? "", at: at.getTime(), request: false });

				const items = await pages(me.userId);
				expected.sort(
					(a, b) => Number(b.request) - Number(a.request) || b.at - a.at || (a.id < b.id ? 1 : -1),
				);
				expect(items.map(({ id }) => id)).toEqual(expected.map(({ id }) => id));
				expect(items.slice(0, 5).map(({ state }) => state)).toEqual(Array(5).fill("request"));
				expect(items.find(({ id }) => id === ofPractice?.id)).toMatchObject({
					module: "locum",
					name: "Camille Exemple-inbox-passing",
					unread: 1,
				});

				process.env.FEATURE_LOCUM = "false";
				const direct = await pages(me.userId);
				expect(direct).toHaveLength(45);
				expect(new Set(direct.map(({ module }) => module))).toEqual(new Set(["direct"]));
			});

			it("shows someone without a page what they write about replacements, and nothing else", async () => {
				const practice = await practitioner("team");
				const person = await world.locum("team-locum");
				const mission = await world.published(practice);
				const { id: applicationId } = await world.apply(person, mission);
				const assistant = await addUser("team-assistant");
				await db.insert(member).values({
					id: randomUUID(),
					organizationId: practice.orgId,
					userId: assistant,
					role: "assistant",
				});
				const messages = world.as(person.userId).messages;
				const { id } = await messages.open({ link: "application", id: applicationId });
				await messages.send({ conversationId: id, text: "Bonjour." });
				await write(person, practice);
				expect((await as(assistant).inbox({})).items).toMatchObject([{ id, module: "locum" }]);
				expect((await as(practice.userId).inbox({})).items).toMatchObject([
					{ module: "direct", state: "request", unread: 1 },
					{ id, module: "locum", unread: 1 },
				]);
				expect((await as(await addUser("nobody")).inbox({})).items).toEqual([]);
			});
		});

		describe("from an opening", () => {
			const openings = (userId: string) => createOpenings(contextOf(userId));
			async function answered(label: string, showName: boolean) {
				const practice = await practitioner(`${label}-practice`);
				const reader = await practitioner(`${label}-reader`);
				const organizationId = practice.orgId;
				const draft = await openings(practice.userId).ofPractice.create({
					organizationId,
					data: {
						siteId: practice.siteId,
						kind: showName ? "collaboration" : "succession",
						available: null,
						daysPerWeek: null,
						description: "Deux salles.",
						software: null,
						secretariat: false,
						homeVisits: false,
						monthlyFeeCents: null,
						feePercent: null,
						isPublic: false,
						showName,
					},
				});
				await openings(practice.userId).ofPractice.show({
					organizationId,
					openingId: draft.id,
					revision: draft.revision,
					event: "publish",
				});
				const { id } = await openings(reader.userId).answers.send({
					openingId: draft.id,
					message: "Je souhaite en parler.",
				});
				const accept = () =>
					openings(practice.userId).ofPractice.accept({ organizationId, answerId: id });
				return { practice, reader, openingId: draft.id, answerId: id, accept };
			}
			const contacts = (person: Person, openingId: string) =>
				as(person.userId).openingContacts({ openingId });
			const openIt = (person: { userId: string }, answerId: string) =>
				as(person.userId).openFromAnswer({ answerId });

			it("an accepted contact opens the conversation without a request, for the two of them", async () => {
				const { practice, reader, openingId, answerId, accept } = await answered("contact", true);
				expect(await contacts(reader, openingId)).toEqual([]);
				expect(await codeOf(openIt(reader, answerId))).toBe("NOT_FOUND");
				await accept();
				const third = await practitioner("contact-third");
				expect(await contacts(third, openingId)).toEqual([]);
				expect(await codeOf(openIt(third, answerId))).toBe("NOT_FOUND");
				expect(await contacts(reader, openingId)).toEqual([answerId]);
				expect(await contacts(practice, openingId)).toEqual([answerId]);

				const [one, two] = await Promise.all([
					openIt(reader, answerId),
					openIt(practice, answerId),
				]);
				expect(one).toEqual(two);
				const id = one.conversationId;
				// Nothing written yet: no one is told, and no list shows it.
				expect((await as(practice.userId).inbox({})).items).toEqual([]);
				expect(await stateOf(reader, id)).toBe("open");
				await send(reader, id);
				await send(practice, id);
				await send(reader, id);
				expect((await as(practice.userId).inbox({})).items).toMatchObject([{ id, state: "open" }]);
			});

			it("overrules a pending request, never a block nor a refusal given since", async () => {
				const { practice, reader, answerId, accept } = await answered("settle", true);
				const { conversationId: id } = await write(reader, practice);
				clock.now = start + 1000;
				await accept();
				await openIt(reader, answerId);
				expect(await stateOf(reader, id)).toBe("open");
				await as(practice.userId).block({ conversationId: id });
				await openIt(reader, answerId);
				expect(await stateOf(reader, id)).toBe("closed");

				const other = await answered("refusal", true);
				await other.accept();
				const request = await write(other.reader, other.practice);
				clock.now = start + 2000;
				await as(other.practice.userId).decline({ conversationId: request.conversationId });
				await openIt(other.reader, other.answerId);
				expect(await stateOf(other.reader, request.conversationId)).toBe("waiting");
				await openIt(other.practice, other.answerId);
				expect(await stateOf(other.reader, request.conversationId)).toBe("open");
			});

			it("keeps the name an opening leaves out: only its practitioner may write first", async () => {
				const { practice, reader, openingId, answerId, accept } = await answered("unnamed", false);
				await accept();
				expect(await contacts(reader, openingId)).toEqual([]);
				expect(await codeOf(openIt(reader, answerId))).toBe("NOT_FOUND");
				expect(await contacts(practice, openingId)).toEqual([answerId]);
				expect(await codeOf(openIt(practice, answerId))).toBe("OK");
			});
		});

		describe("when someone leaves", () => {
			it("erases what they wrote and their name, and leaves the other side its own", async () => {
				const { asker, other, id } = await open("gone");
				await send(asker, id, SECRET);
				await send(other, id, "Merci.");
				const unanswered = await practitioner("gone-unanswered");
				clock.now = start + 1000;
				const { conversationId: alone } = await write(asker, unanswered);
				await as(asker.userId).saveSettings({ acceptsRequests: false });
				const { messaging } = await exportAccount(db, asker.userId);
				expect(messaging).toMatchObject({
					acceptsRequests: false,
					conversations: [
						{ id, with: "Camille Exemple-gone-b", openedByYou: true, state: "open", received: 1 },
						{ id: alone, state: "waiting", received: 0 },
					],
					written: [{ text: "Bonjour." }, { text: SECRET }, { conversationId: alone }],
				});
				expect(JSON.stringify(messaging)).not.toContain("Merci.");

				await close(asker);
				const left = await read(other, id);
				expect(left).toMatchObject({ state: "left", other: null });
				expect(left.messages).toMatchObject([
					{ text: "Merci.", mine: true },
					{ text: null, author: null },
					{ text: null, author: null },
				]);
				expect((await as(other.userId).inbox({})).items).toMatchObject([
					{ id, name: null, unread: 0 },
				]);
				expect(await codeOf(send(other, id))).toBe("CONVERSATION_CLOSED");
				expect(await alerts(other.userId)).toEqual([]);
				// Nobody answered there: nothing is worth keeping.
				expect(await codeOf(read(unanswered, alone))).toBe("NOT_FOUND");
				expect(await alerts(unanswered.userId)).toEqual([]);
				expect(
					await db
						.select()
						.from(messagingSettings)
						.where(eq(messagingSettings.userId, asker.userId)),
				).toEqual([]);

				await close(other);
				expect(
					await db.select().from(messagingConversations).where(eq(messagingConversations.id, id)),
				).toEqual([]);
				expect(
					await db.select().from(messagingMessages).where(eq(messagingMessages.conversationId, id)),
				).toEqual([]);
			});

			it("does the same for the side that was written to", async () => {
				const { asker, other, id } = await open("gone-recipient");
				await send(other, id, SECRET);
				await close(other);
				expect(await read(asker, id)).toMatchObject({
					state: "left",
					other: null,
					messages: [{ text: null }, { text: "Bonjour." }],
				});
				expect(await alerts(asker.userId)).toEqual([]);
			});

			it("leaves no text behind a message sent while its author leaves, nor a deadlock", async () => {
				for (let round = 0; round < 3; round += 1) {
					const { asker, other, id } = await open(`last-word${round}`);
					const results = await Promise.allSettled([
						send(asker, id, SECRET),
						send(other, id, "Merci."),
						close(asker),
						send(asker, id, SECRET),
						send(other, id, "Merci."),
					]);
					expect(results[2]?.status).toBe("fulfilled");
					const rows = await db
						.select()
						.from(messagingMessages)
						.where(eq(messagingMessages.conversationId, id));
					expect(
						rows.filter(
							(row) => row.side === "requester" && (row.bodyEnc !== null || row.authorUserId),
						),
					).toEqual([]);
				}
			});

			it("lets a person whose page was contested neither read nor write, and forgets their name", async () => {
				const { asker: impostor, other, id } = await open("contested");
				await send(impostor, id);
				const rightful = await addUser("rightful");
				const contest = randomUUID();
				await db.insert(claims).values({
					id: contest,
					practitionerId: impostor.practitionerId,
					userId: rightful,
					status: "in_review",
					contest: true,
					submittedAt: new Date(),
				});
				await db.insert(claimChecks).values([
					{ claimId: contest, method: "document", status: "passed", passedAt: new Date() },
					{ claimId: contest, method: "phone_callback", status: "passed", passedAt: new Date() },
				]);
				await approveClaim(db, contest, await addUser("contest-admin"), "contest");
				expect(await read(other, id)).toMatchObject({ state: "left", other: null });
				expect(await alerts(other.userId)).toEqual([]);
				expect(await codeOf(send(other, id))).toBe("CONVERSATION_CLOSED");
				expect(await codeOf(read(impostor, id))).toBe("NOT_FOUND");
				// The rightful owner starts with an empty inbox.
				expect((await as(rightful).inbox({})).items).toEqual([]);
				expect(await codeOf(as(rightful).get({ conversationId: id }))).toBe("NOT_FOUND");
			});

			it("stops a frozen account, and gives everything back when it is restored", async () => {
				const { asker, other, id } = await open("frozen");
				await db.update(user).set({ frozenAt: new Date() }).where(eq(user.id, other.userId));
				expect(await stateOf(asker, id)).toBe("left");
				expect(await codeOf(read(other, id))).toBe("NOT_FOUND");
				await db.update(user).set({ frozenAt: null }).where(eq(user.id, other.userId));
				expect(await stateOf(asker, id)).toBe("open");
			});

			it("does not hold back the purge of a removed practitioner", async () => {
				const { asker, other, id } = await open("suppressed");
				await db.$client`
				INSERT INTO directory.suppressions (country, id_scheme, national_id, reason)
				SELECT country, id_scheme, national_id, 'objection' FROM directory.practitioners
				WHERE id = ${other.practitionerId}
			`;
				// As an objection does: the page goes back to the registry, then out of it.
				await db.transaction((tx) => releasePage(tx, other.practitionerId));
				await db.$client`
				SELECT directory.purge_suppressed_practitioners(ARRAY[${other.practitionerId}]::integer[])
			`;
				const [page] = await db.$client`
				SELECT 1 FROM directory.practitioners WHERE id = ${other.practitionerId}
			`;
				expect(page).toBeUndefined();
				expect(await read(asker, id)).toMatchObject({
					state: "left",
					other: null,
					messages: [{ text: "Bonjour." }],
				});
				expect(await codeOf(read(other, id))).toBe("NOT_FOUND");
			});
		});

		it("deletes a conversation after the retention, and keeps only the block of a blocked one", async () => {
			const kept = await open("retention-kept");
			const quiet = await open("retention-quiet");
			const blocked = await open("retention-blocked");
			await as(blocked.other.userId).block({ conversationId: blocked.id });
			clock.now = start + 400 * DAY;
			await send(kept.asker, kept.id);
			process.env.FEATURE_MESSAGING = "false";
			expect(await runMessagingJob(db, start + 700 * DAY)).toEqual({ deleted: 0, messages: 0 });
			const result = await runMessagingJob(db, start + 735 * DAY);
			expect(result.deleted).toBeGreaterThanOrEqual(1);
			expect(result.messages).toBeGreaterThanOrEqual(1);
			process.env.FEATURE_MESSAGING = "true";
			expect((await read(kept.asker, kept.id)).messages).toHaveLength(2);
			expect(await codeOf(read(quiet.asker, quiet.id))).toBe("NOT_FOUND");
			expect(await read(blocked.other, blocked.id)).toMatchObject({
				state: "blocked",
				messages: [],
			});
			expect(await codeOf(write(blocked.asker, blocked.other))).toBe("CONVERSATION_CLOSED");
			// Whoever blocked still finds where to undo it, and the numbers go on.
			expect((await as(blocked.other.userId).inbox({})).items).toMatchObject([{ id: blocked.id }]);
			await as(blocked.other.userId).unblock({ conversationId: blocked.id });
			expect((await send(blocked.asker, blocked.id)).number).toBe(2);
		});
	},
);
