/**
 * The phone assistant end to end against a real, migrated database of its own
 * (DATABASE_URL_TEST), with a scripted model: the worker's signed API, a booking and its
 * cancellation by phone, an emergency, messages, the trial, what is kept, and what the practice
 * pays for. Synthetic people only; skipped when the variable is unset.
 */
import { randomBytes, randomUUID } from "node:crypto";
import { signRevalidation } from "@apercura/core/revalidation";
import { instantToLocalDate, localToInstant } from "@apercura/core/time";
import {
	type AiProvider,
	type CallDirective,
	type ScriptedAnswer,
	scriptedProvider,
	timeId,
} from "@apercura/core/voice";
import { createDb, type Database } from "@apercura/db";
import {
	appointments,
	billingCustomers,
	billingSubscriptions,
	billingUsage,
	calendars,
	member,
	notifications,
	organization,
	practitionerProfiles,
	user,
	videoAppointmentTypes,
	voiceAssistants,
	voiceCalls,
	voiceMessages,
} from "@apercura/db/schema";
import { eq, sql } from "drizzle-orm";
import { createTranslator } from "next-intl";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as end } from "~/app/api/internal/voice/end/route";
import { POST as start } from "~/app/api/internal/voice/start/route";
import { POST as turn } from "~/app/api/internal/voice/turn/route";
import { messagesFor } from "~/i18n/catalogs";
import type { Locale } from "~/i18n/locales";
import { FAKE_PLANS } from "~/test/fake-stripe";
import { isolatedDatabase } from "~/test/isolated-database";
import { createCallerFactory, createTRPCRouter, type SessionContext } from "~/trpc/init";
import { calendarRouter } from "~/trpc/routers/calendar";
import { voiceRouter } from "~/trpc/routers/voice";
import { holdByPhone } from "./booking";
import { runVoiceJob } from "./lifecycle";
import { voiceSentences } from "./sentences";

const shared = vi.hoisted(() => ({
	db: null as unknown as Database,
	provider: null as AiProvider | null,
	deferred: [] as unknown[],
}));
vi.mock("~/server/db", () => ({
	getDb: () => shared.db,
	getSql: () => shared.db.$client,
	hasDatabaseUrl: () => true,
	databaseAvailable: async () => true,
}));
vi.mock("./config", async (original) => ({
	...(await original<typeof import("./config")>()),
	voiceProvider: () => shared.provider,
}));
vi.mock("next/cache", () => ({ cacheLife: () => {}, cacheTag: () => {}, revalidateTag: () => {} }));
vi.mock("next/server", () => ({
	after: (task: () => unknown) => shared.deferred.push(task()),
	connection: async () => {},
}));
vi.mock("next-intl/server", () => ({
	getTranslations: async ({ locale, namespace }: { locale: Locale; namespace: string }) =>
		createTranslator({ locale, messages: messagesFor(locale), namespace: namespace as never }),
}));
vi.mock("~/lib/legal/checked", () => ({ sourcesCheckedAt: async () => null }));

const url = process.env.DATABASE_URL_TEST;
const SECRET = "synthetic-worker-secret-of-32-characters";

process.env.FEATURE_BOOKING = "true";
process.env.FEATURE_VOICE_ASSISTANT = "true";
process.env.VOICE_WORKER_SECRET = SECRET;
process.env.ENCRYPTION_KEYS = `1:${randomBytes(32).toString("base64")}`;
process.env.ENCRYPTION_ACTIVE_KEY = "1";
process.env.BLIND_INDEX_KEY = randomBytes(32).toString("base64");
process.env.APP_URL = "https://apercura.example";
process.env.MAIL_FROM = "Apercura <no-reply@apercura.example>";

const DAY = 86_400_000;
const PARIS = "Europe/Paris";
const CALLER = "01 99 00 12 34";

interface Reply {
	callId: string;
	turn: number;
	say: string;
	directive: CallDirective;
	transferTo: string | null;
}

const router = createTRPCRouter({ calendar: calendarRouter, voice: voiceRouter });
const createCaller = createCallerFactory(router);
const spoken = voiceSentences({
	language: "fr",
	practiceName: "Cabinet Exemple",
	timeZone: PARIS,
	keptDays: null,
});

const ROUTES = { start, turn, end };
/** A request as the telephony worker signs it. */
function signed(
	route: keyof typeof ROUTES,
	input: object,
	{ secret = SECRET, signedFor = route }: { secret?: string; signedFor?: string } = {},
): Request {
	const path = `/api/internal/voice/${signedFor}`;
	const body = JSON.stringify({ ...input, nonce: randomUUID() });
	const timestamp = Math.floor(Date.now() / 1000);
	return new Request(`https://apercura.example/api/internal/voice/${route}`, {
		method: "POST",
		body,
		headers: {
			"x-apercura-timestamp": String(timestamp),
			"x-apercura-signature": signRevalidation(secret, timestamp, `${path}\n${body}`),
		},
	});
}

describe.skipIf(!url)("the phone assistant (database)", { timeout: 60_000 }, () => {
	const isolated = isolatedDatabase("voice");
	let db: Database;
	const owner = `owner-${randomUUID().slice(0, 8)}`;
	const colleague = `assistant-${randomUUID().slice(0, 8)}`;
	const org = `org-${randomUUID().slice(0, 8)}`;
	let practitionerId = 0;
	let calendarId = "";
	let typeId = "";
	let lineId = "";
	/** A weekday at least a week ahead, at 9:30 in Paris. */
	let nine30 = new Date(0);

	const caller = (userId: string) => {
		const session: SessionContext = {
			session: {
				id: `session-${userId}`,
				userId,
				expiresAt: new Date(Date.now() + DAY),
				mfaVerifiedAt: new Date(),
			},
			user: { id: userId, email: `${userId}@example.test`, name: userId, emailVerified: true },
		};
		return createCaller({
			headers: new Headers(),
			db: () => db,
			getSession: async () => session,
			rateLimit: async () => true,
			resHeaders: new Headers(),
			defer: (task) => {
				shared.deferred.push(task());
			},
			now: Date.now,
		});
	};
	const script = (...answers: ScriptedAnswer[]) => {
		shared.provider = scriptedProvider(answers);
	};
	const settings = {
		enabled: true,
		practiceName: "Cabinet Exemple",
		language: "fr" as const,
		mayBook: true,
		mayCancel: true,
		mayTakeMessages: true,
		mayTakeHomeVisits: false,
		transferNumber: null as string | null,
		keepTranscripts: false,
		transcriptDays: 30,
	};
	const save = (part: Partial<typeof settings> = {}) =>
		caller(owner).voice.save({ organizationId: org, ...settings, ...part });

	const send = async (route: keyof typeof ROUTES, input: object) => {
		const response = await ROUTES[route](signed(route, input));
		return { status: response.status, body: await response.json() };
	};
	const call = async (number: string | null = CALLER): Promise<Reply> => {
		const { status, body } = await send("start", {
			lineId,
			providerCallId: randomUUID(),
			caller: number,
		});
		expect(status).toBe(200);
		return body;
	};
	const say = async (to: Reply, text: string): Promise<Reply> => {
		const { status, body } = await send("turn", { callId: to.callId, turn: to.turn + 1, text });
		expect(status, JSON.stringify(body)).toBe(200);
		return body;
	};
	const ids = () => ({ calendar_id: calendarId, type_id: typeId, new_patient: false });
	const choosing = (): ScriptedAnswer[] => [
		{
			tool: "free_times",
			input: { ...ids(), from: instantToLocalDate(nine30.getTime(), PARIS).toString() },
		},
		"J’ai 9 h 30. Cela vous convient ?",
		{
			tool: "hold_time",
			input: {
				...ids(),
				starts_at: timeId(nine30),
				first_name: "Alex",
				last_name: "Exemple",
			},
		},
	];
	const held = async () => {
		const times = await say(await call(), "Je voudrais un rendez-vous");
		expect(times.say).toContain("9 h 30");
		return say(times, "Oui, au nom d’Alex Exemple");
	};
	const agenda = () => db.select().from(appointments).where(eq(appointments.organizationId, org));

	beforeAll(async () => {
		db = createDb({ url: await isolated.create(), max: 10 });
		shared.db = db;
		const sqlc = db.$client;
		await db.insert(user).values(
			[owner, colleague].map((id) => ({
				id,
				name: id,
				email: `${id}@example.test`,
				emailVerified: true,
				locale: "fr",
			})),
		);
		await db.insert(organization).values({ id: org, name: "Cabinet Exemple", slug: org });
		await db.insert(member).values(
			[owner, colleague].map((id) => ({
				id: `member-${id}`,
				organizationId: org,
				userId: id,
				role: id === owner ? "owner" : "assistant",
			})),
		);
		const [place] = await sqlc<{ id: number }[]>`
			INSERT INTO directory.places (kind, code, name, slug, department_code)
			VALUES ('commune', 'T99902', 'Ville Exemple', 'ville-voice', '75') RETURNING id`;
		const [person] = await sqlc<{ id: number }[]>`
			INSERT INTO directory.practitioners (national_id, first_name, last_name, first_name_source,
				last_name_source, profession_code, listing_slug, slug, claim_status, owner_org_id,
				primary_place_id, indexable)
			VALUES ('TESTVOICE', 'Camille', 'Exemple', 'CAMILLE', 'EXEMPLE', '10',
				'medecin-generaliste', 'camille-exemple-voice', 'claimed', ${org},
				${place?.id ?? 0}, true) RETURNING id`;
		const [site] = await sqlc<{ id: number }[]>`
			INSERT INTO directory.sites (source, source_key, kind, name, address_line, postcode,
				commune_label, place_id)
			VALUES ('owner', 'site-voice', 'office', 'Cabinet Exemple', '1 rue de l’Exemple', '75011',
				'Paris', ${place?.id ?? 0}) RETURNING id`;
		practitionerId = person?.id ?? 0;
		await sqlc`
			INSERT INTO directory.activities (practitioner_id, site_id, source, source_key, practice_kind)
			VALUES (${practitionerId}, ${site?.id ?? 0}, 'owner', 'act-voice', 'office')`;
		await db.insert(practitionerProfiles).values({ practitionerId, paymentMethods: [] });
		const calendar = await caller(owner).calendar.create({
			organizationId: org,
			practitionerId,
			siteId: site?.id ?? 0,
			withPresets: false,
			locale: "fr",
		});
		calendarId = calendar.id;
		const type = await caller(owner).calendar.saveType({
			organizationId: org,
			calendarId,
			name: "Consultation",
			durationMin: 30,
			beforeMin: 0,
			afterMin: 0,
			audience: "all",
		});
		typeId = type.id;
		await caller(owner).calendar.replaceRules({
			organizationId: org,
			calendarId,
			rules: [1, 2, 3, 4, 5].map((weekday) => ({
				weekday,
				startTime: "09:00",
				endTime: "12:00",
			})),
		});
		await db
			.update(calendars)
			.set({ status: "open", stepMin: 30, minNoticeMin: 0, horizonDays: 30 })
			.where(eq(calendars.id, calendarId));
		const day = new Date(Date.now() + 7 * DAY);
		while (day.getUTCDay() === 0 || day.getUTCDay() === 6) day.setUTCDate(day.getUTCDate() + 1);
		nine30 = new Date(localToInstant(instantToLocalDate(day.getTime(), PARIS), 9 * 60 + 30, PARIS));
	}, 120_000);

	beforeEach(async () => {
		script();
		await save();
		const [row] = await db.select().from(voiceAssistants);
		lineId = row?.lineId ?? "";
	});

	afterEach(async () => {
		while (shared.deferred.length > 0) await Promise.all(shared.deferred.splice(0));
		vi.unstubAllEnvs();
		await db.delete(videoAppointmentTypes);
		await db.delete(voiceMessages);
		await db.delete(voiceCalls);
		await db.execute(sql`delete from care.outbox where organization_id = ${org}`);
		await db.execute(sql`delete from care.appointment_events where organization_id = ${org}`);
		await db.delete(appointments).where(eq(appointments.organizationId, org));
		await db.execute(sql`delete from directory.rate_limits`);
		process.env.FEATURE_VOICE_ASSISTANT = "true";
		process.env.VOICE_WORKER_SECRET = SECRET;
	});

	afterAll(async () => {
		await db?.close();
		await isolated.drop();
	});

	it("answers signed requests only, each once, and none without the feature or the key", async () => {
		const input = { lineId, providerCallId: randomUUID(), caller: null };
		expect((await start(signed("start", input, { secret: "another-secret" }))).status).toBe(401);
		// A signature made for one route opens no other.
		expect((await start(signed("start", input, { signedFor: "end" }))).status).toBe(401);
		const request = signed("start", input);
		const copy = request.clone();
		expect((await start(request)).status).toBe(200);
		expect((await start(copy)).status).toBe(409);
		process.env.VOICE_WORKER_SECRET = "";
		expect((await start(signed("start", input))).status).toBe(503);
		process.env.FEATURE_VOICE_ASSISTANT = "false";
		expect((await start(signed("start", input))).status).toBe(404);
		await expect(caller(owner).voice.settings({ organizationId: org })).rejects.toThrow(
			"VOICE_ASSISTANT_DISABLED",
		);
	});

	it("books a time once the caller said yes, with a number and no email address", async () => {
		script(...choosing(), { tool: "book_appointment" });
		const readBack = await held();
		expect(readBack.say).toContain("Alex Exemple");
		expect((await agenda()).map(({ status }) => status)).toEqual(["held"]);
		const booked = await say(readBack, "Oui, c’est ça");
		expect(booked.directive).toBe("listen");
		const [appointment] = await agenda();
		expect(appointment).toMatchObject({ status: "confirmed", source: "phone", startsAt: nine30 });
		expect(JSON.stringify(appointment)).not.toContain("Alex");
		const { body } = await send("end", { callId: booked.callId });
		expect(body).toEqual({ outcome: "booked" });
		// The booking stays once the call is over.
		expect(await agenda()).toHaveLength(1);
	});

	it("books nothing that was not read back first", async () => {
		const [free, offer] = choosing();
		script(free ?? "", offer ?? "", { tool: "book_appointment" }, "Quel est votre nom ?");
		const times = await say(await call(), "Je voudrais un rendez-vous");
		expect((await say(times, "Oui")).say).toBe("Quel est votre nom ?");
		expect(await agenda()).toHaveLength(0);
	});

	describe("a kind of appointment held by video", () => {
		const turnToVideo = () =>
			db.insert(videoAppointmentTypes).values({ appointmentTypeId: typeId, organizationId: org });
		/** The scripted model, and what it was told before each of its answers. */
		const listening = (...answers: ScriptedAnswer[]) => {
			const model = scriptedProvider(answers);
			const told: string[] = [];
			shared.provider = {
				...model,
				respond: (...request) => {
					told.push(JSON.stringify(request));
					return model.respond(...request);
				},
			};
			return told;
		};

		beforeEach(() => {
			vi.stubEnv("FEATURE_TELECONSULTATION", "true");
			vi.stubEnv("LIVEKIT_URL", "wss://media.example.org");
			vi.stubEnv("LIVEKIT_API_KEY", "synthetic-key");
			vi.stubEnv("LIVEKIT_API_SECRET", "synthetic-secret-used-in-tests-only");
		});

		it("has no times to give by phone", async () => {
			await turnToVideo();
			const [free] = choosing();
			const told = listening(free ?? "", "Ce rendez-vous se prend en ligne.");
			const answered = await say(await call(), "Je voudrais un rendez-vous en vidéo");
			expect(answered.say).toBe("Ce rendez-vous se prend en ligne.");
			expect(told.at(-1)).toContain("BY_VIDEO");
			expect(told.at(-1)).not.toContain(timeId(nine30));
		});

		it("is refused at the hold when it was turned to video during the call", async () => {
			const told = listening(...choosing(), "Ce rendez-vous se prend en ligne.");
			const times = await say(await call(), "Je voudrais un rendez-vous");
			expect(times.say).toContain("9 h 30");
			await turnToVideo();
			const refused = await say(times, "Oui, au nom d’Alex Exemple");
			expect(refused.say).toBe("Ce rendez-vous se prend en ligne.");
			expect(told.at(-1)).toContain("BY_VIDEO");
			// The last check, in the transaction that would write the appointment.
			await expect(
				holdByPhone(
					{
						db,
						nowMs: Date.now,
						rateLimit: async () => true,
						clientKey: (scope) => scope,
						requestId: randomUUID(),
						ipHash: null,
						defer: (task) => {
							shared.deferred.push(task());
						},
					},
					{ callId: randomUUID(), organizationId: org, practitionerId },
					{
						calendarId,
						typeId,
						startsAt: nine30,
						patient: {
							firstName: "Alex",
							lastName: "Exemple",
							phone: "+33199001234",
							isNew: false,
						},
						language: "fr",
					},
				),
			).rejects.toThrow("INVALID_INPUT");
			expect(await agenda()).toEqual([]);
		});
	});

	it("cancels with the code it gave, and with no other", async () => {
		script(...choosing(), { tool: "book_appointment" });
		const booked = await say(await held(), "Oui");
		const code = /(?:\d, ){5}\d/.exec(booked.say)?.[0].replace(/\D/g, "") ?? "";
		expect(code).toHaveLength(6);
		const cancelWith = (given: string): ScriptedAnswer => ({
			tool: "cancel_appointment",
			input: {
				date: instantToLocalDate(nine30.getTime(), PARIS).toString(),
				time: "09:30",
				code: given,
			},
		});
		const wrong = code === "000000" ? "111111" : "000000";
		script(cancelWith(wrong), "Ce code ne correspond pas.", cancelWith(code));
		const tried = await say(await call(null), "Je voudrais annuler");
		expect(tried.say).toBe("Ce code ne correspond pas.");
		expect((await agenda())[0]?.status).toBe("confirmed");
		const cancelled = await say(tried, "Pardon, voici le bon");
		expect(cancelled.say).toBe(spoken.cancelled(nine30.toISOString()));
		expect((await agenda())[0]?.status).toBe("cancelled_by_patient");
	});

	it("gives a held time back when an emergency stops the call", async () => {
		script(...choosing());
		const stopped = await say(await held(), "Attendez, il ne respire plus");
		expect(stopped).toMatchObject({ say: spoken.emergency, directive: "hang_up" });
		expect((await agenda()).filter(({ status }) => status === "held")).toEqual([]);
		const { body } = await send("end", { callId: stopped.callId });
		expect(body).toEqual({ outcome: "emergency" });
	});

	it("answers a turn once, the same way when it is sent again", async () => {
		script("Première réponse.");
		const first = await call();
		const answered = await say(first, "Bonjour");
		expect(await say(first, "Bonjour")).toEqual(answered);
		const jump = await send("turn", { callId: first.callId, turn: 5, text: "?" });
		expect(jump).toEqual({ status: 409, body: { error: "TURN_OUT_OF_ORDER" } });
		await send("end", { callId: first.callId });
		const late = await send("turn", { callId: first.callId, turn: 2, text: "?" });
		expect(late.body).toEqual({ error: "CALL_ENDED" });
	});

	it("keeps a message for the team, encrypted, and logs its reading", async () => {
		script({
			tool: "take_message",
			input: { name: "Alex Exemple", message: "A oublié son écharpe" },
		});
		const taken = await say(await call(), "J’ai oublié mon écharpe");
		expect(taken.say).toBe(spoken.messageTaken);
		expect(JSON.stringify(await db.select().from(voiceMessages))).not.toContain("écharpe");
		const team = caller(colleague).voice;
		const [message] = await team.messages({ organizationId: org, handled: false });
		expect(message).toMatchObject({ name: "Alex Exemple", text: "A oublié son écharpe" });
		expect(message?.phone).toBe("+33199001234");
		const logged = await db.execute(
			sql`select 1 from care.audit_events where organization_id = ${org} and purpose = 'voice_calls'`,
		);
		expect(logged.length).toBeGreaterThan(0);
		await team.setMessageHandled({
			organizationId: org,
			messageId: message?.id ?? "",
			handled: true,
		});
		expect(await team.messages({ organizationId: org, handled: false })).toEqual([]);
		await runVoiceJob(db, Date.now() + 31 * DAY);
		expect(await db.select().from(voiceMessages)).toEqual([]);
	});

	it("keeps nothing that was said, unless the practice chose to and the caller was told", async () => {
		script("Bonjour à vous.");
		const silent = await say(await call(), "Une phrase reconnaissable");
		await send("end", { callId: silent.callId });
		const [row] = await db.select().from(voiceCalls);
		expect(row).toMatchObject({ conversationEnc: null, callerEnc: null, lastReplyEnc: null });

		await save({ keepTranscripts: true, transcriptDays: 7 });
		script("Bonjour à vous.");
		const opening = await call();
		expect(opening.say).toContain("7 jours");
		const told = await say(opening, "Une phrase reconnaissable");
		await send("end", { callId: told.callId });
		const read = () => caller(owner).voice.transcript({ organizationId: org, callId: told.callId });
		expect(await read()).toContainEqual({ who: "caller", text: "Une phrase reconnaissable" });
		await runVoiceJob(db, Date.now() + 8 * DAY);
		await expect(read()).rejects.toThrow("NOT_FOUND");
	});

	it("erases the transcripts when the practice stops keeping them", async () => {
		await save({ keepTranscripts: true });
		const kept = await call();
		await send("end", { callId: kept.callId });
		await save({ keepTranscripts: false });
		const [row] = await db.select().from(voiceCalls);
		expect(row).toMatchObject({ conversationEnc: null, transcriptUntil: null });
	});

	it("transfers to the practice's number when the model fails", async () => {
		await save({ transferNumber: "01 99 00 56 78" });
		const reply = await say(await call(), "Bonjour");
		expect(reply).toMatchObject({
			say: spoken.failedTransfer,
			directive: "transfer",
			transferTo: "+33199005678",
		});
		await expect(save({ transferNumber: "12" })).rejects.toThrow("INVALID_PHONE");
	});

	it("answers no call once the practice switched it off", async () => {
		await save({ enabled: false });
		const { status } = await send("start", {
			lineId,
			providerCallId: randomUUID(),
			caller: null,
		});
		expect(status).toBe(404);
	});

	it("books and keeps nothing in a trial, which the worker cannot reach", async () => {
		script(...choosing(), { tool: "book_appointment" });
		const { simulation } = caller(owner).voice;
		const at = { organizationId: org };
		const opened = await simulation.start(at);
		const { callId } = opened;
		await simulation.say({ ...at, callId, turn: 1, text: "Un rendez-vous" });
		await simulation.say({ ...at, callId, turn: 2, text: "Oui, Alex Exemple" });
		const booked = await simulation.say({ ...at, callId, turn: 3, text: "Oui" });
		expect(booked.say).toContain("0, 0, 0, 0, 0, 0");
		expect(await agenda()).toEqual([]);
		expect((await send("turn", { callId, turn: 4, text: "?" })).status).toBe(404);
		expect((await caller(owner).voice.calls(at)).calls).toEqual([]);
		await simulation.end({ ...at, callId });
		expect(await db.select().from(voiceCalls)).toEqual([]);
	});

	it("keeps the settings and the trial for the owner", async () => {
		const team = caller(colleague).voice;
		await expect(team.settings({ organizationId: org })).rejects.toThrow();
		await expect(team.simulation.start({ organizationId: org })).rejects.toThrow();
		await expect(team.calls({ organizationId: org })).resolves.toBeDefined();
	});

	describe("what the practice pays for (FEATURE_BILLING)", () => {
		const MINUTE = 60_000;
		const HOUR = 60 * MINUTE;

		beforeEach(() => {
			vi.stubEnv("FEATURE_BILLING", "true");
			vi.stubEnv("FEATURE_NOTIFICATIONS", "true");
			vi.stubEnv("BILLING_PLANS", FAKE_PLANS);
		});
		afterEach(async () => {
			vi.unstubAllEnvs();
			await db.delete(billingCustomers);
			await db.delete(notifications);
		});

		/** The practice pays ten cents a minute. */
		async function subscribe(capCents: number | null = null) {
			const [customer] = await db
				.insert(billingCustomers)
				.values({ organizationId: org, stripeCustomerId: "cus_voice", spendingCapCents: capCents })
				.returning({ id: billingCustomers.id });
			const now = Date.now();
			await db.insert(billingSubscriptions).values({
				id: "sub_voice",
				customerId: customer?.id ?? "",
				planKey: "complete",
				status: "active",
				rates: {
					voice_minute: {
						mode: "graduated",
						tiers: [{ upTo: null, unitAmount: "10", flatAmount: "0" }],
					},
				},
				currentPeriodStart: new Date(now - DAY),
				currentPeriodEnd: new Date(now + 29 * DAY),
				startedAt: new Date(now - DAY),
				syncedAt: new Date(now),
			});
		}

		/** The call began this long ago, instead of waiting for it. */
		const lasted = ({ callId }: Reply, ms: number) =>
			db
				.update(voiceCalls)
				.set({ startedAt: new Date(Date.now() - ms) })
				.where(eq(voiceCalls.id, callId));
		const keys = async () =>
			(await db.select().from(billingUsage)).map((line) => line.idempotencyKey).sort();
		const minutes = ({ callId }: Reply, n: number) =>
			Array.from({ length: n }, (_, index) => `call:${callId}:${index + 1}`);
		const notices = async () =>
			(await db.select().from(notifications)).filter(({ kind }) => kind === "billing_cap_reached");

		it("records each minute begun, before it is answered and up to the end", async () => {
			await subscribe();
			script("Première réponse.", "Deuxième réponse.");
			const opening = await call();
			expect(await keys()).toEqual(minutes(opening, 1));
			const first = await say(opening, "Bonjour");
			expect(await keys()).toEqual(minutes(opening, 1));
			await lasted(opening, 2 * MINUTE + 1_000);
			await say(first, "Encore une question");
			expect(await keys()).toEqual(minutes(opening, 3));
			await lasted(opening, 3 * MINUTE + 1_000);
			await send("end", { callId: opening.callId });
			expect(await keys()).toEqual(minutes(opening, 4));
			expect(await db.select().from(billingUsage)).toContainEqual(
				expect.objectContaining({ kind: "voice_minute", quantity: 1 }),
			);
		});

		it("records nothing twice when a request is sent again", async () => {
			await subscribe();
			script("Une réponse.");
			const input = { lineId, providerCallId: randomUUID(), caller: null };
			// At once, as a worker that gave up waiting does.
			const [one, other] = await Promise.all([send("start", input), send("start", input)]);
			expect([one.status, other.status]).toEqual([200, 200]);
			const opening: Reply = one.body;
			expect(other.body.callId).toBe(opening.callId);
			await lasted(opening, MINUTE + 1_000);
			const answered = await say(opening, "Bonjour");
			expect(await keys()).toEqual(minutes(opening, 2));
			await lasted(opening, 2 * MINUTE + 1_000);
			expect(await say(opening, "Bonjour")).toEqual(answered);
			expect(await keys()).toEqual(minutes(opening, 2));
			await send("end", { callId: opening.callId });
			await send("end", { callId: opening.callId });
			expect(await keys()).toEqual(minutes(opening, 3));
		});

		it("ends the call at the spending cap, tells the owner, and takes no other", async () => {
			await subscribe(20);
			script("Une réponse.", "Jamais demandée.");
			const opening = await call();
			await lasted(opening, MINUTE + 1_000);
			const last = await say(opening, "Bonjour");
			expect(last.directive).toBe("listen");
			await lasted(opening, 2 * MINUTE + 1_000);
			expect(await say(last, "Encore une question")).toMatchObject({
				say: spoken.unavailable,
				directive: "hang_up",
			});
			const { body } = await send("end", { callId: opening.callId });
			expect(body).toEqual({ outcome: "limit" });
			expect(await keys()).toEqual(minutes(opening, 2));
			expect(await notices()).toMatchObject([{ userId: owner }]);
			const refused = await send("start", { lineId, providerCallId: randomUUID(), caller: null });
			expect(refused).toEqual({ status: 403, body: { error: "NOT_ALLOWED" } });
			expect(await db.select().from(voiceCalls)).toHaveLength(1);
		});

		it("keeps the notice of a cap that lets no call in", async () => {
			await subscribe(5);
			const { status } = await send("start", {
				lineId,
				providerCallId: randomUUID(),
				caller: null,
			});
			expect(status).toBe(403);
			expect(await notices()).toHaveLength(1);
			expect(await keys()).toEqual([]);
			expect(await db.select().from(voiceCalls)).toEqual([]);
		});

		it("transfers at the cap when there is a number, and bills no minute of the transfer", async () => {
			await save({ transferNumber: "01 99 00 56 78" });
			await subscribe(10);
			const opening = await call();
			await lasted(opening, MINUTE + 1_000);
			expect(await say(opening, "Bonjour")).toMatchObject({
				say: spoken.transferring,
				directive: "transfer",
				transferTo: "+33199005678",
			});
			await db.update(billingCustomers).set({ spendingCapCents: null });
			await lasted(opening, 8 * MINUTE);
			await send("end", { callId: opening.callId });
			expect(await keys()).toEqual(minutes(opening, 1));
		});

		it("gives the emergency sentence with the cap reached, or without a subscription", async () => {
			await subscribe(10);
			const opening = await call();
			await lasted(opening, 3 * MINUTE);
			expect(await say(opening, "Il ne respire plus")).toMatchObject({
				say: spoken.emergency,
				directive: "hang_up",
			});
			const { body } = await send("end", { callId: opening.callId });
			expect(body).toEqual({ outcome: "emergency" });
			expect(await keys()).toEqual(minutes(opening, 1));

			await db.update(billingCustomers).set({ spendingCapCents: null });
			const other = await call();
			await db.update(billingSubscriptions).set({ status: "canceled" });
			await lasted(other, 3 * MINUTE);
			expect((await say(other, "Il ne respire plus")).say).toBe(spoken.emergency);
		});

		it("bills a call its worker lost up to its last turn", async () => {
			await subscribe();
			script("Une réponse.");
			const lost = await call();
			await lasted(lost, MINUTE + 1_000);
			await say(lost, "Bonjour");
			await lasted(lost, 2 * HOUR);
			expect((await runVoiceJob(db, Date.now())).ended).toBe(1);
			expect(await keys()).toEqual(minutes(lost, 2));
			// The same for a worker that comes back long after the caller hung up.
			await db.delete(billingUsage);
			const late = await call();
			await lasted(late, 40 * MINUTE);
			await send("end", { callId: late.callId });
			expect(await keys()).toEqual(minutes(late, 1));
		});

		it("takes a subscription to be switched on, never to be tried or switched off", async () => {
			const at = { organizationId: org };
			const { status } = await send("start", {
				lineId,
				providerCallId: randomUUID(),
				caller: null,
			});
			expect(status).toBe(403);
			expect((await caller(owner).voice.settings(at)).allowed).toBe(false);
			// It was on before: its settings can still change.
			await save({ mayCancel: false });
			await save({ enabled: false });
			await expect(save()).rejects.toThrow("NOT_ALLOWED");

			script("Une réponse.");
			const { simulation } = caller(owner).voice;
			const { callId } = await simulation.start(at);
			const tried = await simulation.say({ ...at, callId, turn: 1, text: "Bonjour" });
			expect(tried.say).toBe("Une réponse.");

			await subscribe();
			expect((await caller(owner).voice.settings(at)).allowed).toBe(true);
			await save();
			await simulation.end({ ...at, callId });
			expect(await keys()).toEqual([]);
		});

		it("is free with the flag off", async () => {
			vi.stubEnv("FEATURE_BILLING", "false");
			await subscribe(0);
			script("Une réponse.");
			const opening = await call();
			await lasted(opening, 3 * MINUTE);
			expect((await say(opening, "Bonjour")).say).toBe("Une réponse.");
			await send("end", { callId: opening.callId });
			expect(await keys()).toEqual([]);
		});
	});
});
