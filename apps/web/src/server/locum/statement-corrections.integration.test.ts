/**
 * Corrections of statements against a real, migrated database (DATABASE_URL_TEST): the days worked
 * before a cancellation, agreed by both sides, and the credit notes that cancel an issued fee note.
 * Synthetic data only, in a database of its own (it runs the global `locum` job). Skipped when the
 * variable is unset.
 */
import { randomBytes, randomUUID } from "node:crypto";
import {
	addDays,
	LOCUM_PARTIES,
	type LocumDay,
	type LocumParty,
	owedTo,
} from "@apercura/core/locum";
import { createDb, type Database } from "@apercura/db";
import {
	claims,
	locumBillingDetails,
	locumEngagementDays,
	locumEngagements,
	locumFeeNotes,
	locumProfiles,
	locumStatements,
	locumWorkedDayLists,
	member,
	notifications,
	organization,
	user,
} from "@apercura/db/schema";
import { TRPCError } from "@trpc/server";
import { asc, eq } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { FeeNoteData } from "~/lib/locum-statement-schema";
import { isolatedDatabase } from "~/test/isolated-database";
import { pdfText } from "~/test/pdf-text";
import { type Context, createCallerFactory, type SessionContext } from "~/trpc/init";
import { locumRouter } from "~/trpc/routers/locum";

const url = process.env.DATABASE_URL_TEST;
process.env.FEATURE_LOCUM = "true";
process.env.FEATURE_LOCUM_CONTRACTS = "true";
process.env.FEATURE_LOCUM_CORRECTIONS = "true";
process.env.FEATURE_NOTIFICATIONS = "true";
// The links of the e-mails, the unsubscribe one included, are signed.
process.env.APP_URL = "https://apercura.example";
process.env.BETTER_AUTH_SECRET = randomBytes(32).toString("base64");

const createCaller = createCallerFactory(locumRouter);
const DAY = 86_400_000;

interface Person {
	userId: string;
	orgId: string;
	profileId: string;
	name: string;
}

describe.skipIf(!url)("corrections of statements (database)", { timeout: 60_000 }, async () => {
	const { deleteAccount, exportAccount } = await import("~/server/account/service");
	const { memoryDriver } = await import("~/server/storage");
	const { issuedDocuments } = await import("./issued-documents");
	const { runLocumJob } = await import("./lifecycle");
	const { creditNote } = await import("./statement-billing");
	const { billingCsv, statementsCsv } = await import("./statement-csv");
	const { creditNotePdf } = await import("./statement-documents");
	const { acceptedStatements, documentsOfYear } = await import("./statement-year");

	const database = isolatedDatabase("locum_corrections");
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
		process.env.FEATURE_LOCUM_CORRECTIONS = "true";
	});

	/** Every procedure of the module, as this person. */
	function callerOf(userId: string) {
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
		return createCaller(ctx);
	}
	const as = (userId: string) => callerOf(userId).statements;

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
		return { userId, orgId, profileId: profile?.id ?? "", name: `Camille Exemple-${label}` };
	}

	/** Cancelled by the locum at `at`, which is now unless said otherwise. */
	const cancelled = (at = NOW) => ({
		status: "cancelled",
		cancelledAt: new Date(at),
		cancelledBy: "locum",
		cancelCause: "requested",
	});

	/** A replacement as an acceptance leaves it, or cancelled since. */
	async function engaged(
		{ practice, locum }: Pair,
		days: LocumDay[],
		over: Partial<typeof locumEngagements.$inferInsert> = {},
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
				retrocessionPercent: 50,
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

	interface Pair {
		practice: Person;
		locum: Person;
	}

	/** The two sides of a replacement, each with the procedures of its side. */
	async function pair(label: string) {
		const practice = await practitioner(label);
		const locum = await practitioner(`${label}-locum`);
		return {
			practice,
			locum,
			org: { organizationId: practice.orgId },
			theirs: as(practice.userId).practice,
			mine: as(locum.userId).mine,
		};
	}
	type Sides = Awaited<ReturnType<typeof pair>>;

	type SaveInput = Parameters<Sides["mine"]["save"]>[0]["data"];
	const terms = (over: Partial<SaveInput> = {}): SaveInput => ({
		days: [],
		locumShareBps: 5_000,
		travelShareBps: null,
		dailyMinimumCents: null,
		note: null,
		...over,
	});
	const worked = (offset: number, feesCents: number) => ({
		date: day(offset).date,
		feesCents,
		travelCents: 0,
	});

	const billing = (siren: string) => ({
		name: "Camille Exemple",
		soleTrader: true,
		addressLine: "2 rue de l’Exemple",
		postcode: "69001",
		town: "Lyon",
		siren,
	});
	const saveBilling = async ({ org, mine, theirs }: Sides) => {
		await mine.saveBilling({ data: billing("732829320") });
		await theirs.saveBilling({ ...org, data: billing("404833048") });
	};
	const note = (vat: FeeNoteData["vat"]): FeeNoteData => ({
		vat,
		dueOn: null,
		client: {
			name: "Cabinet Exemple",
			addressLine: "1 rue de l’Exemple",
			postcode: "75011",
			town: "Paris",
		},
	});

	/** What each side does with a statement, whichever router it goes through. */
	const sideOf = ({ org, mine, theirs }: Sides, side: LocumParty) =>
		side === "locum"
			? {
					get: (statementId: string) => mine.get({ statementId }),
					correct: (statementId: string) => mine.correct({ statementId }),
					save: (statementId: string, revision: number, data: SaveInput) =>
						mine.save({ statementId, revision, data }),
					send: (statementId: string, revision: number) => mine.send({ statementId, revision }),
					accept: (statementId: string, revision: number) => mine.accept({ statementId, revision }),
					issue: (statementId: string) => mine.issueFeeNote({ statementId, data: note("care") }),
					credit: (statementId: string) => mine.issueCreditNote({ statementId }),
				}
			: {
					get: (statementId: string) => theirs.get({ ...org, statementId }),
					correct: (statementId: string) => theirs.correct({ ...org, statementId }),
					save: (statementId: string, revision: number, data: SaveInput) =>
						theirs.save({ ...org, statementId, revision, data }),
					send: (statementId: string, revision: number) =>
						theirs.send({ ...org, statementId, revision }),
					accept: (statementId: string, revision: number) =>
						theirs.accept({ ...org, statementId, revision }),
					issue: (statementId: string) =>
						theirs.issueFeeNote({ ...org, statementId, data: note("occasional") }),
					credit: (statementId: string) => theirs.issueCreditNote({ ...org, statementId }),
				};
	const other = (side: LocumParty): LocumParty => (side === "locum" ? "practice" : "locum");

	/** Fills a draft, sends it and has the other side accept it. */
	async function agree(sides: Sides, writer: LocumParty, statementId: string, data: SaveInput) {
		const saved = await sideOf(sides, writer).save(statementId, 1, data);
		const sent = await sideOf(sides, writer).send(statementId, saved.revision);
		await sideOf(sides, other(writer)).accept(statementId, sent.revision);
		return statementId;
	}

	/** The first accepted statement of a replacement, whose fees `writer` collected. */
	async function settled(
		sides: Sides,
		engagementId: string,
		data: SaveInput,
		writer: LocumParty = "practice",
	) {
		const { org, mine, theirs } = sides;
		await mine.setCollector({ engagementId, collectedBy: writer });
		const { id } = await (writer === "locum"
			? mine.create({ engagementId, month: null })
			: theirs.create({ ...org, engagementId, month: null }));
		return agree(sides, writer, id, data);
	}

	async function corrected(
		sides: Sides,
		statementId: string,
		data: SaveInput,
		writer: LocumParty = "practice",
	) {
		const { id } = await sideOf(sides, writer).correct(statementId);
		return agree(sides, writer, id, data);
	}

	/** Does what the page asks of a side until nothing is left to issue. */
	async function bill(sides: Sides, side: LocumParty, statementId: string) {
		const own = sideOf(sides, side);
		for (let count = 0; count < 4; count += 1) {
			const { step, toCredit } = (await own.get(statementId)).feeNote;
			if (step === "none") return;
			if (step === "credit") await own.credit(toCredit?.statementId ?? "");
			else await own.issue(statementId);
		}
		throw new Error("The notes of a statement never settle");
	}

	const numbersOf = async (person: Person) =>
		(
			await db
				.select({ number: locumFeeNotes.number })
				.from(locumFeeNotes)
				.innerJoin(locumBillingDetails, eq(locumBillingDetails.id, locumFeeNotes.billingDetailsId))
				.where(eq(locumBillingDetails.organizationId, person.orgId))
				.orderBy(asc(locumFeeNotes.number))
		).map((row) => row.number);
	const upTo = (count: number) => Array.from({ length: count }, (_, index) => index + 1);

	describe("the days worked before a cancellation", () => {
		const PLANNED = [day(-3), day(-2), day(-1, "morning"), day(1), day(2)];

		it("does not exist while the feature is off", async () => {
			const sides = await pair("off");
			const engagementId = await engaged(sides, PLANNED, cancelled());
			process.env.FEATURE_LOCUM_CORRECTIONS = "false";
			const { mine } = sides;
			expect(await codeOf(mine.proposeWorkedDays({ engagementId, days: [day(-3)] }))).toBe(
				"NOT_FOUND",
			);
			expect(await codeOf(mine.confirmWorkedDays({ engagementId, listId: randomUUID() }))).toBe(
				"NOT_FOUND",
			);
			expect(await codeOf(mine.issueCreditNote({ statementId: randomUUID() }))).toBe("NOT_FOUND");
			expect(await mine.ofEngagement({ engagementId })).toMatchObject({
				settleable: false,
				workedDays: null,
				periods: [],
			});
			expect(await codeOf(mine.setCollector({ engagementId, collectedBy: "locum" }))).toBe(
				"ENGAGEMENT_CANCELLED",
			);
		});

		it("changes nothing for a replacement cancelled before its first day, or not at all", async () => {
			const sides = await pair("before");
			const { mine } = sides;
			const early = await engaged(sides, PLANNED, cancelled(NOW - 5 * DAY));
			expect(await mine.ofEngagement({ engagementId: early })).toMatchObject({
				settleable: false,
				workedDays: null,
			});
			const propose = (engagementId: string) =>
				codeOf(mine.proposeWorkedDays({ engagementId, days: [] }));
			expect(await propose(early)).toBe("ENGAGEMENT_CANCELLED");
			expect(await codeOf(mine.setCollector({ engagementId: early, collectedBy: "locum" }))).toBe(
				"ENGAGEMENT_CANCELLED",
			);
			const standing = await engaged(sides, [day(-9)]);
			expect(await propose(standing)).toBe("TRANSITION_REFUSED");
			expect((await mine.ofEngagement({ engagementId: standing })).workedDays).toBeNull();
		});

		it("reads the day of the cancellation where the replacement takes place", async () => {
			const sides = await pair("midnight");
			// 23:30 in London on the 8th is 00:30 on the 9th in Paris.
			const engagementId = await engaged(sides, PLANNED, cancelled(Date.UTC(2026, 10, 8, 23, 30)));
			const { workedDays } = await sides.mine.ofEngagement({ engagementId });
			expect(workedDays?.workable.map(({ date }) => date)).toEqual(
				PLANNED.slice(0, 3).map(({ date }) => date),
			);
		});

		it("settles the days both sides agree on, and those only", async () => {
			const sides = await pair("worked");
			const { mine, theirs, org } = sides;
			const engagementId = await engaged(sides, PLANNED, cancelled());
			const at = { ...org, engagementId };
			expect(await mine.ofEngagement({ engagementId })).toMatchObject({
				status: "cancelled",
				settleable: false,
				periods: [],
				workedDays: { proposed: null, agreed: null, open: true },
			});
			expect(await codeOf(mine.setCollector({ engagementId, collectedBy: "practice" }))).toBe(
				"WORKED_DAYS_REQUIRED",
			);
			// Not planned, still to come when it was cancelled, or the other half of the day.
			for (const wrong of [day(-4), day(1), day(-1, "afternoon")]) {
				expect(await codeOf(mine.proposeWorkedDays({ engagementId, days: [wrong] }))).toBe(
					"UNKNOWN_DAY",
				);
			}

			const first = await mine.proposeWorkedDays({ engagementId, days: PLANNED.slice(0, 3) });
			expect(await codeOf(mine.confirmWorkedDays({ engagementId, listId: first.id }))).toBe(
				"TRANSITION_REFUSED",
			);
			expect((await theirs.ofEngagement(at)).workedDays?.proposed).toEqual({
				id: first.id,
				mine: false,
				days: PLANNED.slice(0, 3),
			});
			// The practice remembers it otherwise, and says so with a list of its own.
			const list = [day(-3), day(-2, "morning")];
			const second = await theirs.proposeWorkedDays({ ...at, days: list });
			expect(await codeOf(theirs.confirmWorkedDays({ ...at, listId: first.id }))).toBe(
				"STALE_REVISION",
			);
			await mine.confirmWorkedDays({ engagementId, listId: second.id });
			// Confirmed twice, as a double click would: the same answer.
			expect(await mine.confirmWorkedDays({ engagementId, listId: second.id })).toEqual(second);

			expect(await mine.ofEngagement({ engagementId })).toMatchObject({
				settleable: true,
				periods: [{ month: null, from: day(-3).date, to: day(-2).date }],
				workedDays: { proposed: null, agreed: list },
			});
			await mine.setCollector({ engagementId, collectedBy: "practice" });
			const { id: statementId } = await theirs.create({ ...at, month: null });
			const save = (data: SaveInput) =>
				codeOf(theirs.save({ ...org, statementId, revision: 1, data }));
			expect(await save(terms({ days: [worked(-1, 100)] }))).toBe("UNKNOWN_DAY");
			await agree(
				sides,
				"practice",
				statementId,
				terms({ days: [worked(-3, 10_000), worked(-2, 1_000)], dailyMinimumCents: 8_000 }),
			);
			const read = await mine.get({ statementId });
			expect(read.worked.map(({ part }) => part)).toEqual(["full", "morning"]);
			// Guaranteed: EUR 80 for the day, EUR 40 for the half that was worked.
			expect(read.settlement?.due).toEqual({ cents: 12_000, from: "practice", to: "locum" });

			const party = { side: "practice", organizationId: sides.practice.orgId } as const;
			const csv = statementsCsv(await acceptedStatements(db, party, 2026));
			expect(csv).toContain(`;110,00;0,00;120,00;-10,00;120,00;`);
			expect((await mine.year({ year: 2026 })).totals).toMatchObject({ ownCents: 12_000 });
			const exported = await exportAccount(db, sides.locum.userId);
			expect(exported.locum.engagements[0]).toMatchObject({
				workedDays: [{ proposedBy: "practice", days: list }],
			});
		});

		it("shows the agreed days beside the contract, and counts them as the last time together", async () => {
			const sides = await pair("elsewhere");
			const { mine, theirs, org, practice, locum } = sides;
			const engagementId = await engaged(sides, PLANNED, cancelled());
			const before = await engaged(sides, [day(-20), day(-19)]);
			await callerOf(practice.userId).favourites.setLocum({
				...org,
				profileId: locum.profileId,
				keep: true,
			});
			await callerOf(locum.userId).favourites.setPractice({
				practiceId: practice.orgId,
				keep: true,
			});
			const lastTogether = async () => [
				(await callerOf(practice.userId).favourites.locums(org))[0]?.lastEngagement,
				(await callerOf(locum.userId).favourites.practices())[0]?.lastEngagement,
			];
			const onContract = async () => [
				(await callerOf(practice.userId).contracts.practice.ofEngagement({ ...org, engagementId }))
					.workedDays,
				(await callerOf(locum.userId).contracts.mine.ofEngagement({ engagementId })).workedDays,
			];

			// A list that waits for an answer says nothing yet.
			const list = [day(-3), day(-2, "morning")];
			const { id: listId } = await mine.proposeWorkedDays({ engagementId, days: list });
			const earlier = { id: before, startsOn: day(-20).date, endsOn: day(-19).date };
			expect(await lastTogether()).toEqual([earlier, earlier]);
			expect(await onContract()).toEqual([null, null]);

			await theirs.confirmWorkedDays({ ...org, engagementId, listId });
			const last = { id: engagementId, startsOn: day(-3).date, endsOn: day(-2).date };
			expect(await lastTogether()).toEqual([last, last]);
			expect(await onContract()).toEqual([list, list]);

			// Nothing was worked after all: the time before is the last one again.
			const none = await mine.proposeWorkedDays({ engagementId, days: [] });
			await theirs.confirmWorkedDays({ ...org, engagementId, listId: none.id });
			expect(await lastTogether()).toEqual([earlier, earlier]);
			expect(await onContract()).toEqual([[], []]);
		});

		it("is closed to strangers, and to the assistant of the practice", async () => {
			const sides = await pair("rights");
			const stranger = await practitioner("rights-stranger");
			const engagementId = await engaged(sides, PLANNED, cancelled());
			const { id: listId } = await sides.mine.proposeWorkedDays({ engagementId, days: [] });
			const outside = as(stranger.userId);
			const theirOrg = { organizationId: stranger.orgId };
			expect(await codeOf(outside.mine.proposeWorkedDays({ engagementId, days: [] }))).toBe(
				"NOT_FOUND",
			);
			expect(
				await codeOf(outside.practice.confirmWorkedDays({ ...theirOrg, engagementId, listId })),
			).toBe("NOT_FOUND");
			expect(
				await codeOf(outside.practice.confirmWorkedDays({ ...sides.org, engagementId, listId })),
			).toBe("FORBIDDEN");
			const assistant = await addUser("assistant");
			await db.insert(member).values({
				id: `member-${assistant}`,
				organizationId: sides.practice.orgId,
				userId: assistant,
				role: "assistant",
			});
			const helping = as(assistant).practice;
			expect(await codeOf(helping.confirmWorkedDays({ ...sides.org, engagementId, listId }))).toBe(
				"FORBIDDEN",
			);
			expect(
				(await helping.ofEngagement({ ...sides.org, engagementId })).workedDays?.proposed?.id,
			).toBe(listId);
		});

		it("lets one answer through when a list is confirmed and replaced at once", async () => {
			const sides = await pair("race");
			const { mine, theirs, org } = sides;
			const engagementId = await engaged(sides, PLANNED, cancelled());
			const { id: listId } = await mine.proposeWorkedDays({ engagementId, days: [day(-3)] });
			const answers = await Promise.all([
				codeOf(theirs.confirmWorkedDays({ ...org, engagementId, listId })),
				codeOf(mine.proposeWorkedDays({ engagementId, days: [day(-2)] })),
			]);
			expect(answers[1]).toBe("OK");
			const { workedDays } = await mine.ofEngagement({ engagementId });
			expect(workedDays?.proposed?.days).toEqual([day(-2)]);
			expect(workedDays?.agreed).toEqual(answers[0] === "OK" ? [day(-3)] : null);
		});

		it("brings a statement nobody accepted yet back to the days that were worked", async () => {
			const sides = await pair("refit");
			const { mine, theirs, org } = sides;
			const engagementId = await engaged(sides, PLANNED.slice(0, 3));
			await mine.setCollector({ engagementId, collectedBy: "practice" });
			const { id: statementId } = await theirs.create({ ...org, engagementId, month: null });
			const saved = await theirs.save({
				...org,
				statementId,
				revision: 1,
				data: terms({ days: [worked(-3, 10_000), worked(-2, 20_000), worked(-1, 30_000)] }),
			});
			await theirs.send({ ...org, statementId, revision: saved.revision });
			await db
				.update(locumEngagements)
				.set(cancelled())
				.where(eq(locumEngagements.id, engagementId));
			const list = await theirs.proposeWorkedDays({
				...org,
				engagementId,
				days: [day(-3), day(-2, "afternoon")],
			});
			await mine.confirmWorkedDays({ engagementId, listId: list.id });
			// A draft again: its writer's own until it is sent.
			expect(await codeOf(mine.get({ statementId }))).toBe("NOT_FOUND");
			expect(await theirs.get({ ...org, statementId })).toMatchObject({
				status: "draft",
				endsOn: day(-2).date,
				worked: [
					{ ...day(-3), feesCents: 10_000 },
					{ ...day(-2, "afternoon"), feesCents: 20_000 },
				],
			});
			// Nothing was worked after all: there is nothing left to write.
			const none = await theirs.proposeWorkedDays({ ...org, engagementId, days: [] });
			await mine.confirmWorkedDays({ engagementId, listId: none.id });
			expect(await codeOf(theirs.get({ ...org, statementId }))).toBe("NOT_FOUND");
			expect(await theirs.ofEngagement({ ...org, engagementId })).toMatchObject({
				periods: [],
				statements: [],
				workedDays: { agreed: [] },
			});
		});

		it("never undoes a day an accepted statement settles, and adds one with a correction", async () => {
			const sides = await pair("settled");
			const { mine, theirs, org } = sides;
			const engagementId = await engaged(sides, PLANNED, cancelled());
			const agreeOn = async (days: LocumDay[]) => {
				const { id: listId } = await mine.proposeWorkedDays({ engagementId, days });
				await theirs.confirmWorkedDays({ ...org, engagementId, listId });
			};
			await agreeOn([day(-3)]);
			const statementId = await settled(sides, engagementId, terms({ days: [worked(-3, 10_000)] }));
			for (const days of [[], [day(-2)], [day(-3, "morning")]]) {
				expect(await codeOf(mine.proposeWorkedDays({ engagementId, days }))).toBe("DAY_SETTLED");
			}
			await agreeOn([day(-3), day(-2)]);
			const second = await corrected(
				sides,
				statementId,
				terms({ days: [worked(-3, 10_000), worked(-2, 6_000)] }),
			);
			expect(await mine.get({ statementId: second })).toMatchObject({
				startsOn: day(-3).date,
				endsOn: day(-2).date,
				settlement: { due: { cents: 8_000 } },
			});
		});
	});

	describe("credit notes", () => {
		const one = (feesCents: number, over: Partial<SaveInput> = {}) =>
			terms({ days: [worked(-3, feesCents)], ...over });

		it("cancels the former note before a new one, in the same series", async () => {
			const sides = await pair("credit");
			const { mine, theirs, org } = sides;
			await saveBilling(sides);
			const engagementId = await engaged(sides, [day(-3)]);
			const first = await settled(sides, engagementId, one(20_000));
			expect(await mine.issueFeeNote({ statementId: first, data: note("care") })).toEqual({
				number: 1,
			});
			// Nothing says otherwise yet.
			expect(await codeOf(mine.issueCreditNote({ statementId: first }))).toBe("NOTHING_TO_CREDIT");

			const second = await corrected(sides, first, one(15_000));
			expect((await mine.get({ statementId: second })).feeNote).toMatchObject({
				mine: true,
				issued: null,
				step: "credit",
				toCredit: { statementId: first, number: 1 },
				others: [{ kind: "note", number: 1 }],
			});
			expect(await codeOf(mine.issueFeeNote({ statementId: second, data: note("care") }))).toBe(
				"CREDIT_NOTE_FIRST",
			);
			expect(await codeOf(mine.feeNoteForm({ statementId: second }))).toBe("CREDIT_NOTE_FIRST");
			// The side that was billed has nothing to cancel.
			expect(await codeOf(theirs.issueCreditNote({ ...org, statementId: first }))).toBe(
				"NOTHING_TO_CREDIT",
			);
			expect(await mine.issueCreditNote({ statementId: first })).toEqual({ number: 2 });
			expect(await mine.issueCreditNote({ statementId: first })).toEqual({ number: 2 });
			expect(await mine.issueFeeNote({ statementId: second, data: note("care") })).toEqual({
				number: 3,
			});
			expect(await numbersOf(sides.locum)).toEqual([1, 2, 3]);

			// The first note is untouched, and says what cancels it.
			expect(await theirs.get({ ...org, statementId: first })).toMatchObject({
				status: "superseded",
				feeNote: {
					issued: { number: 1 },
					credit: { number: 2, issuedOn: today },
					others: [{ kind: "note", number: 3 }],
				},
			});
			const found = await creditNote(db, {
				party: { side: "practice", organizationId: sides.practice.orgId },
				statementId: first,
				nowMs: clock.now,
			});
			expect(found).toMatchObject({
				note: { number: 2, vat: "care", clientName: "Cabinet Exemple", replacesId: null },
				credits: { number: 1, issuedOn: today },
			});
			const printed = pdfText((await creditNotePdf(found)) ?? Buffer.alloc(0)).replace(/\s/g, " ");
			expect(printed).toContain("Avoir RET-0002");
			expect(printed).toContain("la note d’honoraires RET-0001 du 10 novembre 2026");
			expect(printed).toContain("100,00 €");
			await expect(
				creditNote(db, {
					party: { side: "practice", organizationId: sides.practice.orgId },
					statementId: second,
					nowMs: clock.now,
				}),
			).rejects.toMatchObject({ code: "NOT_FOUND" });

			const exported = await exportAccount(db, sides.locum.userId);
			expect(exported.locum.statements.find((row) => row.feeNote && row.creditNote)).toMatchObject({
				creditNote: { number: 2, cancelsNumber: 1 },
			});
		});

		it("leaves a note whose amount a correction does not change", async () => {
			const sides = await pair("covering");
			const { mine } = sides;
			await saveBilling(sides);
			const engagementId = await engaged(sides, [day(-3), day(-2)]);
			const first = await settled(
				sides,
				engagementId,
				terms({ days: [worked(-3, 10_000), worked(-2, 2_000)] }),
			);
			await bill(sides, "locum", first);
			const second = await corrected(
				sides,
				first,
				terms({ days: [worked(-3, 6_000), worked(-2, 6_000)] }),
			);
			expect((await mine.get({ statementId: second })).feeNote).toMatchObject({
				step: "none",
				issued: null,
				covering: { number: 1, statementId: first },
			});
			expect(await codeOf(mine.issueCreditNote({ statementId: first }))).toBe("NOTHING_TO_CREDIT");
			expect(await codeOf(mine.issueFeeNote({ statementId: second, data: note("care") }))).toBe(
				"NOTHING_DUE",
			);
			const { statements } = await mine.year({ year: 2026 });
			expect(statements).toMatchObject([{ id: second, noteNumber: 1 }]);
			// The next correction does change it: the note to cancel is two statements back.
			const third = await corrected(sides, second, terms());
			expect((await mine.get({ statementId: third })).feeNote).toMatchObject({
				step: "credit",
				toCredit: { statementId: first },
			});
			await bill(sides, "locum", third);
			expect(await numbersOf(sides.locum)).toEqual([1, 2]);
		});

		it("lets each side cancel its own when a correction turns the debt round", async () => {
			const sides = await pair("round");
			await saveBilling(sides);
			const engagementId = await engaged(sides, [day(-3)]);
			// The locum collected EUR 400 and keeps half of it.
			const first = await settled(sides, engagementId, one(40_000), "locum");
			await bill(sides, "practice", first);
			// EUR 10 in the end, for a guaranteed EUR 100: the practice owes the rest.
			const second = await corrected(
				sides,
				first,
				one(1_000, { dailyMinimumCents: 10_000 }),
				"locum",
			);
			const { settlement, feeNote } = await sides.mine.get({ statementId: second });
			expect(settlement?.due).toEqual({ cents: 9_000, from: "practice", to: "locum" });
			expect(feeNote).toMatchObject({ mine: true, step: "note" });
			await bill(sides, "locum", second);
			await bill(sides, "practice", second);
			expect(await numbersOf(sides.practice)).toEqual([1, 2]);
			expect(await numbersOf(sides.locum)).toEqual([1]);
		});

		it("keeps notes less credit notes equal to what is due, after any corrections", async () => {
			const sides = await pair("random");
			await saveBilling(sides);
			const engagementId = await engaged(sides, [day(-3)]);
			// A fixed seed: the same corrections at each run.
			let state = 20_261_110;
			const draw = (bound: number) => {
				state = (state * 48_271) % 2_147_483_647;
				return state % bound;
			};
			const version = () => {
				const fees = [0, 1, 9_999, 20_001, 40_000][draw(5)] ?? 0;
				return one(fees, {
					locumShareBps: [0, 3_333, 7_999, 10_000][draw(4)] ?? 0,
					dailyMinimumCents: [null, 1, 15_000][draw(3)] ?? null,
				});
			};
			let current = await settled(sides, engagementId, version(), "locum");
			for (let round = 0; round < 14; round += 1) {
				// Some corrections follow one another before anybody issues anything.
				if (draw(3) > 0) {
					for (const side of LOCUM_PARTIES) await bill(sides, side, current);
					const [statement] = await db
						.select()
						.from(locumStatements)
						.where(eq(locumStatements.id, current));
					const documents = await issuedDocuments(
						db,
						eq(locumStatements.engagementId, engagementId),
					);
					for (const side of LOCUM_PARTIES) {
						const net = documents
							.filter((item) => item.side === side)
							.reduce((sum, item) => sum + item.netCents, 0);
						expect(net).toBe(owedTo(side, statement ?? { dueCents: null, dueFrom: null }));
					}
				}
				current = await corrected(sides, current, version(), "locum");
			}
			let issued = 0;
			for (const person of [sides.locum, sides.practice]) {
				const numbers = await numbersOf(person);
				expect(numbers).toEqual(upTo(numbers.length));
				// Both sides had something to issue, or the corrections drawn would prove little.
				expect(numbers).not.toEqual([]);
				issued += numbers.length;
			}
			expect(issued).toBeGreaterThan(8);
		});

		it("numbers notes and credit notes issued at once without a gap", async () => {
			const locum = await pair("numbers");
			await saveBilling(locum);
			const former: string[] = [];
			const fresh: string[] = [];
			for (let index = 0; index < 8; index += 1) {
				// One locum and eight practices: one series for them all.
				const { practice } = await pair(`numbers-${index}`);
				const sides: Sides = {
					...locum,
					practice,
					org: { organizationId: practice.orgId },
					theirs: as(practice.userId).practice,
				};
				const engagementId = await engaged(sides, [day(-40 + index)]);
				const data = (cents: number) => terms({ days: [worked(-40 + index, cents)] });
				const first = await settled(sides, engagementId, data(20_000));
				if (index < 4) {
					await bill(sides, "locum", first);
					await corrected(sides, first, data(10_000));
					former.push(first);
				} else fresh.push(first);
			}
			expect(await numbersOf(locum.locum)).toEqual(upTo(4));
			const { mine } = locum;
			// Each one asked twice, as a double click would.
			const issued = await Promise.all(
				[...former, ...fresh, ...former, ...fresh].map(async (statementId) => ({
					statementId,
					number: (former.includes(statementId)
						? await mine.issueCreditNote({ statementId })
						: await mine.issueFeeNote({ statementId, data: note("care") })
					).number,
				})),
			);
			const numbers = new Map(issued.map((item) => [item.statementId, item.number]));
			for (const item of issued) expect(item.number).toBe(numbers.get(item.statementId));
			expect(await numbersOf(locum.locum)).toEqual(upTo(12));
		});

		it("refuses in the database a second credit note, or one on another statement", async () => {
			const sides = await pair("constraints");
			await saveBilling(sides);
			const engagementId = await engaged(sides, [day(-3)]);
			const first = await settled(sides, engagementId, one(20_000));
			await bill(sides, "locum", first);
			const second = await corrected(sides, first, one(10_000));
			await bill(sides, "locum", second);
			const rows = await db.select().from(locumFeeNotes).orderBy(asc(locumFeeNotes.number));
			const credit = rows.find((row) => row.creditsId && row.statementId === first);
			if (!credit) throw new Error("No credit note");
			const { id: _, ...copy } = credit;
			for (const over of [
				{},
				{ statementId: second },
				{ creditsId: null },
				{ dueOn: "2026-12-01" },
			]) {
				await expect(
					db.insert(locumFeeNotes).values({ ...copy, ...over, number: 99 }),
				).rejects.toThrow();
			}
		});

		it("nets the year a credit note is issued in, whatever the year of the note", async () => {
			const sides = await pair("year");
			const { mine, theirs, org } = sides;
			await saveBilling(sides);
			const engagementId = await engaged(sides, [day(-3)]);
			const first = await settled(sides, engagementId, one(20_000));
			await bill(sides, "locum", first);
			clock.now = Date.UTC(2027, 0, 12, 11);
			const second = await corrected(sides, first, one(15_000));
			await bill(sides, "locum", second);

			const before = await mine.year({ year: 2026 });
			// The correction counts for the year of the statement it replaces.
			expect(before.statements).toMatchObject([{ id: second, dueCents: 7_500, noteNumber: 3 }]);
			expect(before.billing).toMatchObject({
				documents: [{ kind: "note", number: 1, cents: 10_000, mine: true }],
				mineCents: 10_000,
				theirsCents: 0,
			});
			const after = await theirs.year({ ...org, year: 2027 });
			expect(after.years).toEqual([2027, 2026]);
			expect(after.billing).toMatchObject({
				documents: [
					{ kind: "credit", number: 2, cents: -10_000, aboutNumber: 1, mine: false },
					{ kind: "note", number: 3, cents: 7_500, aboutNumber: null },
				],
				mineCents: 0,
				theirsCents: -2_500,
			});
			const party = { side: "locum", userId: sides.locum.userId } as const;
			const csv = billingCsv(await documentsOfYear(db, party, 2027));
			expect(csv.trim().split("\r\n")).toHaveLength(3);
			expect(csv).toContain("RET-0002;Avoir;12/01/2027;");
			expect(csv).toContain(";RET-0001;-100,00;-100,00");
			process.env.FEATURE_LOCUM_CORRECTIONS = "false";
			expect((await mine.year({ year: 2027 })).billing.documents).toEqual([]);
			// What was issued is still there to read.
			expect((await mine.get({ statementId: first })).feeNote.credit?.number).toBe(2);
		});
	});

	describe("who is told", () => {
		const told = async (userId: string) =>
			(
				await db
					.select()
					.from(notifications)
					.where(eq(notifications.userId, userId))
					.orderBy(asc(notifications.createdAt))
			).map(({ kind, path, params }) => ({ kind, path, params }));

		it("tells the other side of each correction, by the first day alone", async () => {
			const sides = await pair("told");
			const { mine, theirs, org, practice, locum } = sides;
			await saveBilling(sides);
			const params = { startsOn: day(-3).date };
			const engagementId = await engaged(sides, [day(-3), day(1)], cancelled());
			const { id: listId } = await mine.proposeWorkedDays({ engagementId, days: [day(-3)] });
			expect(await told(practice.userId)).toMatchObject([
				{ kind: "locum_worked_days_proposed", params },
			]);
			await theirs.confirmWorkedDays({ ...org, engagementId, listId });
			expect(await told(locum.userId)).toMatchObject([
				{ kind: "locum_worked_days_agreed", params },
			]);

			const data = (cents: number) => terms({ days: [worked(-3, cents)] });
			const first = await settled(sides, engagementId, data(20_000));
			await bill(sides, "locum", first);
			const second = await corrected(sides, first, data(10_000));
			await bill(sides, "locum", second);
			expect((await told(locum.userId)).map(({ kind }) => kind)).toEqual([
				"locum_worked_days_agreed",
				"locum_statement_sent",
				"locum_statement_corrected",
			]);
			const toPractice = await told(practice.userId);
			expect(toPractice.map(({ kind }) => kind)).toEqual([
				"locum_worked_days_proposed",
				"locum_statement_accepted",
				"locum_fee_note_issued",
				"locum_statement_accepted",
				"locum_credit_note_issued",
				"locum_fee_note_issued",
			]);
			for (const notice of toPractice) expect(notice.params).toEqual(params);
			// It leads to the correction, where the rest is.
			expect(toPractice[4]?.path).toBe(`/pro/remplacements/releves/${second}`);
		});
	});

	describe("leaving", () => {
		it("drops the list nobody can confirm any more, and keeps what was agreed and issued", async () => {
			const sides = await pair("leave");
			const { mine, theirs, org, locum } = sides;
			await saveBilling(sides);
			const waiting = await engaged(sides, [day(-9), day(1)], cancelled());
			await mine.proposeWorkedDays({ engagementId: waiting, days: [day(-9)] });
			const engagementId = await engaged(sides, [day(-3), day(2)], cancelled());
			const { id: listId } = await mine.proposeWorkedDays({ engagementId, days: [day(-3)] });
			await theirs.confirmWorkedDays({ ...org, engagementId, listId });
			const first = await settled(sides, engagementId, terms({ days: [worked(-3, 20_000)] }));
			await bill(sides, "locum", first);
			const second = await corrected(sides, first, terms());
			await bill(sides, "locum", second);
			await deleteAccount(db, memoryDriver(), {
				userId: locum.userId,
				practices: {},
				nowMs: clock.now,
			});

			expect((await theirs.ofEngagement({ ...org, engagementId: waiting })).workedDays).toBeNull();
			expect(
				await db
					.select()
					.from(locumWorkedDayLists)
					.where(eq(locumWorkedDayLists.engagementId, waiting)),
			).toEqual([]);
			expect((await theirs.ofEngagement({ ...org, engagementId })).workedDays).toMatchObject({
				agreed: [day(-3)],
				open: false,
			});
			expect((await theirs.get({ ...org, statementId: first })).feeNote).toMatchObject({
				issued: { number: 1 },
				credit: { number: 2 },
			});
			expect(
				await codeOf(theirs.proposeWorkedDays({ ...org, engagementId, days: [day(-3)] })),
			).toBe("OTHER_SIDE_LEFT");

			// All of it goes with the replacement, at the end of the retention.
			await runLocumJob(db, NOW + 760 * DAY);
			expect(
				await db.select().from(locumFeeNotes).where(eq(locumFeeNotes.statementId, first)),
			).toEqual([]);
			expect(
				await db
					.select()
					.from(locumWorkedDayLists)
					.where(eq(locumWorkedDayLists.engagementId, engagementId)),
			).toEqual([]);
		});
	});
});
