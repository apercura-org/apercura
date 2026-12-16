/**
 * External calendars end to end against a real, migrated database (DATABASE_URL_TEST) and a
 * synthetic CalDAV server in this process, over TLS: linking, reading, what the slots and the holds
 * become, writing appointments, failures, removal, and what never reaches the database. In a
 * database of its own (it runs the job). Skipped when the variable is unset.
 */
import { randomBytes, randomUUID } from "node:crypto";
import { instantToLocalDate, localToInstant } from "@apercura/core/time";
import { createDb, type Database } from "@apercura/db";
import {
	appointments,
	calendarBusy,
	calendarLinks,
	calendars,
	calendarWrites,
	member,
	notifications,
	organization,
	practitionerProfiles,
	user,
} from "@apercura/db/schema";
import { solveChallenge } from "altcha-lib";
import { deriveKey as sha } from "altcha-lib/algorithms/sha";
import { eq, sql } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
	DAV_ACCOUNT,
	type DavCalendar,
	type DavServer,
	davServer,
	httpsServer,
	type TestServer,
} from "~/test/calendar-server";
import { isolatedDatabase } from "~/test/isolated-database";
import { createCallerFactory, createTRPCRouter, type SessionContext } from "~/trpc/init";
import { agendaRouter } from "~/trpc/routers/agenda";
import { bookingRouter } from "~/trpc/routers/booking";
import { calendarRouter } from "~/trpc/routers/calendar";
import { calendarSyncRouter } from "~/trpc/routers/calendar-sync";
import { exportAccount } from "../../account/service";
import { BROWSER_COOKIE } from "../config";
import { revokeOrganizationFeeds } from "../feeds";
import { calendarSyncJob } from "../jobs";
import { practitionerTransaction } from "../locks";
import type { RenderedMail } from "../mail-content";
import { configureMailTransport } from "../outbox-worker";
import { createProofChallenge, encodeProof } from "../proof";
import { storeBusy } from "./reader";
import { configureNetwork } from "./safe-request";

const url = process.env.DATABASE_URL_TEST;

process.env.FEATURE_BOOKING = "true";
process.env.FEATURE_CALENDAR_SYNC = "true";
process.env.FEATURE_NOTIFICATIONS = "true";
process.env.ENCRYPTION_KEYS = `1:${randomBytes(32).toString("base64")}`;
process.env.ENCRYPTION_ACTIVE_KEY = "1";
process.env.BLIND_INDEX_KEY = randomBytes(32).toString("base64");
process.env.ALTCHA_HMAC_KEY = randomBytes(32).toString("base64");
process.env.APP_URL = "https://apercura.example";
process.env.MAIL_FROM = "Apercura <no-reply@apercura.example>";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const PARIS = "Europe/Paris";
const WORK = "/dav/calendars/ada/work/";
const HOME = "/dav/calendars/ada/home/";
/** Words only the external events hold: none may reach the database. */
const SECRET_WORDS = ["Oncology", "Rue-du-Secret", "guest-synthetic", "private-note", "uid-secret"];

const router = createTRPCRouter({
	booking: bookingRouter,
	agenda: agendaRouter,
	calendar: calendarRouter,
	calendarSync: calendarSyncRouter,
});
const createCaller = createCallerFactory(router);

describe.skipIf(!url)("external calendars (database)", { timeout: 60_000 }, () => {
	const isolated = isolatedDatabase("calendar_sync");
	let db: Database;
	let dav: DavServer;
	let files: TestServer;
	/** The file of the private iCalendar address, and its tag. */
	const ics = { body: "", etag: '"1"' };
	const mails: RenderedMail[] = [];
	const deferred: Promise<unknown>[] = [];
	const clock = { now: 0 };
	let base = 0;
	let monday = instantToLocalDate(0, PARIS);

	const owner = `owner-${randomUUID().slice(0, 8)}`;
	const assistant = `assistant-${randomUUID().slice(0, 8)}`;
	const org = `org-${randomUUID().slice(0, 8)}`;
	let practitionerId = 0;
	let calendarId = "";
	let typeId = "";

	const settle = async () => {
		while (deferred.length > 0) await Promise.all(deferred.splice(0));
	};

	function caller(userId?: string, allowed = true) {
		const headers = new Headers();
		if (!userId) {
			headers.set("cookie", `${BROWSER_COOKIE}=${randomBytes(24).toString("base64url")}`);
		}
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
		return createCaller({
			headers,
			db: () => db,
			getSession: async () => session,
			rateLimit: async () => allowed,
			resHeaders: new Headers(),
			defer: (task) => {
				deferred.push(task());
			},
			now: () => clock.now,
		});
	}
	const target = () => ({ organizationId: org, calendarId });
	const sync = () => caller(owner).calendarSync;
	const messageOf = (promise: Promise<unknown>) =>
		promise.then(
			() => "OK",
			(error: Error) => error.message,
		);

	/** An instant of the week, `day` counted from Monday. */
	const at = (day: number, hour: number, minute = 0) =>
		localToInstant(monday.add({ days: day }), hour * 60 + minute, PARIS);
	const utc = (ms: number) =>
		new Date(ms)
			.toISOString()
			.replace(/\.\d+Z$/, "Z")
			.replace(/[-:]/g, "");
	const external = (from: number, until: number, extra: string[] = []) =>
		[
			"BEGIN:VCALENDAR",
			"VERSION:2.0",
			"BEGIN:VEVENT",
			`UID:uid-secret-${randomUUID()}`,
			`DTSTART:${utc(from)}`,
			`DTEND:${utc(until)}`,
			"SUMMARY:Oncology check-up",
			"LOCATION:3 Rue-du-Secret",
			"DESCRIPTION:private-note",
			"ATTENDEE;CN=guest-synthetic:mailto:guest-synthetic@example.test",
			...extra,
			"END:VEVENT",
			"END:VCALENDAR",
			"",
		].join("\r\n");
	const addEvent = (path: string, body: string, name: string = randomUUID()) => {
		const calendar = dav.calendars.get(path) as DavCalendar;
		calendar.events.set(`${name}.ics`, body);
		if (calendar.tag !== null) calendar.tag += 1;
	};

	const slots = async () => {
		const { slots: free } = await caller().booking.slots({
			calendarId,
			typeId,
			fromDate: monday.toString(),
			days: 7,
		});
		return free.map((slot) => slot.getTime());
	};

	async function hold(startMs: number, who = caller()) {
		const challenge = await createProofChallenge(
			{ algorithm: "SHA-256", cost: 1, counterMin: 1, counterMax: 30, ttlSeconds: 600 },
			Date.now(),
		);
		const solution = await solveChallenge({ challenge, deriveKey: sha });
		if (!solution) throw new Error("Proof of work not solved");
		const email = `patient-${randomUUID().slice(0, 8)}@example.test`;
		const result = await who.booking.hold({
			calendarId,
			typeId,
			startsAt: new Date(startMs),
			patient: {
				firstName: "Alexis",
				lastName: "Synthetique",
				email,
				phone: "0600000000",
				isNew: true,
			},
			locale: "fr",
			idempotencyKey: randomUUID(),
			altcha: encodeProof(challenge, solution),
		});
		await settle();
		return { result, email, who };
	}

	async function book(startMs: number) {
		const { result, email, who } = await hold(startMs);
		if (result.status !== "held") throw new Error("Not held");
		const code = mails
			.findLast((mail) => mail.to.includes(email) && /\d{6}/.test(mail.subject))
			?.subject.match(/\d{6}/)?.[0];
		const verified = await who.booking.verify({
			holdId: result.holdId,
			holdToken: result.holdToken,
			code: code ?? "",
		});
		await settle();
		if (verified.status !== "confirmed") throw new Error(`Not confirmed: ${verified.status}`);
		return { id: result.holdId, token: verified.manageToken };
	}

	const linkDav = async () => {
		const linked = await sync().linkCaldav({
			...target(),
			server: dav.origin("cloud.test"),
			...DAV_ACCOUNT,
		});
		expect(linked).toEqual({ status: "linked" });
		const list = await sync().remoteCalendars(target());
		return Object.fromEntries(list.map((item) => [item.name, item.id]));
	};
	const choose = async (read: (string | undefined)[], writeTo?: string, withReason = false) => {
		await sync().choose({
			...target(),
			read: read.filter((id) => id !== undefined),
			writeTo: writeTo ?? null,
			withReason,
		});
		await settle();
	};

	beforeAll(async () => {
		db = createDb({ url: await isolated.create(), max: 10 });
		dav = await davServer(["cloud.test", "shard.test"]);
		files = await httpsServer(["ics.test"], ({ path, headers }) => {
			if (path !== "/private.ics") return { status: 404 };
			if (headers["if-none-match"] === ics.etag) return { status: 304 };
			return { status: 200, headers: { etag: ics.etag }, body: ics.body };
		});
		configureMailTransport(async (mail) => {
			mails.push(mail);
		});
		const start = new Date(Date.now() + 7 * DAY);
		while (start.getUTCDay() !== 1) start.setUTCDate(start.getUTCDate() + 1);
		start.setUTCHours(3, 0, 0, 0);
		base = start.getTime();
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
			VALUES ('commune', 'T99901', 'Ville Exemple', 'ville-sync', '75') RETURNING id`;
		const [person] = await sqlc<{ id: number }[]>`
			INSERT INTO directory.practitioners (national_id, first_name, last_name, first_name_source,
				last_name_source, profession_code, listing_slug, slug, claim_status, owner_org_id)
			VALUES ('TESTSYNC', 'Camille', 'Exemple', 'CAMILLE', 'EXEMPLE', '10',
				'medecin-generaliste', 'camille-exemple-sync', 'claimed', ${org}) RETURNING id`;
		const [site] = await sqlc<{ id: number }[]>`
			INSERT INTO directory.sites (source, source_key, kind, name, address_line, postcode,
				commune_label, place_id)
			VALUES ('owner', 'site-sync', 'office', 'Cabinet Exemple', '1 rue de l’Exemple', '75011',
				'Paris', ${place?.id ?? 0}) RETURNING id`;
		practitionerId = person?.id ?? 0;
		await sqlc`
			INSERT INTO directory.activities (practitioner_id, site_id, source, source_key, practice_kind)
			VALUES (${practitionerId}, ${site?.id ?? 0}, 'owner', 'act-sync', 'office')`;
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
	}, 60_000);

	beforeEach(() => {
		configureNetwork({
			...dav.network,
			resolve: (host) => (host === "ics.test" ? files : dav).network.resolve(host),
			ca: `${dav.network.ca}\n${files.network.ca}`,
		});
		clock.now = base;
		dav.calendars.clear();
		dav.calendars.set(WORK, { name: "Travail", writable: true, events: new Map(), tag: 1 });
		dav.calendars.set(HOME, { name: "Maison", writable: false, events: new Map(), tag: null });
		dav.calendars.set("/dav/calendars/ada/tasks/", {
			name: "Tâches",
			writable: true,
			events: new Map(),
			tag: 1,
			tasks: true,
		});
		dav.outage = null;
		dav.home = "/dav/calendars/ada/";
		dav.requests.length = 0;
		files.requests.length = 0;
	});

	afterEach(async () => {
		await settle();
		await db.delete(calendarLinks).where(eq(calendarLinks.organizationId, org));
		await db.execute(sql`delete from care.outbox where organization_id = ${org}`);
		await db.execute(sql`delete from care.otp_challenges where organization_id = ${org}`);
		await db.execute(sql`delete from care.appointment_events where organization_id = ${org}`);
		await db.delete(appointments).where(eq(appointments.organizationId, org));
		await db.delete(notifications).where(eq(notifications.organizationId, org));
		process.env.FEATURE_CALENDAR_SYNC = "true";
	});

	afterAll(async () => {
		configureMailTransport(undefined);
		configureNetwork(undefined);
		await dav?.close();
		await files?.close();
		await db?.close();
		await isolated.drop();
	});

	/** Every row of every table of `care`, as text. */
	async function everythingStored(): Promise<string> {
		const tables = await db.execute<{ name: string }>(sql`
			select format('%I.%I', schemaname, tablename) as name from pg_tables
			where schemaname in ('care', 'directory') and tablename <> 'rate_limits'`);
		const rows = await Promise.all(
			[...tables].map(({ name }) =>
				db.execute(
					sql.raw(`select coalesce(string_agg(t::text, E'\\n'), '') as text from ${name} t`),
				),
			),
		);
		return rows.map((row) => String(row[0]?.text)).join("\n");
	}

	it("blocks the busy times of a private iCalendar address, and keeps nothing else", async () => {
		ics.body = external(at(1, 9), at(1, 10));
		expect(await slots()).toContain(at(1, 9));
		await sync().linkIcs({ ...target(), address: `${files.origin("ics.test")}/private.ics` });
		const free = await slots();
		expect(free).not.toContain(at(1, 9));
		expect(free).not.toContain(at(1, 9, 30));
		expect(free).toContain(at(1, 10));

		expect(await sync().status(target())).toMatchObject({
			provider: "ics",
			busyTimes: 1,
			failure: null,
			unreadEvents: 0,
		});
		const stored = await everythingStored();
		const [kept] = await db.select({ id: calendarLinks.id }).from(calendarLinks);
		expect(stored).toContain(String(kept?.id));
		for (const word of [...SECRET_WORDS, "private.ics", "ics.test"]) {
			expect(stored, word).not.toContain(word);
		}

		// Same tag: the next reading asks, and stores nothing anew.
		clock.now = base + 16 * MINUTE;
		expect(await calendarSyncJob(db, clock.now)).toMatchObject({ reads: { read: 1, failed: 0 } });
		expect(files.requests.at(-1)?.headers["if-none-match"]).toBe('"1"');
		// Not due yet.
		expect(await calendarSyncJob(db, clock.now)).toMatchObject({ reads: { read: 0, failed: 0 } });

		ics.body = external(at(2, 9), at(2, 9, 30));
		ics.etag = '"2"';
		clock.now += 15 * MINUTE;
		await calendarSyncJob(db, clock.now);
		expect(await slots()).toContain(at(1, 9));
		expect(await slots()).not.toContain(at(2, 9));
	});

	it("finds a CalDAV account's calendars, reads the chosen ones and gives nothing away", async () => {
		addEvent(WORK, external(at(1, 9), at(1, 9, 30)));
		addEvent(HOME, external(at(1, 11), at(1, 11, 30)));
		const ids = await linkDav();
		// The task list is not offered.
		expect(Object.keys(ids)).toEqual(["Travail", "Maison"]);
		expect(await sync().status(target())).toMatchObject({ calendarsRead: 0, busyTimes: 0 });

		await choose([ids.Travail]);
		expect(await slots()).not.toContain(at(1, 9));
		expect(await slots()).toContain(at(1, 11));
		await choose([ids.Travail, ids.Maison]);
		expect(await slots()).not.toContain(at(1, 11));

		// What a browser can ever get back.
		const answers = JSON.stringify([
			await sync().status(target()),
			await sync().remoteCalendars(target()),
			await caller(owner).calendar.list({ organizationId: org }),
			await exportAccount(db, owner),
		]);
		for (const word of [DAV_ACCOUNT.password, "cloud.test", WORK, ...SECRET_WORDS]) {
			expect(answers, word).not.toContain(word);
		}
		expect(answers).toContain('"ownCalendars":[{"provider":"caldav"');
		const stored = await everythingStored();
		for (const word of [DAV_ACCOUNT.password, "cloud.test", "Travail", ...SECRET_WORDS]) {
			expect(stored, word).not.toContain(word);
		}
	});

	it("only reads a CalDAV calendar again when its tag changed", async () => {
		const ids = await linkDav();
		await choose([ids.Travail]);
		const reports = () => dav.requests.filter(({ method }) => method === "REPORT").length;
		const first = reports();
		clock.now += 16 * MINUTE;
		await calendarSyncJob(db, clock.now);
		expect(reports()).toBe(first);
		addEvent(WORK, external(at(1, 9), at(1, 9, 30)));
		clock.now += 16 * MINUTE;
		await calendarSyncJob(db, clock.now);
		expect(reports()).toBe(first + 1);
		// Days later, the known part no longer covers the booking period: read again.
		clock.now += 8 * DAY;
		await calendarSyncJob(db, clock.now);
		expect(reports()).toBe(first + 2);
	});

	it("never sends the password to another server without being told to", async () => {
		dav.home = `${dav.origin("shard.test")}/dav/calendars/ada/`;
		const account = { ...target(), ...DAV_ACCOUNT };
		const answer = await sync().linkCaldav({ ...account, server: dav.origin("cloud.test") });
		expect(answer).toEqual({ status: "other_address", address: dav.home });
		expect(dav.requests.some(({ url: asked }) => asked.startsWith("shard.test"))).toBe(false);
		expect(await sync().status(target())).toBeNull();

		expect(await sync().linkCaldav({ ...account, server: dav.home })).toEqual({ status: "linked" });
	});

	it("says what is wrong with an address and stores nothing", async () => {
		const link = (address: string) => messageOf(sync().linkIcs({ ...target(), address }));
		expect(await link("http://ics.test/private.ics")).toBe("SYNC_ADDRESS_REFUSED");
		expect(await link(`${files.origin("ics.test")}/missing.ics`)).toBe("SYNC_NOT_A_CALENDAR");
		expect(await link("https://nowhere.test/a.ics")).toBe("SYNC_UNREACHABLE");
		ics.body = "<!doctype html>";
		ics.etag = '"html"';
		expect(await link(`${files.origin("ics.test")}/private.ics`)).toBe("SYNC_NOT_A_CALENDAR");
		// The real rule for addresses, whatever the name says.
		const real = { ...dav.network, isAllowed: () => false };
		configureNetwork(real);
		expect(await link("https://private.test/a.ics")).toBe("SYNC_ADDRESS_REFUSED");
		configureNetwork(dav.network);
		const wrong = { ...target(), server: dav.origin("cloud.test"), username: "ada" };
		expect(await messageOf(sync().linkCaldav({ ...wrong, password: "wrong" }))).toBe(
			"SYNC_AUTH_FAILED",
		);
		expect(await db.$count(calendarLinks)).toBe(0);
	});

	it("is the owner's alone, rate-limited, and absent when the feature is off", async () => {
		const address = `${files.origin("ics.test")}/private.ics`;
		expect(await messageOf(caller(assistant).calendarSync.status(target()))).toBe("FORBIDDEN");
		expect(
			await messageOf(caller(owner, false).calendarSync.linkIcs({ ...target(), address })),
		).toBe("TOO_MANY_REQUESTS");
		expect(await messageOf(sync().status({ ...target(), calendarId: randomUUID() }))).toBe(
			"NOT_FOUND",
		);
		expect(await messageOf(sync().refresh(target()))).toBe("NOT_FOUND");

		ics.body = external(at(1, 9), at(1, 10));
		ics.etag = '"off"';
		await sync().linkIcs({ ...target(), address });
		expect(await slots()).not.toContain(at(1, 9));
		expect(await messageOf(caller(owner, false).calendarSync.refresh(target()))).toBe(
			"TOO_MANY_REQUESTS",
		);
		process.env.FEATURE_CALENDAR_SYNC = "false";
		for (const call of [
			() => sync().status(target()),
			() => sync().linkIcs({ ...target(), address }),
			() => sync().linkCaldav({ ...target(), server: "cloud.test", ...DAV_ACCOUNT }),
			() => sync().remoteCalendars(target()),
			() => sync().choose({ ...target(), read: [], writeTo: null, withReason: false }),
			() => sync().refresh(target()),
			() => sync().unlink(target()),
		]) {
			expect(await messageOf(call())).toBe("NOT_FOUND");
		}
		expect(await slots()).toContain(at(1, 9));
		expect(await calendarSyncJob(db, clock.now + HOUR)).toEqual({
			purged: 0,
			revocations: { revoked: 0, dropped: 0 },
			reads: null,
			writes: null,
		});
	});

	it("refuses a hold over a time that became busy, and the two never both win", async () => {
		ics.body = external(at(0, 11), at(0, 11, 30));
		ics.etag = '"race"';
		await sync().linkIcs({ ...target(), address: `${files.origin("ics.test")}/private.ics` });
		const [link] = await db.select().from(calendarLinks);
		const busyFrom = (startMs: number) =>
			practitionerTransaction(db, practitionerId, (tx) =>
				storeBusy(tx, link as NonNullable<typeof link>, {
					tag: null,
					busy: { ranges: [{ startMs, endMs: startMs + 30 * MINUTE }], unread: 0 },
				}),
			);

		// Read after the patient saw the slot: refused, with other times.
		await busyFrom(at(1, 9));
		const { result } = await hold(at(1, 9));
		expect(result.status).toBe("slot_taken");
		if (result.status === "slot_taken") {
			expect(result.alternatives.map((slot) => slot.getTime())).not.toContain(at(1, 9));
			expect(result.alternatives.length).toBeGreaterThan(0);
		}

		// At the same time: whichever goes second sees the other.
		for (const [day, hour] of [
			[1, 10],
			[2, 10],
			[3, 10],
			[4, 10],
		] as const) {
			const startMs = at(day, hour);
			const [held] = await Promise.all([hold(startMs), busyFrom(startMs)]);
			const [row] = await db
				.select({ before: sql<boolean>`true` })
				.from(appointments)
				.where(eq(appointments.startsAt, new Date(startMs)));
			expect(held.result.status).toBe(row ? "held" : "slot_taken");
		}

		// A hold that lapsed may not come back over a busy time either.
		clock.now = base + HOUR;
		const late = await hold(at(2, 11));
		if (late.result.status !== "held") throw new Error("Not held");
		clock.now += 20 * MINUTE;
		await busyFrom(at(2, 11));
		const code = mails.at(-1)?.subject.match(/\d{6}/)?.[0] ?? "";
		const verified = await late.who.booking.verify({
			holdId: late.result.holdId,
			holdToken: late.result.holdToken,
			code,
		});
		expect(verified.status).toBe("slot_taken");
	});

	it("leaves a confirmed appointment alone and shows the overlap in the agenda", async () => {
		const { id, token } = await book(at(1, 9));
		ics.body = external(at(1, 9, 15), at(1, 10));
		ics.etag = '"overlap"';
		await sync().linkIcs({ ...target(), address: `${files.origin("ics.test")}/private.ics` });
		const list = async () =>
			caller(owner).agenda.list({
				organizationId: org,
				from: new Date(at(0, 0)),
				to: new Date(at(6, 0)),
			});
		expect(await list()).toMatchObject([{ id, status: "confirmed", busyElsewhere: true }]);

		// The patient may move it, but not onto another busy time.
		const moved = await caller().booking.manage.reschedule({
			token,
			startsAt: new Date(at(1, 9, 30)),
		});
		expect(moved.status).toBe("slot_taken");
		await caller().booking.manage.reschedule({ token, startsAt: new Date(at(2, 9)) });
		expect(await list()).toMatchObject([{ id, busyElsewhere: false }]);
	});

	it("writes confirmed appointments without the patient, follows them, and never counts them", async () => {
		const before = await book(at(1, 9));
		const ids = await linkDav();
		const work = dav.calendars.get(WORK) as DavCalendar;
		await choose([ids.Travail], ids.Travail);
		// What was already booked is written too.
		const file = () => work.events.get(`${before.id}.ics`) ?? "";
		expect(file()).toContain(`UID:${before.id}@apercura.example`);
		expect(file()).toContain("SUMMARY:Rendez-vous\r\n");
		expect(file()).toContain(`DTSTART:${utc(at(1, 9))}`);
		for (const word of ["Alexis", "Synthetique", "Frottis", "example.test", "LOCATION"]) {
			expect(file(), word).not.toContain(word);
		}

		// Read back: it is ours, so it does not block nor overlap itself.
		await sync().refresh(target());
		expect(await db.$count(calendarBusy)).toBe(0);

		// Moved by the patient, then cancelled: the event follows, whatever is repeated.
		const job = () => {
			clock.now += MINUTE;
			return calendarSyncJob(db, clock.now);
		};
		await caller().booking.manage.reschedule({
			token: before.token,
			startsAt: new Date(at(2, 9)),
		});
		expect(await job()).toMatchObject({ writes: { sent: 1, failed: 0 } });
		expect(file()).toContain(`DTSTART:${utc(at(2, 9))}`);
		expect(await job()).toMatchObject({ writes: { sent: 0, failed: 0 } });
		expect(await slots()).toContain(at(1, 9));

		// The reason only once asked for.
		await choose([ids.Travail], ids.Travail, true);
		expect(file()).toContain("SUMMARY:Rendez-vous · Frottis");

		await caller().booking.manage.cancel({ token: before.token });
		await job();
		expect(work.events.size).toBe(0);

		// A hold or a request is not written: only what is confirmed.
		await hold(at(3, 9));
		expect(await job()).toMatchObject({ writes: { sent: 0, failed: 0 } });
		expect(work.events.size).toBe(0);
	});

	it("tries a failed write again, one at a time, and does not lose a change made meanwhile", async () => {
		const ids = await linkDav();
		await choose([ids.Travail], ids.Travail);
		const work = dav.calendars.get(WORK) as DavCalendar;
		const { id, token } = await book(at(1, 9));
		dav.outage = { status: 503 };
		clock.now += MINUTE;
		expect(await calendarSyncJob(db, clock.now)).toMatchObject({ writes: { sent: 0, failed: 1 } });
		const [row] = await db.select().from(calendarWrites);
		expect(row).toMatchObject({ status: "pending", attempts: 1, lastError: "SYNC_UNREACHABLE" });
		// Its turn has not come yet.
		expect(await calendarSyncJob(db, clock.now)).toMatchObject({ writes: { sent: 0, failed: 0 } });
		dav.outage = null;
		await caller().booking.manage.reschedule({ token, startsAt: new Date(at(2, 10)) });
		clock.now += 2 * MINUTE;
		// Two schedulers at once: one request.
		const runs = await Promise.all([
			calendarSyncJob(db, clock.now),
			calendarSyncJob(db, clock.now),
		]);
		const sent = runs.reduce((sum, run) => sum + (run?.writes?.sent ?? 0), 0);
		expect(sent).toBe(1);
		expect(work.events.get(`${id}.ics`)).toContain(`DTSTART:${utc(at(2, 10))}`);

		// Out of retries, then "refresh now".
		await db.update(calendarWrites).set({ status: "dead" });
		expect((await sync().status(target()))?.writes).toMatchObject({ enabled: true, failed: 1 });
		work.events.clear();
		await sync().refresh(target());
		await settle();
		expect(work.events.size).toBe(1);

		// Writing turned off: nothing more is sent, what is there stays.
		await choose([ids.Travail]);
		await caller().booking.manage.cancel({ token });
		clock.now += MINUTE;
		await calendarSyncJob(db, clock.now);
		expect(work.events.size).toBe(1);
		expect(await db.$count(calendarWrites)).toBe(0);
	});

	it("keeps the known busy times while the calendar fails, and tells the owner once", async () => {
		addEvent(WORK, external(at(4, 9), at(4, 10)));
		const ids = await linkDav();
		await choose([ids.Travail]);
		dav.outage = { status: 500 };
		const told = () => db.select().from(notifications).where(eq(notifications.organizationId, org));
		let attempts = 0;
		for (let minutes = 0; minutes < 23 * 60; minutes += 5) {
			clock.now = base + 15 * MINUTE + minutes * MINUTE;
			const result = await calendarSyncJob(db, clock.now);
			attempts += result?.reads?.failed ?? 0;
		}
		// Less and less often: 15, 15, 30, 60, 120, then 240 minutes.
		expect(attempts).toBe(10);
		expect(await slots()).not.toContain(at(4, 9));
		expect(await told()).toEqual([]);
		expect(await sync().status(target())).toMatchObject({
			failure: { code: "SYNC_UNREACHABLE" },
			busyTimes: 1,
		});

		for (const hours of [29, 34, 39]) {
			clock.now = base + hours * HOUR;
			await calendarSyncJob(db, clock.now);
		}
		expect(await told()).toMatchObject([
			{ userId: owner, kind: "calendar_sync_failed", params: {} },
		]);
		expect(await slots()).not.toContain(at(4, 9));

		expect(await sync().refresh(target())).toEqual({ failed: true });
		dav.outage = null;
		expect(await sync().refresh(target())).toEqual({ failed: false });
		expect(await sync().status(target())).toMatchObject({ failure: null });
		// Past busy times are deleted even if nothing is read again.
		await calendarSyncJob(db, at(4, 10));
		expect(await db.$count(calendarBusy)).toBe(0);
	});

	it("forgets everything when the calendar is removed, even during a reading", async () => {
		addEvent(WORK, external(at(1, 9), at(1, 10)));
		const ids = await linkDav();
		await choose([ids.Travail], ids.Travail);
		await book(at(2, 9));
		clock.now += 16 * MINUTE;
		addEvent(WORK, external(at(3, 9), at(3, 10)));
		await Promise.all([calendarSyncJob(db, clock.now), sync().unlink(target())]);
		for (const table of [calendarLinks, calendarBusy, calendarWrites]) {
			expect(await db.$count(table)).toBe(0);
		}
		expect(await sync().status(target())).toBeNull();
		expect(await slots()).toEqual(expect.arrayContaining([at(1, 9), at(3, 9)]));

		// So does a practice that closes or changes hands.
		await linkDav();
		await revokeOrganizationFeeds(db, org);
		expect(await db.$count(calendarLinks)).toBe(0);
	});
});
