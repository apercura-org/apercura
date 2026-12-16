/**
 * Replacements end to end against a real, migrated database (DATABASE_URL_TEST): what each
 * procedure answers to each side, two acceptances at once, the half-day constraint, distances,
 * and what account deletion, closure, a lost contest, the purge and the retention leave behind.
 * Synthetic data only, in a database of its own (it runs global jobs). Skipped when the variable
 * is unset.
 */
import { randomUUID } from "node:crypto";
import { addDays, type LocumDay } from "@apercura/core/locum";
import { instantToLocalDate } from "@apercura/core/time";
import { createDb, type Database } from "@apercura/db";
import {
	claimChecks,
	claims,
	locumApplications,
	locumEngagementDays,
	locumEngagements,
	locumMissions,
	locumProfiles,
	member,
	organization,
	user,
} from "@apercura/db/schema";
import { TRPCError } from "@trpc/server";
import { and, eq, sql } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { isolatedDatabase } from "~/test/isolated-database";
import { type Context, createCallerFactory, type SessionContext } from "~/trpc/init";
import { locumRouter } from "~/trpc/routers/locum";

const url = process.env.DATABASE_URL_TEST;
process.env.FEATURE_LOCUM = "true";

const PARIS = "Europe/Paris";
const createCaller = createCallerFactory(locumRouter);

type MissionInput = Parameters<ReturnType<typeof createCaller>["missions"]["create"]>[0]["data"];

interface Person {
	userId: string;
	orgId: string;
	practitionerId: number;
	siteId: number;
	placeId: number;
}

describe.skipIf(!url)("replacements (database)", { timeout: 60_000 }, async () => {
	const { deleteAccount, exportAccount } = await import("~/server/account/service");
	const { approveClaim, freezeAccount } = await import("~/server/claims/service");
	const { memoryDriver } = await import("~/server/storage");
	const { runLocumJob } = await import("./lifecycle");

	const database = isolatedDatabase("locum");
	let db: Database;
	const clock = { now: Date.now() };
	const today = instantToLocalDate(clock.now, PARIS).toString();
	const day = (offset: number, part: LocumDay["part"] = "full"): LocumDay => ({
		date: addDays(today, offset),
		part,
	});
	let allowed = true;
	const limited: string[] = [];

	beforeAll(async () => {
		db = createDb({ url: await database.create(), max: 8 });
	}, 60_000);
	afterAll(async () => {
		await db?.close();
		await database.drop();
	});
	afterEach(() => {
		process.env.FEATURE_LOCUM = "true";
		allowed = true;
		limited.length = 0;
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
			rateLimit: async (key) => {
				if (!key.startsWith("locum-")) return true;
				limited.push(key);
				return allowed;
			},
			now: () => clock.now,
		};
		return createCaller(ctx);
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

	let nationalId = 0;

	/** A practitioner with a verified claim, a practice of their own and one office. */
	async function practitioner(
		label: string,
		options: {
			profession?: string;
			listing?: string;
			/** Position of the site: null for none. */
			site?: { lon: number; lat: number } | null;
			/** Centre of the town: null for none. */
			town?: { lon: number; lat: number } | null;
		} = {},
	): Promise<Person> {
		const sqlc = db.$client;
		const userId = await addUser(label);
		const orgId = `org-${userId}`;
		const { profession = "10", listing = "medecin-generaliste" } = options;
		const town = options.town === undefined ? { lon: 2.35, lat: 48.85 } : options.town;
		const site = options.site === undefined ? { lon: 2.36, lat: 48.86 } : options.site;
		const point = (at: { lon: number; lat: number } | null) =>
			at ? `SRID=4326;POINT(${at.lon} ${at.lat})` : null;
		nationalId += 1;
		await db.insert(organization).values({ id: orgId, name: `Cabinet ${label}`, slug: orgId });
		await db
			.insert(member)
			.values({ id: `member-${userId}`, organizationId: orgId, userId, role: "owner" });
		const [place] = await sqlc<{ id: number }[]>`
			INSERT INTO directory.places (kind, code, name, slug, department_code, centroid, postcodes)
			VALUES ('commune', ${`T${nationalId}`}, ${`Ville-${label}`}, ${`ville-${userId}`}, '75',
				${point(town)}::geography, ARRAY['75011'])
			RETURNING id
		`;
		const [person] = await sqlc<{ id: number }[]>`
			INSERT INTO directory.practitioners (national_id, first_name, last_name, first_name_source,
				last_name_source, profession_code, listing_slug, slug, claim_status, owner_org_id)
			VALUES (${`TEST${nationalId}`}, 'Camille', ${`Exemple-${label}`}, 'CAMILLE', 'EXEMPLE',
				${profession}, ${listing}, ${`camille-${userId}`}, 'claimed', ${orgId})
			RETURNING id
		`;
		const [office] = await sqlc<{ id: number }[]>`
			INSERT INTO directory.sites (source, source_key, kind, name, address_line, postcode,
				commune_label, place_id, location)
			VALUES ('owner', ${`site-${userId}`}, 'office', ${`Cabinet ${label}`}, '1 rue de l’Exemple',
				'75011', 'Paris', ${place?.id ?? 0}, ${point(site)}::geography)
			RETURNING id
		`;
		await sqlc`
			INSERT INTO directory.activities (practitioner_id, site_id, source, source_key, practice_kind)
			VALUES (${person?.id ?? 0}, ${office?.id ?? 0}, 'owner', ${`act-${userId}`}, 'office')
		`;
		await db.insert(claims).values({
			id: `claim-${userId}`,
			practitionerId: person?.id ?? 0,
			userId,
			status: "verified",
			verifiedAt: new Date(),
		});
		return {
			userId,
			orgId,
			practitionerId: person?.id ?? 0,
			siteId: office?.id ?? 0,
			placeId: place?.id ?? 0,
		};
	}

	async function locum(label: string, options: Parameters<typeof practitioner>[1] = {}) {
		const person = await practitioner(label, options);
		await as(person.userId).profile.save({
			basePlaceId: person.placeId,
			travelRadiusKm: 50,
			software: ["Logiciel Exemple"],
			phone: "01 99 00 00 01",
			presentation: "Dix ans de remplacements fictifs.",
			active: true,
		});
		return person;
	}

	const missionInput = (practice: Person, over: Partial<MissionInput> = {}): MissionInput => ({
		siteId: practice.siteId,
		title: null,
		description: "Consultations sur rendez-vous.",
		retrocessionPercent: 79.99,
		dailyMinimumCents: null,
		software: null,
		patientsPerDay: 25,
		homeVisits: false,
		secretariat: true,
		housing: null,
		onCall: null,
		days: [day(10), day(11, "morning")],
		...over,
	});

	async function published(practice: Person, over: Partial<MissionInput> = {}) {
		const caller = as(practice.userId);
		const draft = await caller.missions.create({
			organizationId: practice.orgId,
			data: missionInput(practice, over),
		});
		return caller.missions.open({
			organizationId: practice.orgId,
			missionId: draft.id,
			revision: draft.revision,
			event: "publish",
		});
	}

	const apply = (person: Person, mission: { id: string; revision: number }) =>
		as(person.userId).applications.send({
			missionId: mission.id,
			revision: mission.revision,
			message: "Disponible sur ces dates.",
		});

	const accept = (practice: Person, applicationId: string, revision: number) =>
		as(practice.userId).applications.accept({
			organizationId: practice.orgId,
			applicationId,
			revision,
		});

	const missionRow = async (missionId: string) => {
		const [row] = await db.select().from(locumMissions).where(eq(locumMissions.id, missionId));
		return row;
	};

	/** A confirmed replacement, from the mission to the acceptance. */
	async function engaged(practice: Person, person: Person, over: Partial<MissionInput> = {}) {
		const mission = await published(practice, over);
		const application = await apply(person, mission);
		const result = await accept(practice, application.id, mission.revision);
		if (result.status !== "confirmed") throw new Error(result.status);
		return { missionId: mission.id, engagementId: result.engagementId };
	}

	it("answers NOT_FOUND to everything while the feature is off", async () => {
		const practice = await practitioner("off");
		process.env.FEATURE_LOCUM = "false";
		const caller = as(practice.userId);
		expect(await codeOf(caller.profile.get())).toBe("LOCUM_DISABLED");
		expect(await codeOf(caller.missions.list({ organizationId: practice.orgId }))).toBe(
			"LOCUM_DISABLED",
		);
		// Someone who may not act for the practice still learns nothing more.
		expect(await codeOf(caller.missions.list({ organizationId: "another" }))).toBe("FORBIDDEN");
	});

	it("goes from a mission to an engagement, then back to an open mission", async () => {
		const practice = await practitioner("practice");
		const person = await locum("locum");
		const other = await locum("other");
		const mission = await published(practice, { software: "LOGICIEL exemple v2" });

		const found = await as(person.userId).search.get({ missionId: mission.id });
		expect(found).toMatchObject({
			open: true,
			status: "open",
			retrocessionPercent: 79.99,
			startsOn: day(10).date,
			endsOn: day(11).date,
			days: [day(10), day(11, "morning")],
			refusal: null,
			application: null,
			urgent: false,
		});
		const application = await apply(person, mission);
		const second = await apply(other, mission);

		// The practice reads who applied, never how to reach them.
		const received = await as(practice.userId).missions.applications({
			organizationId: practice.orgId,
			missionId: mission.id,
		});
		expect(received.map((row) => row.name)).toEqual([
			"Camille Exemple-locum",
			"Camille Exemple-other",
		]);
		expect(received[0]).toMatchObject({
			town: "Ville-locum",
			distanceKm: 1,
			software: [{ name: "Logiciel Exemple", usedByMission: true }],
			presentation: "Dix ans de remplacements fictifs.",
			termsCurrent: true,
		});
		expect(JSON.stringify(received)).not.toMatch(/@|\+33/);

		const result = await accept(practice, application.id, mission.revision);
		if (result.status !== "confirmed") throw new Error(result.status);
		expect(await missionRow(mission.id)).toMatchObject({ status: "filled", revision: 3 });
		const [rejected] = await db
			.select()
			.from(locumApplications)
			.where(eq(locumApplications.id, second.id));
		expect(rejected).toMatchObject({ status: "rejected", reason: "filled" });

		const theirs = await as(person.userId).engagements.get({ engagementId: result.engagementId });
		expect(theirs).toMatchObject({
			side: "locum",
			status: "confirmed",
			replacedName: "Camille Exemple-practice",
			locumName: "Camille Exemple-locum",
			days: [day(10), day(11, "morning")],
			contacts: { email: `${practice.userId}@example.test`, phone: null },
		});
		const ours = await as(practice.userId).engagements.getForPractice({
			organizationId: practice.orgId,
			engagementId: result.engagementId,
		});
		expect(ours.contacts).toEqual({
			email: `${person.userId}@example.test`,
			phone: "+33199000001",
		});
		// Their software and presentation come with the applications only, closed ones included.
		expect(JSON.stringify(ours)).not.toContain("remplacements fictifs");
		const closed = await as(practice.userId).missions.applications({
			organizationId: practice.orgId,
			missionId: mission.id,
		});
		expect(closed.map((row) => [row.status, row.presentation])).toEqual([
			["accepted", "Dix ans de remplacements fictifs."],
			["rejected", "Dix ans de remplacements fictifs."],
		]);
		// Nobody else reads it, whatever side they claim.
		expect(
			await codeOf(as(other.userId).engagements.get({ engagementId: result.engagementId })),
		).toBe("NOT_FOUND");
		expect(
			await codeOf(
				as(other.userId).engagements.getForPractice({
					organizationId: other.orgId,
					engagementId: result.engagementId,
				}),
			),
		).toBe("NOT_FOUND");

		await as(person.userId).engagements.cancel({
			engagementId: result.engagementId,
			reason: "Empêchement.",
		});
		const cancelled = await as(practice.userId).engagements.getForPractice({
			organizationId: practice.orgId,
			engagementId: result.engagementId,
		});
		expect(cancelled).toMatchObject({
			status: "cancelled",
			contacts: null,
			cancelled: { by: "locum", cause: "requested", reason: "Empêchement." },
		});
		expect(
			await codeOf(
				as(person.userId).engagements.cancel({
					engagementId: result.engagementId,
					reason: "Encore.",
				}),
			),
		).toBe("TRANSITION_REFUSED");

		const waiting = await as(practice.userId).missions.get({
			organizationId: practice.orgId,
			missionId: mission.id,
		});
		expect(waiting).toMatchObject({ status: "filled", engagement: { cancelled: true } });
		const reopened = await as(practice.userId).missions.open({
			organizationId: practice.orgId,
			missionId: mission.id,
			revision: waiting.revision,
			event: "reopen",
		});
		expect(reopened.revision).toBeGreaterThan(waiting.revision);
		// Both may answer again: one withdrew from the engagement, the other lost to it.
		await apply(person, reopened);
		const again = await apply(other, reopened);
		expect((await accept(practice, again.id, reopened.revision)).status).toBe("confirmed");
	});

	it("gives one mission to one locum when two acceptances run at once", async () => {
		const practice = await practitioner("race");
		const one = await locum("race-one");
		const two = await locum("race-two");
		for (let round = 0; round < 5; round += 1) {
			const mission = await published(practice, { days: [day(20 + round)] });
			const first = await apply(one, mission);
			const second = await apply(two, mission);
			const codes = await Promise.all([
				codeOf(accept(practice, first.id, mission.revision)),
				codeOf(accept(practice, second.id, mission.revision)),
			]);
			expect(codes.sort()).toEqual(["MISSION_NOT_OPEN", "OK"]);
			const rows = await db
				.select()
				.from(locumEngagements)
				.where(eq(locumEngagements.missionId, mission.id));
			expect(rows).toHaveLength(1);
		}
	});

	it("never gives one half-day of a locum to two practices, even at once", async () => {
		const north = await practitioner("north");
		const south = await practitioner("south");
		const person = await locum("shared");
		for (let round = 0; round < 5; round += 1) {
			const days = [day(30 + round * 2, "morning"), day(31 + round * 2)];
			const a = await published(north, { days });
			const b = await published(south, { days: [...days].reverse() });
			const toNorth = await apply(person, a);
			const toSouth = await apply(person, b);
			const results = await Promise.all([
				accept(north, toNorth.id, a.revision),
				accept(south, toSouth.id, b.revision),
			]);
			expect(results.map((result) => result.status).sort()).toEqual(["confirmed", "unavailable"]);
			const refused = results.find((result) => result.status === "unavailable");
			// The dates and nothing else: not with whom, not where.
			expect(refused).toEqual({ status: "unavailable", dates: days.map((item) => item.date) });
			// The refused practice's mission is untouched, its application still pending, and the
			// locum sees the clash.
			const mine = await as(person.userId).applications.mine({});
			const pending = mine.items.filter((item) => item.status === "pending");
			expect(pending[0]?.conflicts).toEqual(days.map((item) => item.date));
			const loser = results[0]?.status === "unavailable" ? a : b;
			expect((await missionRow(loser.id))?.status).toBe("open");
		}
	});

	it("lets a morning and an afternoon of the same day go to two practices at once", async () => {
		const north = await practitioner("am");
		const south = await practitioner("pm");
		const person = await locum("split");
		const a = await published(north, { days: [day(50, "morning")] });
		const b = await published(south, { days: [day(50, "afternoon")] });
		const toNorth = await apply(person, a);
		const toSouth = await apply(person, b);
		const results = await Promise.all([
			accept(north, toNorth.id, a.revision),
			accept(south, toSouth.id, b.revision),
		]);
		expect(results.map((result) => result.status)).toEqual(["confirmed", "confirmed"]);
		// The column computes the half-days the pure function does.
		const rows = await db.execute<{ part: string; low: number; high: number; date: string }>(sql`
			select d.part, lower(d.slot) as low, upper(d.slot) as high, d.date::text
			from locum.engagement_days d
			join locum.profiles p on p.id = d.profile_id where p.user_id = ${person.userId}
			order by low
		`);
		const { halfDaySlot } = await import("@apercura/core/locum");
		for (const row of rows) {
			expect([row.low, row.high]).toEqual(
				halfDaySlot({ date: row.date, part: row.part as LocumDay["part"] }),
			);
		}
		expect(rows).toHaveLength(2);
	});

	it("refuses an application it cannot allow, and says why", async () => {
		const practice = await practitioner("refusals", { listing: "cardiologue" });
		const mission = await published(practice);
		const cardiologist = await locum("cardio", { listing: "cardiologue" });

		const generalist = await locum("generalist");
		expect((await as(generalist.userId).search.get({ missionId: mission.id })).refusal).toBe(
			"specialty",
		);
		expect(await codeOf(apply(generalist, mission))).toBe("WRONG_SPECIALTY");

		const dentist = await locum("dentist", { profession: "40", listing: "chirurgien-dentiste" });
		expect(await codeOf(apply(dentist, mission))).toBe("WRONG_PROFESSION");

		// Their own practice, as its owner or as a member of another's team.
		await as(practice.userId).profile.save({
			basePlaceId: practice.placeId,
			travelRadiusKm: 50,
			software: [],
			phone: null,
			presentation: null,
			active: true,
		});
		expect(await codeOf(apply(practice, mission))).toBe("OWN_PRACTICE");
		await db.insert(member).values({
			id: randomUUID(),
			organizationId: practice.orgId,
			userId: cardiologist.userId,
			role: "assistant",
		});
		expect(await codeOf(apply(cardiologist, mission))).toBe("OWN_PRACTICE");
		await db
			.delete(member)
			.where(and(eq(member.organizationId, practice.orgId), eq(member.role, "assistant")));

		// No page, no profile, a profile switched off.
		const stranger = await addUser("stranger");
		expect(
			await codeOf(
				as(stranger).applications.send({ missionId: mission.id, revision: 2, message: null }),
			),
		).toBe("NOT_ELIGIBLE");
		const unregistered = await practitioner("unregistered", { listing: "cardiologue" });
		expect(await codeOf(apply(unregistered, mission))).toBe("PROFILE_REQUIRED");

		// A pharmacist's page is none of the five professions.
		const pharmacist = await practitioner("pharmacist", { profession: "21", listing: "pharmacie" });
		expect((await as(pharmacist.userId).profile.get()).standing).toBeNull();

		await apply(cardiologist, mission);
		expect(await codeOf(apply(cardiologist, mission))).toBe("ALREADY_APPLIED");

		// Declined once: not again for the same mission.
		const declined = await locum("declined", { listing: "cardiologue" });
		const sent = await apply(declined, mission);
		await as(practice.userId).applications.decline({
			organizationId: practice.orgId,
			applicationId: sent.id,
		});
		expect(await codeOf(apply(declined, mission))).toBe("DECLINED");

		// A draft does not exist for anyone else.
		const draft = await as(practice.userId).missions.create({
			organizationId: practice.orgId,
			data: missionInput(practice),
		});
		expect(await codeOf(as(cardiologist.userId).search.get({ missionId: draft.id }))).toBe(
			"NOT_FOUND",
		);
		expect(await codeOf(apply(cardiologist, draft))).toBe("NOT_FOUND");
	});

	it("keeps one practice out of another's missions and an assistant out of commitments", async () => {
		const practice = await practitioner("mine");
		const rival = await practitioner("rival");
		const person = await locum("wanted");
		const assistant = await addUser("assistant");
		await db.insert(member).values({
			id: randomUUID(),
			organizationId: practice.orgId,
			userId: assistant,
			role: "assistant",
		});
		const mission = await published(practice);
		const application = await apply(person, mission);
		const at = { missionId: mission.id, revision: mission.revision };

		for (const organizationId of [rival.orgId]) {
			const caller = as(rival.userId);
			expect(await codeOf(caller.missions.get({ organizationId, missionId: mission.id }))).toBe(
				"NOT_FOUND",
			);
			expect(await caller.missions.applications({ organizationId, missionId: mission.id })).toEqual(
				[],
			);
			expect(await codeOf(caller.missions.cancel({ organizationId, ...at }))).toBe("NOT_FOUND");
			expect(
				await codeOf(caller.missions.update({ organizationId, ...at, data: missionInput(rival) })),
			).toBe("NOT_FOUND");
			expect(
				await codeOf(
					caller.applications.decline({ organizationId, applicationId: application.id }),
				),
			).toBe("APPLICATION_CLOSED");
			expect(await codeOf(accept(rival, application.id, mission.revision))).toBe("NOT_FOUND");
		}
		expect(await codeOf(as(rival.userId).missions.list({ organizationId: practice.orgId }))).toBe(
			"FORBIDDEN",
		);
		// A mission is only for the practitioner's own places.
		expect(
			await codeOf(
				as(practice.userId).missions.create({
					organizationId: practice.orgId,
					data: missionInput(rival),
				}),
			),
		).toBe("UNKNOWN_SITE");

		const helper = as(assistant);
		expect(
			await helper.missions.applications({
				organizationId: practice.orgId,
				missionId: mission.id,
			}),
		).toHaveLength(1);
		expect(
			await codeOf(
				helper.applications.accept({
					organizationId: practice.orgId,
					applicationId: application.id,
					revision: mission.revision,
				}),
			),
		).toBe("FORBIDDEN");
		const result = await accept(practice, application.id, mission.revision);
		if (result.status !== "confirmed") throw new Error(result.status);
		expect(
			await codeOf(
				helper.engagements.cancelForPractice({
					organizationId: practice.orgId,
					engagementId: result.engagementId,
					reason: "Non.",
				}),
			),
		).toBe("FORBIDDEN");
	});

	it("refuses a stale revision, and asks the locum again when the terms changed", async () => {
		const practice = await practitioner("terms");
		const person = await locum("agreed");
		const mission = await published(practice);
		const application = await apply(person, mission);
		const edit = (revision: number, over: Partial<MissionInput>) =>
			as(practice.userId).missions.update({
				organizationId: practice.orgId,
				missionId: mission.id,
				revision,
				data: missionInput(practice, over),
			});

		// A new description is not a new offer.
		const described = await edit(mission.revision, { description: "Autre texte." });
		expect(await codeOf(edit(mission.revision, {}))).toBe("STALE_REVISION");
		expect(await codeOf(accept(practice, application.id, mission.revision))).toBe("STALE_REVISION");

		// A lower rate is: the practice cannot accept what the locum never read.
		const lowered = await edit(described.revision, { retrocessionPercent: 50 });
		expect(await codeOf(accept(practice, application.id, lowered.revision))).toBe("TERMS_CHANGED");
		const mine = await as(person.userId).applications.mine({});
		expect(mine.items[0]).toMatchObject({ status: "pending", termsCurrent: false });
		expect(
			await codeOf(
				as(person.userId).applications.confirmTerms({
					applicationId: application.id,
					revision: described.revision,
				}),
			),
		).toBe("STALE_REVISION");
		await as(person.userId).applications.confirmTerms({
			applicationId: application.id,
			revision: lowered.revision,
		});
		const result = await accept(practice, application.id, lowered.revision);
		if (result.status !== "confirmed") throw new Error(result.status);

		// The engagement is a copy: the mission's later life does not rewrite it.
		await db
			.update(locumMissions)
			.set({ retrocessionPercent: 10, title: "Changed" })
			.where(eq(locumMissions.id, mission.id));
		const copy = await as(person.userId).engagements.get({ engagementId: result.engagementId });
		expect(copy).toMatchObject({ retrocessionPercent: 50, title: null });
		// A filled mission is not edited nor withdrawn under a confirmed replacement.
		const filled = await missionRow(mission.id);
		expect(await codeOf(edit(filled?.revision ?? 0, {}))).toBe("TRANSITION_REFUSED");
		expect(
			await codeOf(
				as(practice.userId).missions.cancel({
					organizationId: practice.orgId,
					missionId: mission.id,
					revision: filled?.revision ?? 0,
				}),
			),
		).toBe("TRANSITION_REFUSED");
	});

	it("refuses past days, and treats a mission past its first day as expired before the job", async () => {
		const practice = await practitioner("late");
		const person = await locum("late-locum");
		const create = (days: LocumDay[]) =>
			as(practice.userId).missions.create({
				organizationId: practice.orgId,
				data: missionInput(practice, { days }),
			});
		expect(await codeOf(create([day(-1), day(3)]))).toBe("PAST_DAYS");
		expect(await codeOf(create([day(3), day(3, "morning")]))).toBe("INVALID_DAYS");

		const mission = await published(practice, { days: [day(0), day(5)] });
		expect((await as(person.userId).search.get({ missionId: mission.id })).urgent).toBe(true);
		const application = await apply(person, mission);
		const before = clock.now;
		clock.now += 24 * 3_600_000;
		try {
			const seen = await as(practice.userId).missions.get({
				organizationId: practice.orgId,
				missionId: mission.id,
			});
			expect(seen).toMatchObject({ status: "expired", urgent: false });
			const found = await as(person.userId).search.list({});
			expect(found.items.map((item) => item.id)).not.toContain(mission.id);
			expect(await codeOf(accept(practice, application.id, mission.revision))).toBe(
				"MISSION_EXPIRED",
			);
			const late = await locum("too-late");
			expect(await codeOf(apply(late, mission))).toBe("MISSION_EXPIRED");
			const mine = await as(person.userId).applications.mine({});
			expect(mine.items[0]).toMatchObject({ status: "rejected", reason: "mission_expired" });

			await runLocumJob(db, clock.now);
			expect((await missionRow(mission.id))?.status).toBe("expired");
			const [closed] = await db
				.select()
				.from(locumApplications)
				.where(eq(locumApplications.id, application.id));
			expect(closed).toMatchObject({ status: "rejected", reason: "mission_expired" });
		} finally {
			clock.now = before;
		}
	});

	it("re-checks both sides when accepting", async () => {
		const practice = await practitioner("checked");
		const person = await locum("checked-locum");
		const mission = await published(practice);
		const application = await apply(person, mission);
		const tryAccept = () => codeOf(accept(practice, application.id, mission.revision));

		await as(person.userId).profile.save({
			basePlaceId: null,
			travelRadiusKm: 50,
			software: [],
			phone: null,
			presentation: null,
			active: false,
		});
		expect(await tryAccept()).toBe("LOCUM_NOT_ELIGIBLE");
		await db
			.update(locumProfiles)
			.set({ active: true })
			.where(eq(locumProfiles.userId, person.userId));

		const withhold = (id: number, at: Date | null) =>
			db.$client`UPDATE directory.practitioners SET withheld_at = ${at?.toISOString() ?? null} WHERE id = ${id}`;
		await withhold(person.practitionerId, new Date());
		expect(await tryAccept()).toBe("LOCUM_NOT_ELIGIBLE");
		await withhold(person.practitionerId, null);
		await withhold(practice.practitionerId, new Date());
		expect(await tryAccept()).toBe("PRACTICE_NOT_ELIGIBLE");
		// Nor is it offered to anyone meanwhile.
		const found = await as(person.userId).search.list({});
		expect(found.items.map((item) => item.id)).not.toContain(mission.id);
		await withhold(practice.practitionerId, null);

		await db.$client`
			UPDATE directory.activities SET hidden = true WHERE practitioner_id = ${practice.practitionerId}
		`;
		expect(await tryAccept()).toBe("UNKNOWN_SITE");
		await db.$client`
			UPDATE directory.activities SET hidden = false WHERE practitioner_id = ${practice.practitionerId}
		`;

		await db.transaction((tx) => freezeAccount(tx, person.userId));
		expect(await tryAccept()).toBe("LOCUM_NOT_ELIGIBLE");
		expect(await codeOf(as(person.userId).search.list({}))).toBe("NOT_ELIGIBLE");
		expect((await missionRow(mission.id))?.status).toBe("open");
	});

	it("limits what a practice publishes and a person sends in a day", async () => {
		const practice = await practitioner("limited");
		const person = await locum("limited-locum");
		const mission = await published(practice);
		await apply(person, mission);
		expect(limited).toEqual([`locum-publish:${practice.orgId}`, `locum-apply:${person.userId}`]);
		allowed = false;
		expect(await codeOf(published(practice))).toBe("TOO_MANY_REQUESTS");
		expect(await codeOf(apply(person, mission))).toBe("TOO_MANY_REQUESTS");
	});

	describe("distance", () => {
		// Physiotherapists, so the other tests' missions stay out of these lists.
		const profession = { profession: "70", listing: "masseur-kinesitherapeute" };
		const base = { lon: 3.06, lat: 50.63 };
		/** The point `meters` east of the base, as PostGIS measures them. */
		const east = async (meters: number) => {
			const [row] = await db.$client<{ lon: number; lat: number }[]>`
				SELECT ST_X(p::geometry) AS lon, ST_Y(p::geometry) AS lat FROM (
					SELECT ST_Project(ST_MakePoint(${base.lon}, ${base.lat})::geography, ${meters}::float8,
						radians(90)::float8) AS p
				) x
			`;
			if (!row) throw new Error("No point");
			return row;
		};

		it("cuts at the radius, falls back to the town, and keeps what has no position last", async () => {
			const person = await locum("walker", { ...profession, town: base });
			const inside = await practitioner("inside", { ...profession, site: await east(49_990) });
			const outside = await practitioner("outside", { ...profession, site: await east(50_010) });
			const byTown = await practitioner("by-town", {
				...profession,
				site: null,
				town: await east(20_000),
			});
			const nowhere = await practitioner("nowhere", { ...profession, site: null, town: null });
			const ids = new Map<string, string>();
			for (const [name, practice] of Object.entries({ inside, outside, byTown, nowhere })) {
				ids.set((await published(practice)).id, name);
			}
			const names = (items: { id: string; distanceKm: number | null }[]) =>
				items.map((item) => [ids.get(item.id), item.distanceKm]);

			const within = await as(person.userId).search.list({ radiusKm: 50 });
			expect(names(within.items)).toEqual([
				["byTown", 20],
				["inside", 50],
				["nowhere", null],
			]);
			const anywhere = await as(person.userId).search.list({});
			expect(names(anywhere.items)).toEqual([
				["byTown", 20],
				["inside", 50],
				["outside", 50],
				["nowhere", null],
			]);
			// From another town: only what lies around it, and what cannot be placed.
			const elsewhere = await as(person.userId).search.list({
				radiusKm: 35,
				placeId: outside.placeId,
			});
			expect(names(elsewhere.items)).toEqual([["nowhere", null]]);
		});

		it("filters by dates and rate, and pages through every mission once in both orders", async () => {
			const midwives = { profession: "50", listing: "sage-femme" };
			const person = await locum("reader", midwives);
			const practice = await practitioner("many", midwives);
			for (let index = 0; index < 45; index += 1) {
				await published(practice, {
					days: [day(10 + (index % 7))],
					retrocessionPercent: index % 2 === 0 ? 80 : null,
					dailyMinimumCents: index % 2 === 0 ? null : 30_000,
				});
			}
			const caller = as(person.userId);
			for (const sort of ["distance", "start"] as const) {
				const seen: string[] = [];
				const starts: string[] = [];
				let cursor: { meters: number; date: string; id: string } | null = null;
				do {
					const page: Awaited<ReturnType<typeof caller.search.list>> = await caller.search.list({
						sort,
						cursor,
					});
					seen.push(...page.items.map((item) => item.id));
					starts.push(...page.items.map((item) => item.startsOn));
					cursor = page.nextCursor;
				} while (cursor);
				expect(new Set(seen).size, sort).toBe(45);
				expect(seen, sort).toHaveLength(45);
				expect(starts, sort).toEqual([...starts].sort());
			}
			const early = await caller.search.list({ from: day(11).date, to: day(12).date });
			expect(new Set(early.items.map((item) => item.startsOn))).toEqual(
				new Set([day(11).date, day(12).date]),
			);
			const shared = await caller.search.list({ minRetrocession: 80 });
			expect(shared.items.every((item) => item.retrocessionPercent === 80)).toBe(true);
			const paid = await caller.search.list({ minDailyCents: 30_001 });
			expect(paid.items).toEqual([]);

			// The practice pages through its own list too.
			const own: string[] = [];
			let cursor: { date: string; id: string } | null = null;
			do {
				const page: Awaited<ReturnType<typeof caller.missions.list>> = await as(
					practice.userId,
				).missions.list({ organizationId: practice.orgId, cursor });
				own.push(...page.items.map((item) => item.id));
				cursor = page.nextCursor;
			} while (cursor);
			expect(new Set(own).size).toBe(45);
		});

		it("finds French towns by name and postcode", async () => {
			const person = await practitioner("towns");
			const caller = as(person.userId);
			expect((await caller.profile.towns({ q: "ville-towns" }))[0]?.name).toBe("Ville-towns");
			expect((await caller.profile.towns({ q: "75011" })).length).toBeGreaterThan(0);
			expect(
				await codeOf(
					caller.profile.save({
						basePlaceId: 2_000_000_000,
						travelRadiusKm: 50,
						software: [],
						phone: null,
						presentation: null,
						active: true,
					}),
				),
			).toBe("UNKNOWN_PLACE");
		});
	});

	describe("when someone leaves", () => {
		const storage = memoryDriver();

		it("deletes a locum's account: future replacements cancelled, days freed, past ones kept", async () => {
			const practice = await practitioner("stays");
			const person = await locum("leaves");
			const future = await engaged(practice, person, { days: [day(60)] });
			const past = await engaged(practice, person, { days: [day(61)] });
			await db
				.update(locumEngagements)
				.set({ startsOn: day(-9).date, endsOn: day(-9).date })
				.where(eq(locumEngagements.id, past.engagementId));
			const pending = await published(practice, { days: [day(62)] });
			await apply(person, pending);

			const exported = await exportAccount(db, person.userId);
			expect(exported.locum.profile).toMatchObject({ phone: "+33199000001", travelRadiusKm: 50 });
			expect(exported.locum.applications).toHaveLength(3);
			expect(exported.locum.engagements).toHaveLength(2);
			expect(exported.locum.practices.missions).toEqual([]);
			const practiceExport = await exportAccount(db, practice.userId);
			expect(practiceExport.locum.practices.missions).toHaveLength(3);
			expect(practiceExport.locum.practices.engagements).toHaveLength(2);
			expect(practiceExport.locum.practices.missions[0]).toMatchObject({
				applicationsReceived: 1,
				days: [{ part: "full" }],
			});
			// Someone who applied is another person: not in the practice's export beyond the name an
			// engagement prints.
			expect(JSON.stringify(practiceExport.locum)).not.toContain("+33199000001");

			await deleteAccount(db, storage, {
				userId: person.userId,
				practices: {},
				nowMs: clock.now,
			});
			const rows = await db
				.select()
				.from(locumEngagements)
				.where(eq(locumEngagements.organizationId, practice.orgId));
			const of = (id: string) => rows.find((row) => row.id === id);
			expect(of(future.engagementId)).toMatchObject({
				status: "cancelled",
				cancelledBy: "locum",
				cancelCause: "account_closed",
				profileId: null,
				locumName: "Camille Exemple-leaves",
			});
			expect(of(past.engagementId)).toMatchObject({
				status: "confirmed",
				profileId: null,
				locumName: "Camille Exemple-leaves",
			});
			const freed = await db
				.select()
				.from(locumEngagementDays)
				.where(eq(locumEngagementDays.engagementId, future.engagementId));
			expect(freed.map((row) => row.live)).toEqual([false]);
			expect(
				await as(practice.userId).missions.applications({
					organizationId: practice.orgId,
					missionId: pending.id,
				}),
			).toEqual([]);
			// The past replacement can still be read, without contact details.
			expect(
				await as(practice.userId).engagements.getForPractice({
					organizationId: practice.orgId,
					engagementId: past.engagementId,
				}),
			).toMatchObject({ status: "completed", contacts: null });
			// The mission can be offered again.
			const waiting = await as(practice.userId).missions.get({
				organizationId: practice.orgId,
				missionId: future.missionId,
			});
			expect(
				await codeOf(
					as(practice.userId).missions.open({
						organizationId: practice.orgId,
						missionId: future.missionId,
						revision: waiting.revision,
						event: "reopen",
					}),
				),
			).toBe("OK");
		});

		it("closes a practice: open missions withdrawn, future replacements cancelled", async () => {
			const practice = await practitioner("closes");
			const person = await locum("engaged");
			const future = await engaged(practice, person, { days: [day(70)] });
			const past = await engaged(practice, person, { days: [day(71)] });
			await db
				.update(locumEngagements)
				.set({ startsOn: day(-3).date, endsOn: day(-3).date, status: "completed" })
				.where(eq(locumEngagements.id, past.engagementId));
			const open = await published(practice, { days: [day(72)] });
			await apply(person, open);

			await deleteAccount(db, storage, {
				userId: practice.userId,
				practices: {},
				nowMs: clock.now,
			});
			// The organization is gone, and its missions with it.
			expect(await missionRow(open.id)).toBeUndefined();
			const caller = as(person.userId);
			expect(await caller.engagements.get({ engagementId: future.engagementId })).toMatchObject({
				status: "cancelled",
				cancelled: { by: "practice", cause: "practice_closed", reason: null },
				contacts: null,
			});
			expect(await caller.engagements.get({ engagementId: past.engagementId })).toMatchObject({
				status: "completed",
				replacedName: "Camille Exemple-closes",
				contacts: null,
			});
			// The day is free for someone else.
			const next = await practitioner("next");
			await engaged(next, person, { days: [day(70)] });
		});

		it("closes a practice whose e-mails still wait: nothing of it is offered meanwhile", async () => {
			const { closeOrganization } = await import("~/server/booking/closure");
			const practice = await practitioner("closing");
			const person = await locum("closing-locum");
			const kept = await engaged(practice, person, { days: [day(75)] });
			const open = await published(practice, { days: [day(76)] });
			const application = await apply(person, open);
			const summary = await db.transaction((tx) =>
				closeOrganization(tx, {
					organizationId: practice.orgId,
					actor: `user:${practice.userId}`,
					nowMs: clock.now,
				}),
			);
			expect(summary.cancelled).toBe(0);
			expect((await missionRow(open.id))?.status).toBe("cancelled");
			expect((await missionRow(kept.missionId))?.status).toBe("cancelled");
			const mine = await as(person.userId).applications.mine({});
			expect(mine.items.map((item) => [item.status, item.reason])).toEqual([
				["rejected", "mission_cancelled"],
				["rejected", "engagement_cancelled"],
			]);
			expect(mine.items[0]?.id).toBe(application.id);
		});

		it("keeps the missions of a practice handed to a member, and survives the purge of its page", async () => {
			const practice = await practitioner("hands-over");
			const person = await locum("waits");
			const heir = await addUser("heir");
			await db.insert(member).values({
				id: randomUUID(),
				organizationId: practice.orgId,
				userId: heir,
				role: "practitioner",
			});
			const kept = await engaged(practice, person, { days: [day(80)] });
			const open = await published(practice, { days: [day(81)] });
			const application = await apply(person, open);
			await deleteAccount(db, storage, {
				userId: practice.userId,
				practices: { [practice.orgId]: { kind: "transfer", memberUserId: heir } },
				nowMs: clock.now,
			});
			expect((await missionRow(open.id))?.status).toBe("open");
			const seen = await as(heir).missions.get({
				organizationId: practice.orgId,
				missionId: open.id,
			});
			expect(seen.status).toBe("open");
			// The page went back to the registry: nothing new is agreed on it.
			expect(
				await codeOf(
					as(heir).applications.accept({
						organizationId: practice.orgId,
						applicationId: application.id,
						revision: open.revision,
					}),
				),
			).toBe("PRACTICE_NOT_ELIGIBLE");

			// The purge deletes the unclaimed page and its orphan site, with missions pointing at them.
			await db.$client`
				INSERT INTO directory.suppressions (country, id_scheme, national_id, reason)
				SELECT country, id_scheme, national_id, 'objection' FROM directory.practitioners
				WHERE id = ${practice.practitionerId}
			`;
			const [purged] = await db.$client<{ result: { deleted: number; sites: number } }[]>`
				SELECT directory.purge_suppressed_practitioners(
					ARRAY[${practice.practitionerId}]::integer[]) AS result
			`;
			expect(purged?.result).toMatchObject({ deleted: 1 });
			expect(await missionRow(open.id)).toMatchObject({ practitionerId: null, status: "open" });
			const copy = await as(person.userId).engagements.get({ engagementId: kept.engagementId });
			expect(copy).toMatchObject({
				replacedName: "Camille Exemple-hands-over",
				site: { name: "Cabinet hands-over", addressLine: "1 rue de l’Exemple" },
			});
			expect(
				await as(heir).missions.get({ organizationId: practice.orgId, missionId: open.id }),
			).toMatchObject({ id: open.id });
		});

		it("takes everything from an owner who loses a contested page, the missions staying with it", async () => {
			const practice = await practitioner("host");
			const impostor = await locum("impostor");
			const own = await published(impostor, { days: [day(91)] });
			const held = await engaged(practice, impostor, { days: [day(90)] });
			const rightful = await addUser("rightful");
			const admin = await addUser("admin");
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
			await approveClaim(db, contest, admin, "contest");

			expect(
				await db.select().from(locumProfiles).where(eq(locumProfiles.userId, impostor.userId)),
			).toEqual([]);
			const caller = as(impostor.userId);
			expect(await codeOf(caller.engagements.get({ engagementId: held.engagementId }))).toBe(
				"PROFILE_REQUIRED",
			);
			expect(await codeOf(caller.missions.list({ organizationId: impostor.orgId }))).toBe(
				"FORBIDDEN",
			);
			expect(
				await as(practice.userId).engagements.getForPractice({
					organizationId: practice.orgId,
					engagementId: held.engagementId,
				}),
			).toMatchObject({
				status: "cancelled",
				cancelled: { by: "locum", cause: "page_transferred" },
				contacts: null,
			});
			// The organization went to the rightful owner with its missions.
			const inherited = await as(rightful).missions.get({
				organizationId: impostor.orgId,
				missionId: own.id,
			});
			expect(inherited.status).toBe("open");
		});
	});

	it("completes what is over, hides the contacts after 30 days and deletes after the retention", async () => {
		const practice = await practitioner("time");
		const person = await locum("time-locum");
		const { engagementId, missionId } = await engaged(practice, person, { days: [day(5)] });
		const read = () =>
			as(practice.userId).engagements.getForPractice({
				organizationId: practice.orgId,
				engagementId,
			});
		const before = clock.now;
		process.env.FEATURE_LOCUM = "false";
		try {
			const DAY = 86_400_000;
			const job = (days: number) => runLocumJob(db, before + days * DAY);
			await job(5);
			const status = async () =>
				(await db.select().from(locumEngagements).where(eq(locumEngagements.id, engagementId)))[0]
					?.status;
			expect(await status()).toBe("confirmed");
			await job(6);
			expect(await status()).toBe("completed");

			process.env.FEATURE_LOCUM = "true";
			clock.now = before + 35 * DAY;
			expect((await read()).contacts).not.toBeNull();
			clock.now = before + 36 * DAY;
			expect((await read()).contacts).toBeNull();

			process.env.FEATURE_LOCUM = "false";
			await job(5 + 720);
			expect(await status()).toBe("completed");
			await job(5 + 735);
			expect(await status()).toBeUndefined();
			expect(await missionRow(missionId)).toBeUndefined();
		} finally {
			clock.now = before;
		}
	});
});
