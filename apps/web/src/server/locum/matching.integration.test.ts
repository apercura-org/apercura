/**
 * Matching, alerts, availability, direct proposals and favourites against a real, migrated
 * database (DATABASE_URL_TEST): who a mission suits, what people are told and how often, two
 * runs or two answers at once, and what is left when someone leaves. Synthetic data only, in a
 * database of its own (it runs global jobs). Skipped when the variable is unset.
 */
import { randomBytes } from "node:crypto";
import { createDb, type Database } from "@apercura/db";
import {
	locumAvailability,
	locumFavouriteLocums,
	locumFavouritePractices,
	locumMissionMatches,
	locumMissions,
	locumProfiles,
	locumProposals,
	member,
	notificationDeliveries,
	notificationPreferences,
	notifications,
} from "@apercura/db/schema";
import { and, asc, eq } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { isolatedDatabase } from "~/test/isolated-database";
import { locumWorld, type Person } from "~/test/locum-world";

const url = process.env.DATABASE_URL_TEST;
process.env.FEATURE_LOCUM = "true";
process.env.FEATURE_NOTIFICATIONS = "true";
// The links of the emails are absolute, and their unsubscribe link signed.
process.env.APP_URL = "https://apercura.example";
process.env.BETTER_AUTH_SECRET = randomBytes(32).toString("base64");

const HOUR = 3_600_000;

describe.skipIf(!url)("locum matching (database)", { timeout: 60_000 }, async () => {
	const { deleteAccount, exportAccount } = await import("~/server/account/service");
	const { freezeAccount } = await import("~/server/claims/service");
	const { runNotifications } = await import("~/server/notifications/job");
	const { memoryDriver } = await import("~/server/storage");
	const { runLocumJob } = await import("./lifecycle");
	const { alertLocums, matchLocums } = await import("./matching");

	const database = isolatedDatabase("locum_matching");
	let db: Database;
	const world = locumWorld(() => db);
	const { clock, day, as, codeOf, addUser, practitioner, locum, saveProfile, east } = world;
	const { published, missionInput, apply, accept, engaged, missionRow } = world;
	const start = clock.now;

	beforeAll(async () => {
		db = createDb({ url: await database.create(), max: 8 });
	}, 60_000);
	afterAll(async () => {
		await db?.close();
		await database.drop();
	});
	afterEach(() => {
		process.env.FEATURE_LOCUM = "true";
		process.env.FEATURE_NOTIFICATIONS = "true";
		clock.now = start;
	});

	let areas = 0;
	/** A town of its own for each test, 200 km from the others: the job reads every mission. */
	const area = () => {
		areas += 1;
		return { lon: 3 * (areas % 10), lat: 30 + 3 * Math.floor(areas / 10) };
	};

	const profileOf = async (person: Person) => {
		const [row] = await db
			.select()
			.from(locumProfiles)
			.where(eq(locumProfiles.userId, person.userId));
		if (!row) throw new Error("No profile");
		return row;
	};

	const matchesOf = async (person: Person) =>
		db
			.select({
				missionId: locumMissionMatches.missionId,
				revision: locumMissionMatches.revision,
				meters: locumMissionMatches.meters,
				fittingDays: locumMissionMatches.fittingDays,
			})
			.from(locumMissionMatches)
			.where(eq(locumMissionMatches.profileId, (await profileOf(person)).id));

	const inbox = async (userId: string, kind?: string) => {
		const rows = await db
			.select({
				kind: notifications.kind,
				params: notifications.params,
				path: notifications.path,
				urgent: notifications.urgent,
			})
			.from(notifications)
			.where(and(eq(notifications.userId, userId), kind ? eq(notifications.kind, kind) : undefined))
			.orderBy(asc(notifications.createdAt));
		return rows;
	};

	const edit = (practice: Person, mission: { id: string; revision: number }, over: object) =>
		as(practice.userId).missions.update({
			organizationId: practice.orgId,
			missionId: mission.id,
			revision: mission.revision,
			data: missionInput(practice, over),
		});

	const run = () => runLocumJob(db, clock.now);

	const found = (practice: Person, mission: { id: string }) =>
		as(practice.userId).proposals.locums({
			organizationId: practice.orgId,
			missionId: mission.id,
		});

	const propose = async (
		practice: Person,
		mission: { id: string; revision: number },
		people: Person[],
		delayHours: 12 | 24 | 48 | 72 | 168 = 48,
	) =>
		as(practice.userId).proposals.send({
			organizationId: practice.orgId,
			missionId: mission.id,
			revision: mission.revision,
			profileIds: await Promise.all(people.map(async (person) => (await profileOf(person)).id)),
			delayHours,
		});

	const proposalTo = async (person: Person, missionId: string) => {
		const page = await as(person.userId).proposals.mine({});
		const proposal = page.items.find((item) => item.missionId === missionId);
		if (!proposal) throw new Error("No proposal");
		return proposal;
	};

	const acceptProposal = async (person: Person, mission: { id: string; revision: number }) =>
		as(person.userId).proposals.accept({
			proposalId: (await proposalTo(person, mission.id)).id,
			revision: mission.revision,
		});

	describe("who a mission suits", () => {
		it("cuts at each person's own radius, to the metre", async () => {
			const town = area();
			const practice = await practitioner("radius", { site: town });
			const inside = await locum("inside", { town: await east(town, 49_990) });
			const outside = await locum("outside", { town: await east(town, 50_010) });
			const further = await locum("further", {
				town: await east(town, 50_010),
				travelRadiusKm: 51,
			});
			const homeless = await locum("no-town", { town, basePlaceId: null });
			const mission = await published(practice);
			await run();

			const [match] = await matchesOf(inside);
			expect(match).toMatchObject({ missionId: mission.id, revision: mission.revision });
			expect(Math.abs((match?.meters ?? 0) - 49_990)).toBeLessThanOrEqual(1);
			expect(await matchesOf(outside)).toEqual([]);
			expect(await matchesOf(further)).toHaveLength(1);
			expect(await matchesOf(homeless)).toEqual([]);

			// A larger radius is enough to have it, without the mission changing.
			await saveProfile(outside, { travelRadiusKm: 60 });
			await run();
			expect(await matchesOf(outside)).toHaveLength(1);
		});

		it("keeps to the profession, to a doctor's specialty, and out of one's own practice", async () => {
			const town = area();
			const practice = await practitioner("rules", { site: town });
			const nurse = await locum("nurse", { town, profession: "60", listing: "infirmier" });
			const cardiologist = await locum("cardiologist", { town, listing: "cardiologue" });
			const paused = await locum("paused", { town, active: false });
			const frozen = await locum("frozen", { town });
			await db.transaction((tx) => freezeAccount(tx, frozen.userId));
			const partner = await locum("partner", { town });
			await db.insert(member).values({
				id: `member-partner-${practice.orgId}`,
				organizationId: practice.orgId,
				userId: partner.userId,
				role: "practitioner",
			});
			const colleague = await locum("colleague", { town });
			await published(practice);
			await run();
			for (const person of [nurse, cardiologist, paused, frozen, partner]) {
				expect(await matchesOf(person), person.userId).toEqual([]);
			}
			expect(await matchesOf(colleague)).toHaveLength(1);
		});

		it("asks for one day that fits from those who marked some, and nothing from the others", async () => {
			const town = area();
			const practice = await practitioner("days", { site: town });
			const silent = await locum("silent", { town });
			const partly = await locum("partly", { town });
			const elsewhere = await locum("elsewhere", { town });
			await as(partly.userId).availability.set({ date: day(10).date, part: "full" });
			// A morning does not cover a full day, an afternoon does not cover a morning.
			await as(partly.userId).availability.set({ date: day(11).date, part: "afternoon" });
			await as(partly.userId).availability.set({ date: day(12).date, part: "morning" });
			await as(elsewhere.userId).availability.set({ date: day(20).date, part: "full" });
			await published(practice, { days: [day(10, "morning"), day(11), day(12, "morning")] });
			await run();
			expect((await matchesOf(silent))[0]?.fittingDays).toBeNull();
			expect((await matchesOf(partly))[0]?.fittingDays).toBe(2);
			expect(await matchesOf(elsewhere)).toEqual([]);

			const { items } = await as(partly.userId).search.forYou({});
			expect(items).toEqual([
				expect.objectContaining({ days: 3, fittingDays: 2, distanceKm: 1, application: null }),
			]);

			// Marking one of its days brings the mission; taking every mark away does as well.
			await as(elsewhere.userId).availability.set({ date: day(11).date, part: "full" });
			await run();
			expect((await matchesOf(elsewhere))[0]?.fittingDays).toBe(1);
		});

		it("leaves out who is engaged on those days, until the replacement is cancelled", async () => {
			const town = area();
			const first = await practitioner("first", { site: town });
			const second = await practitioner("second", { site: town });
			const person = await locum("busy", { town });
			const { engagementId } = await engaged(first, person, { days: [day(10, "morning")] });
			const clash = await published(second, { days: [day(10), day(11)] });
			const beside = await published(second, { days: [day(10, "afternoon")] });
			await run();
			expect((await matchesOf(person)).map((row) => row.missionId)).toEqual([beside.id]);

			await as(person.userId).engagements.cancel({ engagementId, reason: "Motif fictif." });
			await run();
			expect((await matchesOf(person)).map((row) => row.missionId).sort()).toEqual(
				[beside.id, clash.id].sort(),
			);
		});

		it("orders by start, then distance, and drops what is no longer offered", async () => {
			const town = area();
			const person = await locum("orderly", { town });
			const near = await practitioner("near", { site: await east(town, 5_000) });
			const far = await practitioner("far", { site: await east(town, 30_000) });
			const later = await published(near, { days: [day(12)] });
			const farSoon = await published(far, { days: [day(11)] });
			const nearSoon = await published(near, { days: [day(11)] });
			await run();
			const ids = async () =>
				(await as(person.userId).search.forYou({})).items.map((item) => item.id);
			expect(await ids()).toEqual([nearSoon.id, farSoon.id, later.id]);

			// Withdrawn: gone at once, before the job runs again, and its match with the next run.
			await as(near.userId).missions.cancel({
				organizationId: near.orgId,
				missionId: nearSoon.id,
				revision: nearSoon.revision,
			});
			expect(await ids()).toEqual([farSoon.id, later.id]);
			await run();
			expect(await matchesOf(person)).toHaveLength(2);
		});

		it("does nothing while the feature is off, and catches up afterwards", async () => {
			const town = area();
			const practice = await practitioner("off", { site: town });
			const person = await locum("off-locum", { town });
			await published(practice);
			process.env.FEATURE_LOCUM = "false";
			expect(await run()).not.toHaveProperty("matched");
			expect(await matchesOf(person)).toEqual([]);
			process.env.FEATURE_LOCUM = "true";
			await run();
			expect(await matchesOf(person)).toHaveLength(1);
		});
	});

	describe("what a locum is told", () => {
		it("sends one digest an hour, whatever the number of missions", async () => {
			const town = area();
			const practice = await practitioner("digest", { site: town });
			const person = await locum("digest-locum", { town });
			for (const offset of [10, 12, 14]) await published(practice, { days: [day(offset)] });
			await run();
			expect(await inbox(person.userId)).toEqual([
				{
					kind: "locum_missions",
					params: { count: 3 },
					path: "/pro/remplacements?cote=remplacant",
					urgent: false,
				},
			]);

			await published(practice, { days: [day(16)] });
			clock.now += HOUR / 2;
			await run();
			expect(await inbox(person.userId)).toHaveLength(1);
			clock.now += HOUR / 2;
			await run();
			expect((await inbox(person.userId)).map((row) => row.params)).toEqual([
				{ count: 3 },
				{ count: 1 },
			]);
			clock.now += 2 * HOUR;
			await run();
			expect(await inbox(person.userId)).toHaveLength(2);
		});

		it("tells an urgent mission at once, on its own, even within the hour", async () => {
			const town = area();
			const practice = await practitioner("hurry", { site: town });
			const person = await locum("hurry-locum", { town });
			await published(practice, { days: [day(10)] });
			await run();
			const urgent = await published(practice, { days: [day(1)] });
			await run();
			await run();
			expect(await inbox(person.userId)).toEqual([
				expect.objectContaining({ kind: "locum_missions", params: { count: 1 } }),
				{
					kind: "locum_mission_urgent",
					params: { startsOn: day(1).date },
					path: `/pro/remplacements/missions/${urgent.id}`,
					urgent: true,
				},
			]);
		});

		it("matches a new revision without telling twice, and tells again when the terms move", async () => {
			const town = area();
			const practice = await practitioner("editing", { site: town });
			const person = await locum("editing-locum", { town });
			const mission = await published(practice);
			await run();
			const described = await edit(practice, mission, { description: "Autre texte." });
			clock.now += 2 * HOUR;
			await run();
			expect(await matchesOf(person)).toEqual([
				expect.objectContaining({ revision: described.revision }),
			]);
			expect(await inbox(person.userId)).toHaveLength(1);

			// The person's own changes match again as well: still nothing new to say.
			await saveProfile(person, { travelRadiusKm: 80 });
			clock.now += 2 * HOUR;
			await run();
			expect(await inbox(person.userId)).toHaveLength(1);

			await edit(practice, described, { retrocessionPercent: 90 });
			clock.now += 2 * HOUR;
			await run();
			expect(await inbox(person.userId)).toHaveLength(2);
		});

		it("shares the work between two runs at once: one match and one notification each", async () => {
			const town = area();
			const practice = await practitioner("parallel", { site: town });
			const people = await Promise.all(
				["one", "two", "three"].map((name) => locum(`parallel-${name}`, { town })),
			);
			await published(practice, { days: [day(10)] });
			await published(practice, { days: [day(1)] });
			const both = <T>(step: () => Promise<T>) => Promise.all([step(), step()]);
			await both(() => matchLocums(db, clock.now));
			await both(() => alertLocums(db, clock.now));
			await both(() => alertLocums(db, clock.now));
			for (const person of people) {
				expect(await matchesOf(person)).toHaveLength(2);
				expect((await inbox(person.userId)).map((row) => row.kind).sort()).toEqual([
					"locum_mission_urgent",
					"locum_missions",
				]);
			}
		});

		it("does not tell who applied or was asked already", async () => {
			const town = area();
			const practice = await practitioner("known", { site: town });
			const applicant = await locum("known-applicant", { town });
			const asked = await locum("known-asked", { town, findable: true });
			const mission = await published(practice);
			await apply(applicant, mission);
			await propose(practice, mission, [asked]);
			await run();
			expect(await inbox(applicant.userId)).toEqual([]);
			expect((await inbox(asked.userId)).map((row) => row.kind)).toEqual([
				"locum_proposal_received",
			]);
		});

		it("follows the person's channels: no e-mail for who unsubscribed, the page still says it", async () => {
			const town = area();
			const practice = await practitioner("channels", { site: town });
			const reader = await locum("channels-reader", { town });
			const quiet = await locum("channels-quiet", { town });
			await db
				.insert(notificationPreferences)
				.values({ userId: quiet.userId, topic: "locum", email: false, push: false });
			await published(practice, { days: [day(1)] });
			await run();
			expect(await inbox(quiet.userId)).toHaveLength(1);
			const sent: string[] = [];
			await runNotifications(db, {
				// The rows are written at the real time, whatever the tests' clock says.
				now: () => Date.now() + 1_000,
				transport: async (mail) => {
					sent.push(`${mail.to} ${mail.subject} ${mail.text}`);
				},
				sendPush: null,
			});
			const to = (person: Person) =>
				sent.filter((mail) => mail.startsWith(`${person.userId}@example.test`));
			expect(to(reader)).toHaveLength(1);
			expect(to(quiet)).toEqual([]);
			// The day, and nothing about who or where.
			expect(to(reader)[0]).not.toContain("Camille Exemple-channels ");
			expect(to(reader)[0]).not.toContain("Cabinet channels");
			const deliveries = await db
				.select({ id: notificationDeliveries.id })
				.from(notificationDeliveries)
				.innerJoin(notifications, eq(notifications.id, notificationDeliveries.notificationId))
				.where(eq(notifications.userId, quiet.userId));
			expect(deliveries).toEqual([]);
		});

		it("works with notifications off, and never tells of old missions when they come on", async () => {
			const town = area();
			const practice = await practitioner("silence", { site: town });
			const person = await locum("silence-locum", { town });
			process.env.FEATURE_NOTIFICATIONS = "false";
			await published(practice);
			await run();
			expect((await as(person.userId).search.forYou({})).items).toHaveLength(1);
			process.env.FEATURE_NOTIFICATIONS = "true";
			clock.now += 2 * HOUR;
			await run();
			expect(await inbox(person.userId)).toEqual([]);
		});

		it("tells each side of the answers of the other", async () => {
			const town = area();
			const practice = await practitioner("answers", { site: town });
			const chosen = await locum("answers-chosen", { town });
			const refused = await locum("answers-refused", { town });
			const late = await locum("answers-late", { town });
			const mission = await published(practice);
			const yes = await apply(chosen, mission);
			const no = await apply(refused, mission);
			await apply(late, mission);
			const page = `/pro/remplacements/missions/${mission.id}`;
			const params = { startsOn: day(10).date };
			expect(await inbox(practice.userId)).toEqual(
				Array.from({ length: 3 }, () => ({
					kind: "locum_application_received",
					params,
					path: page,
					urgent: false,
				})),
			);
			await as(practice.userId).applications.decline({
				organizationId: practice.orgId,
				applicationId: no.id,
			});
			const result = await accept(practice, yes.id, mission.revision);
			if (result.status !== "confirmed") throw new Error(result.status);
			const path = `/pro/remplacements/engagements/${result.engagementId}`;
			expect(await inbox(refused.userId)).toEqual([
				{ kind: "locum_application_declined", params, path: page, urgent: false },
			]);
			expect(await inbox(late.userId)).toEqual([
				{ kind: "locum_mission_filled", params, path: page, urgent: false },
			]);
			expect(await inbox(chosen.userId)).toEqual([
				{ kind: "locum_application_accepted", params, path, urgent: false },
			]);
			await as(practice.userId).engagements.cancelForPractice({
				organizationId: practice.orgId,
				engagementId: result.engagementId,
				reason: "Motif fictif.",
			});
			// The reason is on the page, never in the notification.
			expect(await inbox(chosen.userId, "locum_engagement_cancelled")).toEqual([
				{ kind: "locum_engagement_cancelled", params, path, urgent: false },
			]);
			expect(await inbox(practice.userId, "locum_engagement_cancelled")).toEqual([]);
		});
	});

	describe("availability", () => {
		it("marks a day or the weekdays of a period, and takes the marks away", async () => {
			const person = await locum("calendar", { town: area() });
			const { availability } = as(person.userId);
			const between = async () =>
				(await availability.between({ from: day(0).date, to: day(30).date })).days;
			expect(await availability.set({ date: day(3).date, part: "morning" })).toEqual({
				written: 1,
				taken: 0,
			});
			expect(await between()).toEqual([{ date: day(3).date, part: "morning", taken: [] }]);
			await availability.set({ date: day(3).date, part: "full" });
			expect((await between())[0]?.part).toBe("full");

			// Two weeks, two weekdays: four days, whatever the day the test runs.
			const filled = await availability.fill({
				from: day(8).date,
				to: day(21).date,
				weekdays: [1, 3],
				part: "afternoon",
			});
			expect(filled).toEqual({ written: 4, taken: 0 });
			expect(await between()).toHaveLength(5);
			await availability.fill({
				from: day(0).date,
				to: day(30).date,
				weekdays: [1, 2, 3, 4, 5, 6, 7],
				part: null,
			});
			expect(await between()).toEqual([]);
		});

		it("never offers a half-day that is taken", async () => {
			const town = area();
			const practice = await practitioner("taken", { site: town });
			const person = await locum("taken-locum", { town });
			await engaged(practice, person, { days: [day(10, "morning"), day(11)] });
			const { availability } = as(person.userId);
			const result = await availability.fill({
				from: day(10).date,
				to: day(12).date,
				weekdays: [1, 2, 3, 4, 5, 6, 7],
				part: "full",
			});
			expect(result).toEqual({ written: 2, taken: 1 });
			const { days } = await availability.between({ from: day(10).date, to: day(12).date });
			expect(days).toEqual([
				{ date: day(10).date, part: "afternoon", taken: ["morning"] },
				{ date: day(11).date, part: null, taken: ["full"] },
				{ date: day(12).date, part: "full", taken: [] },
			]);
		});

		it("refuses the past and what is more than a year ahead", async () => {
			const person = await locum("bounds", { town: area() });
			const { availability } = as(person.userId);
			expect(await codeOf(availability.set({ date: day(-1).date, part: "full" }))).toBe(
				"PAST_DAYS",
			);
			expect(await codeOf(availability.set({ date: day(366).date, part: "full" }))).toBe(
				"INVALID_DAYS",
			);
			expect(await codeOf(availability.set({ date: day(365).date, part: "full" }))).toBe("OK");
			const period = { weekdays: [1, 2, 3, 4, 5, 6, 7], part: "full" as const };
			expect(
				await codeOf(availability.fill({ from: day(0).date, to: day(366).date, ...period })),
			).toBe("INVALID_DAYS");
			// A period already begun is marked from today on.
			expect(await availability.fill({ from: day(-3).date, to: day(0).date, ...period })).toEqual({
				written: 1,
				taken: 0,
			});
		});
	});

	describe("a practice looking for someone", () => {
		it("finds those who chose it, most days first, then the nearest, never how to reach them", async () => {
			const town = area();
			const practice = await practitioner("finder", { site: town });
			const hidden = await locum("hidden", { town });
			const near = await locum("near-silent", { town, findable: true });
			const all = await locum("all-days", { town: await east(town, 20_000), findable: true });
			const some = await locum("some-days", { town: await east(town, 10_000), findable: true });
			const away = await locum("away", { town: await east(town, 60_000), findable: true });
			for (const date of [day(10).date, day(11).date]) {
				await as(all.userId).availability.set({ date, part: "full" });
			}
			await as(some.userId).availability.set({ date: day(10).date, part: "full" });
			const mission = await published(practice, { software: "Logiciel Exemple v2" });
			const { items } = await found(practice, mission);
			expect(items.map((item) => [item.name, item.fittingDays, item.distanceKm])).toEqual([
				["Camille Exemple-all-days", 2, 20],
				["Camille Exemple-some-days", 1, 10],
				["Camille Exemple-near-silent", null, 1],
			]);
			expect(items[0]?.software).toEqual([{ name: "Logiciel Exemple", usedByMission: true }]);
			expect(JSON.stringify(items)).not.toMatch(/@|\+33|Dix ans/);
			expect(away.userId).toBeTruthy();

			// Turning the setting on is all it takes, and turning it off hides them again.
			await saveProfile(hidden, { findable: true });
			expect((await found(practice, mission)).items).toHaveLength(4);
			await saveProfile(near, { findable: false });
			expect((await found(practice, mission)).items.map((item) => item.name)).not.toContain(
				"Camille Exemple-near-silent",
			);
			// Another practice reads nothing of it.
			const rival = await practitioner("rival", { site: town });
			expect(await codeOf(found(rival, mission))).toBe("NOT_FOUND");
		});

		it("asks whom it may, counts whom it may not, and never twice after a no", async () => {
			const town = area();
			const practice = await practitioner("asker", { site: town });
			const willing = await locum("willing", { town, findable: true });
			const hidden = await locum("shy", { town });
			const mission = await published(practice);
			expect(await propose(practice, mission, [willing, hidden])).toEqual({ sent: 1, skipped: 1 });
			expect(await propose(practice, mission, [willing])).toEqual({ sent: 0, skipped: 1 });
			expect((await found(practice, mission)).items[0]?.refusal).toBe("asked");

			const proposal = await proposalTo(willing, mission.id);
			expect(proposal).toMatchObject({ status: "pending", days: 2, conflicts: [] });
			expect(proposal.expiresAt.getTime()).toBe(clock.now + 48 * HOUR);
			// Someone else's proposal does not exist.
			expect(await codeOf(as(hidden.userId).proposals.decline({ proposalId: proposal.id }))).toBe(
				"PROPOSAL_CLOSED",
			);
			await as(willing.userId).proposals.decline({ proposalId: proposal.id });
			expect((await inbox(practice.userId)).map((row) => row.kind)).toEqual([
				"locum_proposal_declined",
			]);
			expect((await found(practice, mission)).items[0]?.refusal).toBe("declined");
			expect(await propose(practice, mission, [willing])).toEqual({ sent: 0, skipped: 1 });
			expect(await codeOf(acceptProposal(willing, mission))).toBe("PROPOSAL_CLOSED");
		});

		it("lets only who may commit the practice ask", async () => {
			const town = area();
			const practice = await practitioner("roles", { site: town });
			const person = await locum("roles-locum", { town, findable: true });
			const assistant = await addUser("assistant");
			await db.insert(member).values({
				id: `member-${assistant}`,
				organizationId: practice.orgId,
				userId: assistant,
				role: "assistant",
			});
			const mission = await published(practice);
			const acting = { ...practice, userId: assistant };
			expect((await found(acting, mission)).items).toHaveLength(1);
			expect(await codeOf(propose(acting, mission, [person]))).toBe("FORBIDDEN");
		});

		it("stops at 20 proposals a day for the practice, whatever the missions", async () => {
			const town = area();
			const practice = await practitioner("limit", { site: town });
			const people: Person[] = [];
			for (let index = 0; index < 11; index++) {
				people.push(await locum(`limit-${index}`, { town, findable: true }));
			}
			const first = await published(practice, { days: [day(10)] });
			const second = await published(practice, { days: [day(12)] });
			expect(await propose(practice, first, people)).toEqual({ sent: 11, skipped: 0 });
			// 11 more would make 22: none leaves. Two requests at once do not slip through either.
			expect(await codeOf(propose(practice, second, people))).toBe("PROPOSAL_LIMIT");
			const codes = await Promise.all([
				codeOf(propose(practice, second, people.slice(0, 5))),
				codeOf(propose(practice, second, people.slice(5, 10))),
			]);
			expect(codes.sort()).toEqual(["OK", "PROPOSAL_LIMIT"]);
			clock.now += 25 * HOUR;
			expect((await propose(practice, second, people)).sent).toBe(6);
		});

		it("ends a proposal after its delay, at the latest when the first day starts", async () => {
			const town = area();
			const practice = await practitioner("delay", { site: town });
			const person = await locum("delay-locum", { town, findable: true });
			const mission = await published(practice, { days: [day(10)] });
			await propose(practice, mission, [person], 12);
			clock.now += 12 * HOUR;
			expect((await proposalTo(person, mission.id)).status).toBe("closed");
			expect(await codeOf(acceptProposal(person, mission))).toBe("PROPOSAL_CLOSED");
			// Before the job wrote anything, the practice may ask again.
			expect((await found(practice, mission)).items[0]?.refusal).toBeNull();
			expect((await propose(practice, mission, [person], 168)).sent).toBe(1);
			const rows = await db
				.select({ status: locumProposals.status, reason: locumProposals.reason })
				.from(locumProposals)
				.where(eq(locumProposals.missionId, mission.id))
				.orderBy(asc(locumProposals.createdAt));
			expect(rows).toEqual([
				{ status: "closed", reason: "expired" },
				{ status: "pending", reason: null },
			]);

			// The first day comes forward: the time to answer follows it.
			await edit(practice, mission, { days: [day(2)] });
			const { expiresAt } = await proposalTo(person, mission.id);
			expect(expiresAt.getTime()).toBeLessThan(clock.now + 48 * HOUR);
			clock.now += 48 * HOUR;
			await run();
			const [closed] = await db
				.select({ status: locumProposals.status, reason: locumProposals.reason })
				.from(locumProposals)
				.where(eq(locumProposals.missionId, mission.id))
				.orderBy(asc(locumProposals.expiresAt))
				.offset(1);
			expect(closed).toEqual({ status: "closed", reason: "expired" });
		});
	});

	describe("a proposal accepted", () => {
		it("confirms at once, gives the contacts and tells the others it is filled", async () => {
			const town = area();
			const practice = await practitioner("direct", { site: town });
			const winner = await locum("direct-winner", { town, findable: true });
			const loser = await locum("direct-loser", { town, findable: true });
			const applicant = await locum("direct-applicant", { town });
			const mission = await published(practice);
			await apply(applicant, mission);
			await propose(practice, mission, [winner, loser]);
			const read = await as(winner.userId).search.get({ missionId: mission.id });
			expect(read.proposal).toMatchObject({ status: "pending" });

			const result = await acceptProposal(winner, mission);
			if (result.status !== "confirmed") throw new Error(result.status);
			expect((await missionRow(mission.id))?.status).toBe("filled");
			const theirs = await as(winner.userId).engagements.get({ engagementId: result.engagementId });
			expect(theirs.contacts?.email).toBe(`${practice.userId}@example.test`);

			const params = { startsOn: day(10).date };
			expect(await inbox(practice.userId, "locum_proposal_accepted")).toEqual([
				{
					kind: "locum_proposal_accepted",
					params,
					path: `/pro/remplacements/engagements/${result.engagementId}`,
					urgent: false,
				},
			]);
			for (const person of [loser, applicant]) {
				expect(await inbox(person.userId, "locum_mission_filled")).toHaveLength(1);
			}
			// Who was asked still reads the mission, and why it is over.
			const closed = await as(loser.userId).search.get({ missionId: mission.id });
			expect(closed).toMatchObject({
				open: false,
				proposal: { status: "closed", reason: "filled" },
			});
			expect(await codeOf(acceptProposal(loser, mission))).toBe("MISSION_NOT_OPEN");
			const sent = await as(practice.userId).proposals.sent({
				organizationId: practice.orgId,
				missionId: mission.id,
			});
			expect(sent.map((row) => row.status)).toEqual(["accepted", "closed"]);
		});

		it("goes to one person only when several accept at once", async () => {
			const town = area();
			const practice = await practitioner("race", { site: town });
			const people = await Promise.all(
				["a", "b", "c"].map((name) => locum(`race-${name}`, { town, findable: true })),
			);
			const applicant = await locum("race-applicant", { town });
			const mission = await published(practice);
			const application = await apply(applicant, mission);
			await propose(practice, mission, people);
			const codes = await Promise.all([
				...people.map((person) => codeOf(acceptProposal(person, mission))),
				codeOf(accept(practice, application.id, mission.revision)),
			]);
			expect(codes.filter((code) => code === "OK")).toHaveLength(1);
			expect(codes.filter((code) => code === "MISSION_NOT_OPEN")).toHaveLength(3);
		});

		it("never gives one half-day twice when a person accepts two at once", async () => {
			const town = area();
			const person = await locum("eager", { town, findable: true });
			const missions = [];
			for (const label of ["eager-one", "eager-two"]) {
				const practice = await practitioner(label, { site: town });
				const mission = await published(practice, { days: [day(10), day(12)] });
				await propose(practice, mission, [person]);
				missions.push(mission);
			}
			const results = await Promise.all(missions.map((mission) => acceptProposal(person, mission)));
			expect(results.map((result) => result.status).sort()).toEqual(["confirmed", "unavailable"]);
			expect(results.find((result) => result.status === "unavailable")).toEqual({
				status: "unavailable",
				dates: [day(10).date, day(12).date],
			});
			const [pending] = (await as(person.userId).proposals.mine({})).items.filter(
				(item) => item.status === "pending",
			);
			expect(pending?.conflicts).toEqual([day(10).date, day(12).date]);
		});

		it("refuses the terms the person has not read", async () => {
			const town = area();
			const practice = await practitioner("terms", { site: town });
			const person = await locum("terms-locum", { town, findable: true });
			const mission = await published(practice);
			await propose(practice, mission, [person]);
			const lowered = await edit(practice, mission, { retrocessionPercent: 40 });
			expect(await codeOf(acceptProposal(person, mission))).toBe("STALE_REVISION");
			expect(await codeOf(acceptProposal(person, { ...mission, ...lowered }))).toBe("OK");
		});

		it("closes with the mission, and with the replacement it led to", async () => {
			const town = area();
			const practice = await practitioner("closing", { site: town });
			const person = await locum("closing-locum", { town, findable: true });
			const withdrawn = await published(practice, { days: [day(10)] });
			await propose(practice, withdrawn, [person]);
			await as(practice.userId).missions.cancel({
				organizationId: practice.orgId,
				missionId: withdrawn.id,
				revision: withdrawn.revision,
			});
			expect(await proposalTo(person, withdrawn.id)).toMatchObject({
				status: "closed",
				reason: "mission_cancelled",
			});
			expect(await inbox(person.userId, "locum_mission_withdrawn")).toHaveLength(1);

			const mission = await published(practice, { days: [day(12)] });
			await propose(practice, mission, [person]);
			const result = await acceptProposal(person, mission);
			if (result.status !== "confirmed") throw new Error(result.status);
			await as(person.userId).engagements.cancel({
				engagementId: result.engagementId,
				reason: "Motif fictif.",
			});
			expect(await proposalTo(person, mission.id)).toMatchObject({
				status: "closed",
				reason: "engagement_cancelled",
			});
			expect(await inbox(practice.userId, "locum_engagement_cancelled")).toHaveLength(1);
		});
	});

	describe("favourites", () => {
		it("stay private to the side that keeps them", async () => {
			const town = area();
			const practice = await practitioner("keeper", { site: town });
			const person = await locum("kept", { town });
			const stranger = await locum("stranger", { town });
			const { engagementId } = await engaged(practice, person);
			const profileId = (await profileOf(person)).id;
			const organizationId = practice.orgId;
			const ours = as(practice.userId).favourites;
			const theirs = as(person.userId).favourites;
			await ours.setLocum({ organizationId, profileId, keep: true });
			await ours.setLocum({ organizationId, profileId, keep: true });
			expect(await ours.locums({ organizationId })).toEqual([
				expect.objectContaining({
					id: profileId,
					name: "Camille Exemple-kept",
					lastEngagement: expect.objectContaining({ id: engagementId }),
				}),
			]);
			// The person kept in mind learns nothing: not in their list, not in what they read.
			expect(await theirs.practices()).toEqual([]);
			const view = await as(person.userId).engagements.get({ engagementId });
			expect(view.other).toEqual({ id: organizationId, favourite: false });
			expect(await inbox(person.userId)).toHaveLength(1);

			await theirs.setPractice({ practiceId: organizationId, keep: true });
			expect((await theirs.practices()).map((row) => row.name)).toEqual(["Camille Exemple-keeper"]);
			expect(await as(stranger.userId).favourites.practices()).toEqual([]);
			expect(await codeOf(as(stranger.userId).favourites.locums({ organizationId }))).toBe(
				"FORBIDDEN",
			);

			await ours.setLocum({ organizationId, profileId, keep: false });
			expect(await ours.locums({ organizationId })).toEqual([]);
			expect(await theirs.practices()).toHaveLength(1);
		});

		it("cannot be used to find out about someone who is hidden", async () => {
			const town = area();
			const practice = await practitioner("curious", { site: town });
			const hidden = await locum("unseen", { town });
			const organizationId = practice.orgId;
			const { setLocum } = as(practice.userId).favourites;
			const profileId = (await profileOf(hidden)).id;
			expect(await codeOf(setLocum({ organizationId, profileId, keep: true }))).toBe("NOT_FOUND");
			await saveProfile(hidden, { findable: true });
			expect(await codeOf(setLocum({ organizationId, profileId, keep: true }))).toBe("OK");
			const { setPractice } = as(hidden.userId).favourites;
			const asked = { practiceId: organizationId, keep: true };
			expect(await codeOf(setPractice(asked))).toBe("NOT_FOUND");
			await published(practice);
			expect(await codeOf(setPractice(asked))).toBe("OK");
		});
	});

	describe("when someone leaves", () => {
		const storage = memoryDriver();

		it("takes a locum's days, matches, proposals and both lists with the account", async () => {
			const town = area();
			const practice = await practitioner("stays", { site: town });
			const person = await locum("leaves", { town, findable: true });
			await as(person.userId).availability.set({ date: day(10).date, part: "full" });
			const mission = await published(practice, { days: [day(10)] });
			const other = await published(practice, { days: [day(20)] });
			await propose(practice, mission, [person]);
			await run();
			const profileId = (await profileOf(person)).id;
			await as(practice.userId).favourites.setLocum({
				organizationId: practice.orgId,
				profileId,
				keep: true,
			});
			await as(person.userId).favourites.setPractice({ practiceId: practice.orgId, keep: true });
			const result = await acceptProposal(person, mission);
			if (result.status !== "confirmed") throw new Error(result.status);

			const exported = (await exportAccount(db, person.userId)).locum;
			expect(exported.profile).toMatchObject({ findable: true });
			expect(exported.availability).toEqual([{ date: day(10).date, part: "full" }]);
			expect(exported.proposals).toEqual([expect.objectContaining({ status: "accepted" })]);
			expect(exported.favourites).toEqual([expect.objectContaining({ practice: "Cabinet stays" })]);
			// The practice's own export counts the people, and never names them.
			const theirs = (await exportAccount(db, practice.userId)).locum;
			expect(theirs.practices.favouriteLocums).toBe(1);
			expect(theirs.practices.missions.map((row) => row.proposalsSent).sort()).toEqual([0, 1]);
			expect(other.id).toBeTruthy();

			await deleteAccount(db, storage, {
				userId: person.userId,
				practices: {},
				nowMs: clock.now,
			});
			for (const [table, column] of [
				[locumAvailability, locumAvailability.profileId],
				[locumMissionMatches, locumMissionMatches.profileId],
				[locumProposals, locumProposals.profileId],
				[locumFavouriteLocums, locumFavouriteLocums.profileId],
				[locumFavouritePractices, locumFavouritePractices.profileId],
			] as const) {
				expect(await db.select().from(table).where(eq(column, profileId))).toEqual([]);
			}
			// The practice is told its replacement is off, without a name.
			expect(await inbox(practice.userId, "locum_engagement_cancelled")).toEqual([
				expect.objectContaining({ params: { startsOn: day(10).date } }),
			]);
		});

		it("closes what a practice asked, and forgets it on both sides", async () => {
			const town = area();
			const practice = await practitioner("shuts", { site: town });
			const person = await locum("remains", { town, findable: true });
			const { engagementId } = await engaged(practice, person, { days: [day(10)] });
			const mission = await published(practice, { days: [day(12)] });
			await propose(practice, mission, [person]);
			await as(person.userId).favourites.setPractice({ practiceId: practice.orgId, keep: true });
			await deleteAccount(db, storage, {
				userId: practice.userId,
				practices: {},
				nowMs: clock.now,
			});
			expect(await as(person.userId).favourites.practices()).toEqual([]);
			expect(
				(await as(person.userId).proposals.mine({})).items.filter(
					(item) => item.status === "pending",
				),
			).toEqual([]);
			expect(await inbox(person.userId, "locum_engagement_cancelled")).toEqual([
				expect.objectContaining({ path: `/pro/remplacements/engagements/${engagementId}` }),
			]);
			// The half-day is free again: the profile is due for a new match.
			const profile = await profileOf(person);
			expect(profile.matchedRevision).not.toBe(profile.revision);
		});
	});

	it("keeps no day gone by and no match of a mission that is over", async () => {
		const town = area();
		const practice = await practitioner("passing", { site: town });
		const person = await locum("passing-locum", { town });
		await as(person.userId).availability.set({ date: day(1).date, part: "full" });
		await as(person.userId).availability.set({ date: day(30).date, part: "full" });
		const mission = await published(practice, { days: [day(1)] });
		await run();
		expect(await matchesOf(person)).toHaveLength(1);
		clock.now += 4 * 24 * HOUR;
		await run();
		expect(await matchesOf(person)).toEqual([]);
		const [row] = await db.select().from(locumMissions).where(eq(locumMissions.id, mission.id));
		expect(row?.status).toBe("expired");
		const days = await db
			.select({ date: locumAvailability.date })
			.from(locumAvailability)
			.where(eq(locumAvailability.profileId, (await profileOf(person)).id));
		expect(days).toEqual([{ date: day(30).date }]);
	});
});
