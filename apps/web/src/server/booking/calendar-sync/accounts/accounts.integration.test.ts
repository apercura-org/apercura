/**
 * Calendars of Google and Microsoft accounts against a real, migrated database
 * (DATABASE_URL_TEST) and synthetic accounts in this process: the way to the provider and back,
 * readings, writings, tokens that end or are taken back, and what is given back when a link goes.
 * In a database of its own (it runs the job). Skipped when the variable is unset.
 */
import { randomBytes, randomUUID } from "node:crypto";
import { instantToLocalDate, localToInstant } from "@apercura/core/time";
import { createDb, type Database } from "@apercura/db";
import {
	appointments,
	calendarBusy,
	calendarLinks,
	calendarOauthRequests,
	calendarRevocations,
	calendars,
	calendarWrites,
	member,
	notifications,
	organization,
	practitionerProfiles,
	user,
} from "@apercura/db/schema";
import { eq, sql } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
	fakeNetwork,
	type SentRequest,
	type SyntheticAccount,
	syntheticAccount,
} from "~/test/calendar-accounts";
import { isolatedDatabase } from "~/test/isolated-database";
import { bookingRuntime } from "~/trpc/booking-runtime";
import { createCallerFactory, createTRPCRouter, type SessionContext } from "~/trpc/init";
import { bookingRouter } from "~/trpc/routers/booking";
import { calendarRouter } from "~/trpc/routers/calendar";
import { calendarSyncRouter } from "~/trpc/routers/calendar-sync";
import { revokeOrganizationFeeds } from "../../feeds";
import { calendarSyncJob } from "../../jobs";
import { enqueueCalendarWrites } from "../writes";
import { ACCOUNT_LIMITS, type AccountProvider } from "./config";
import { finishAccountLink } from "./connect";
import { googleEventId } from "./google";
import { configureProviderNetwork } from "./http";

const url = process.env.DATABASE_URL_TEST;

const CLIENTS = {
	CALENDAR_GOOGLE_CLIENT_ID: "google-client",
	CALENDAR_GOOGLE_CLIENT_SECRET: "google-secret-synthetic",
	CALENDAR_MICROSOFT_CLIENT_ID: "microsoft-client",
	CALENDAR_MICROSOFT_CLIENT_SECRET: "microsoft-secret-synthetic",
};
process.env.FEATURE_BOOKING = "true";
process.env.FEATURE_CALENDAR_SYNC = "true";
process.env.FEATURE_NOTIFICATIONS = "true";
process.env.ENCRYPTION_KEYS = `1:${randomBytes(32).toString("base64")}`;
process.env.ENCRYPTION_ACTIVE_KEY = "1";
process.env.BLIND_INDEX_KEY = randomBytes(32).toString("base64");
process.env.APP_URL = "https://apercura.example";
Object.assign(process.env, CLIENTS);
delete process.env.CALENDAR_MICROSOFT_TENANT;

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const PARIS = "Europe/Paris";
const MAIN = "ada-synthetic@example.test";
const SEPARATE = "Rendez-vous (Apercura)";

const router = createTRPCRouter({
	booking: bookingRouter,
	calendar: calendarRouter,
	calendarSync: calendarSyncRouter,
});
const createCaller = createCallerFactory(router);

describe.skipIf(!url)("calendar accounts (database)", { timeout: 60_000 }, () => {
	const isolated = isolatedDatabase("calendar_accounts");
	let db: Database;
	let google: SyntheticAccount;
	let microsoft: SyntheticAccount;
	let requests: SentRequest[] = [];
	const deferred: Promise<unknown>[] = [];
	const clock = { now: 0 };
	let base = 0;
	let monday = instantToLocalDate(0, PARIS);

	const owner = `owner-${randomUUID().slice(0, 8)}`;
	const assistant = `assistant-${randomUUID().slice(0, 8)}`;
	const org = `org-${randomUUID().slice(0, 8)}`;
	let practitionerId = 0;
	let calendarId = "";
	let secondCalendarId = "";
	let typeId = "";

	const settle = async () => {
		while (deferred.length > 0) await Promise.all(deferred.splice(0));
	};
	function context(userId?: string) {
		const session: SessionContext | null = userId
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
			getSession: async () => session,
			rateLimit: async () => true,
			resHeaders: new Headers(),
			defer: (task: () => Promise<unknown>) => {
				deferred.push(task());
			},
			now: () => clock.now,
		};
	}
	const caller = (userId?: string) => createCaller(context(userId));
	const sync = () => caller(owner).calendarSync;
	const target = () => ({ organizationId: org, calendarId });
	const messageOf = (promise: Promise<unknown>) =>
		promise.then(
			() => "OK",
			(error: Error) => error.message,
		);

	const at = (day: number, hour: number, minute = 0) =>
		localToInstant(monday.add({ days: day }), hour * 60 + minute, PARIS);
	const iso = (ms: number) => new Date(ms).toISOString();
	const googleEvent = (id: string, from: number, until: number, extra: object = {}) => ({
		id,
		status: "confirmed",
		// Never asked for, and dropped should it come all the same.
		summary: "Oncology check-up",
		start: { dateTime: iso(from) },
		end: { dateTime: iso(until) },
		...extra,
	});
	const microsoftEvent = (id: string, from: number, until: number) => ({
		id,
		type: "singleInstance",
		subject: "Oncology check-up",
		showAs: "busy",
		start: { dateTime: iso(from).slice(0, 19), timeZone: "UTC" },
		end: { dateTime: iso(until).slice(0, 19), timeZone: "UTC" },
	});
	const main = (account: SyntheticAccount) => {
		const calendar = account.calendars.get(MAIN);
		if (!calendar) throw new Error("No main calendar");
		return calendar;
	};
	/** The calendar made by this application in an account. */
	const separate = (account: SyntheticAccount) =>
		[...account.calendars.values()].find(({ name }) => name === SEPARATE);

	const slots = async () => {
		const { slots: free } = await caller().booking.slots({
			calendarId,
			typeId,
			fromDate: monday.toString(),
			days: 7,
		});
		return free.map((slot) => slot.getTime());
	};

	const start = async (
		provider: AccountProvider,
		{ withWriting = false, calendar = calendarId } = {},
	) =>
		(
			await sync().startAccount({
				organizationId: org,
				calendarId: calendar,
				provider,
				withWriting,
				locale: "fr",
			})
		).url;
	const finish = async (
		provider: AccountProvider,
		answer: { state?: string; code?: string; error?: string },
		session = { sessionId: `session-${owner}`, userId: owner },
	) => {
		const result = await finishAccountLink(bookingRuntime(context(owner)), session, provider, {
			state: answer.state ?? null,
			code: answer.code ?? null,
			error: answer.error ?? null,
		});
		await settle();
		return result;
	};
	const link = async (
		provider: AccountProvider,
		options: { withWriting?: boolean; calendar?: string; scopes?: string[] } = {},
	) => {
		const account = provider === "google" ? google : microsoft;
		const query = account.consent(await start(provider, options), options.scopes);
		return (await finish(provider, query)).outcome;
	};
	const job = async (later = 16 * MINUTE) => {
		clock.now += later;
		const result = await calendarSyncJob(db, clock.now);
		await settle();
		return result;
	};
	const told = () => db.select().from(notifications).where(eq(notifications.organizationId, org));

	async function appointment(startMs: number) {
		const id = randomUUID();
		const start = new Date(startMs);
		const end = new Date(startMs + 30 * MINUTE);
		await db.execute(sql`
			insert into care.appointments (id, organization_id, calendar_id, practitioner_id, kind,
				type_name, starts_at, ends_at, occupied_from, occupied_until, status, revision, source,
				booked_at)
			values (${id}, ${org}, ${calendarId}, ${practitionerId}, 'appointment', 'Frottis',
				${start.toISOString()}::timestamptz, ${end.toISOString()}::timestamptz,
				${start.toISOString()}::timestamptz, ${end.toISOString()}::timestamptz,
				'confirmed', 1, 'practice', now())`);
		return id;
	}
	/** Moves or cancels an appointment, queued as the lifecycle does it. */
	const change = (id: string, set: { startMs: number } | "cancelled") =>
		db.transaction(async (tx) => {
			await tx
				.update(appointments)
				.set(
					set === "cancelled"
						? { status: "cancelled_by_practice" }
						: {
								startsAt: new Date(set.startMs),
								endsAt: new Date(set.startMs + 30 * MINUTE),
								occupiedFrom: new Date(set.startMs),
								occupiedUntil: new Date(set.startMs + 30 * MINUTE),
							},
				)
				.where(eq(appointments.id, id));
			await enqueueCalendarWrites(tx, [
				{
					appointmentId: id,
					event: set === "cancelled" ? "cancel" : "reschedule",
					fromStatus: "confirmed",
					toStatus: set === "cancelled" ? "cancelled_by_practice" : "confirmed",
				},
			]);
		});

	/** Every row of every table of `care`, as text. */
	async function everythingStored(): Promise<string> {
		const tables = await db.execute<{ name: string }>(sql`
			select format('%I.%I', schemaname, tablename) as name from pg_tables
			where schemaname = 'care'`);
		const rows = await Promise.all(
			[...tables].map(({ name }) =>
				db.execute(
					sql.raw(`select coalesce(string_agg(t::text, E'\\n'), '') as text from ${name} t`),
				),
			),
		);
		return rows.map((row) => String(row[0]?.text)).join("\n");
	}

	beforeAll(async () => {
		db = createDb({ url: await isolated.create(), max: 10 });
		const day = new Date(Date.now() + 7 * DAY);
		while (day.getUTCDay() !== 1) day.setUTCDate(day.getUTCDate() + 1);
		day.setUTCHours(3, 0, 0, 0);
		base = day.getTime();
		monday = instantToLocalDate(base, PARIS);
		clock.now = base;

		const sqlc = db.$client;
		await db.insert(user).values(
			[owner, assistant].map((id) => ({
				id,
				name: id,
				email: `${id}@example.test`,
				emailVerified: true,
				locale: "fr",
			})),
		);
		await db.insert(organization).values({ id: org, name: "Cabinet Exemple", slug: org });
		await db.insert(member).values(
			[owner, assistant].map((id) => ({
				id: `member-${id}`,
				organizationId: org,
				userId: id,
				role: id === owner ? "owner" : "assistant",
			})),
		);
		const [place] = await sqlc<{ id: number }[]>`
			INSERT INTO directory.places (kind, code, name, slug, department_code)
			VALUES ('commune', 'T99902', 'Ville Exemple', 'ville-accounts', '75') RETURNING id`;
		const [person] = await sqlc<{ id: number }[]>`
			INSERT INTO directory.practitioners (national_id, first_name, last_name, first_name_source,
				last_name_source, profession_code, listing_slug, slug, claim_status, owner_org_id)
			VALUES ('TESTACCOUNTS', 'Camille', 'Exemple', 'CAMILLE', 'EXEMPLE', '10',
				'medecin-generaliste', 'camille-exemple-accounts', 'claimed', ${org}) RETURNING id`;
		practitionerId = person?.id ?? 0;
		const sites: number[] = [];
		for (const key of ["accounts-1", "accounts-2"]) {
			const [site] = await sqlc<{ id: number }[]>`
				INSERT INTO directory.sites (source, source_key, kind, name, address_line, postcode,
					commune_label, place_id)
				VALUES ('owner', ${key}, 'office', 'Cabinet Exemple', '1 rue de l’Exemple', '75011',
					'Paris', ${place?.id ?? 0}) RETURNING id`;
			sites.push(site?.id ?? 0);
			await sqlc`
				INSERT INTO directory.activities (practitioner_id, site_id, source, source_key,
					practice_kind)
				VALUES (${practitionerId}, ${site?.id ?? 0}, 'owner', ${key}, 'office')`;
		}
		await db.insert(practitionerProfiles).values({ practitionerId, paymentMethods: [] });
		const created: string[] = [];
		for (const siteId of sites) {
			const { id } = await caller(owner).calendar.create({
				organizationId: org,
				practitionerId,
				siteId,
				withPresets: false,
				locale: "fr",
			});
			created.push(id);
		}
		[calendarId = "", secondCalendarId = ""] = created;
		const type = await caller(owner).calendar.saveType({
			organizationId: org,
			calendarId,
			name: "Frottis",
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
		await settle();
	}, 60_000);

	beforeEach(() => {
		clock.now = base;
		google = syntheticAccount("google");
		microsoft = syntheticAccount("microsoft");
		for (const account of [google, microsoft]) {
			account.add(MAIN, "Ada", true);
			account.add("team-calendar", "Équipe");
		}
		({ requests } = fakeNetwork((request) =>
			(/microsoft/.test(request.url.host) ? microsoft : google).answer(request),
		));
	});

	afterEach(async () => {
		await settle();
		Object.assign(process.env, CLIENTS, { FEATURE_CALENDAR_SYNC: "true" });
		await db.delete(calendarLinks).where(eq(calendarLinks.organizationId, org));
		await db.delete(calendarOauthRequests).where(eq(calendarOauthRequests.organizationId, org));
		await db.delete(calendarRevocations).where(eq(calendarRevocations.provider, "google"));
		await db.delete(appointments).where(eq(appointments.organizationId, org));
		await db.delete(notifications).where(eq(notifications.organizationId, org));
	});

	afterAll(async () => {
		configureProviderNetwork(undefined);
		await db?.close();
		await isolated.drop();
	});

	it.each(["google", "microsoft"] as const)(
		"links an account, blocks its busy times and keeps no secret in clear (%s)",
		async (provider) => {
			const account = provider === "google" ? google : microsoft;
			const event = provider === "google" ? googleEvent : microsoftEvent;
			main(account).changes.push(event("uid-secret", at(1, 9), at(1, 10)));
			expect(await slots()).toContain(at(1, 9));

			const query = account.consent(await start(provider));
			// Only a hash of the state waits for the return.
			expect(await everythingStored()).not.toContain(query.state);
			expect(await finish(provider, query)).toEqual({
				outcome: "linked",
				calendarId,
				locale: "fr",
			});
			expect(await slots()).not.toContain(at(1, 9));
			expect(await slots()).toContain(at(1, 10));
			const status = await sync().status(target());
			expect(status).toMatchObject({
				provider,
				canWrite: false,
				calendarsRead: 1,
				busyTimes: 1,
				failure: null,
				writes: { enabled: false },
			});

			const visible = JSON.stringify([status, await sync().remoteCalendars(target())]);
			const stored = await everythingStored();
			for (const word of [...account.secrets, query.state, MAIN, "uid-secret", "Oncology"]) {
				expect(stored, word).not.toContain(word);
				expect(visible, word).not.toContain(word);
			}
		},
	);

	it("takes a state once, from the session it was given to, for ten minutes", async () => {
		const query = google.consent(await start("google"));
		const other = { sessionId: `session-${assistant}`, userId: assistant };
		const expired = { outcome: "expired", calendarId: null, locale: null };
		expect(await finish("google", query, other)).toEqual(expired);
		expect(await finish("google", query, { ...other, userId: owner })).toEqual(expired);
		expect(await finish("microsoft", query)).toEqual(expired);
		expect(await finish("google", { ...query, state: "made-up" })).toEqual(expired);
		expect(await finish("google", { code: query.code })).toEqual(expired);
		expect(requests).toEqual([]);

		// Twice at the same time: once.
		const both = await Promise.all([finish("google", query), finish("google", query)]);
		expect(both.map(({ outcome }) => outcome).sort()).toEqual(["expired", "linked"]);

		const late = google.consent(await start("google"));
		clock.now += ACCOUNT_LIMITS.requestTtlMs + 1;
		expect(await finish("google", late)).toEqual(expired);
		// What nobody came back for does not stay.
		await job(0);
		expect(await db.$count(calendarOauthRequests)).toBe(0);

		// The last button pressed is the one that counts.
		const first = google.consent(await start("google"));
		const second = google.consent(await start("google"));
		expect((await finish("google", first)).outcome).toBe("expired");
		expect((await finish("google", second)).outcome).toBe("linked");
	});

	it("links nothing when the access is refused, partial, or not this server's", async () => {
		const { state } = google.consent(await start("google"));
		expect(await finish("google", { state, error: "access_denied" })).toMatchObject({
			outcome: "denied",
			calendarId,
		});
		const failed = google.consent(await start("google"));
		expect((await finish("google", { ...failed, error: "server_error" })).outcome).toBe("failed");
		// The code of another authorization: its challenge is not ours.
		const foreign = google.consent(await start("google")).code;
		const mine = google.consent(await start("google"));
		expect((await finish("google", { state: mine.state, code: foreign })).outcome).toBe("failed");
		expect(google.revoked).toEqual([]);

		const freebusy = "https://www.googleapis.com/auth/calendar.events.freebusy";
		expect(await link("google", { scopes: [freebusy] })).toBe("incomplete");
		expect(await sync().status(target())).toBeNull();
		// What was given for nothing goes back.
		await job();
		expect(google.revoked).toHaveLength(1);
	});

	it("is the owner's alone, and absent without its client or the feature", async () => {
		const input = { ...target(), provider: "google", withWriting: false, locale: "fr" } as const;
		expect(await messageOf(caller(assistant).calendarSync.startAccount(input))).toBe("FORBIDDEN");
		process.env.CALENDAR_GOOGLE_CLIENT_SECRET = "";
		expect(await messageOf(sync().startAccount(input))).toBe("NOT_FOUND");
		expect(await messageOf(sync().startAccount({ ...input, provider: "microsoft" }))).toBe("OK");
		process.env.FEATURE_CALENDAR_SYNC = "false";
		expect(await messageOf(sync().startAccount({ ...input, provider: "microsoft" }))).toBe(
			"NOT_FOUND",
		);
	});

	it.each(["google", "microsoft"] as const)(
		"only asks what changed, and starts again when told to (%s)",
		async (provider) => {
			const account = provider === "google" ? google : microsoft;
			const event = provider === "google" ? googleEvent : microsoftEvent;
			const { changes } = main(account);
			changes.push(event("one", at(1, 9), at(1, 10)));
			expect(await link(provider)).toBe("linked");

			const readings = () =>
				requests.filter(({ url }) => /\/(events|calendarView\/delta)$/.test(url.pathname));
			const resumed = (request?: SentRequest) =>
				request?.url.searchParams.has(provider === "google" ? "syncToken" : "$deltatoken");
			expect(resumed(readings().at(-1))).toBe(false);

			expect(await job()).toMatchObject({ reads: { read: 1, failed: 0 } });
			expect(resumed(readings().at(-1))).toBe(true);
			expect(await slots()).not.toContain(at(1, 9));

			changes.push(event("one", at(2, 9), at(2, 10)), event("two", at(3, 9), at(3, 10)));
			await job();
			expect(await slots()).toContain(at(1, 9));
			expect(await slots()).not.toContain(at(2, 9));
			changes.push(
				provider === "google"
					? { id: "two", status: "cancelled" }
					: { id: "two", "@removed": { reason: "deleted" } },
			);
			await job();
			expect(await slots()).toContain(at(3, 9));

			account.expireCursors();
			const before = readings().length;
			expect(await job()).toMatchObject({ reads: { read: 1, failed: 0 } });
			expect(readings().slice(before).map(resumed)).toEqual([true, false]);
			expect(await slots()).not.toContain(at(2, 9));
		},
	);

	it("keeps the newest tokens, renewed once however many need them", async () => {
		expect(await link("microsoft")).toBe("linked");
		const [before] = await db.select().from(calendarLinks);
		for (let hour = 0; hour < 3; hour += 1) {
			microsoft.expireTokens();
			expect(await job()).toMatchObject({ reads: { read: 1, failed: 0 } });
		}
		expect(microsoft.renewals()).toBe(3);
		const [after] = await db.select().from(calendarLinks);
		expect(after?.secretEnc).not.toBe(before?.secretEnc);

		microsoft.expireTokens();
		const lists = await Promise.all([
			sync().remoteCalendars(target()),
			sync().remoteCalendars(target()),
			job(),
		]);
		// A refresh token used twice would have ended the access.
		expect(microsoft.renewals()).toBe(4);
		expect(lists[0]).toHaveLength(2);
		expect(lists[1]).toHaveLength(2);
		expect(await sync().status(target())).toMatchObject({ failure: null });
		expect(await told()).toEqual([]);
	});

	it("says once that an access is over, waits, and goes on once connected again", async () => {
		const id = await appointment(at(1, 9));
		main(google).changes.push(googleEvent("one", at(2, 9), at(2, 10)));
		expect(await link("google", { withWriting: true })).toBe("linked");
		const list = await sync().remoteCalendars(target());
		const team = list.find(({ name }) => name === "Équipe");
		const [mainOption] = list;
		await sync().choose({
			...target(),
			read: [mainOption?.id ?? "", team?.id ?? ""],
			writeTo: list.find(({ writable }) => writable)?.id ?? null,
			withReason: false,
		});
		await settle();
		const made = separate(google);
		expect(made?.written.size).toBe(1);

		google.withdraw();
		await change(id, { startMs: at(3, 9) });
		for (let run = 0; run < 3; run += 1) await job(HOUR);
		expect(await told()).toMatchObject([{ userId: owner, kind: "calendar_sync_reconnect" }]);
		expect(await sync().status(target())).toMatchObject({
			failure: { code: "SYNC_RECONNECT" },
			busyTimes: 1,
		});
		// The times known stay, and nothing more is asked in the person's name.
		expect(await slots()).not.toContain(at(2, 9));
		const asked = requests.length;
		await job(DAY);
		expect(requests).toHaveLength(asked);
		expect(await messageOf(sync().refresh(target()))).toBe("SYNC_RECONNECT");
		expect(await db.select().from(calendarWrites)).toMatchObject([{ status: "pending" }]);

		expect(await link("google", { withWriting: true })).toBe("linked");
		expect(await sync().status(target())).toMatchObject({
			failure: null,
			calendarsRead: 2,
			writes: { enabled: true, failed: 0 },
		});
		// The change that waited, in the calendar already made.
		expect(made?.written.get(googleEventId(id))).toMatchObject({
			start: { dateTime: iso(at(3, 9)) },
		});
		expect([...google.calendars.values()].filter(({ name }) => name === SEPARATE)).toHaveLength(1);
		// The same account: its access is not given back.
		await job();
		expect(google.revoked).toEqual([]);

		// A second end is a second message.
		google.withdraw();
		await job();
		expect(await told()).toHaveLength(2);
	});

	it.each(["google", "microsoft"] as const)(
		"writes the appointments to a calendar of its own, and follows them (%s)",
		async (provider) => {
			const account = provider === "google" ? google : microsoft;
			const id = await appointment(at(1, 9));
			expect(await link(provider, { withWriting: true })).toBe("linked");
			const events = () => [...(separate(account)?.written.values() ?? [])];
			expect(events()).toHaveLength(1);
			expect(events()[0]).toMatchObject(
				provider === "google" ? { summary: "Rendez-vous" } : { subject: "Rendez-vous" },
			);
			expect(JSON.stringify(events())).not.toContain("Frottis");
			expect(main(account).written.size).toBe(0);
			// The calendar written to is not one to read.
			const readable = (await sync().remoteCalendars(target())).filter((item) => item.readable);
			expect(readable.map(({ name }) => name)).toEqual(["Ada", "Équipe"]);

			await change(id, { startMs: at(2, 9) });
			expect(await job()).toMatchObject({ writes: { sent: 1, failed: 0 } });
			// Again, as after an answer that was lost.
			await change(id, { startMs: at(2, 9) });
			await job();
			expect(events()).toHaveLength(1);
			expect(JSON.stringify(events())).toContain(iso(at(2, 9)).slice(0, 19));

			account.outage = { status: 503, headers: { "retry-after": "7200" } };
			await change(id, "cancelled");
			expect(await job()).toMatchObject({ writes: { sent: 0, failed: 1 } });
			account.outage = null;
			// The provider asked for two hours.
			expect(await job(HOUR)).toMatchObject({ reads: { read: 0 }, writes: { sent: 0 } });
			expect(await job(HOUR)).toMatchObject({ reads: { read: 1 }, writes: { sent: 1 } });
			expect(events()).toHaveLength(0);
		},
	);

	it("reads without writing when only that is allowed, until it is asked again", async () => {
		await appointment(at(1, 9));
		const freebusy = [
			"https://www.googleapis.com/auth/calendar.events.freebusy",
			"https://www.googleapis.com/auth/calendar.calendarlist.readonly",
		];
		expect(await link("google", { withWriting: true, scopes: freebusy })).toBe("read_only");
		expect(separate(google)).toBeUndefined();
		expect(await sync().status(target())).toMatchObject({
			canWrite: false,
			writes: { enabled: false },
		});
		const choice = { ...target(), read: [], writeTo: "separate", withReason: false };
		expect(await messageOf(sync().choose(choice))).toBe("INVALID_INPUT");

		expect(await link("google", { withWriting: true })).toBe("linked");
		expect(separate(google)?.written.size).toBe(1);
		// Writing turned off: what is there stays.
		await sync().choose({ ...choice, writeTo: null });
		expect(await db.$count(calendarWrites)).toBe(0);
		expect(separate(google)?.written.size).toBe(1);
	});

	it("gives the access back when the link goes, as soon as Google answers", async () => {
		expect(await link("google")).toBe("linked");
		google.outage = "silence";
		await sync().unlink(target());
		await settle();
		for (const table of [calendarLinks, calendarBusy]) expect(await db.$count(table)).toBe(0);
		const [waiting] = await db.select().from(calendarRevocations);
		expect(waiting).toMatchObject({ attempts: 1 });
		for (const secret of google.secrets) expect(waiting?.tokenEnc).not.toContain(secret);

		google.outage = null;
		// Also once the feature is turned off.
		process.env.FEATURE_CALENDAR_SYNC = "false";
		expect(await job()).toEqual({
			purged: 0,
			revocations: { revoked: 1, dropped: 0 },
			reads: null,
			writes: null,
		});
		expect(google.revoked).toEqual([google.secrets.find((word) => word.startsWith("refresh-"))]);
		expect(await db.$count(calendarRevocations)).toBe(0);
	});

	it("gives it back when the practice closes, or changes for another kind of calendar", async () => {
		expect(await link("google")).toBe("linked");
		// Nothing is lost, nor revoked, when the closure itself fails.
		await expect(
			db.transaction(async (tx) => {
				await revokeOrganizationFeeds(tx, org);
				throw new Error("Rolled back");
			}),
		).rejects.toThrow("Rolled back");
		expect(await db.$count(calendarRevocations)).toBe(0);
		await revokeOrganizationFeeds(db, org);
		expect(await job()).toMatchObject({ revocations: { revoked: 1 } });

		expect(await link("google")).toBe("linked");
		expect(await link("microsoft")).toBe("linked");
		expect(google.revoked).toHaveLength(2);
		expect(await sync().status(target())).toMatchObject({ provider: "microsoft" });

		// Microsoft has nothing to give an access back with: it is only forgotten.
		const before = requests.length;
		await sync().unlink(target());
		await settle();
		expect(requests).toHaveLength(before);
		expect(await db.$count(calendarRevocations)).toBe(0);
	});

	it("keeps the access another calendar still needs: Google would end both", async () => {
		expect(await link("google")).toBe("linked");
		expect(await link("google", { calendar: secondCalendarId })).toBe("linked");
		await sync().unlink(target());
		await settle();
		expect(google.revoked).toEqual([]);
		expect(await db.$count(calendarRevocations)).toBe(0);
		await sync().unlink({ organizationId: org, calendarId: secondCalendarId });
		await settle();
		expect(google.revoked).toHaveLength(1);
	});
});
