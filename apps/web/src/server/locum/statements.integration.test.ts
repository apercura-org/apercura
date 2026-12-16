/**
 * Statements of fees and fee notes against a real, migrated database (DATABASE_URL_TEST): who may
 * write, read and answer them, what stays final, the numbers of notes issued at once, who is told
 * of each step, and what leaving, the export and the retention do. Synthetic data only, in a database of its own (it
 * runs the global `locum` job). Skipped when the variable is unset.
 */
import { randomBytes, randomUUID } from "node:crypto";
import { addDays, type LocumDay } from "@apercura/core/locum";
import { createDb, type Database } from "@apercura/db";
import {
	claims,
	locumBillingDetails,
	locumEngagementDays,
	locumEngagements,
	locumFeeNotes,
	locumProfiles,
	locumStatementDays,
	locumStatements,
	member,
	notificationDeliveries,
	notifications,
	organization,
	user,
} from "@apercura/db/schema";
import { TRPCError } from "@trpc/server";
import { asc, eq } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { BillingData, FeeNoteData } from "~/lib/locum-statement-schema";
import { isolatedDatabase } from "~/test/isolated-database";
import { pdfText } from "~/test/pdf-text";
import { type Context, createCallerFactory, type SessionContext } from "~/trpc/init";
import { locumRouter } from "~/trpc/routers/locum";

const url = process.env.DATABASE_URL_TEST;
process.env.FEATURE_LOCUM = "true";
process.env.FEATURE_NOTIFICATIONS = "true";
// The links of the e-mails, the unsubscribe one included, are signed.
process.env.APP_URL = "https://apercura.example";
process.env.BETTER_AUTH_SECRET = randomBytes(32).toString("base64");

const createCaller = createCallerFactory(locumRouter);
const DAY = 86_400_000;

interface Person {
	userId: string;
	orgId: string;
	practitionerId: number;
	profileId: string;
	name: string;
}

describe.skipIf(!url)("statements of fees (database)", { timeout: 60_000 }, async () => {
	const { deleteAccount, exportAccount } = await import("~/server/account/service");
	const { memoryDriver } = await import("~/server/storage");
	const { runLocumJob } = await import("./lifecycle");
	const { feeNote } = await import("./statement-billing");
	const { statementsCsv } = await import("./statement-csv");
	const { feeNotePdf, statementPdf } = await import("./statement-documents");
	const { acceptedStatements } = await import("./statement-year");
	const { statement } = await import("./statements");
	const { unreadCount } = await import("~/server/notifications/inbox");
	const { runNotifications } = await import("~/server/notifications/job");

	const database = isolatedDatabase("locum_statements");
	let db: Database;
	/** Noon in Paris on a Tuesday: "today" is the same day everywhere in the tests. */
	const NOW = Date.UTC(2026, 10, 10, 11);
	const clock = { now: NOW };
	const today = "2026-11-10";
	const day = (offset: number, part: LocumDay["part"] = "full"): LocumDay => ({
		date: addDays(today, offset),
		part,
	});

	beforeAll(async () => {
		db = createDb({ url: await database.create(), max: 8 });
	}, 60_000);
	afterAll(async () => {
		await db?.close();
		await database.drop();
	});
	beforeEach(() => {
		clock.now = NOW;
	});
	afterEach(() => {
		process.env.FEATURE_LOCUM = "true";
		process.env.FEATURE_NOTIFICATIONS = "true";
	});

	function as(userId: string) {
		const current: SessionContext = {
			session: {
				id: `session-${userId}`,
				userId,
				expiresAt: new Date(Date.now() + 3_600_000),
				mfaVerifiedAt: new Date(),
			},
			user: { id: userId, email: `${userId}@example.test`, name: userId, emailVerified: true },
		};
		const ctx: Context = {
			headers: new Headers(),
			db: () => db,
			getSession: async () => current,
			rateLimit: async () => true,
			now: () => clock.now,
		};
		return createCaller(ctx).statements;
	}

	async function codeOf(promise: Promise<unknown>) {
		try {
			await promise;
			return "OK";
		} catch (error) {
			if (error instanceof TRPCError) return error.message;
			throw error;
		}
	}

	const addUser = async (label: string) => {
		const userId = `${label}-${randomUUID().slice(0, 8)}`;
		await db
			.insert(user)
			.values({ id: userId, name: userId, email: `${userId}@example.test`, emailVerified: true });
		return userId;
	};

	const join = async (practice: Person, role: string) => {
		const userId = await addUser(role);
		await db
			.insert(member)
			.values({ id: `member-${userId}`, organizationId: practice.orgId, userId, role });
		return userId;
	};

	let nationalId = 0;

	/** A practitioner with a verified claim, a practice of their own and a locum profile. */
	async function practitioner(label: string): Promise<Person> {
		const userId = await addUser(label);
		const orgId = `org-${userId}`;
		nationalId += 1;
		await db.insert(organization).values({ id: orgId, name: `Cabinet ${label}`, slug: orgId });
		await db
			.insert(member)
			.values({ id: `member-${userId}`, organizationId: orgId, userId, role: "owner" });
		const [row] = await db.$client<{ id: number }[]>`
			INSERT INTO directory.practitioners (national_id, first_name, last_name, first_name_source,
				last_name_source, profession_code, listing_slug, slug, claim_status, owner_org_id)
			VALUES (${`TEST${nationalId}`}, 'Camille', ${`Exemple-${label}`}, 'CAMILLE', 'EXEMPLE',
				'60', 'infirmier', ${`camille-${userId}`}, 'claimed', ${orgId})
			RETURNING id
		`;
		const practitionerId = row?.id ?? 0;
		await db.insert(claims).values({
			id: `claim-${userId}`,
			practitionerId,
			userId,
			status: "verified",
			verifiedAt: new Date(),
		});
		const [profile] = await db
			.insert(locumProfiles)
			.values({ userId, practitionerId, travelRadiusKm: 50 })
			.returning({ id: locumProfiles.id });
		return {
			userId,
			orgId,
			practitionerId,
			profileId: profile?.id ?? "",
			name: `Camille Exemple-${label}`,
		};
	}

	type EngagementInput = Partial<typeof locumEngagements.$inferInsert>;

	/** A confirmed replacement, as an acceptance leaves it. */
	async function engaged(
		practice: Person,
		locum: Person,
		days: LocumDay[] = [day(-3), day(-2), day(-1, "morning")],
		over: EngagementInput = {},
	) {
		const [engagement] = await db
			.insert(locumEngagements)
			.values({
				organizationId: practice.orgId,
				profileId: locum.profileId,
				locumName: locum.name,
				replacedName: practice.name,
				organizationName: "Cabinet Exemple",
				addressLine: "1 rue de l’Exemple",
				postcode: "75011",
				town: "Paris",
				professionCode: "60",
				listingSlug: "infirmier",
				retrocessionPercent: 79.99,
				startsOn: days[0]?.date ?? today,
				endsOn: days.at(-1)?.date ?? today,
				timeZone: "Europe/Paris",
				...over,
			})
			.returning({ id: locumEngagements.id });
		const engagementId = engagement?.id ?? "";
		await db
			.insert(locumEngagementDays)
			.values(days.map((item) => ({ engagementId, profileId: locum.profileId, ...item })));
		return engagementId;
	}

	type SaveInput = Parameters<ReturnType<typeof as>["mine"]["save"]>[0]["data"];

	const terms = (over: Partial<SaveInput> = {}): SaveInput => ({
		days: [],
		locumShareBps: 7_999,
		travelShareBps: null,
		dailyMinimumCents: null,
		note: null,
		...over,
	});
	const worked = (offset: number, feesCents: number, travelCents = 0) => ({
		date: day(offset).date,
		feesCents,
		travelCents,
	});
	const THREE_DAYS = [worked(-3, 41_250), worked(-2, 38_800), worked(-1, 20_001)];

	/** The practice collected, wrote the statement and sent it. */
	async function sent(
		practice: Person,
		engagementId: string,
		data: SaveInput = terms({ days: THREE_DAYS }),
	) {
		const api = as(practice.userId).practice;
		const org = { organizationId: practice.orgId };
		await api.setCollector({ ...org, engagementId, collectedBy: "practice" });
		const { id } = await api.create({ ...org, engagementId, month: null });
		const saved = await api.save({ ...org, statementId: id, revision: 1, data });
		const { revision } = await api.send({ ...org, statementId: id, revision: saved.revision });
		return { statementId: id, revision };
	}

	const billing = (over: Partial<BillingData> = {}): BillingData => ({
		name: "Camille Exemple",
		soleTrader: true,
		addressLine: "2 rue de l’Exemple",
		postcode: "69001",
		town: "Lyon",
		siren: "732 829 320",
		...over,
	});
	const note = (over: Partial<FeeNoteData> = {}): FeeNoteData => ({
		vat: "care",
		dueOn: null,
		client: {
			name: "Cabinet Exemple",
			addressLine: "1 rue de l’Exemple",
			postcode: "75011",
			town: "Paris",
		},
		...over,
	});

	it("answers NOT_FOUND to everything while the feature is off", async () => {
		const practice = await practitioner("off");
		process.env.FEATURE_LOCUM = "false";
		expect(await codeOf(as(practice.userId).mine.year({}))).toBe("LOCUM_DISABLED");
		expect(
			await codeOf(as(practice.userId).practice.year({ organizationId: practice.orgId })),
		).toBe("LOCUM_DISABLED");
		// Someone who may not act for the practice still learns nothing more.
		expect(await codeOf(as(practice.userId).practice.year({ organizationId: "other" }))).toBe(
			"FORBIDDEN",
		);
	});

	it("goes from a draft to an accepted statement, through a refusal", async () => {
		const practice = await practitioner("practice");
		const locum = await practitioner("locum");
		const engagementId = await engaged(practice, locum);
		const theirs = as(practice.userId).practice;
		const mine = as(locum.userId).mine;
		const org = { organizationId: practice.orgId };

		expect(await mine.ofEngagement({ engagementId })).toMatchObject({
			side: "locum",
			collectedBy: null,
			usualCollector: "practice",
			periods: [{ month: null, from: day(-3).date, to: day(-1).date, started: true }],
			statements: [],
		});
		const create = { ...org, engagementId, month: null };
		expect(await codeOf(theirs.create(create))).toBe("COLLECTOR_REQUIRED");
		// Either side may say who collects.
		await mine.setCollector({ engagementId, collectedBy: "practice" });
		expect(await codeOf(mine.create({ engagementId, month: null }))).toBe("NOT_COLLECTOR");
		const { id: statementId } = await theirs.create(create);

		// A draft is its writer's own.
		expect(await codeOf(mine.get({ statementId }))).toBe("NOT_FOUND");
		expect((await mine.ofEngagement({ engagementId })).statements).toEqual([]);
		expect(await codeOf(mine.setCollector({ engagementId, collectedBy: "locum" }))).toBe(
			"COLLECTOR_LOCKED",
		);

		const at = (revision: number) => ({ ...org, statementId, revision });
		const save = (revision: number, data: SaveInput) => theirs.save({ ...at(revision), data });
		expect(await codeOf(theirs.send(at(1)))).toBe("NO_DAYS");
		expect(await codeOf(save(1, terms({ days: [worked(0, 100)] })))).toBe("UNKNOWN_DAY");
		expect(await codeOf(save(1, terms({ days: THREE_DAYS, locumShareBps: null })))).toBe(
			"TERMS_REQUIRED",
		);
		expect(await codeOf(save(1, terms({ days: [worked(-3, 100, 50)] })))).toBe("TERMS_REQUIRED");
		const saved = await save(1, terms({ days: THREE_DAYS, note: "Carte lue le soir." }));
		expect(await codeOf(save(1, terms()))).toBe("STALE_REVISION");
		const first = await theirs.send(at(saved.revision));
		expect(await codeOf(save(first.revision, terms()))).toBe("TRANSITION_REFUSED");
		// The writer does not answer for the other side.
		expect(await codeOf(theirs.accept(at(first.revision)))).toBe("TRANSITION_REFUSED");

		const read = await mine.get({ statementId });
		// 79.99 % of EUR 1,000.51 is EUR 800.307949.
		expect(read.settlement).toMatchObject({
			fees: { totalCents: 100_051, locumCents: 80_031, ownerCents: 20_020 },
			due: { cents: 80_031, from: "practice", to: "locum" },
		});
		expect(read).toMatchObject({ writer: false, status: "sent", note: "Carte lue le soir." });

		const contested = await mine.contest({
			statementId,
			revision: first.revision,
			reason: "Il manque le relevé du second jour.",
		});
		expect((await theirs.get({ ...org, statementId })).contestReason).toBe(
			"Il manque le relevé du second jour.",
		);
		const draft = await theirs.revise(at(contested.revision));
		const reworked = await save(draft.revision, terms({ days: [...THREE_DAYS.slice(0, 2)] }));
		const second = await theirs.send(at(reworked.revision));
		expect(await codeOf(mine.accept({ statementId, revision: first.revision }))).toBe(
			"STALE_REVISION",
		);
		await mine.accept({ statementId, revision: second.revision });

		const [row] = await db
			.select()
			.from(locumStatements)
			.where(eq(locumStatements.id, statementId));
		expect(row).toMatchObject({
			status: "accepted",
			dueCents: 64_032,
			dueFrom: "practice",
			countedOn: today,
			contestReason: null,
		});
		expect(await codeOf(theirs.revise(at(row?.revision ?? 0)))).toBe("TRANSITION_REFUSED");
		expect(await codeOf(theirs.discard(at(row?.revision ?? 0)))).toBe("TRANSITION_REFUSED");
		expect(await codeOf(theirs.create(create))).toBe("PERIOD_TAKEN");
	});

	it("keeps an accepted statement as it was, whatever writes to the database", async () => {
		const practice = await practitioner("final");
		const locum = await practitioner("final-locum");
		const engagementId = await engaged(practice, locum);
		const { statementId, revision } = await sent(practice, engagementId);
		await as(locum.userId).mine.accept({ statementId, revision });
		const attempts = [
			() =>
				db
					.update(locumStatements)
					.set({ note: "Autre" })
					.where(eq(locumStatements.id, statementId)),
			() =>
				db
					.update(locumStatements)
					.set({ status: "draft" })
					.where(eq(locumStatements.id, statementId)),
			() => db.delete(locumStatements).where(eq(locumStatements.id, statementId)),
			() =>
				db
					.update(locumStatementDays)
					.set({ feesCents: 1 })
					.where(eq(locumStatementDays.statementId, statementId)),
			() => db.delete(locumStatementDays).where(eq(locumStatementDays.statementId, statementId)),
			() =>
				db
					.update(locumEngagementDays)
					.set({ date: day(5).date })
					.where(eq(locumEngagementDays.engagementId, engagementId)),
		];
		for (const attempt of attempts) {
			await expect(attempt()).rejects.toThrow();
		}
		expect((await as(locum.userId).mine.get({ statementId })).worked).toHaveLength(3);
	});

	it("shows and changes a statement only for the two sides, as each role allows", async () => {
		const practice = await practitioner("rights");
		const locum = await practitioner("rights-locum");
		const stranger = await practitioner("rights-stranger");
		const engagementId = await engaged(practice, locum);
		const { statementId, revision } = await sent(practice, engagementId);

		const outside = as(stranger.userId);
		const theirOrg = { organizationId: stranger.orgId };
		const at = { statementId, revision };
		expect(await codeOf(outside.mine.get({ statementId }))).toBe("NOT_FOUND");
		expect(await codeOf(outside.mine.accept(at))).toBe("NOT_FOUND");
		expect(await codeOf(outside.mine.ofEngagement({ engagementId }))).toBe("NOT_FOUND");
		expect(await codeOf(outside.practice.get({ ...theirOrg, statementId }))).toBe("NOT_FOUND");
		expect(await codeOf(outside.practice.revise({ ...theirOrg, ...at }))).toBe("NOT_FOUND");
		expect(
			await codeOf(outside.practice.get({ organizationId: practice.orgId, statementId })),
		).toBe("FORBIDDEN");
		expect(await codeOf(outside.mine.feeNoteForm({ statementId }))).toBe("NOT_FOUND");
		expect(await codeOf(outside.mine.issueFeeNote({ statementId, data: note() }))).toBe(
			"NOT_FOUND",
		);

		const assistant = await join(practice, "assistant");
		const helping = as(assistant).practice;
		const org = { organizationId: practice.orgId };
		expect((await helping.get({ ...org, statementId })).status).toBe("sent");
		expect(await codeOf(helping.revise({ ...org, ...at }))).toBe("FORBIDDEN");
		expect(await codeOf(helping.billing(org))).toBe("FORBIDDEN");
		const other = await engaged(practice, locum, [day(-9)]);
		expect(
			await codeOf(helping.setCollector({ ...org, engagementId: other, collectedBy: "practice" })),
		).toBe("FORBIDDEN");
		await as(practice.userId).practice.setCollector({
			...org,
			engagementId: other,
			collectedBy: "practice",
		});
		// An assistant prepares the statement; the owner or a practitioner sends it.
		const draft = await helping.create({ ...org, engagementId: other, month: null });
		const saved = await helping.save({
			...org,
			statementId: draft.id,
			revision: 1,
			data: terms({ days: [worked(-9, 10_000)] }),
		});
		const draftAt = { ...org, statementId: draft.id, revision: saved.revision };
		expect(await codeOf(helping.send(draftAt))).toBe("FORBIDDEN");
		await helping.discard(draftAt);
		expect(await codeOf(helping.get({ ...org, statementId: draft.id }))).toBe("NOT_FOUND");
	});

	it("settles by month or as a whole, never the same days twice, nor days to come", async () => {
		const practice = await practitioner("periods");
		const locum = await practitioner("periods-locum");
		const days = [day(-15), day(-12), day(-5), day(0), day(2)];
		const engagementId = await engaged(practice, locum, days);
		const api = as(practice.userId).practice;
		const org = { organizationId: practice.orgId };
		await api.setCollector({ ...org, engagementId, collectedBy: "practice" });
		const create = (month: string | null) => api.create({ ...org, engagementId, month });
		expect(
			(await api.ofEngagement({ ...org, engagementId })).periods.map((period) => period.month),
		).toEqual([null, "2026-10", "2026-11"]);
		expect(await codeOf(create("2026-12"))).toBe("NOT_FOUND");
		const october = await create("2026-10");
		expect(await codeOf(create(null))).toBe("PERIOD_TAKEN");
		const november = await create("2026-11");
		expect((await api.ofEngagement({ ...org, engagementId })).periods).toEqual([]);

		const save = (statementId: string, offsets: number[]) =>
			api.save({
				...org,
				statementId,
				revision: 1,
				data: terms({ days: offsets.map((offset) => worked(offset, 10_000)) }),
			});
		expect(await codeOf(save(october.id, [-15, -5]))).toBe("UNKNOWN_DAY");
		expect(await codeOf(save(november.id, [2]))).toBe("FUTURE_DAY");
		const { revision } = await save(november.id, [-5, 0]);
		const send = { ...org, statementId: november.id, revision };
		expect(await codeOf(api.send(send))).toBe("PERIOD_NOT_OVER");
		clock.now = NOW + 2 * DAY;
		expect(await codeOf(api.send(send))).toBe("OK");

		const later = await engaged(practice, locum, [day(20)]);
		await api.setCollector({ ...org, engagementId: later, collectedBy: "practice" });
		expect(await codeOf(api.create({ ...org, engagementId: later, month: null }))).toBe(
			"PERIOD_NOT_STARTED",
		);
		const cancelled = await engaged(practice, locum, [day(-30)], {
			status: "cancelled",
			cancelledAt: new Date(NOW),
			cancelledBy: "locum",
			cancelCause: "requested",
			feesCollectedBy: "practice",
		});
		expect(await codeOf(api.create({ ...org, engagementId: cancelled, month: null }))).toBe(
			"ENGAGEMENT_CANCELLED",
		);
	});

	it("lets one statement and one answer through when two run at once", async () => {
		const practice = await practitioner("race");
		const locum = await practitioner("race-locum");
		const engagementId = await engaged(practice, locum);
		const api = as(practice.userId).practice;
		const org = { organizationId: practice.orgId };
		await api.setCollector({ ...org, engagementId, collectedBy: "practice" });
		const created = await Promise.all(
			Array.from({ length: 4 }, () => codeOf(api.create({ ...org, engagementId, month: null }))),
		);
		expect(created.sort()).toEqual(["OK", "PERIOD_TAKEN", "PERIOD_TAKEN", "PERIOD_TAKEN"]);
		const [draft] = (await api.ofEngagement({ ...org, engagementId })).statements;
		const statementId = draft?.id ?? "";
		const saved = await api.save({
			...org,
			statementId,
			revision: 1,
			data: terms({ days: THREE_DAYS }),
		});
		const { revision } = await api.send({ ...org, statementId, revision: saved.revision });
		const mine = as(locum.userId).mine;
		const answers = await Promise.all([
			codeOf(mine.accept({ statementId, revision })),
			codeOf(mine.contest({ statementId, revision, reason: "Montant à revoir." })),
			codeOf(api.revise({ ...org, statementId, revision })),
		]);
		expect(answers.filter((answer) => answer === "OK")).toHaveLength(1);
	});

	it("replaces an accepted statement only once its correction is accepted too", async () => {
		const practice = await practitioner("correct");
		const locum = await practitioner("correct-locum");
		const engagementId = await engaged(practice, locum);
		const { statementId, revision } = await sent(practice, engagementId);
		const mine = as(locum.userId).mine;
		const api = as(practice.userId).practice;
		const org = { organizationId: practice.orgId };
		await mine.accept({ statementId, revision });
		await mine.saveBilling({ data: billing() });
		expect(await mine.issueFeeNote({ statementId, data: note() })).toEqual({ number: 1 });

		expect(await codeOf(mine.correct({ statementId }))).toBe("NOT_COLLECTOR");
		const correction = await api.correct({ ...org, statementId });
		expect(await codeOf(api.correct({ ...org, statementId }))).toBe("PERIOD_TAKEN");
		const at = (value: number) => ({ ...org, statementId: correction.id, revision: value });
		expect(await api.get({ ...org, statementId: correction.id })).toMatchObject({
			status: "draft",
			corrects: { id: statementId },
			worked: [{ feesCents: 41_250 }, { feesCents: 38_800 }, { feesCents: 20_001 }],
		});
		const saved = await api.save({ ...at(1), data: terms({ days: [worked(-3, 41_250)] }) });
		const again = await api.send(at(saved.revision));
		// Meanwhile, the first one still holds.
		expect((await mine.get({ statementId })).status).toBe("accepted");
		clock.now = NOW + 60 * DAY;
		await mine.accept({ statementId: correction.id, revision: again.revision });
		expect(await mine.get({ statementId })).toMatchObject({
			status: "superseded",
			correctedBy: correction.id,
		});
		expect(await codeOf(mine.issueFeeNote({ statementId, data: note() }))).toBe("NOTHING_DUE");
		const [row] = await db
			.select()
			.from(locumStatements)
			.where(eq(locumStatements.id, correction.id));
		// It counts for the year of the statement it replaces.
		expect(row?.countedOn).toBe(today);

		expect(
			await mine.issueFeeNote({ statementId: correction.id, data: note({ dueOn: "2027-02-01" }) }),
		).toEqual({ number: 2 });
		const second = await feeNote(db, {
			party: { side: "practice", organizationId: practice.orgId },
			statementId: correction.id,
			nowMs: clock.now,
		});
		expect(second.replaces).toEqual({ number: 1, issuedOn: today });
		const printed = pdfText((await feeNotePdf(second)) ?? Buffer.alloc(0));
		expect(printed).toContain("Cette note annule et remplace la note RET-0001");
		// A correction may say that nothing was owed after all.
		const empty = await api.correct({ ...org, statementId: correction.id });
		const none = await api.save({ ...org, statementId: empty.id, revision: 1, data: terms() });
		await api.send({ ...org, statementId: empty.id, revision: none.revision });
	});

	it("numbers the notes of one issuer without a gap, even issued at once", async () => {
		const locum = await practitioner("numbers-locum");
		const mine = as(locum.userId).mine;
		const statements: string[] = [];
		for (let index = 0; index < 8; index += 1) {
			const practice = await practitioner(`numbers-${index}`);
			const engagementId = await engaged(practice, locum, [day(-40 + index)]);
			const { statementId, revision } = await sent(
				practice,
				engagementId,
				terms({ days: [worked(-40 + index, 10_000 + index)] }),
			);
			await mine.accept({ statementId, revision });
			statements.push(statementId);
		}
		const [first = ""] = statements;
		expect(await codeOf(mine.issueFeeNote({ statementId: first, data: note() }))).toBe(
			"BILLING_REQUIRED",
		);
		await mine.saveBilling({ data: billing() });
		// Refused: no number is spent.
		expect(
			await codeOf(mine.issueFeeNote({ statementId: first, data: note({ vat: "occasional" }) })),
		).toBe("TRANSITION_REFUSED");
		// Each one asked twice at once, as a double click would.
		const issued = await Promise.all(
			[...statements, ...statements].map(async (statementId) => ({
				statementId,
				number: (await mine.issueFeeNote({ statementId, data: note() })).number,
			})),
		);
		const numbers = new Map(issued.map((item) => [item.statementId, item.number]));
		for (const item of issued) expect(item.number).toBe(numbers.get(item.statementId));
		expect([...numbers.values()].sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
		const rows = await db
			.select({ number: locumFeeNotes.number, siren: locumFeeNotes.issuerSiren })
			.from(locumFeeNotes)
			.innerJoin(locumBillingDetails, eq(locumBillingDetails.id, locumFeeNotes.billingDetailsId))
			.where(eq(locumBillingDetails.organizationId, locum.orgId))
			.orderBy(asc(locumFeeNotes.number));
		expect(rows.map((row) => row.number)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
		expect(rows[0]?.siren).toBe("732829320");
	});

	it("bills the practice's share when the locum collected, with one series per business", async () => {
		const practice = await practitioner("share");
		const locum = await practitioner("share-locum");
		const engagementId = await engaged(practice, locum);
		const mine = as(locum.userId).mine;
		const api = as(practice.userId).practice;
		const org = { organizationId: practice.orgId };
		await mine.setCollector({ engagementId, collectedBy: "locum" });
		const { id: statementId } = await mine.create({ engagementId, month: null });
		const saved = await mine.save({
			statementId,
			revision: 1,
			data: terms({ days: THREE_DAYS, locumShareBps: 8_000 }),
		});
		const { revision } = await mine.send({ statementId, revision: saved.revision });
		expect(await codeOf(api.feeNoteForm({ ...org, statementId }))).toBe("NOTHING_DUE");
		await api.accept({ ...org, statementId, revision });
		expect(await codeOf(mine.feeNoteForm({ statementId }))).toBe("NOTHING_DUE");
		expect(await api.feeNoteForm({ ...org, statementId })).toEqual({
			issuer: null,
			client: { name: locum.name, addressLine: "", postcode: "", town: "" },
		});
		await mine.saveBilling({ data: billing({ name: "Camille Remplaçante" }) });
		expect((await api.feeNoteForm({ ...org, statementId })).client).toEqual({
			name: "Camille Remplaçante",
			addressLine: "2 rue de l’Exemple",
			postcode: "69001",
			town: "Lyon",
		});
		expect(
			await codeOf(api.saveBilling({ ...org, data: billing({ siren: "732829321" }) })),
		).not.toBe("OK");
		await api.saveBilling({ ...org, data: billing({ siren: "404833048", soleTrader: false }) });
		// The details are the business's: its owner reads the same ones as a locum.
		expect((await as(practice.userId).mine.billing())?.siren).toBe("404833048");
		await api.issueFeeNote({ ...org, statementId, data: note({ vat: "occasional" }) });
		const found = await feeNote(db, {
			party: { side: "locum", userId: locum.userId },
			statementId,
			nowMs: clock.now,
		});
		const printed = pdfText((await feeNotePdf(found)) ?? Buffer.alloc(0));
		expect(printed).toContain("404 833 048");
		expect(printed).toContain("remplacement occasionnel");
	});

	it("sums up a year for each side, and exports it", async () => {
		const practice = await practitioner("year");
		const locum = await practitioner("year-locum");
		const org = { organizationId: practice.orgId };
		for (const offset of [-8, -7]) {
			const engagementId = await engaged(practice, locum, [day(offset)]);
			const { statementId, revision } = await sent(
				practice,
				engagementId,
				terms({ days: [worked(offset, 150_010)], locumShareBps: 8_000 }),
			);
			await as(locum.userId).mine.accept({ statementId, revision });
		}
		const waitingFor = await engaged(practice, locum, [day(-6)]);
		const open = await sent(practice, waitingFor, terms({ days: [worked(-6, 100)] }));

		const theirs = await as(practice.userId).practice.year(org);
		expect(theirs).toMatchObject({
			year: 2026,
			years: [2026],
			waiting: [],
			totals: { feesCents: 300_020, travelCents: 0, ownCents: 60_004 },
			paid: [{ name: locum.name, cents: 240_016, statements: 2, aboveThreshold: true }],
			received: [],
		});
		const mine = await as(locum.userId).mine.year({ year: 2026 });
		expect(mine).toMatchObject({
			waiting: [{ id: open.statementId, status: "sent", otherName: practice.name }],
			totals: { ownCents: 240_016 },
			paid: [],
			received: [{ name: practice.name, cents: 240_016 }],
		});
		expect((await as(locum.userId).mine.year({ year: 2025 })).statements).toEqual([]);

		const csv = statementsCsv(
			await acceptedStatements(db, { side: "practice", organizationId: practice.orgId }, 2026),
		);
		expect(csv.trim().split("\r\n")).toHaveLength(3);
		expect(csv).toContain(";1500,10;0,00;1200,08;300,02;1200,08;Praticien remplacé;");

		const exported = await exportAccount(db, locum.userId);
		expect(exported.locum.statements).toHaveLength(3);
		expect(exported.locum.statements[0]).toMatchObject({ side: "locum", status: "accepted" });
		expect(exported.locum.billingDetails).toEqual([]);
		const printed = await statement(db, {
			party: { side: "locum", userId: locum.userId },
			statementId: open.statementId,
			nowMs: clock.now,
		});
		expect(pdfText((await statementPdf(printed)) ?? Buffer.alloc(0))).toContain(
			"Envoyé, en attente de réponse",
		);
	});

	describe("who is told", () => {
		const REASON = "Il manque 412,50 euros.";

		/** What an account was told, oldest first. */
		const told = async (userId: string) =>
			(
				await db
					.select()
					.from(notifications)
					.where(eq(notifications.userId, userId))
					.orderBy(asc(notifications.createdAt))
			).map(({ kind, path, params, organizationId, urgent, readAt }) => ({
				kind,
				path,
				params,
				organizationId,
				urgent,
				read: readAt !== null,
			}));
		const kinds = async (userId: string) => (await told(userId)).map(({ kind }) => kind);
		const pathOf = (statementId: string) => `/pro/remplacements/releves/${statementId}`;

		/** A practice with one member of each role, and a locum. */
		async function team(label: string) {
			const practice = await practitioner(label);
			const locum = await practitioner(`${label}-locum`);
			return {
				practice,
				locum,
				org: { organizationId: practice.orgId },
				colleague: await join(practice, "practitioner"),
				assistant: await join(practice, "assistant"),
				visitor: await join(practice, "visitor"),
				engagementId: await engaged(practice, locum),
			};
		}

		/** The locum collected, wrote the statement and sent it. */
		async function sentByLocum(locum: Person, engagementId: string, days = THREE_DAYS) {
			const mine = as(locum.userId).mine;
			await mine.setCollector({ engagementId, collectedBy: "locum" });
			const { id } = await mine.create({ engagementId, month: null });
			const data = terms({ days, locumShareBps: 8_000 });
			const saved = await mine.save({ statementId: id, revision: 1, data });
			const { revision } = await mine.send({ statementId: id, revision: saved.revision });
			return { statementId: id, revision };
		}

		it("tells the other side of each step, and nothing but the first day", async () => {
			const { practice, locum, org, colleague, assistant, visitor, engagementId } =
				await team("steps");
			const mine = as(locum.userId).mine;
			const api = as(practice.userId).practice;
			const writers = [practice.userId, colleague, assistant];
			const { statementId, revision } = await sent(practice, engagementId);
			const common = {
				path: pathOf(statementId),
				params: { startsOn: day(-3).date },
				urgent: false,
				read: false,
			};
			const toLocum = { ...common, organizationId: null };
			const toPractice = { ...common, organizationId: practice.orgId };
			expect(await told(locum.userId)).toEqual([{ ...toLocum, kind: "locum_statement_sent" }]);
			for (const userId of writers) expect(await told(userId)).toEqual([]);

			const contested = await mine.contest({ statementId, revision, reason: REASON });
			for (const userId of writers) {
				expect(await told(userId)).toEqual([{ ...toPractice, kind: "locum_statement_contested" }]);
			}

			// A draft again: its page is closed to the locum, and nothing leads there any more.
			const draft = await api.revise({ ...org, statementId, revision: contested.revision });
			for (const userId of [locum.userId, ...writers]) expect(await told(userId)).toEqual([]);

			// Sent again, it is news again.
			const again = await api.send({ ...org, statementId, revision: draft.revision });
			expect(await told(locum.userId)).toEqual([{ ...toLocum, kind: "locum_statement_sent" }]);
			await mine.accept({ statementId, revision: again.revision });
			for (const userId of writers) {
				expect(await told(userId)).toEqual([{ ...toPractice, kind: "locum_statement_accepted" }]);
			}

			// Refused, nobody is told; issued, once, however often it is asked for.
			expect(await codeOf(mine.issueFeeNote({ statementId, data: note() }))).toBe(
				"BILLING_REQUIRED",
			);
			await mine.saveBilling({ data: billing() });
			for (let time = 0; time < 2; time += 1) {
				await mine.issueFeeNote({ statementId, data: note() });
			}
			for (const userId of writers) {
				expect(await told(userId)).toEqual([
					{ ...toPractice, kind: "locum_statement_accepted" },
					{ ...toPractice, kind: "locum_fee_note_issued" },
				]);
			}
			expect(await kinds(locum.userId)).toEqual(["locum_statement_sent"]);
			expect(await told(visitor)).toEqual([]);
		});

		it("asks for an answer those of the practice who may give it, while they belong to it", async () => {
			const { practice, locum, org, colleague, assistant, visitor, engagementId } =
				await team("answer");
			const { statementId, revision } = await sentByLocum(locum, engagementId);
			for (const userId of [practice.userId, colleague]) {
				expect(await kinds(userId)).toEqual(["locum_statement_sent"]);
			}
			for (const userId of [assistant, visitor, locum.userId]) {
				expect(await kinds(userId)).toEqual([]);
			}
			expect(await unreadCount(db, colleague)).toBe(1);
			await db.delete(member).where(eq(member.userId, colleague));
			expect(await unreadCount(db, colleague)).toBe(0);

			const api = as(practice.userId).practice;
			await api.accept({ ...org, statementId, revision });
			await api.saveBilling({ ...org, data: billing({ siren: "404833048" }) });
			await api.issueFeeNote({ ...org, statementId, data: note({ vat: "occasional" }) });
			expect(await kinds(locum.userId)).toEqual([
				"locum_statement_accepted",
				"locum_fee_note_issued",
			]);
			expect(await kinds(colleague)).toEqual(["locum_statement_sent"]);
		});

		it("tells once of what was done twice at once, and only of what was done", async () => {
			const { practice, locum, org, engagementId } = await team("at-once");
			const api = as(practice.userId).practice;
			const mine = as(locum.userId).mine;
			await api.setCollector({ ...org, engagementId, collectedBy: "practice" });
			const { id: statementId } = await api.create({ ...org, engagementId, month: null });
			const data = terms({ days: THREE_DAYS });
			const { revision } = await api.save({ ...org, statementId, revision: 1, data });
			const sends = await Promise.all(
				Array.from({ length: 4 }, () => codeOf(api.send({ ...org, statementId, revision }))),
			);
			expect(sends.filter((code) => code === "OK")).toHaveLength(1);
			expect(await kinds(locum.userId)).toEqual(["locum_statement_sent"]);

			const at = { statementId, revision: revision + 1 };
			await Promise.all([codeOf(mine.accept(at)), codeOf(mine.contest({ ...at, reason: REASON }))]);
			const { status } = await mine.get({ statementId });
			expect(await kinds(practice.userId)).toEqual([`locum_statement_${status}`]);
		});

		it("is settled for whoever opens the statement, and no e-mail follows", async () => {
			const { practice, locum, org, colleague, assistant, engagementId } = await team("read");
			const stranger = await practitioner("read-stranger");
			const { statementId, revision } = await sentByLocum(locum, engagementId);
			const at = { statementId, revision };
			const api = as(colleague).practice;
			const unread = { [practice.userId]: 1, [colleague]: 1 };
			const expectUnread = async () => {
				for (const [userId, count] of Object.entries(unread)) {
					expect(await unreadCount(db, userId)).toBe(count);
				}
			};
			// Nobody else's doing, nor that of a page that shows an older revision.
			expect(await codeOf(as(stranger.userId).mine.read(at))).toBe("NOT_FOUND");
			expect(await codeOf(as(stranger.userId).practice.read({ ...org, ...at }))).toBe("FORBIDDEN");
			await api.read({ ...org, ...at, revision: revision - 1 });
			await as(assistant).practice.read({ ...org, ...at });
			await expectUnread();

			await api.read({ ...org, ...at });
			unread[colleague] = 0;
			await expectUnread();
			await runNotifications(db, {
				now: () => Date.now() + DAY,
				transport: async () => {},
				sendPush: null,
			});
			const emailed = async (userId: string) =>
				(
					await db
						.select({ status: notificationDeliveries.status })
						.from(notificationDeliveries)
						.innerJoin(notifications, eq(notifications.id, notificationDeliveries.notificationId))
						.where(eq(notifications.userId, userId))
				).map((row) => row.status);
			expect(await emailed(colleague)).toEqual(["skipped"]);
			expect(await emailed(practice.userId)).toEqual(["sent"]);

			await as(practice.userId).practice.contest({ ...org, ...at, reason: REASON });
			await as(locum.userId).mine.read({ statementId, revision: revision + 1 });
			expect(await unreadCount(db, locum.userId)).toBe(0);
		});

		it("tells nobody of a side that has left, nor leads to a statement that went with it", async () => {
			const { practice, locum, org, engagementId } = await team("gone");
			const settled = await sentByLocum(locum, engagementId);
			const api = as(practice.userId).practice;
			await api.accept({ ...org, ...settled });
			await api.saveBilling({ ...org, data: billing({ siren: "404833048" }) });
			const other = await engaged(practice, locum, [day(-9)]);
			const open = await sentByLocum(locum, other, [worked(-9, 10_000)]);
			expect((await told(practice.userId)).map(({ path }) => path)).toEqual([
				pathOf(settled.statementId),
				pathOf(open.statementId),
			]);
			await deleteAccount(db, memoryDriver(), {
				userId: locum.userId,
				practices: {},
				nowMs: clock.now,
			});
			expect((await told(practice.userId)).map(({ path }) => path)).toEqual([
				pathOf(settled.statementId),
			]);
			const { statementId } = settled;
			await api.issueFeeNote({ ...org, statementId, data: note({ vat: "occasional" }) });
			expect(
				(await db.select().from(notifications)).filter(
					(row) => row.kind === "locum_fee_note_issued" && row.path === pathOf(statementId),
				),
			).toEqual([]);
		});

		it("settles the fees all the same when the notifications are off", async () => {
			process.env.FEATURE_NOTIFICATIONS = "false";
			const { practice, locum, assistant, engagementId } = await team("silent");
			const at = await sent(practice, engagementId);
			await as(locum.userId).mine.read(at);
			await as(locum.userId).mine.accept(at);
			for (const userId of [practice.userId, assistant, locum.userId]) {
				expect(await told(userId)).toEqual([]);
			}
			process.env.FEATURE_LOCUM = "false";
			expect(await codeOf(as(locum.userId).mine.read(at))).toBe("LOCUM_DISABLED");
		});
	});

	describe("leaving", () => {
		const storage = memoryDriver();

		async function settled(label: string) {
			const practice = await practitioner(label);
			const locum = await practitioner(`${label}-locum`);
			const accepted = await engaged(practice, locum, [day(-20)]);
			const first = await sent(practice, accepted, terms({ days: [worked(-20, 30_000)] }));
			const mine = as(locum.userId).mine;
			await mine.accept(first);
			await mine.saveBilling({ data: billing() });
			await mine.issueFeeNote({ statementId: first.statementId, data: note() });
			const open = await sent(
				practice,
				await engaged(practice, locum, [day(-19)]),
				terms({ days: [worked(-19, 30_000)] }),
			);
			return { practice, locum, accepted: first.statementId, open: open.statementId };
		}

		it("keeps the accepted statements and the notes for the practice when the locum leaves", async () => {
			const { practice, locum, accepted, open } = await settled("leave");
			await deleteAccount(db, storage, {
				userId: locum.userId,
				practices: {},
				nowMs: clock.now,
			});
			const api = as(practice.userId).practice;
			const org = { organizationId: practice.orgId };
			expect(await codeOf(api.get({ ...org, statementId: open }))).toBe("NOT_FOUND");
			const kept = await api.get({ ...org, statementId: accepted });
			expect(kept).toMatchObject({ status: "accepted", feeNote: { issued: { number: 1 } } });
			expect(await codeOf(api.correct({ ...org, statementId: accepted }))).toBe("OTHER_SIDE_LEFT");
			expect(
				await db
					.select()
					.from(locumBillingDetails)
					.where(eq(locumBillingDetails.organizationId, locum.orgId)),
			).toEqual([]);
			const found = await feeNote(db, {
				party: { side: "practice", organizationId: practice.orgId },
				statementId: accepted,
				nowMs: clock.now,
			});
			expect(found.note.issuerName).toBe("Camille Exemple");
		});

		it("keeps them for the locum when the practice closes", async () => {
			const { practice, locum, accepted, open } = await settled("close");
			await as(practice.userId).practice.saveBilling({
				organizationId: practice.orgId,
				data: billing({ siren: "404833048" }),
			});
			await deleteAccount(db, storage, {
				userId: practice.userId,
				practices: { [practice.orgId]: { kind: "close" } },
				nowMs: clock.now,
			});
			const mine = as(locum.userId).mine;
			expect(await codeOf(mine.get({ statementId: open }))).toBe("NOT_FOUND");
			expect((await mine.get({ statementId: accepted })).status).toBe("accepted");
			expect(
				await db
					.select()
					.from(locumBillingDetails)
					.where(eq(locumBillingDetails.organizationId, practice.orgId)),
			).toEqual([]);
		});

		it("deletes statements and notes with their engagement, after the retention", async () => {
			const { accepted } = await settled("retention");
			const rows = () =>
				db.select().from(locumFeeNotes).where(eq(locumFeeNotes.statementId, accepted));
			await runLocumJob(db, NOW + 700 * DAY);
			expect(await rows()).toHaveLength(1);
			await runLocumJob(db, NOW + 720 * DAY);
			expect(await rows()).toEqual([]);
			expect(
				await db.select().from(locumStatements).where(eq(locumStatements.id, accepted)),
			).toEqual([]);
		});
	});
});
