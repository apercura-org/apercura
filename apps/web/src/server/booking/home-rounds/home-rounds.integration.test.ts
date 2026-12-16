/**
 * Rounds of home visits on a real, migrated database (DATABASE_URL_TEST): the same travel rule in
 * the slots and in the writes, the round of a day, its proposal and the moves, the routing
 * server's kept answers, and nothing of it with the flag off. Synthetic data only: three made-up
 * communes on one line. Skipped when the variable is unset.
 */
import { randomBytes, randomUUID } from "node:crypto";
import { localToInstant, parseLocalDate } from "@apercura/core/time";
import { createDb, type Database } from "@apercura/db";
import {
	activities,
	appointments,
	appointmentTypes,
	auditEvents,
	availabilityRules,
	calendars,
	communeTravelTimes,
	homeVisits,
	member,
	organization,
	outbox,
	places,
	practitioners,
	session,
	sites,
	user,
} from "@apercura/db/schema";
import { and, eq, inArray } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { isolatedDatabase } from "~/test/isolated-database";
import { bookingRuntime } from "~/trpc/booking-runtime";
import {
	type Context,
	createCallerFactory,
	createTRPCRouter,
	type SessionContext,
} from "~/trpc/init";
import { agendaRouter } from "~/trpc/routers/agenda";
import { bookingRouter } from "~/trpc/routers/booking";
import { homeRoundsRouter } from "~/trpc/routers/home-rounds";
import { areaCommunes, assertKnownCommunes, searchCommunes } from "../home-visit";
import { purge } from "../jobs";
import { configureMailTransport } from "../outbox-worker";
import { communeCentres } from "./communes";
import { moveVisits, readRound, setMovable } from "./round";
import { refreshTravelTimes } from "./routing";

const url = process.env.DATABASE_URL_TEST;

process.env.FEATURE_BOOKING = "true";
process.env.ENCRYPTION_KEYS = `1:${randomBytes(32).toString("base64")}`;
process.env.ENCRYPTION_ACTIVE_KEY = "1";
process.env.BLIND_INDEX_KEY = randomBytes(32).toString("base64");
process.env.ALTCHA_HMAC_KEY = randomBytes(32).toString("base64");
process.env.APP_URL = "https://apercura.example";
process.env.MAIL_FROM = "Apercura <no-reply@apercura.example>";

const DAY = 86_400_000;
const ZONE = "Europe/Paris";
/** Made-up communes: the practice's own, one 4.5 km away (15 min in town), one 40 km away. */
const [HOME, NEAR, FAR] = ["99101", "99102", "99103"] as const;

const createCaller = createCallerFactory(
	createTRPCRouter({
		agenda: agendaRouter,
		booking: bookingRouter,
		homeRounds: homeRoundsRouter,
	}),
);

describe.skipIf(!url)("home rounds (database)", { timeout: 30_000 }, () => {
	let db: Database;
	const isolated = isolatedDatabase("home_rounds");
	const organizationId = randomUUID();
	const owner = randomUUID();
	const stranger = randomUUID();
	const deferred: Promise<unknown>[] = [];
	const now = Math.floor(Date.now() / DAY) * DAY + 7 * DAY;
	const date = new Date(now + 2 * DAY).toISOString().slice(0, 10);
	let practitionerId = 0;
	let calendarId = "";
	let visitType = "";
	let officeType = "";

	const clock = (time: string) => {
		const [hours = 0, minutes = 0] = time.split(":").map(Number);
		return new Date(localToInstant(parseLocalDate(date), hours * 60 + minutes, ZONE));
	};

	const contextOf = (userId: string | null): Context => {
		const current: SessionContext | null = userId
			? {
					session: {
						id: `session-${userId}`,
						userId,
						expiresAt: new Date(Date.now() + 3_600_000),
						mfaVerifiedAt: new Date(),
					},
					user: { id: userId, email: `${userId}@example.test`, name: "Test", emailVerified: true },
				}
			: null;
		return {
			headers: new Headers(),
			db: () => db,
			getSession: async () => current,
			rateLimit: async () => true,
			resHeaders: new Headers(),
			defer: (task) => {
				deferred.push(task());
			},
			now: () => now,
		};
	};
	const callerOf = (userId: string | null) => createCaller(contextOf(userId));
	const staff = () => callerOf(owner);
	const settle = async () => {
		while (deferred.length > 0) await Promise.allSettled(deferred.splice(0));
	};

	const visit = async (time: string, communeCode: string, lastName = "Synthetique") => {
		const result = await staff().agenda.create({
			organizationId,
			calendarId,
			typeId: visitType,
			startsAt: clock(time),
			patient: {
				firstName: "Alexis",
				lastName,
				homeAddress: { street: "1 rue de l’Essai\nCode 1234", communeCode },
			},
			locale: "fr",
		});
		await settle();
		return result;
	};
	const visitId = async (...args: Parameters<typeof visit>) => {
		const result = await visit(...args);
		if (result.status !== "created") throw new Error(`Not created: ${result.status}`);
		return result.appointmentId;
	};
	const starts = async (typeId: string) => {
		const { slots } = await callerOf(null).booking.slots({
			calendarId,
			typeId,
			fromDate: date,
			days: 1,
		});
		return slots.map((slot) =>
			slot.toLocaleTimeString("en-GB", { timeZone: ZONE, hour: "2-digit", minute: "2-digit" }),
		);
	};
	const count = (travelMode: "fixed" | "distance") =>
		staff().homeRounds.saveSettings({ organizationId, calendarId, travelMode, pace: "town" });
	const round = () => staff().homeRounds.day({ organizationId, calendarId, date });
	const messageOf = (promise: Promise<unknown>) =>
		promise.then(
			() => null,
			(error: { message: string }) => error.message,
		);

	beforeAll(async () => {
		db = createDb({ url: await isolated.create(), max: 10 });
		configureMailTransport(async () => {});
		await db.insert(user).values(
			[owner, stranger].map((id) => ({
				id,
				name: "Test",
				email: `${id}@example.test`,
				emailVerified: true,
			})),
		);
		await db.insert(session).values(
			[owner, stranger].map((userId) => ({
				id: `session-${userId}`,
				token: `token-${userId}`,
				userId,
				expiresAt: new Date(Date.now() + 3_600_000),
				mfaVerifiedAt: new Date(),
			})),
		);
		await db
			.insert(organization)
			.values({ id: organizationId, name: "Cabinet Exemple", slug: organizationId });
		await db
			.insert(member)
			.values({ id: randomUUID(), organizationId, userId: owner, role: "owner" });
		const communes = await db
			.insert(places)
			.values(
				(
					[
						[HOME, 4.8],
						[NEAR, 4.858],
						[FAR, 5.314],
					] as const
				).map(([code, longitude]) => ({
					kind: "commune",
					code,
					name: `Commune ${code}`,
					slug: `commune-${code}`,
					departmentCode: "69",
					centroid: { latitude: 45.75, longitude },
				})),
			)
			.returning({ id: places.id });
		const [site] = await db
			.insert(sites)
			.values({
				source: "owner",
				sourceKey: randomUUID(),
				kind: "office",
				name: "Cabinet Exemple",
				addressLine: "1 rue de l’Exemple",
				postcode: "69000",
				communeLabel: "Commune",
				placeId: communes[0]?.id,
			})
			.returning({ id: sites.id });
		const [practitioner] = await db
			.insert(practitioners)
			.values({
				nationalId: randomUUID(),
				firstName: "Camille",
				lastName: "Exemple",
				firstNameSource: "CAMILLE",
				lastNameSource: "EXEMPLE",
				professionCode: "60",
				listingSlug: "infirmier",
				slug: `camille-${organizationId}`,
				claimStatus: "claimed",
				ownerOrgId: organizationId,
			})
			.returning({ id: practitioners.id });
		practitionerId = practitioner?.id ?? 0;
		const siteId = site?.id ?? 0;
		await db.insert(activities).values({
			practitionerId,
			siteId,
			source: "owner",
			sourceKey: randomUUID(),
			practiceKind: "office",
		});
		const [calendar] = await db
			.insert(calendars)
			.values({
				organizationId,
				practitionerId,
				siteId,
				timeZone: ZONE,
				status: "open",
				stepMin: 5,
				minNoticeMin: 0,
			})
			.returning({ id: calendars.id });
		calendarId = calendar?.id ?? "";
		const types = await db
			.insert(appointmentTypes)
			.values([
				{
					organizationId,
					calendarId,
					name: "Soins à domicile",
					durationMin: 20,
					location: "home",
					travelMin: 10,
					serviceAreaCodes: [HOME, NEAR, FAR],
				},
				{ organizationId, calendarId, name: "Soins au cabinet", durationMin: 20 },
			])
			.returning({ id: appointmentTypes.id });
		[visitType, officeType] = [types[0]?.id ?? "", types[1]?.id ?? ""];
		await db.insert(availabilityRules).values(
			[1, 2, 3, 4, 5, 6, 7].map((weekday) => ({
				organizationId,
				calendarId,
				weekday,
				startTime: "08:00",
				endTime: "19:00",
			})),
		);
	});

	beforeEach(async () => {
		process.env.FEATURE_HOME_ROUNDS = "true";
		delete process.env.ROUTING_URL;
		await db.delete(outbox).where(eq(outbox.organizationId, organizationId));
		await db.delete(appointments).where(eq(appointments.organizationId, organizationId));
		await db.delete(communeTravelTimes);
		await count("fixed");
	});

	afterEach(settle);

	afterAll(async () => {
		configureMailTransport(undefined);
		delete process.env.FEATURE_HOME_ROUNDS;
		await db?.$client.end();
		await isolated.drop();
	});

	it("takes no commune of another country for one of the same code", async () => {
		const abroad = "99109";
		await db.insert(places).values(
			[HOME, abroad].map((code) => ({
				country: "ES",
				kind: "commune",
				code,
				name: `Extranjera ${code}`,
				slug: `extranjera-${code}`,
				departmentCode: "08",
				centroid: { latitude: 41.39, longitude: 2.17 },
			})),
		);
		expect(await areaCommunes(db, [HOME, abroad])).toMatchObject([
			{ code: HOME, name: `Commune ${HOME}` },
		]);
		expect(await searchCommunes(db, "Extranjera")).toEqual([]);
		const found = (await searchCommunes(db, HOME)).map(({ name }) => name);
		expect(found[0]).toBe(`Commune ${HOME}`);
		expect(found).not.toContain(`Extranjera ${HOME}`);
		expect(await messageOf(assertKnownCommunes(db, [HOME, abroad]))).toBe("UNKNOWN_COMMUNE");
		await assertKnownCommunes(db, [HOME]);
		expect((await communeCentres(db, [HOME])).get(HOME)).toMatchObject({ latitude: 45.75 });
	});

	it("answers NOT_FOUND and keeps nothing with the flag off", async () => {
		process.env.FEATURE_HOME_ROUNDS = "false";
		const id = await visitId("10:00", NEAR);
		expect(await messageOf(round())).toBe("NOT_FOUND");
		expect(await messageOf(count("distance"))).toBe("NOT_FOUND");
		expect(
			await messageOf(
				staff().homeRounds.setMovable({ organizationId, appointmentId: id, movable: true }),
			),
		).toBe("NOT_FOUND");
		expect(await db.select().from(homeVisits)).toEqual([]);
	});

	it("keeps the fixed travel time until the owner chooses the distance", async () => {
		await visitId("10:00", NEAR);
		expect(await starts(visitType)).toContain("10:30");
		expect((await visit("10:30", FAR)).status).toBe("created");
	});

	it("offers and accepts with the same rule once travel comes from the distance", async () => {
		await visitId("10:00", NEAR);
		await count("distance");
		// The patient's commune is not known yet: the farthest one of the area counts.
		const offered = await starts(visitType);
		expect(offered).not.toContain("10:30");
		const first = offered.find((time) => time > "10:20");
		expect(first && first > "11:30").toBe(true);
		for (const commune of [HOME, NEAR, FAR]) {
			const result = await visit(first as string, commune);
			expect(result.status, commune).toBe("created");
			if (result.status === "created") {
				await db.delete(appointments).where(eq(appointments.id, result.appointmentId));
			}
		}
		// A commune the practice types is exact: next door is soon enough, the far one is not.
		expect((await visit("10:30", FAR)).status).toBe("slot_taken");
		expect((await visit("10:30", NEAR)).status).toBe("created");
	});

	it("counts the way to and from the practice too", async () => {
		await visitId("10:00", FAR);
		expect(await starts(officeType)).toContain("10:30");
		await count("distance");
		const offered = await starts(officeType);
		expect(offered).not.toContain("10:30");
		expect(offered).not.toContain("09:20");
		expect(offered).toContain("13:00");
	});

	it("places the visits taken before the feature when the distance is chosen", async () => {
		process.env.FEATURE_HOME_ROUNDS = "false";
		const id = await visitId("10:00", NEAR);
		process.env.FEATURE_HOME_ROUNDS = "true";
		await count("distance");
		const [kept] = await db.select().from(homeVisits).where(eq(homeVisits.appointmentId, id));
		expect(kept?.communeBidx).toMatch(/^[0-9a-f]{32}$/);
		expect(await starts(visitType)).not.toContain("10:30");
	});

	it("lets one of two visits too far apart win a race", async () => {
		await count("distance");
		const results = await Promise.all([visit("10:00", NEAR), visit("10:30", FAR)]);
		expect(results.map(({ status }) => status).sort()).toEqual(["created", "slot_taken"]);
	});

	it("reads the round with its travel, what does not fit, and an audit row", async () => {
		await visitId("10:00", NEAR, "Premier");
		await visitId("10:30", FAR, "Second");
		const day = await round();
		expect(day.stops.map((stop) => [stop.patient?.lastName, stop.travelMin])).toEqual([
			["Premier", 15],
			["Second", expect.any(Number)],
		]);
		expect(day.stops[0]?.patient).toMatchObject({
			street: "1 rue de l’Essai\nCode 1234",
			communeName: `Commune ${NEAR}`,
		});
		expect(day.stops[0]?.lateMin).toBe(0);
		expect(day.stops[1]?.lateMin).toBeGreaterThan(60);
		expect(day.totalMin).toBe(15 + (day.stops[1]?.travelMin ?? 0) + day.returnMin);
		const audits = await db
			.select({ fields: auditEvents.fields })
			.from(auditEvents)
			.where(
				and(eq(auditEvents.organizationId, organizationId), eq(auditEvents.purpose, "agenda_list")),
			);
		expect(JSON.stringify(audits)).toContain("patient_address_enc");
		expect(
			await messageOf(callerOf(stranger).homeRounds.day({ organizationId, calendarId, date })),
		).not.toBeNull();
	});

	it("moves only what the practice marked and confirmed, even when two visits trade places", async () => {
		const first = await visitId("09:00", FAR, "Premier");
		const near = await visitId("12:00", NEAR, "Proche");
		const far = await visitId("15:00", FAR, "Loin");
		const last = await visitId("18:00", NEAR, "Dernier");
		const ask = () => staff().homeRounds.proposal({ organizationId, calendarId, date });
		expect(await ask()).toBeNull();
		for (const appointmentId of [near, far]) {
			await staff().homeRounds.setMovable({ organizationId, appointmentId, movable: true });
		}
		const proposal = await ask();
		expect(proposal && proposal.proposedMin < proposal.currentMin).toBe(true);
		const ids = proposal?.moves.map((move) => move.appointmentId) ?? [];
		expect(ids.length).toBeGreaterThan(0);
		expect(ids).not.toContain(first);
		expect(ids).not.toContain(last);

		const move = (moves: { appointmentId: string; startsAt: Date; revision: number }[]) =>
			staff().homeRounds.move({ organizationId, calendarId, moves });
		const swap = [
			{ appointmentId: near, startsAt: clock("15:00"), revision: 1 },
			{ appointmentId: far, startsAt: clock("12:00"), revision: 1 },
		];
		// Not marked, seen too long ago, or on another visit: nothing moves.
		expect(
			await messageOf(move([{ appointmentId: last, startsAt: clock("17:00"), revision: 1 }])),
		).toBe("TRANSITION_REFUSED");
		expect(await messageOf(move(swap.map((item) => ({ ...item, revision: 2 }))))).toBe(
			"TRANSITION_REFUSED",
		);
		expect(await move([{ appointmentId: near, startsAt: clock("15:00"), revision: 1 }])).toEqual({
			status: "slot_taken",
		});

		await db
			.update(appointments)
			.set({ emailVerifiedAt: new Date(now) })
			.where(eq(appointments.id, near));
		expect(await move(swap)).toEqual({ status: "moved", toCall: [far] });
		await settle();
		const rows = await db
			.select()
			.from(appointments)
			.where(inArray(appointments.id, [near, far]));
		const moved = new Map(rows.map((row) => [row.id, row]));
		expect(moved.get(near)?.startsAt).toEqual(clock("15:00"));
		expect(moved.get(near)?.occupiedUntil).toEqual(clock("15:30"));
		expect(moved.get(far)?.startsAt).toEqual(clock("12:00"));
		expect(moved.get(far)?.revision).toBe(2);
		// The patient is told by the message of a moved appointment, only where it may be sent.
		const told = await db
			.select({ id: outbox.appointmentId })
			.from(outbox)
			.where(eq(outbox.kind, "booking_rescheduled"));
		expect(told).toEqual([{ id: near }]);
		// A time once given is fixed again.
		expect((await round()).stops.some((stop) => stop.movable)).toBe(false);
	});

	it("holds a locum's access to its practitioner and dates", async () => {
		const early = await visitId("09:00", NEAR, "Matin");
		const late = await visitId("15:00", NEAR, "Soir");
		const rt = bookingRuntime(contextOf(stranger));
		const scope = { practitionerId, from: clock("12:00"), until: clock("18:00") };
		const locum = { organizationId, userId: stranger, scope };
		const day = { calendarId, date };
		const seen = await readRound(rt, locum, day);
		expect(seen.stops.map(({ id }) => id)).toEqual([late]);
		expect(await messageOf(setMovable(rt, locum, { appointmentId: early, movable: true }))).toBe(
			"NOT_FOUND",
		);
		await setMovable(rt, locum, { appointmentId: late, movable: true });
		const move = (appointmentId: string, time: string) =>
			moveVisits(rt, locum, {
				calendarId,
				moves: [{ appointmentId, startsAt: clock(time), revision: 1 }],
			});
		expect(await messageOf(move(late, "10:00"))).toBe("OUTSIDE_ACCESS");
		expect(await messageOf(move(early, "16:00"))).toBe("NOT_FOUND");
		const elsewhere = { ...locum, scope: { ...scope, practitionerId: practitionerId + 1 } };
		expect(await messageOf(readRound(rt, elsewhere, day))).toBe("NOT_FOUND");
		expect(await move(late, "16:00")).toEqual({ status: "moved", toCall: [late] });
	});

	it("uses the routing server's answers, asked with commune centres, and forgets them without it", async () => {
		await count("distance");
		await visitId("10:00", NEAR);
		process.env.ROUTING_URL = "http://routing.test";
		const asked: unknown[] = [];
		const provider = {
			durations: async (from: readonly object[], to: readonly object[]) => {
				asked.push([from, to]);
				// Ten minutes everywhere.
				return from.map(() => to.map(() => 600));
			},
		};
		const options = { nowMs: now, untilMs: Date.now() + 10_000, provider };
		expect(await refreshTravelTimes(db, options)).toEqual({ asked: 1, failed: false });
		// Known answers are not asked for again.
		expect(await refreshTravelTimes(db, options)).toEqual({ asked: 0, failed: false });
		expect(JSON.stringify(asked)).not.toContain("rue");
		expect(await starts(visitType)).toContain("10:30");
		delete process.env.ROUTING_URL;
		expect(await starts(visitType)).not.toContain("10:30");
	});

	it("leaves the straight line when the routing server is down", async () => {
		await count("distance");
		process.env.ROUTING_URL = "http://routing.test";
		const provider = { durations: async () => Promise.reject(new Error("down")) };
		expect(
			await refreshTravelTimes(db, { nowMs: now, untilMs: Date.now() + 10_000, provider }),
		).toEqual({ asked: 0, failed: true });
		await visitId("10:00", NEAR);
		expect(await starts(visitType)).not.toContain("10:30");
	});

	it("erases what a round kept with the patient's details", async () => {
		const id = await visitId("10:00", NEAR);
		expect(await db.select().from(homeVisits)).toHaveLength(1);
		await db
			.update(appointments)
			.set({ purgeAfter: new Date(now) })
			.where(eq(appointments.id, id));
		await purge(db, now + 1);
		expect(await db.select().from(homeVisits)).toEqual([]);
	});
});
