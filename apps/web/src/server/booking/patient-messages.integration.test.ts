/**
 * Messages between a practice and the patient of an appointment, against a real, migrated database
 * (DATABASE_URL_TEST): who may read and write, until when, what is stored, who is told, and what is
 * left after an erasure. Synthetic data only. Skipped when the variable is unset; CI runs it in the
 * `migrations` job.
 */
import { randomBytes, randomUUID } from "node:crypto";
import { PATIENT_MESSAGE_MAX_LENGTH, PATIENT_MESSAGES_WINDOW_MS } from "@apercura/core/booking";
import { createDb, type Database } from "@apercura/db";
import {
	activities,
	appointmentMessages,
	appointments,
	appointmentTypes,
	auditEvents,
	calendars,
	member,
	messageThreads,
	notificationDeliveries,
	notifications,
	organization,
	outbox,
	places,
	practitioners,
	session,
	sites,
	user,
} from "@apercura/db/schema";
import { and, asc, eq, sql } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { exportAccount } from "~/server/account/service";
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
import { calendarRouter } from "~/trpc/routers/calendar";
import { closeOrganization, finalizeClosures } from "./closure";
import { BOOKING_LIMITS } from "./config";
import { purge } from "./jobs";
import type { RenderedMail } from "./mail-content";
import { configureMailTransport } from "./outbox-worker";
import { listThreads, practiceThread } from "./patient-messages";

const url = process.env.DATABASE_URL_TEST;

process.env.FEATURE_BOOKING = "true";
process.env.FEATURE_NOTIFICATIONS = "true";
process.env.ENCRYPTION_KEYS = `1:${randomBytes(32).toString("base64")}`;
process.env.ENCRYPTION_ACTIVE_KEY = "1";
process.env.BLIND_INDEX_KEY = randomBytes(32).toString("base64");
process.env.APP_URL = "https://apercura.example";
process.env.MAIL_FROM = "Apercura <no-reply@apercura.example>";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const QUESTION = "Dois-je apporter mes radios synthétiques ?";
const ANSWER = "Oui, et votre ordonnance synthétique.";

const router = createTRPCRouter({
	booking: bookingRouter,
	agenda: agendaRouter,
	calendar: calendarRouter,
});
const createCaller = createCallerFactory(router);

interface Practice {
	org: string;
	owner: string;
	assistant: string;
	calendarId: string;
	typeId: string;
	practitionerId: number;
}

describe.skipIf(!url)("messages with patients (database)", { timeout: 30_000 }, () => {
	let db: Database;
	const isolated = isolatedDatabase("patient_messages");
	const mails: RenderedMail[] = [];
	const deferred: Promise<unknown>[] = [];
	const clock = { now: 0 };
	const hits = new Map<string, number>();
	let base = 0;
	let counter = 0;
	let ours: Practice;
	let theirs: Practice;

	async function settle() {
		while (deferred.length > 0) await Promise.allSettled(deferred.splice(0));
	}

	function ctxFor(userId?: string): Context {
		const current: SessionContext | null = userId
			? {
					session: {
						id: `session-${userId}`,
						userId,
						expiresAt: new Date(Date.now() + HOUR),
						mfaVerifiedAt: new Date(),
					},
					user: { id: userId, email: `${userId}@example.test`, name: userId, emailVerified: true },
				}
			: null;
		return {
			headers: new Headers(),
			db: () => db,
			getSession: async () => current,
			// Counts the patients' messages only: the other limits are not what these tests are about.
			rateLimit: async (key, rule) => {
				if (!key.startsWith("patient-message:")) return true;
				const count = (hits.get(key) ?? 0) + 1;
				hits.set(key, count);
				return count <= rule.max;
			},
			resHeaders: new Headers(),
			defer: (task) => {
				deferred.push(task());
			},
			now: () => clock.now,
		};
	}

	const patient = () => createCaller(ctxFor()).booking.manage;
	const staff = (userId: string) => createCaller(ctxFor(userId)).agenda;

	async function practice(label: string): Promise<Practice> {
		const org = `messages-${label}`;
		const owner = `${org}-owner`;
		const assistant = `${org}-assistant`;
		for (const userId of [owner, assistant]) {
			await db.insert(user).values({
				id: userId,
				name: `Nom ${userId}`,
				email: `${userId}@example.test`,
				emailVerified: true,
			});
			await db.insert(session).values({
				id: `session-${userId}`,
				token: randomUUID(),
				userId,
				expiresAt: new Date(Date.now() + HOUR),
				mfaVerifiedAt: new Date(),
			});
		}
		await db.insert(organization).values({ id: org, name: "Cabinet Exemple", slug: org });
		await db.insert(member).values([
			{ id: `${org}-1`, organizationId: org, userId: owner, role: "owner" },
			{ id: `${org}-2`, organizationId: org, userId: assistant, role: "assistant" },
		]);
		const [place] = await db
			.insert(places)
			.values({
				kind: "commune",
				code: org,
				name: "Ville Exemple",
				slug: org,
				departmentCode: "75",
			})
			.returning({ id: places.id });
		const [site] = await db
			.insert(sites)
			.values({
				source: "owner",
				sourceKey: org,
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
				nationalId: org,
				titleCode: "DR",
				firstName: "Camille",
				lastName: "Exemple",
				firstNameSource: "CAMILLE",
				lastNameSource: "EXEMPLE",
				professionCode: "10",
				listingSlug: "medecin-generaliste",
				slug: `camille-exemple-${org}`,
				claimStatus: "claimed",
				ownerOrgId: org,
			})
			.returning({ id: practitioners.id });
		if (!site || !practitioner) throw new Error("Fixture insert failed");
		await db.insert(activities).values({
			practitionerId: practitioner.id,
			siteId: site.id,
			source: "owner",
			sourceKey: org,
			practiceKind: "office",
		});
		const [calendar] = await db
			.insert(calendars)
			.values({
				organizationId: org,
				practitionerId: practitioner.id,
				siteId: site.id,
				timeZone: "Europe/Paris",
				status: "open",
				patientMessagesEnabled: true,
			})
			.returning({ id: calendars.id });
		if (!calendar) throw new Error("Fixture insert failed");
		const [type] = await db
			.insert(appointmentTypes)
			.values({
				organizationId: org,
				calendarId: calendar.id,
				name: "Suivi synthétique",
				durationMin: 30,
			})
			.returning({ id: appointmentTypes.id });
		return {
			org,
			owner,
			assistant,
			calendarId: calendar.id,
			typeId: type?.id ?? "",
			practitionerId: practitioner.id,
		};
	}

	/** An appointment taken by phone, half an hour after the previous one, and its patient's link. */
	async function booked(of: Practice, { confirmed = true, email: given = "" } = {}) {
		counter += 1;
		const email = given || `patient-${counter}@example.test`;
		const created = await staff(of.owner).create({
			organizationId: of.org,
			calendarId: of.calendarId,
			typeId: of.typeId,
			startsAt: new Date(base + counter * 30 * MINUTE),
			patient: { firstName: "Alexis", lastName: "Synthetique", email },
			locale: "fr",
		});
		if (created.status !== "created") throw new Error(`Not booked: ${created.status}`);
		await settle();
		const token = mails
			.findLast((mail) => mail.to.includes(email))
			?.text.match(/rdv#t=([A-Za-z0-9_-]{43})/)?.[1];
		if (!token) throw new Error("No manage link in the email");
		if (confirmed) await patient().confirm({ token });
		mails.length = 0;
		return { id: created.appointmentId, token, email };
	}

	const threadOf = async (appointmentId: string) =>
		(
			await db.select().from(messageThreads).where(eq(messageThreads.appointmentId, appointmentId))
		)[0];
	const stored = (appointmentId: string) =>
		db
			.select()
			.from(appointmentMessages)
			.where(eq(appointmentMessages.appointmentId, appointmentId))
			.orderBy(asc(appointmentMessages.number));

	async function codeOf(promise: Promise<unknown>) {
		try {
			await promise;
			return null;
		} catch (error) {
			return (error as { message?: string }).message;
		}
	}

	beforeAll(async () => {
		db = createDb({ url: await isolated.create(), max: 5 });
		configureMailTransport(async (mail) => {
			mails.push(mail);
		});
		base = Math.ceil(Date.now() / HOUR) * HOUR + 3 * DAY;
		ours = await practice("ours");
		theirs = await practice("theirs");
	});

	beforeEach(() => {
		vi.stubEnv("FEATURE_PATIENT_MESSAGES", "true");
		clock.now = base;
		mails.length = 0;
		hits.clear();
	});

	afterEach(async () => {
		await settle();
		vi.unstubAllEnvs();
	});

	afterAll(async () => {
		configureMailTransport(undefined);
		await db?.close();
		await isolated.drop();
	});

	it("carries a message each way, with the emergency numbers on the patient's side", async () => {
		const appointment = await booked(ours);
		const target = { organizationId: ours.org, appointmentId: appointment.id };
		expect((await patient().get({ token: appointment.token })).messages).toEqual({
			state: "open",
			emergencyNumbers: ["15", "112"],
			messages: [],
		});
		const after = await patient().sendMessage({
			token: appointment.token,
			text: `  ${QUESTION}\r\n`,
		});
		expect(after?.messages).toMatchObject([{ number: 1, side: "patient", text: QUESTION }]);

		await staff(ours.assistant).messages.send({ ...target, text: ANSWER });
		expect(await staff(ours.owner).messages.get(target)).toMatchObject({
			state: "open",
			patient: { firstName: "Alexis", lastName: "Synthetique" },
			messages: [
				{ number: 1, side: "patient", author: null, text: QUESTION },
				{ number: 2, side: "practice", author: `Nom ${ours.assistant}`, text: ANSWER },
			],
		});
		// The patient is told that the practice wrote, not which of its members.
		const seen = await patient().get({ token: appointment.token });
		expect(seen.messages?.messages[1]).toEqual({
			number: 2,
			side: "practice",
			text: ANSWER,
			at: new Date(clock.now),
		});
		expect(JSON.stringify(seen)).not.toContain(ours.assistant);
	});

	it("stores no text in clear, each one bound to its own row", async () => {
		const appointment = await booked(ours);
		await patient().sendMessage({ token: appointment.token, text: QUESTION });
		await patient().sendMessage({ token: appointment.token, text: "Une autre, synthétique" });
		const rows = await stored(appointment.id);
		expect(rows).toHaveLength(2);
		for (const row of rows) {
			expect(row.textEnc).not.toContain("synthétique");
			expect(Buffer.from(row.textEnc, "base64").toString("utf8")).not.toContain("synthétique");
			expect(row.authorUserId).toBeNull();
		}
		// A text moved to another message no longer opens.
		await db
			.update(appointmentMessages)
			.set({ textEnc: rows[1]?.textEnc ?? "" })
			.where(eq(appointmentMessages.id, rows[0]?.id ?? ""));
		expect(
			await codeOf(
				staff(ours.owner).messages.get({ organizationId: ours.org, appointmentId: appointment.id }),
			),
		).not.toBeNull();
	});

	it("logs each reading under the appointment, before its text is returned", async () => {
		const appointment = await booked(ours);
		const target = { organizationId: ours.org, appointmentId: appointment.id };
		await patient().sendMessage({ token: appointment.token, text: QUESTION });
		await staff(ours.assistant).messages.get(target);
		const events = await db
			.select()
			.from(auditEvents)
			.where(
				and(
					eq(auditEvents.organizationId, ours.org),
					sql`${appointment.id} = any(${auditEvents.subjectIds})`,
					sql`'appointment_messages.text_enc' = any(${auditEvents.fields})`,
				),
			)
			.orderBy(asc(auditEvents.createdAt));
		expect(
			events.map(({ actor, purpose, subjectTable }) => [actor, purpose, subjectTable]),
		).toEqual([
			["patient", "manage", "appointments"],
			[`user:${ours.assistant}`, "messages", "appointments"],
		]);
	});

	it("is closed to another practice, and to a locum beyond their access", async () => {
		const appointment = await booked(ours);
		await patient().sendMessage({ token: appointment.token, text: QUESTION });
		const stranger = staff(theirs.owner).messages;
		const asTheirs = { organizationId: theirs.org, appointmentId: appointment.id };
		expect(await codeOf(stranger.get(asTheirs))).toBe("NOT_FOUND");
		expect(await codeOf(stranger.send({ ...asTheirs, text: ANSWER }))).toBe("NOT_FOUND");
		expect(await codeOf(stranger.setClosed({ ...asTheirs, closed: true }))).toBe("NOT_FOUND");
		expect(await codeOf(stranger.read({ ...asTheirs, upTo: 1 }))).toBe("NOT_FOUND");
		expect((await stranger.list({ organizationId: theirs.org })).items).toEqual([]);
		expect(await stranger.unread({ organizationId: theirs.org })).toEqual({ threads: 0 });
		// Naming the practice does not make one a member of it.
		expect(await codeOf(stranger.get({ ...asTheirs, organizationId: ours.org }))).toBe("FORBIDDEN");

		const row = (
			await db.select().from(appointments).where(eq(appointments.id, appointment.id))
		)[0];
		const startMs = row?.startsAt.getTime() ?? 0;
		const rt = bookingRuntime(ctxFor());
		const locum = (from: number, until: number, practitionerId = ours.practitionerId) => ({
			organizationId: ours.org,
			userId: theirs.owner,
			scope: { practitionerId, from: new Date(from), until: new Date(until) },
		});
		const within = locum(startMs, startMs + HOUR);
		expect((await practiceThread(rt, within, appointment.id)).messages).toHaveLength(1);
		expect((await listThreads(rt, within, null)).items.map((item) => item.appointmentId)).toContain(
			appointment.id,
		);
		for (const beyond of [
			locum(startMs - DAY, startMs),
			locum(startMs + 1, startMs + DAY),
			locum(startMs, startMs + HOUR, theirs.practitionerId),
		]) {
			expect(await codeOf(practiceThread(rt, beyond, appointment.id))).toBe("NOT_FOUND");
			expect(
				(await listThreads(rt, beyond, null)).items.map((item) => item.appointmentId),
			).not.toContain(appointment.id);
		}
	});

	it("refuses a wrong link, and an address nobody confirmed", async () => {
		const wrong = randomBytes(32).toString("base64url");
		expect(await codeOf(patient().sendMessage({ token: wrong, text: QUESTION }))).toBe("NOT_FOUND");

		const unconfirmed = await booked(ours, { confirmed: false });
		const target = { organizationId: ours.org, appointmentId: unconfirmed.id };
		expect((await patient().get({ token: unconfirmed.token })).messages).toBeNull();
		expect(await codeOf(patient().sendMessage({ token: unconfirmed.token, text: QUESTION }))).toBe(
			"MESSAGES_CLOSED",
		);
		// What the practice would write could reach a stranger.
		expect(await codeOf(staff(ours.owner).messages.send({ ...target, text: ANSWER }))).toBe(
			"NOT_FOUND",
		);
	});

	it("ends 30 days after the appointment, and with a cancelled one", async () => {
		const appointment = await booked(ours);
		const target = { organizationId: ours.org, appointmentId: appointment.id };
		await patient().sendMessage({ token: appointment.token, text: QUESTION });
		const row = (
			await db.select().from(appointments).where(eq(appointments.id, appointment.id))
		)[0];
		clock.now = (row?.endsAt.getTime() ?? 0) + PATIENT_MESSAGES_WINDOW_MS - 1;
		await patient().sendMessage({ token: appointment.token, text: "Encore à temps" });
		clock.now += 1;
		expect(
			await codeOf(patient().sendMessage({ token: appointment.token, text: "Trop tard" })),
		).toBe("MESSAGES_CLOSED");
		expect(await codeOf(staff(ours.owner).messages.send({ ...target, text: ANSWER }))).toBe(
			"MESSAGES_CLOSED",
		);
		// What was written can still be read.
		expect((await patient().get({ token: appointment.token })).messages).toMatchObject({
			state: "over",
			messages: [{ text: QUESTION }, { text: "Encore à temps" }],
		});

		clock.now = base;
		const cancelled = await booked(ours);
		await staff(ours.owner).cancel({ organizationId: ours.org, appointmentId: cancelled.id });
		expect(await codeOf(patient().sendMessage({ token: cancelled.token, text: QUESTION }))).toBe(
			"MESSAGES_CLOSED",
		);
		expect((await patient().get({ token: cancelled.token })).messages).toBeNull();
	});

	it("stops both sides while the practice keeps the conversation closed", async () => {
		const appointment = await booked(ours);
		const target = { organizationId: ours.org, appointmentId: appointment.id };
		await patient().sendMessage({ token: appointment.token, text: QUESTION });
		await staff(ours.assistant).messages.setClosed({ ...target, closed: true });
		expect(await codeOf(patient().sendMessage({ token: appointment.token, text: QUESTION }))).toBe(
			"MESSAGES_CLOSED",
		);
		expect(await codeOf(staff(ours.owner).messages.send({ ...target, text: ANSWER }))).toBe(
			"MESSAGES_CLOSED",
		);
		expect((await patient().get({ token: appointment.token })).messages).toMatchObject({
			state: "closed",
			messages: [{ text: QUESTION }],
		});
		expect(await stored(appointment.id)).toHaveLength(1);

		await staff(ours.owner).messages.setClosed({ ...target, closed: false });
		await staff(ours.owner).messages.send({ ...target, text: ANSWER });
		expect(await stored(appointment.id)).toHaveLength(2);
	});

	it("lets patients write only where the agenda says so; the practice may write first", async () => {
		const settings = (patientMessagesEnabled: boolean) =>
			createCaller(ctxFor(ours.owner)).calendar.update({
				organizationId: ours.org,
				calendarId: ours.calendarId,
				settings: { patientMessagesEnabled },
			});
		const appointment = await booked(ours);
		await settings(false);
		try {
			expect((await patient().get({ token: appointment.token })).messages).toBeNull();
			expect(
				await codeOf(patient().sendMessage({ token: appointment.token, text: QUESTION })),
			).toBe("MESSAGES_CLOSED");
			await staff(ours.owner).messages.send({
				organizationId: ours.org,
				appointmentId: appointment.id,
				text: ANSWER,
			});
			expect((await patient().get({ token: appointment.token })).messages).toMatchObject({
				state: "off",
				messages: [{ side: "practice", text: ANSWER }],
			});
			// The switch cannot be turned on where the feature is not offered.
			vi.stubEnv("FEATURE_PATIENT_MESSAGES", "");
			expect(await codeOf(settings(true))).toBe("NOT_FOUND");
			vi.stubEnv("FEATURE_PATIENT_MESSAGES", "true");
		} finally {
			await settings(true);
		}
	});

	it("takes ten messages an hour from a patient, whatever the appointment, and 1,000 characters", async () => {
		const first = await booked(ours);
		const second = await booked(ours, { email: first.email });
		const { max } = BOOKING_LIMITS.messagesPerPatient;
		for (let sent = 0; sent < max; sent += 1) {
			const { token } = sent % 2 ? second : first;
			await patient().sendMessage({ token, text: `Message synthétique ${sent}` });
		}
		expect(await codeOf(patient().sendMessage({ token: first.token, text: QUESTION }))).toBe(
			"RATE_LIMITED",
		);
		// Somebody else is not held back by them.
		const other = await booked(ours);
		await patient().sendMessage({
			token: other.token,
			text: "a".repeat(PATIENT_MESSAGE_MAX_LENGTH),
		});
		for (const text of ["a".repeat(PATIENT_MESSAGE_MAX_LENGTH + 1), " \n "]) {
			expect(await codeOf(patient().sendMessage({ token: other.token, text }))).toBe(
				"INVALID_INPUT",
			);
		}
		expect(await stored(other.id)).toHaveLength(1);
	});

	it("numbers messages sent at the same time one after the other", async () => {
		const appointment = await booked(ours);
		const target = { organizationId: ours.org, appointmentId: appointment.id };
		await Promise.all([
			patient().sendMessage({ token: appointment.token, text: QUESTION }),
			staff(ours.owner).messages.send({ ...target, text: ANSWER }),
			patient().sendMessage({ token: appointment.token, text: "Merci, synthétiquement" }),
		]);
		expect((await stored(appointment.id)).map((row) => row.number)).toEqual([1, 2, 3]);
		expect((await threadOf(appointment.id))?.lastNumber).toBe(3);
	});

	it("tells the practice once until it has read, without a name nor a word", async () => {
		const appointment = await booked(ours);
		const target = { organizationId: ours.org, appointmentId: appointment.id };
		const path = `/pro/messages-patients/${appointment.id}`;
		const alerts = () =>
			db
				.select()
				.from(notifications)
				.where(eq(notifications.path, path))
				.orderBy(asc(notifications.createdAt), asc(notifications.userId));
		await patient().sendMessage({ token: appointment.token, text: QUESTION });
		await patient().sendMessage({ token: appointment.token, text: "Et encore" });
		const told = await alerts();
		expect(told.map((alert) => alert.userId)).toEqual([ours.assistant, ours.owner]);
		for (const alert of told) {
			expect(alert).toMatchObject({
				kind: "patient_message",
				topic: "patient_messages",
				readAt: null,
			});
			expect(Object.keys(alert.params).sort()).toEqual(["startsAt", "timeZone"]);
		}

		// By e-mail too, unless a member turned it off: nothing else tells them.
		const emailed = await db
			.select({ userId: notifications.userId })
			.from(notificationDeliveries)
			.innerJoin(notifications, eq(notifications.id, notificationDeliveries.notificationId))
			.where(and(eq(notifications.path, path), eq(notificationDeliveries.channel, "email")))
			.orderBy(asc(notifications.userId));
		expect(emailed.map(({ userId }) => userId)).toEqual([ours.assistant, ours.owner]);

		const entries = () =>
			staff(ours.owner).list({
				organizationId: ours.org,
				from: new Date(base),
				to: new Date(base + 2 * DAY),
			});
		const marked = async () =>
			(await entries()).find((entry) => entry.id === appointment.id)?.messages;
		expect(await marked()).toEqual({ unread: 2 });
		const listed = await staff(ours.owner).messages.list({ organizationId: ours.org });
		expect(listed.items.find((item) => item.appointmentId === appointment.id)).toMatchObject({
			patient: { firstName: "Alexis" },
			unread: 2,
			closed: false,
		});
		expect(JSON.stringify(listed)).not.toContain("encore");
		// Latest first, and "show more" goes on right after the last one shown.
		const [latest] = listed.items;
		expect(listed.items.map((item) => item.lastAt.getTime())).toEqual(
			listed.items.map((item) => item.lastAt.getTime()).toSorted((one, other) => other - one),
		);
		const [mark] = await db
			.select({ at: sql<string>`${messageThreads.lastMessageAt}::text` })
			.from(messageThreads)
			.where(eq(messageThreads.appointmentId, latest?.appointmentId ?? ""));
		const rest = await staff(ours.owner).messages.list({
			organizationId: ours.org,
			cursor: { at: mark?.at ?? "", id: latest?.appointmentId ?? "" },
		});
		expect(rest.items.map((item) => item.appointmentId)).toEqual(
			listed.items.slice(1).map((item) => item.appointmentId),
		);

		// The assistant reads: the owner's alert is settled too.
		await staff(ours.assistant).messages.read({ ...target, upTo: 1 });
		expect(await marked()).toEqual({ unread: 1 });
		expect((await alerts()).every((alert) => alert.readAt === null)).toBe(true);
		await staff(ours.assistant).messages.read({ ...target, upTo: 50 });
		expect(await marked()).toEqual({ unread: 0 });
		expect((await alerts()).every((alert) => alert.readAt !== null)).toBe(true);
		// Reading never goes back.
		await staff(ours.assistant).messages.read({ ...target, upTo: 0 });
		expect((await threadOf(appointment.id))?.practiceReadUpTo).toBe(2);

		await patient().sendMessage({ token: appointment.token, text: "Une dernière chose" });
		expect(await alerts()).toHaveLength(4);
		// Answering settles them as reading does.
		await staff(ours.assistant).messages.send({ ...target, text: ANSWER });
		expect(await marked()).toEqual({ unread: 0 });
		expect((await alerts()).every((alert) => alert.readAt !== null)).toBe(true);
	});

	it("emails the patient once until they have read, with the link and nothing else", async () => {
		const appointment = await booked(ours);
		const target = { organizationId: ours.org, appointmentId: appointment.id };
		await staff(ours.owner).messages.send({ ...target, text: ANSWER });
		await staff(ours.owner).messages.send({ ...target, text: "Et encore" });
		await settle();
		expect(mails).toHaveLength(1);
		const [mail] = mails;
		expect(mail?.to).toEqual([appointment.email]);
		expect(mail?.subject).toBe("Le cabinet vous a écrit");
		expect(mail?.text).toContain(`/rdv#t=${appointment.token}`);
		for (const body of [mail?.subject, mail?.text, mail?.html]) {
			for (const secret of [ANSWER, "ordonnance", "Alexis", "Synthetique", "Camille", "Suivi"]) {
				expect(body).not.toContain(secret);
			}
		}

		await patient().get({ token: appointment.token });
		await staff(ours.owner).messages.send({ ...target, text: "Après lecture" });
		await settle();
		expect(mails).toHaveLength(2);
	});

	it("goes with the patient's details, the feature on or off", async () => {
		const appointment = await booked(ours);
		await patient().sendMessage({ token: appointment.token, text: QUESTION });
		const kept = await booked(ours);
		await patient().sendMessage({ token: kept.token, text: QUESTION });
		await db
			.update(appointments)
			.set({ purgeAfter: new Date(clock.now) })
			.where(eq(appointments.id, appointment.id));
		vi.stubEnv("FEATURE_PATIENT_MESSAGES", "");
		await purge(db, clock.now);
		expect(await stored(appointment.id)).toEqual([]);
		expect(await threadOf(appointment.id)).toBeUndefined();
		expect(await stored(kept.id)).toHaveLength(1);
		vi.stubEnv("FEATURE_PATIENT_MESSAGES", "true");
		expect(await codeOf(patient().sendMessage({ token: appointment.token, text: QUESTION }))).toBe(
			"NOT_FOUND",
		);
		expect(
			await codeOf(
				staff(ours.owner).messages.get({ organizationId: ours.org, appointmentId: appointment.id }),
			),
		).toBe("NOT_FOUND");
	});

	it("shows and takes nothing with the feature off", async () => {
		const appointment = await booked(ours);
		const target = { organizationId: ours.org, appointmentId: appointment.id };
		await patient().sendMessage({ token: appointment.token, text: QUESTION });
		vi.stubEnv("FEATURE_PATIENT_MESSAGES", "");
		expect((await patient().get({ token: appointment.token })).messages).toBeNull();
		expect(await codeOf(patient().sendMessage({ token: appointment.token, text: QUESTION }))).toBe(
			"NOT_FOUND",
		);
		const { messages, list } = staff(ours.owner);
		expect(await codeOf(messages.get(target))).toBe("NOT_FOUND");
		expect(await codeOf(messages.send({ ...target, text: ANSWER }))).toBe("NOT_FOUND");
		expect(await codeOf(messages.list({ organizationId: ours.org }))).toBe("NOT_FOUND");
		expect(await messages.unread({ organizationId: ours.org })).toEqual({ threads: 0 });
		const entries = await list({
			organizationId: ours.org,
			from: new Date(base),
			to: new Date(base + 2 * DAY),
		});
		expect(entries.every((entry) => entry.messages === null)).toBe(true);
	});

	it("gives an account a copy of what it wrote, and keeps its messages without its name", async () => {
		const appointment = await booked(theirs);
		const target = { organizationId: theirs.org, appointmentId: appointment.id };
		await patient().sendMessage({ token: appointment.token, text: QUESTION });
		await staff(theirs.assistant).messages.send({ ...target, text: ANSWER });
		const copy = await exportAccount(db, theirs.assistant);
		expect(copy.messagesToPatients).toEqual([{ writtenAt: new Date(clock.now), text: ANSWER }]);
		expect((await exportAccount(db, theirs.owner)).messagesToPatients).toEqual([]);

		await db.delete(user).where(eq(user.id, theirs.assistant));
		expect((await staff(theirs.owner).messages.get(target)).messages[1]).toMatchObject({
			side: "practice",
			author: null,
			text: ANSWER,
		});
	});

	// Last: it closes the practice the other tests call "theirs".
	it("leaves nothing behind a closed practice", async () => {
		const appointment = await booked(theirs);
		await patient().sendMessage({ token: appointment.token, text: QUESTION });
		await db.transaction((tx) =>
			closeOrganization(tx, { organizationId: theirs.org, actor: theirs.owner, nowMs: clock.now }),
		);
		// Its appointments are cancelled, and nobody is left to read.
		expect(await codeOf(patient().sendMessage({ token: appointment.token, text: QUESTION }))).toBe(
			"MESSAGES_CLOSED",
		);
		await db.delete(outbox).where(eq(outbox.organizationId, theirs.org));
		await finalizeClosures(db, clock.now, [theirs.org]);
		expect(await stored(appointment.id)).toEqual([]);
		expect(await threadOf(appointment.id)).toBeUndefined();
		expect(
			await db.select().from(appointments).where(eq(appointments.organizationId, theirs.org)),
		).toEqual([]);
	});
});
