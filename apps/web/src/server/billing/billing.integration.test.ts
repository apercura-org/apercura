/**
 * Paid services end to end against a real, migrated database (DATABASE_URL_TEST) and a Stripe in
 * memory (`~/test/fake-stripe`): who may subscribe, what the events change whatever their order,
 * the cap under two uses at once, what reaches the meters when Stripe fails, and what a practice
 * that closes or changes hands leaves behind. Synthetic data only, in a database of its own (it
 * runs global jobs). Skipped when the variable is unset.
 */
import { randomUUID } from "node:crypto";
import { createDb, type Database } from "@apercura/db";
import {
	billingCustomers,
	billingEvents,
	billingSubscriptions,
	billingUsage,
	claimChecks,
	claims,
	member,
	notifications,
	practitioners,
} from "@apercura/db/schema";
import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
	FAKE_KEY,
	FAKE_PLANS,
	FAKE_WEBHOOK_SECRET,
	type FakeSubscription,
	fakeStripe,
	signature,
} from "~/test/fake-stripe";
import { isolatedDatabase } from "~/test/isolated-database";
import { locumWorld, type Person } from "~/test/locum-world";
import { type Context, createCallerFactory, type SessionContext } from "~/trpc/init";
import { billingRouter } from "~/trpc/routers/billing";

const url = process.env.DATABASE_URL_TEST;
const ENV = {
	APP_URL: "https://apercura.example",
	FEATURE_BILLING: "true",
	FEATURE_NOTIFICATIONS: "true",
	STRIPE_SECRET_KEY: FAKE_KEY,
	STRIPE_WEBHOOK_SECRET: FAKE_WEBHOOK_SECRET,
	BILLING_PLANS: FAKE_PLANS,
	STRIPE_METER_SMS: "apercura_sms",
	STRIPE_METER_VOICE_MINUTE: "apercura_voice_minute",
	STRIPE_AUTOMATIC_TAX: "false",
};

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

const mails = vi.hoisted(() => [] as { to: string; kind: string }[]);
vi.mock("~/server/mail/notices", () => ({
	sendNotice: async (mail: { to: string; kind: string }) => {
		mails.push(mail);
	},
}));

const createCaller = createCallerFactory(billingRouter);

describe.skipIf(!url)("paid services (database)", { timeout: 60_000 }, async () => {
	const { deleteAccount, exportAccount } = await import("~/server/account/service");
	const { approveClaim } = await import("~/server/claims/service");
	const { memoryDriver } = await import("~/server/storage");
	const { hasEntitlement } = await import("./entitlements");
	const { receiveEvent } = await import("./events");
	const { runBillingJob } = await import("./job");
	const { recordUsage } = await import("./usage");

	const database = isolatedDatabase("billing");
	let db: Database;
	const { clock, codeOf, addUser, practitioner } = locumWorld(() => db);
	const start = clock.now;
	const stripe = fakeStripe();
	const limits = { allowed: true };

	beforeAll(async () => {
		db = createDb({ url: await database.create(), max: 8 });
	}, 60_000);
	afterAll(async () => {
		await db?.close();
		await database.drop();
	});
	beforeEach(() => {
		for (const [name, value] of Object.entries(ENV)) vi.stubEnv(name, value);
		vi.stubGlobal("fetch", stripe.fetch);
		// What the failures below log is expected.
		vi.spyOn(console, "error").mockImplementation(() => undefined);
	});
	afterEach(() => {
		vi.unstubAllEnvs();
		vi.unstubAllGlobals();
		vi.restoreAllMocks();
		stripe.reset();
		clock.now = start;
		limits.allowed = true;
		mails.length = 0;
	});

	function as(userId: string) {
		const session: SessionContext = {
			session: {
				id: `session-${userId}`,
				userId,
				expiresAt: new Date(Date.now() + HOUR),
				mfaVerifiedAt: new Date(),
			},
			user: { id: userId, email: `${userId}@example.test`, name: userId, emailVerified: true },
		};
		const ctx: Context = {
			headers: new Headers(),
			db: () => db,
			getSession: async () => session,
			rateLimit: async (key) => !key.startsWith("billing:") || limits.allowed,
			now: () => clock.now,
		};
		return createCaller(ctx);
	}

	const job = () => runBillingJob(db, clock.now);
	const customerRow = async (orgId: string) =>
		(await db.select().from(billingCustomers).where(eq(billingCustomers.organizationId, orgId)))[0];
	const rowOf = async (id: string) =>
		(await db.select().from(billingCustomers).where(eq(billingCustomers.id, id)))[0];
	const statusOf = async (id: string) =>
		(await db.select().from(billingSubscriptions).where(eq(billingSubscriptions.id, id)))[0]
			?.status;
	const usageOf = (customerId: string) =>
		db.select().from(billingUsage).where(eq(billingUsage.customerId, customerId));

	const use = (
		person: Person,
		key: string = randomUUID(),
		over: { kind?: "sms" | "voice_minute"; quantity?: number } = {},
	) =>
		db.transaction((tx) =>
			recordUsage(tx, {
				organizationId: person.orgId,
				kind: "sms",
				quantity: 1,
				idempotencyKey: key,
				nowMs: clock.now,
				...over,
			}),
		);

	/** What Stripe does once the practice has paid on its page. */
	function paid(stripeCustomerId: string, over: Partial<FakeSubscription> = {}) {
		const created: FakeSubscription = {
			id: `sub_${randomUUID().replaceAll("-", "")}`,
			customer: stripeCustomerId,
			status: "active",
			prices: ["price_fixed", "price_sms"],
			start: Math.floor(clock.now / 1000) - 60,
			end: Math.floor((clock.now + 30 * DAY) / 1000),
			cancelAt: null,
			...over,
		};
		stripe.subscriptions.push(created);
		return created;
	}

	const checkout = (person: Person, planKey = "messages") =>
		as(person.userId).checkout({ organizationId: person.orgId, planKey, locale: "fr" });
	const refresh = (person: Person) => as(person.userId).refresh({ organizationId: person.orgId });
	const overview = (person: Person) => as(person.userId).overview({ organizationId: person.orgId });
	const setCap = (person: Person, capCents: number | null) =>
		as(person.userId).setCap({ organizationId: person.orgId, capCents });

	/** A practice that paid, its subscription read back. */
	async function subscriber(label: string, over: Partial<FakeSubscription> = {}) {
		const person = await practitioner(label);
		await checkout(person);
		const customer = await customerRow(person.orgId);
		if (!customer?.stripeCustomerId) throw new Error("No customer was created");
		const subscription = paid(customer.stripeCustomerId, over);
		for (const page of stripe.checkouts) page.status = "expired";
		await refresh(person);
		stripe.requests.length = 0;
		return {
			...person,
			customerId: customer.id,
			stripeCustomerId: customer.stripeCustomerId,
			subscription,
		};
	}

	/** Sends an event to the webhook; `deferred` holds what runs once the answer has left. */
	async function send(
		event: { id?: string; type?: string; customer: string },
		signed: { secret?: string; atMs?: number } = {},
	) {
		const body = JSON.stringify({
			id: event.id ?? `evt_${randomUUID().replaceAll("-", "")}`,
			type: event.type ?? "customer.subscription.updated",
			data: { object: { customer: event.customer } },
		});
		const deferred: (() => Promise<unknown>)[] = [];
		const response = await receiveEvent(
			new Request("https://apercura.example/api/billing/webhook", {
				method: "POST",
				body,
				headers: { "stripe-signature": signature(body, signed.atMs ?? clock.now, signed.secret) },
			}),
			{
				db: () => db,
				secret: FAKE_WEBHOOK_SECRET,
				nowMs: clock.now,
				defer: (task) => deferred.push(task),
			},
		);
		return { status: response.status, deferred };
	}

	describe("subscribing", () => {
		it("opens Stripe's page for the owner, with the prices of the plan and nothing personal", async () => {
			const person = await practitioner("buyer");
			const { url: page } = await checkout(person);
			expect(page).toMatch(/^https:\/\/checkout\.stripe\.test\//);
			const sent = stripe.requests.map((request) => request.params.toString()).join("&");
			expect(sent).toContain("price_fixed");
			expect(decodeURIComponent(sent)).toContain("/fr/pro/facturation?retour=abonnement");
			expect(decodeURIComponent(sent)).not.toMatch(/Exemple|Camille|example\.test/);
		});

		it("is the owner's alone", async () => {
			const person = await practitioner("owner");
			for (const role of ["practitioner", "assistant"]) {
				const userId = await addUser(role);
				await db
					.insert(member)
					.values({ id: randomUUID(), organizationId: person.orgId, userId, role });
				const other = as(userId);
				const input = { organizationId: person.orgId };
				expect(await codeOf(other.overview(input))).not.toBe("OK");
				expect(await codeOf(other.setCap({ ...input, capCents: null }))).not.toBe("OK");
				expect(await codeOf(other.portal({ ...input, locale: "fr" }))).not.toBe("OK");
			}
			expect(stripe.requests).toEqual([]);
		});

		it("is refused outside France, for a plan not sold, and past the hourly limit", async () => {
			const abroad = await practitioner("abroad");
			await db
				.update(practitioners)
				.set({ country: "BE" })
				.where(eq(practitioners.id, abroad.practitionerId));
			expect(await codeOf(checkout(abroad))).toBe("NOT_IN_FRANCE");
			expect(await codeOf(setCap(abroad, 100))).toBe("NOT_IN_FRANCE");
			expect(await overview(abroad)).toMatchObject({ isSoldHere: false, offers: [] });

			const person = await practitioner("limits");
			expect(await codeOf(checkout(person, "old"))).toBe("UNKNOWN_PLAN");
			expect(await codeOf(checkout(person, "ranking"))).toBe("UNKNOWN_PLAN");
			expect(
				await codeOf(as(person.userId).portal({ organizationId: person.orgId, locale: "fr" })),
			).toBe("NO_CUSTOMER");
			limits.allowed = false;
			expect(await codeOf(checkout(person))).toBe("TOO_MANY_REQUESTS");
			expect(stripe.count("POST", "/v1/checkout")).toBe(0);
		});

		it("never sells a second subscription, even paid for in another tab", async () => {
			const person = await practitioner("twice");
			await checkout(person);
			await checkout(person);
			const customer = (await customerRow(person.orgId))?.stripeCustomerId ?? "";
			const pages = stripe.checkouts.filter((item) => item.customer === customer);
			expect(pages.map((item) => item.status)).toEqual(["expired", "open"]);
			// Paid there, and nothing was told here yet.
			paid(customer);
			expect(await codeOf(checkout(person))).toBe("ALREADY_SUBSCRIBED");
			expect((await overview(person)).subscription).toMatchObject({ isServing: true });
		});

		it("says Stripe does not answer, and sells later", async () => {
			const person = await practitioner("outage");
			stripe.interfere(() => "lost");
			expect(await codeOf(checkout(person))).toBe("STRIPE_UNAVAILABLE");
			stripe.interfere(() => null);
			expect(await codeOf(checkout(person))).toBe("OK");
		});
	});

	describe("the events of Stripe", () => {
		it("refuses one it did not sign, or signed long ago", async () => {
			const person = await subscriber("forged");
			const event = { id: "evt_forged", customer: person.stripeCustomerId };
			expect((await send(event, { secret: "whsec_other" })).status).toBe(400);
			expect((await send(event, { atMs: clock.now - 6 * 60_000 })).status).toBe(400);
			expect(
				await db.select().from(billingEvents).where(eq(billingEvents.id, "evt_forged")),
			).toEqual([]);
		});

		it("answers before any work, and handles each event once", async () => {
			const person = await subscriber("replay");
			person.subscription.status = "past_due";
			const event = { id: "evt_replay", customer: person.stripeCustomerId };
			const first = await send(event);
			expect(first.status).toBe(200);
			expect(stripe.requests).toEqual([]);
			expect(first.deferred).toHaveLength(1);
			// Received again before and after it was handled.
			expect(await send(event)).toEqual({ status: 200, deferred: [] });
			await first.deferred[0]?.();
			expect(await statusOf(person.subscription.id)).toBe("past_due");
			expect(await send(event)).toEqual({ status: 200, deferred: [] });
			await job();
			expect(stripe.count("GET", "/v1/subscriptions")).toBe(1);
		});

		it("acknowledges and forgets what it does not handle", async () => {
			const person = await subscriber("unknown");
			const answer = await send({
				id: "evt_unknown",
				type: "invoice.created",
				customer: person.stripeCustomerId,
			});
			expect(answer).toEqual({ status: 200, deferred: [] });
			expect(
				await db.select().from(billingEvents).where(eq(billingEvents.id, "evt_unknown")),
			).toEqual([]);
		});

		it("ends in Stripe's state, whatever the order the events come in", async () => {
			const person = await subscriber("order");
			const deleted = await send({
				type: "customer.subscription.deleted",
				customer: person.stripeCustomerId,
			});
			const created = await send({
				type: "customer.subscription.created",
				customer: person.stripeCustomerId,
			});
			person.subscription.status = "canceled";
			await deleted.deferred[0]?.();
			await created.deferred[0]?.();
			expect(await statusOf(person.subscription.id)).toBe("canceled");
			expect(await hasEntitlement(db, person.orgId, "sms", clock.now)).toBe(false);
		});

		it("tries again later when Stripe does not answer", async () => {
			const person = await subscriber("retry");
			person.subscription.status = "unpaid";
			const { deferred } = await send({ id: "evt_retry", customer: person.stripeCustomerId });
			stripe.interfere(() => 503);
			await deferred[0]?.();
			expect(await statusOf(person.subscription.id)).toBe("active");
			stripe.interfere(() => null);
			await job();
			expect(await statusOf(person.subscription.id)).toBe("active");
			clock.now += 10 * 60_000;
			await job();
			expect(await statusOf(person.subscription.id)).toBe("unpaid");
		});
	});

	describe("the usage and the cap", () => {
		it("opens the services of the plan only", async () => {
			const person = await subscriber("services");
			expect(await hasEntitlement(db, person.orgId, "sms", clock.now)).toBe(true);
			expect(await hasEntitlement(db, person.orgId, "phone_assistant", clock.now)).toBe(false);
			expect(await use(person, "call", { kind: "voice_minute" })).toEqual({
				recorded: false,
				reason: "not_entitled",
			});
			const stranger = await practitioner("stranger");
			expect(await hasEntitlement(db, stranger.orgId, "sms", clock.now)).toBe(false);
			expect(await use(stranger)).toEqual({ recorded: false, reason: "not_entitled" });
		});

		it("counts the same use once", async () => {
			const person = await subscriber("same");
			const answers = await Promise.all([use(person, "sms:1"), use(person, "sms:1")]);
			expect(answers).toEqual([{ recorded: true }, { recorded: true }]);
			expect(await usageOf(person.customerId)).toHaveLength(1);
		});

		it("holds the cap when many uses come at once", async () => {
			const person = await subscriber("cap");
			// Ten messages are included, then ten cents each: fifteen fit in 50 cents.
			await setCap(person, 50);
			const answers = await Promise.all(Array.from({ length: 24 }, () => use(person)));
			expect(answers.filter(({ recorded }) => recorded)).toHaveLength(15);
			expect(answers.filter(({ recorded }) => !recorded)).toEqual(
				Array.from({ length: 9 }, () => ({ recorded: false, reason: "cap_reached" })),
			);
			expect(await hasEntitlement(db, person.orgId, "sms", clock.now)).toBe(false);
			expect((await overview(person)).subscription).toMatchObject({
				totalCents: 50,
				usage: [{ kind: "sms", quantity: 15, cents: 50, isStopped: true }],
			});
		});

		it("tells the owner once that the cap is reached, and again after a new one", async () => {
			const person = await subscriber("told");
			const told = () =>
				db.select().from(notifications).where(eq(notifications.userId, person.userId));
			const emailed = () =>
				mails.filter(({ to }) => to === `${person.userId}@example.test`).map(({ kind }) => kind);
			await setCap(person, 10);
			await use(person, "a", { quantity: 10 });
			await job();
			expect(emailed()).toEqual([]);
			await use(person, "b");
			await use(person, "c");
			await job();
			await job();
			expect(emailed()).toEqual(["billingCapReached"]);
			expect((await told()).map(({ kind }) => kind)).toEqual(["billing_cap_reached"]);
			await setCap(person, 20);
			expect(await use(person, "c")).toEqual({ recorded: true });
			await job();
			expect(emailed()).toHaveLength(2);
			expect(await told()).toHaveLength(2);
		});

		it("starts again with the next period", async () => {
			const person = await subscriber("period");
			await setCap(person, 0);
			expect(await use(person, "a", { quantity: 10 })).toEqual({ recorded: true });
			expect(await use(person, "b")).toMatchObject({ recorded: false });
			// Stripe's word on the new period may come late: the former one is over all the same.
			clock.now = person.subscription.end * 1000 + 1;
			expect(await use(person, "b")).toEqual({ recorded: true });
		});

		it("opens everything and keeps nothing with the feature off", async () => {
			const person = await practitioner("off");
			vi.stubEnv("FEATURE_BILLING", "false");
			expect(await hasEntitlement(db, person.orgId, "phone_assistant", clock.now)).toBe(true);
			expect(await use(person)).toEqual({ recorded: true });
			expect(await customerRow(person.orgId)).toBeUndefined();
			expect(await codeOf(overview(person))).toBe("BILLING_DISABLED");
			expect(await codeOf(checkout(person))).toBe("BILLING_DISABLED");
			await job();
			expect(stripe.count("POST", "/v1/billing/meter_events")).toBe(0);
		});
	});

	describe("the meters", () => {
		// A run stops at the first answer that never comes: what the other tests used goes first.
		beforeEach(async () => {
			await job();
		});
		const counted = (stripeCustomerId: string) =>
			[...stripe.meterEvents.values()].filter((event) => event.customer === stripeCustomerId);

		it("counts each unit once, even when Stripe's answer is lost", async () => {
			const person = await subscriber("meter");
			await use(person, "a", { quantity: 3 });
			stripe.interfere(({ path }) => (path.endsWith("meter_events") ? "unheard" : null));
			await job();
			expect(await usageOf(person.customerId)).toMatchObject([{ reportedAt: null }]);
			stripe.interfere(() => null);
			clock.now += 10 * 60_000;
			await job();
			await job();
			expect(counted(person.stripeCustomerId)).toEqual([
				{ name: "apercura_sms", customer: person.stripeCustomerId, value: 3 },
			]);
			expect((await usageOf(person.customerId))[0]?.reportedAt).not.toBeNull();
		});

		it("gives up a unit it may have sent, once Stripe no longer remembers it", async () => {
			const person = await subscriber("unsure");
			await use(person, "a");
			stripe.interfere(({ path }) => (path.endsWith("meter_events") ? "lost" : null));
			await job();
			stripe.interfere(() => null);
			clock.now += DAY;
			await job();
			expect(counted(person.stripeCustomerId)).toEqual([]);
			expect((await usageOf(person.customerId))[0]).toMatchObject({ reportedAt: null });
			expect((await usageOf(person.customerId))[0]?.abandonedAt).not.toBeNull();
		});

		it("goes on trying one Stripe refused", async () => {
			const person = await subscriber("refused");
			await use(person, "a");
			stripe.interfere(({ path }) => (path.endsWith("meter_events") ? 400 : null));
			await job();
			stripe.interfere(() => null);
			clock.now += 2 * DAY;
			await job();
			expect(counted(person.stripeCustomerId)).toHaveLength(1);
		});
	});

	describe("the end of a practice", () => {
		const close = (person: Person) =>
			deleteAccount(db, memoryDriver(), { userId: person.userId, practices: {}, nowMs: clock.now });

		it("cancels the subscription, again and again until Stripe did it, the feature off too", async () => {
			const person = await subscriber("close");
			await use(person, "last", { quantity: 2 });
			await close(person);
			expect(await rowOf(person.customerId)).toMatchObject({ organizationId: null });
			stripe.interfere(({ method }) => (method === "DELETE" ? 503 : null));
			await job();
			expect(person.subscription.status).toBe("active");
			// Its last messages were counted before the final invoice.
			expect(
				[...stripe.meterEvents.values()].find((event) => event.customer === person.stripeCustomerId)
					?.value,
			).toBe(2);
			stripe.interfere(() => null);
			vi.stubEnv("FEATURE_BILLING", "false");
			clock.now += 10 * 60_000;
			await job();
			expect(person.subscription.status).toBe("canceled");
			expect(await rowOf(person.customerId)).toBeDefined();
			clock.now += 26 * HOUR;
			await job();
			expect(await rowOf(person.customerId)).toBeUndefined();
			expect(await usageOf(person.customerId)).toEqual([]);
		});

		it("cancels what was paid for as the practice closed", async () => {
			const person = await practitioner("late");
			await checkout(person);
			const customer = await customerRow(person.orgId);
			const stripeCustomerId = customer?.stripeCustomerId ?? "";
			await close(person);
			await job();
			expect(stripe.checkouts.filter((item) => item.customer === stripeCustomerId)).toMatchObject([
				{ status: "expired" },
			]);
			const late = paid(stripeCustomerId);
			const { deferred } = await send({
				type: "checkout.session.completed",
				customer: stripeCustomerId,
			});
			await deferred[0]?.();
			await job();
			expect(late.status).toBe("canceled");
		});

		it("says who may still be billed when the key is gone, and keeps the row", async () => {
			const person = await subscriber("keyless");
			await close(person);
			vi.stubEnv("STRIPE_SECRET_KEY", "");
			expect((await job()).closed.failed).toBeGreaterThanOrEqual(1);
			expect(await rowOf(person.customerId)).toBeDefined();
			vi.stubEnv("STRIPE_SECRET_KEY", FAKE_KEY);
			await job();
			expect(person.subscription.status).toBe("canceled");
		});

		it("stops billing the one who loses the page, and shows the next owner nothing", async () => {
			const person = await subscriber("impostor");
			const rightful = await addUser("rightful");
			const contest = randomUUID();
			await db.insert(claims).values({
				id: contest,
				practitionerId: person.practitionerId,
				userId: rightful,
				status: "in_review",
				contest: true,
				submittedAt: new Date(),
			});
			await db.insert(claimChecks).values([
				{ claimId: contest, method: "document", status: "passed", passedAt: new Date() },
				{ claimId: contest, method: "phone_callback", status: "passed", passedAt: new Date() },
			]);
			await approveClaim(db, contest, await addUser("admin"), "contest");
			expect(await as(rightful).overview({ organizationId: person.orgId })).toMatchObject({
				subscription: null,
				hasPortal: false,
				capCents: null,
			});
			clock.now = Date.now() + 1_000;
			await job();
			expect(person.subscription.status).toBe("canceled");
		});

		it("stops billing the owner who hands the practice over", async () => {
			const person = await subscriber("leaver");
			const heir = await addUser("heir");
			await db.insert(member).values({
				id: randomUUID(),
				organizationId: person.orgId,
				userId: heir,
				role: "practitioner",
			});
			await deleteAccount(db, memoryDriver(), {
				userId: person.userId,
				practices: { [person.orgId]: { kind: "transfer", memberUserId: heir } },
				nowMs: clock.now,
			});
			await job();
			expect(person.subscription.status).toBe("canceled");
			expect(await customerRow(person.orgId)).toBeUndefined();
		});
	});

	it("exports the cap, the subscriptions and the usage by month to the owner alone", async () => {
		const person = await subscriber("export");
		await setCap(person, 1_000);
		await use(person, "sms:never-exported", { quantity: 4 });
		const { billing } = await exportAccount(db, person.userId);
		expect(billing).toMatchObject([
			{
				spendingCapCents: 1_000,
				subscriptions: [{ plan: "messages", status: "active" }],
				usage: [{ kind: "sms", quantity: 4 }],
			},
		]);
		expect(JSON.stringify(billing)).not.toContain("never-exported");
		const other = await practitioner("export-other");
		expect((await exportAccount(db, other.userId)).billing).toEqual([]);
	});

	it("deletes the events after 30 days and the usage after 13 months", async () => {
		const person = await subscriber("purge");
		await use(person, "a");
		const { deferred } = await send({ id: "evt_purge", customer: person.stripeCustomerId });
		await deferred[0]?.();
		await job();
		const event = () => db.select().from(billingEvents).where(eq(billingEvents.id, "evt_purge"));
		clock.now += 29 * DAY;
		await job();
		expect(await event()).toHaveLength(1);
		clock.now += 2 * DAY;
		await job();
		expect(await event()).toEqual([]);
		expect(await usageOf(person.customerId)).toHaveLength(1);
		clock.now += 370 * DAY;
		await job();
		expect(await usageOf(person.customerId)).toEqual([]);
	});

	it("deletes as late what Stripe was never told, once the feature is off", async () => {
		const person = await subscriber("purge-off");
		await use(person, "a");
		vi.stubEnv("FEATURE_BILLING", "false");
		await job();
		expect(await usageOf(person.customerId)).toMatchObject([{ reportedAt: null }]);
		clock.now += 400 * DAY;
		await job();
		expect(await usageOf(person.customerId)).toEqual([]);
	});
});
