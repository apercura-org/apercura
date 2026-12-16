/**
 * Consultations by video against a real, migrated database (DATABASE_URL_TEST), with the media
 * server's HTTP interface mocked: who may open a call, when, what each side is given, what is kept
 * and what is erased. In a database of its own (it runs the job). Skipped when the variable is
 * unset.
 */
import { randomBytes, randomUUID } from "node:crypto";
import { createDb, type Database } from "@apercura/db";
import {
	appointments,
	appointmentTypes,
	auditEvents,
	calendars,
	member,
	organization,
	places,
	practitioners,
	session,
	sites,
	user,
	videoConsultations,
} from "@apercura/db/schema";
import { and, eq } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { purge } from "~/server/booking/jobs";
import { composeMail } from "~/server/booking/mail-content";
import { configureMailTransport } from "~/server/booking/outbox-worker";
import { hashOpaqueToken } from "~/server/phi";
import { isolatedDatabase } from "~/test/isolated-database";
import { createCallerFactory, createTRPCRouter, type SessionContext } from "~/trpc/init";
import { agendaRouter } from "~/trpc/routers/agenda";
import { bookingRouter } from "~/trpc/routers/booking";
import { teleconsultationRouter } from "~/trpc/routers/teleconsultation";
import { closeLapsedCalls } from "./job";
import { bookByVideo, videoAppointmentIds } from "./types";

const url = process.env.DATABASE_URL_TEST;

process.env.FEATURE_BOOKING = "true";
process.env.FEATURE_TELECONSULTATION = "true";
process.env.LIVEKIT_URL = "wss://media.example.org";
process.env.LIVEKIT_API_KEY = "synthetic-key";
process.env.LIVEKIT_API_SECRET = randomBytes(32).toString("hex");
process.env.ENCRYPTION_KEYS = `1:${randomBytes(32).toString("base64")}`;
process.env.ENCRYPTION_ACTIVE_KEY = "1";
process.env.BLIND_INDEX_KEY = randomBytes(32).toString("base64");
process.env.APP_URL = "https://apercura.example";
process.env.MAIL_FROM = "Apercura <no-reply@apercura.example>";

const MINUTE = 60_000;
const createCaller = createCallerFactory(
	createTRPCRouter({
		agenda: agendaRouter,
		booking: bookingRouter,
		teleconsultation: teleconsultationRouter,
	}),
);

describe.skipIf(!url)("consultations by video (database)", { timeout: 30_000 }, () => {
	const isolated = isolatedDatabase("teleconsultation");
	const run = randomUUID().slice(0, 8);
	const id = (name: string) => `${name}-${run}`;
	const users = { owner: id("owner"), assistant: id("assistant"), other: id("other") };
	const org = id("org-a");
	const otherOrg = id("org-b");
	const startsAt = new Date("2027-01-11T09:00:00Z");
	const endsAt = new Date("2027-01-11T09:20:00Z");
	const clock = { now: 0 };
	/** The media server: what it was asked, and what it answers. */
	const media = {
		requests: [] as { method: string; body: Record<string, unknown> }[],
		status: 200,
	};
	const logged: string[] = [];
	const deferred: Promise<unknown>[] = [];
	let db: Database;
	let practitionerId = 0;
	let calendarId = "";
	let typeId = "";
	let appointmentId = "";
	let token = "";

	const routers = (userId?: string) => {
		const current: SessionContext | null = userId
			? {
					session: {
						id: id(`session-${userId}`),
						userId,
						expiresAt: new Date(Date.now() + 3_600_000),
						mfaVerifiedAt: new Date(),
					},
					user: { id: userId, email: `${userId}@example.test`, name: userId, emailVerified: true },
				}
			: null;
		return createCaller({
			headers: new Headers(),
			db: () => db,
			getSession: async () => current,
			rateLimit: async () => true,
			resHeaders: new Headers(),
			defer: (task) => {
				deferred.push(task());
			},
			now: () => clock.now,
		});
	};
	const caller = (userId?: string) => routers(userId).teleconsultation;
	const target = () => ({ organizationId: org, appointmentId });
	const messageOf = (promise: Promise<unknown>) =>
		promise.then(
			() => "OK",
			(error: Error) => error.message,
		);
	const row = async () => {
		const [found] = await db
			.select()
			.from(videoConsultations)
			.where(eq(videoConsultations.appointmentId, appointmentId));
		return found;
	};
	const claimsOf = (jwt: string) =>
		JSON.parse(Buffer.from(jwt.split(".")[1] ?? "", "base64url").toString()) as {
			sub: string;
			video: { room: string };
		};

	beforeAll(async () => {
		db = createDb({ url: await isolated.create(), max: 10 });
		configureMailTransport(async () => {});
		await db.insert(user).values(
			Object.values(users).map((userId) => ({
				id: userId,
				name: userId,
				email: `${userId}@example.test`,
				emailVerified: true,
			})),
		);
		await db.insert(organization).values([
			{ id: org, name: "Cabinet Exemple A", slug: org },
			{ id: otherOrg, name: "Cabinet Exemple B", slug: otherOrg },
		]);
		await db.insert(member).values([
			{ id: id("m1"), organizationId: org, userId: users.owner, role: "owner" },
			{ id: id("m2"), organizationId: org, userId: users.assistant, role: "assistant" },
			{ id: id("m3"), organizationId: otherOrg, userId: users.other, role: "owner" },
		]);
		await db.insert(session).values(
			Object.values(users).map((userId) => ({
				id: id(`session-${userId}`),
				token: id(`token-${userId}`),
				userId,
				expiresAt: new Date(Date.now() + 3_600_000),
				mfaVerifiedAt: new Date(),
			})),
		);
		const [place] = await db
			.insert(places)
			.values({
				kind: "commune",
				code: id("T75"),
				name: "Ville Exemple",
				slug: id("ville"),
				departmentCode: "75",
			})
			.returning({ id: places.id });
		const [site] = await db
			.insert(sites)
			.values({
				source: "owner",
				sourceKey: id("site"),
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
				nationalId: id("TEST"),
				titleCode: "DR",
				firstName: "Camille",
				lastName: "Exemple",
				firstNameSource: "CAMILLE",
				lastNameSource: "EXEMPLE",
				professionCode: "10",
				listingSlug: "medecin-generaliste",
				slug: id("camille-exemple"),
				claimStatus: "claimed",
				ownerOrgId: org,
			})
			.returning({ id: practitioners.id });
		practitionerId = practitioner?.id ?? 0;
		const [calendar] = await db
			.insert(calendars)
			.values({
				organizationId: org,
				practitionerId,
				siteId: site?.id ?? 0,
				timeZone: "Europe/Paris",
				status: "open",
			})
			.returning({ id: calendars.id });
		calendarId = calendar?.id ?? "";
		const [type] = await db
			.insert(appointmentTypes)
			.values({ organizationId: org, calendarId, name: "Suivi", durationMin: 20 })
			.returning({ id: appointmentTypes.id });
		typeId = type?.id ?? "";
	});

	beforeEach(async () => {
		clock.now = startsAt.getTime();
		media.requests.length = 0;
		media.status = 200;
		logged.length = 0;
		vi.stubGlobal("fetch", async (address: string, init: RequestInit) => {
			media.requests.push({
				method: address.split("/").at(-1) ?? "",
				body: JSON.parse(String(init.body)) as Record<string, unknown>,
			});
			return new Response("{}", { status: media.status });
		});
		for (const method of ["log", "info", "warn", "error"] as const) {
			vi.spyOn(console, method).mockImplementation((...values: unknown[]) => {
				for (const value of values) {
					logged.push(value instanceof Error ? `${value.stack} ${value.cause}` : String(value));
				}
			});
		}
		await db.delete(appointments).where(eq(appointments.organizationId, org));
		await caller(users.owner).setType({ organizationId: org, typeId, video: true });
		appointmentId = randomUUID();
		token = randomBytes(32).toString("base64url");
		await db.insert(appointments).values({
			id: appointmentId,
			organizationId: org,
			calendarId,
			practitionerId,
			appointmentTypeId: typeId,
			typeName: "Suivi",
			startsAt,
			endsAt,
			occupiedFrom: startsAt,
			occupiedUntil: endsAt,
			status: "confirmed",
			source: "online",
			bookedAt: new Date(startsAt.getTime() - 86_400_000),
			manageTokenHash: hashOpaqueToken(token),
		});
		await bookByVideo(db, { id: appointmentId, organizationId: org, typeId });
	});

	afterEach(async () => {
		await Promise.allSettled(deferred.splice(0));
		vi.unstubAllGlobals();
		vi.restoreAllMocks();
	});
	afterAll(() => {
		configureMailTransport(undefined);
		return isolated.drop();
	});

	it("marks a type for the appointments booked from then on", async () => {
		const owner = caller(users.owner);
		expect(await owner.types({ organizationId: org, calendarId })).toEqual([typeId]);
		await owner.setType({ organizationId: org, typeId, video: false });
		expect(await owner.types({ organizationId: org, calendarId })).toEqual([]);
		// The one already booked stays by video.
		expect(await videoAppointmentIds(db, [appointmentId])).toEqual(new Set([appointmentId]));
		expect((await owner.state(target())).state).toBe("open");
	});

	it("tells the agenda which types need an email address for their link", async () => {
		const videoOf = async () => {
			const [calendar] = await routers(users.owner).agenda.calendars({ organizationId: org });
			return calendar?.types.find((type) => type.id === typeId)?.video;
		};
		expect(await videoOf()).toBe(true);
		await caller(users.owner).setType({ organizationId: org, typeId, video: false });
		expect(await videoOf()).toBe(false);
	});

	it("never holds a home visit by video", async () => {
		const [home] = await db
			.insert(appointmentTypes)
			.values({
				organizationId: org,
				calendarId,
				name: "Domicile",
				durationMin: 20,
				location: "home",
				serviceAreaCodes: ["99001"],
			})
			.returning({ id: appointmentTypes.id });
		expect(
			await messageOf(
				caller(users.owner).setType({ organizationId: org, typeId: home?.id ?? "", video: true }),
			),
		).toBe("INVALID_INPUT");
	});

	it("runs from the waiting room to the end", async () => {
		const owner = caller(users.owner);
		const patient = caller().patient;
		expect((await patient.status({ token, waiting: false })).phase).toBe("open");
		expect((await owner.state(target())).patientWaiting).toBe(false);
		await patient.status({ token, waiting: true });
		expect((await owner.state(target())).patientWaiting).toBe(true);

		// Nobody enters before the practitioner opens the room and lets them in.
		expect(await messageOf(patient.join({ token }))).toBe("TRANSITION_REFUSED");
		expect(await messageOf(owner.admit(target()))).toBe("TRANSITION_REFUSED");
		expect(media.requests).toEqual([]);

		const opened = claimsOf((await owner.open(target())).token);
		expect(opened.sub).toBe("practitioner");
		expect(media.requests).toEqual([
			{
				method: "CreateRoom",
				body: expect.objectContaining({ name: opened.video.room, max_participants: 2 }),
			},
		]);
		expect(await messageOf(patient.join({ token }))).toBe("TRANSITION_REFUSED");
		await owner.admit(target());
		expect((await patient.status({ token, waiting: true })).phase).toBe("admitted");
		const joined = claimsOf((await patient.join({ token })).token);
		expect(joined).toMatchObject({ sub: "patient", video: { room: opened.video.room } });

		clock.now += 10 * MINUTE;
		await owner.end(target());
		expect(media.requests.at(-1)).toEqual({
			method: "DeleteRoom",
			body: { room: opened.video.room },
		});
		expect((await patient.status({ token, waiting: true })).phase).toBe("ended");
		expect(await messageOf(patient.join({ token }))).toBe("TRANSITION_REFUSED");

		// Start, end and who came are all that is left.
		expect(await row()).toMatchObject({
			roomName: null,
			patientWaitingAt: null,
			admittedAt: null,
			startedAt: startsAt,
			endedAt: new Date(startsAt.getTime() + 10 * MINUTE),
			practitionerPresent: true,
			patientPresent: true,
		});
		const audit = await db
			.select({ action: auditEvents.action, actor: auditEvents.actor })
			.from(auditEvents)
			.where(and(eq(auditEvents.organizationId, org), eq(auditEvents.purpose, "video_call")));
		expect(audit).toEqual(
			expect.arrayContaining([
				{ action: "join_call", actor: `user:${users.owner}` },
				{ action: "admit_call", actor: `user:${users.owner}` },
				{ action: "join_call", actor: "patient" },
				{ action: "end_call", actor: `user:${users.owner}` },
			]),
		);
		expect(logged.join("\n")).not.toContain(opened.video.room);
	});

	it("opens again in a new room, where the patient waits once more", async () => {
		const owner = caller(users.owner);
		const first = claimsOf((await owner.open(target())).token);
		await owner.admit(target());
		await owner.end(target());
		const second = claimsOf((await owner.open(target())).token);
		expect(second.video.room).not.toBe(first.video.room);
		expect((await caller().patient.status({ token, waiting: true })).phase).toBe("open");
	});

	it("gives nobody a token outside the link's hours", async () => {
		const owner = caller(users.owner);
		for (const [now, state] of [
			[startsAt.getTime() - 10 * MINUTE - 1, "early"],
			[endsAt.getTime() + 30 * MINUTE, "closed"],
		] as const) {
			clock.now = now;
			expect((await owner.state(target())).state).toBe(state);
			expect((await caller().patient.status({ token, waiting: true })).phase).toBe(state);
			expect(await messageOf(owner.open(target()))).toBe("TRANSITION_REFUSED");
			expect(await messageOf(caller().patient.join({ token }))).toBe("TRANSITION_REFUSED");
		}
		// A page opened too early is not in the waiting room.
		expect((await row())?.patientWaitingAt).toBeNull();
		clock.now = startsAt.getTime() - 10 * MINUTE;
		expect(await messageOf(owner.open(target()))).toBe("OK");
	});

	it("lets both sides back into a call under way after the link closed, up to a hard limit", async () => {
		const owner = caller(users.owner);
		const patient = caller().patient;
		const { room } = claimsOf((await owner.open(target())).token).video;
		await owner.admit(target());
		clock.now = endsAt.getTime() + 45 * MINUTE;
		expect((await owner.state(target())).state).toBe("open");
		expect((await patient.status({ token, waiting: false })).phase).toBe("admitted");
		expect(claimsOf((await patient.join({ token })).token).video.room).toBe(room);
		expect(claimsOf((await owner.open(target())).token).video.room).toBe(room);

		clock.now = endsAt.getTime() + 120 * MINUTE;
		expect((await patient.status({ token, waiting: false })).phase).toBe("closed");
		expect(await messageOf(patient.join({ token }))).toBe("TRANSITION_REFUSED");
		expect(await messageOf(owner.open(target()))).toBe("TRANSITION_REFUSED");

		// Once ended, the link's hours decide again: nobody opens it anew.
		clock.now = endsAt.getTime() + 60 * MINUTE;
		await owner.end(target());
		expect((await patient.status({ token, waiting: true })).phase).toBe("ended");
		expect(await messageOf(owner.open(target()))).toBe("TRANSITION_REFUSED");
	});

	it("is closed once the appointment is cancelled", async () => {
		await db
			.update(appointments)
			.set({ status: "cancelled_by_patient" })
			.where(eq(appointments.id, appointmentId));
		expect((await caller().patient.status({ token, waiting: true })).phase).toBe("closed");
		expect(await messageOf(caller(users.owner).open(target()))).toBe("TRANSITION_REFUSED");
	});

	it("stays inside the practice, and consultations between practitioner and patient", async () => {
		const other = caller(users.other);
		for (const organizationId of [org, otherOrg]) {
			for (const action of ["state", "open", "admit", "end"] as const) {
				const call = other[action] as (input: {
					organizationId: string;
					appointmentId: string;
				}) => Promise<unknown>;
				expect(await messageOf(call({ organizationId, appointmentId })), action).not.toBe("OK");
			}
		}
		expect(await messageOf(other.setType({ organizationId: otherOrg, typeId, video: false }))).toBe(
			"NOT_FOUND",
		);

		const assistant = caller(users.assistant);
		expect(await assistant.state(target())).toMatchObject({ state: "open", mayJoin: false });
		for (const action of ["open", "admit", "end"] as const) {
			expect(await messageOf(assistant[action](target())), action).toBe("OUTSIDE_ACCESS");
		}
		expect(
			await messageOf(
				caller().patient.status({ token: randomBytes(32).toString("base64url"), waiting: true }),
			),
		).toBe("NOT_FOUND");
		expect(media.requests).toEqual([]);
	});

	it("ends even if the media server does not answer, and the job closes the room", async () => {
		const owner = caller(users.owner);
		const { room } = claimsOf((await owner.open(target())).token).video;
		await owner.admit(target());
		media.status = 503;
		await owner.end(target());
		expect((await caller().patient.status({ token, waiting: true })).phase).toBe("ended");
		expect((await row())?.roomName).toBe(room);
		expect(await closeLapsedCalls(db, clock.now)).toEqual({ closed: 0, left: 1 });
		media.status = 200;
		expect(await closeLapsedCalls(db, clock.now)).toEqual({ closed: 1, left: 0 });
		expect((await row())?.roomName).toBeNull();
		expect(logged.join("\n")).toContain("Media server: DeleteRoom failed");
		expect(logged.join("\n")).not.toContain(room);
	});

	it("closes a call nobody ended, two hours after its planned end", async () => {
		const owner = caller(users.owner);
		await owner.open(target());
		await owner.admit(target());
		const due = endsAt.getTime() + 120 * MINUTE;
		expect(await closeLapsedCalls(db, due - 1)).toEqual({ closed: 0, left: 0 });
		expect(await closeLapsedCalls(db, due)).toEqual({ closed: 1, left: 0 });
		expect(await row()).toMatchObject({ roomName: null, endedAt: new Date(due) });
	});

	it("tells the patient where and when, in the email and on their page", async () => {
		const owner = routers(users.owner);
		const created = await owner.agenda.create({
			organizationId: org,
			calendarId,
			typeId,
			startsAt: new Date(startsAt.getTime() + 120 * MINUTE),
			patient: {
				firstName: "Alexis",
				lastName: "Synthetique",
				email: `patient-${run}@example.test`,
			},
			locale: "fr",
		});
		if (created.status !== "created") throw new Error("Not created");
		const [appointment] = await db
			.select()
			.from(appointments)
			.where(eq(appointments.id, created.appointmentId));
		if (!appointment) throw new Error("Not stored");
		const compose = async (kind: string) => {
			const [mail] = await composeMail(
				db,
				{
					id: randomUUID(),
					organizationId: org,
					kind,
					recipient: "patient",
					otpChallengeId: null,
				} as Parameters<typeof composeMail>[1],
				appointment,
				clock.now,
			);
			return mail?.html ?? "";
		};
		const html = await compose("booking_confirmed");
		const link = html.match(
			/https:\/\/apercura\.example\/fr\/rdv\/teleconsultation#t=([\w-]{43})/,
		)?.[1];
		expect(link).toBeDefined();
		expect(html).toContain("En vidéo");
		expect(html).not.toContain("1 rue de l’Exemple");
		// Once cancelled, there is nothing to open.
		expect(await compose("booking_cancelled_by_practice")).not.toContain("/rdv/teleconsultation");

		const managed = await routers().booking.manage.get({ token: link ?? "" });
		expect(managed.video).toEqual({
			opensAt: new Date(startsAt.getTime() + 110 * MINUTE),
			closesAt: new Date(startsAt.getTime() + 170 * MINUTE),
		});
		const entries = await owner.agenda.list({
			organizationId: org,
			calendarId,
			from: new Date(startsAt.getTime() - MINUTE),
			to: new Date(startsAt.getTime() + 1_440 * MINUTE),
		});
		expect(entries.map((entry) => entry.video)).toEqual([true, true]);
	});

	it("is forgotten with the patient's details", async () => {
		const owner = caller(users.owner);
		await owner.open(target());
		await owner.admit(target());
		await owner.end(target());
		await db
			.update(appointments)
			.set({ purgeAfter: new Date(clock.now) })
			.where(eq(appointments.id, appointmentId));
		await purge(db, clock.now);
		expect(await row()).toBeUndefined();
	});

	it("answers nothing with the feature off", async () => {
		vi.stubEnv("FEATURE_TELECONSULTATION", "false");
		try {
			const owner = caller(users.owner);
			expect(await messageOf(owner.state(target()))).toBe("NOT_FOUND");
			expect(await messageOf(owner.types({ organizationId: org, calendarId }))).toBe("NOT_FOUND");
			expect(await messageOf(caller().patient.status({ token, waiting: true }))).toBe("NOT_FOUND");
			expect(await videoAppointmentIds(db, [appointmentId])).toEqual(new Set());
		} finally {
			vi.unstubAllEnvs();
		}
	});
});
