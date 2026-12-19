/**
 * Opening hours and absences against a real, migrated database (DATABASE_URL_TEST): what the
 * owner may save and what is refused, what the public pages then read, the job that starts and
 * ends an absence on its day, the days it takes away from online booking, and what the account
 * export and the erasure make of them. Synthetic data only; skipped when the variable is unset.
 */
import { randomBytes, randomUUID } from "node:crypto";
import { createDb, type Database } from "@apercura/db";
import { member, organization, practitionerProfiles, user } from "@apercura/db/schema";
import { solveChallenge } from "altcha-lib";
import { deriveKey as sha } from "altcha-lib/algorithms/sha";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { isolatedDatabase } from "~/test/isolated-database";

const cache = vi.hoisted(() => ({
	tags: [] as string[],
	lives: [] as string[],
	expired: [] as string[],
}));
vi.mock("next/cache", () => ({
	cacheLife: (life: string) => cache.lives.push(life),
	cacheTag: (...tags: string[]) => cache.tags.push(...tags),
	revalidateTag: (tag: string) => cache.expired.push(tag),
}));

const url = process.env.DATABASE_URL_TEST;

process.env.FEATURE_BOOKING = "true";
process.env.ENCRYPTION_KEYS = `1:${randomBytes(32).toString("base64")}`;
process.env.ENCRYPTION_ACTIVE_KEY = "1";
process.env.BLIND_INDEX_KEY = randomBytes(32).toString("base64");
process.env.ALTCHA_HMAC_KEY = randomBytes(32).toString("base64");
process.env.APP_URL = "https://apercura.example";
process.env.MAIL_FROM = "Apercura <no-reply@apercura.example>";

const DAY = 86_400_000;

describe.skipIf(!url)("opening hours and absences (database)", { timeout: 30_000 }, async () => {
	const { createCallerFactory, createTRPCRouter } = await import("~/trpc/init");
	const { scheduleRouter } = await import("~/trpc/routers/schedule");
	const { calendarRouter } = await import("~/trpc/routers/calendar");
	const { agendaRouter } = await import("~/trpc/routers/agenda");
	const { bookingRouter } = await import("~/trpc/routers/booking");
	const { BROWSER_COOKIE } = await import("../booking/config");
	const { createProofChallenge, encodeProof } = await import("../booking/proof");
	const { deleteAccount, exportAccount } = await import("../account/service");
	const { memoryDriver } = await import("../storage");
	const { getPractitionerSchedule, getResultSchedules } = await import("../queries/schedule");
	const { ABSENCE_RETENTION_DAYS, refreshAbsences, refreshDatedHours } = await import("./job");
	const { readSchedules } = await import("./read");

	const router = createTRPCRouter({
		schedule: scheduleRouter,
		calendar: calendarRouter,
		agenda: agendaRouter,
		booking: bookingRouter,
	});
	const createCaller = createCallerFactory(router);

	let db: Database;
	// A database of its own: the job reads and purges the absences of every practitioner.
	const isolated = isolatedDatabase("schedule");
	const clock = { now: 0 };
	let next = 0;

	/** A claimed and published page with `offices` places, its owner and an assistant. */
	async function practice({ departmentCode = "75", offices = 1 } = {}) {
		next += 1;
		const label = `practice-${next}`;
		const sql = db.$client;
		const owner = `${label}-owner`;
		const assistant = `${label}-assistant`;
		await db.insert(user).values(
			[owner, assistant].map((id) => ({
				id,
				name: id,
				email: `${id}@example.test`,
				emailVerified: true,
			})),
		);
		await db.insert(organization).values({ id: label, name: `Cabinet ${next}`, slug: label });
		await db.insert(member).values([
			{ id: `${label}-m1`, organizationId: label, userId: owner, role: "owner" },
			{ id: `${label}-m2`, organizationId: label, userId: assistant, role: "assistant" },
		]);
		const [place] = await sql<{ id: number }[]>`
			INSERT INTO directory.places (kind, code, name, slug, department_code)
			VALUES ('commune', ${`S${next}`}, 'Exempleville', ${`exempleville-${next}`}, ${departmentCode})
			RETURNING id
		`;
		const [person] = await sql<{ id: number }[]>`
			INSERT INTO directory.practitioners (national_id, first_name, last_name, first_name_source,
				last_name_source, profession_code, listing_slug, slug, primary_place_id, claim_status,
				owner_org_id)
			VALUES (${`TEST${next}`}, 'Exemple', 'Martin', 'EXEMPLE', 'MARTIN', '10',
				'medecin-generaliste', ${`exemple-martin-${next}`}, ${place?.id ?? 0}, 'claimed', ${label})
			RETURNING id
		`;
		const id = person?.id ?? 0;
		const siteIds: number[] = [];
		for (let index = 0; index < offices; index += 1) {
			const [site] = await sql<{ id: number }[]>`
				INSERT INTO directory.sites (source, source_key, kind, name, address_line, postcode, place_id)
				VALUES ('owner', ${`${label}-${index}`}, 'office', ${`Cabinet ${index + 1}`},
					'1 rue de l’Exemple', '99999', ${place?.id ?? 0})
				RETURNING id
			`;
			await sql`
				INSERT INTO directory.activities (practitioner_id, site_id, source, source_key,
					practice_kind, is_primary)
				VALUES (${id}, ${site?.id ?? 0}, 'owner', ${`${label}-${index}`}, 'office', ${index === 0})
			`;
			siteIds.push(site?.id ?? 0);
		}
		await db.insert(practitionerProfiles).values({
			practitionerId: id,
			fees: { items: [{ label: "Consultation", amount: 30 }] },
			paymentMethods: ["card"],
			publishedAt: new Date(clock.now),
		});
		return { id, organizationId: label, owner, assistant, siteIds, siteId: siteIds[0] ?? 0 };
	}
	type Practice = Awaited<ReturnType<typeof practice>>;

	const caller = (userId: string | null) =>
		createCaller({
			headers: new Headers(
				userId ? {} : { cookie: `${BROWSER_COOKIE}=${randomBytes(24).toString("base64url")}` },
			),
			db: () => db,
			getSession: async () =>
				userId
					? {
							session: {
								id: `session-${userId}`,
								userId,
								expiresAt: new Date(Date.now() + 3_600_000),
								mfaVerifiedAt: new Date(),
							},
							user: {
								id: userId,
								email: `${userId}@example.test`,
								name: userId,
								emailVerified: true,
							},
						}
					: null,
			rateLimit: async () => true,
			resHeaders: new Headers(),
			defer: () => {},
			now: () => clock.now,
		});

	const codeOf = async (promise: Promise<unknown>) => {
		try {
			await promise;
			return "OK";
		} catch (error) {
			const { code, message } = error as { code?: string; message?: string };
			return message && !message.startsWith("[") ? message : (code ?? "ERROR");
		}
	};

	const absence = (of: Practice, values: Record<string, unknown> = {}) => ({
		organizationId: of.organizationId,
		id: null,
		siteId: null,
		startsOn: "2027-08-02",
		endsOn: "2027-08-20",
		note: null,
		blocksBooking: true,
		...values,
	});
	const hours = (of: Practice, values: Record<string, unknown> = {}) => ({
		organizationId: of.organizationId,
		siteId: of.siteId,
		week: { "1": [{ start: "09:00", end: "12:00" }] },
		byAppointmentOnly: false,
		note: null,
		...values,
	});
	const schedule = async (of: Practice) =>
		(await readSchedules(db.$client, [of.id], clock.now))[0] ?? null;
	const at = (iso: string) => {
		clock.now = Date.parse(iso);
	};

	beforeAll(async () => {
		const database = await isolated.create();
		db = createDb({ url: database, max: 20 });
		process.env.DATABASE_URL = database;
	}, 60_000);

	beforeEach(() => {
		// A Thursday, 12:00 in Paris.
		at("2027-07-15T10:00:00Z");
		cache.tags.length = 0;
		cache.lives.length = 0;
		cache.expired.length = 0;
	});

	afterAll(async () => {
		await db?.close();
		const { getSql } = await import("~/server/db");
		await getSql().end();
		await isolated.drop();
	}, 60_000);

	it("saves a week in order, shows it, and forgets it once it states nothing", async () => {
		const page = await practice();
		const owner = caller(page.owner);
		await owner.schedule.saveHours(
			hours(page, {
				week: {
					"3": [],
					"1": [
						{ start: "14:00", end: "24:00" },
						{ start: "09:00", end: "12:30" },
					],
				},
				byAppointmentOnly: true,
				note: "  Répondeur en dehors de ces heures.  ",
			}),
		);
		expect(await schedule(page)).toMatchObject({
			hours: [
				{
					siteId: page.siteId,
					week: {
						1: [
							{ start: "09:00", end: "12:30" },
							{ start: "14:00", end: "24:00" },
						],
					},
					byAppointmentOnly: true,
					note: "Répondeur en dehors de ces heures.",
				},
			],
			absences: [],
			awayUntil: null,
			changesWithDay: false,
		});
		expect(cache.expired).toEqual([`practitioner:${page.id}`, `schedule:${page.id}`]);

		await owner.schedule.saveHours(hours(page, { week: {} }));
		expect(await schedule(page)).toBeNull();
		const [left] = await db.$client`SELECT count(*)::integer AS n
			FROM directory.practitioner_opening_hours WHERE practitioner_id = ${page.id}`;
		expect(left?.n).toBe(0);
	});

	it("refuses what makes no sense, another practice's place, and who may not edit the page", async () => {
		const page = await practice();
		const other = await practice();
		const owner = caller(page.owner);
		const refused = (week: unknown) =>
			codeOf(owner.schedule.saveHours(hours(page, { week }) as never));
		expect(await refused({ "1": [{ start: "12:00", end: "09:00" }] })).not.toBe("OK");
		expect(
			await refused({
				"1": [
					{ start: "09:00", end: "12:00" },
					{ start: "11:00", end: "13:00" },
				],
			}),
		).not.toBe("OK");
		expect(await codeOf(owner.schedule.saveHours(hours(page, { note: "x".repeat(201) })))).not.toBe(
			"OK",
		);
		expect(await codeOf(owner.schedule.saveHours(hours(page, { note: "<b>Fermé</b>" })))).not.toBe(
			"OK",
		);
		expect(await codeOf(owner.schedule.saveHours(hours(page, { siteId: other.siteId })))).toBe(
			"NOT_FOUND",
		);
		expect(await codeOf(owner.schedule.saveAbsence(absence(page, { siteId: other.siteId })))).toBe(
			"NOT_FOUND",
		);

		// Another practice's owner, and an assistant of this one.
		const stranger = caller(other.owner);
		const assistant = caller(page.assistant);
		const { id } = await owner.schedule.saveAbsence(absence(page));
		for (const { schedule: api } of [stranger, assistant]) {
			expect(await codeOf(api.get({ organizationId: page.organizationId }))).toBe("FORBIDDEN");
			expect(await codeOf(api.saveHours(hours(page)))).toBe("FORBIDDEN");
			expect(await codeOf(api.saveAbsence(absence(page, { id })))).toBe("FORBIDDEN");
			expect(await codeOf(api.deleteAbsence({ organizationId: page.organizationId, id }))).toBe(
				"FORBIDDEN",
			);
		}
		// From their own practice, an absence of this one does not exist.
		expect(await codeOf(stranger.schedule.saveAbsence(absence(other, { id })))).toBe("NOT_FOUND");
		expect(
			await codeOf(stranger.schedule.deleteAbsence({ organizationId: other.organizationId, id })),
		).toBe("NOT_FOUND");
		expect((await schedule(page))?.absences).toHaveLength(1);
		expect(await schedule(other)).toBeNull();
	});

	it("adds, changes and deletes an absence, and refuses two over the same days and scope", async () => {
		const page = await practice({ offices: 2 });
		const owner = caller(page.owner);
		const { id } = await owner.schedule.saveAbsence(absence(page, { note: "Congés" }));
		const overlapping = absence(page, { startsOn: "2027-08-20", endsOn: "2027-08-25" });
		expect(await codeOf(owner.schedule.saveAbsence(overlapping))).toBe("OVERLAP");
		// The works of one place during the leave from both: another scope.
		const works = await owner.schedule.saveAbsence({ ...overlapping, siteId: page.siteId });
		expect(await codeOf(owner.schedule.saveAbsence({ ...overlapping, siteId: page.siteId }))).toBe(
			"OVERLAP",
		);
		// Its own days never stand in its way.
		await owner.schedule.saveAbsence(absence(page, { id, endsOn: "2027-08-22" }));
		expect(
			await codeOf(owner.schedule.saveAbsence(absence(page, { endsOn: "2027-08-01" }))),
		).not.toBe("OK");
		expect(
			await codeOf(owner.schedule.saveAbsence(absence(page, { endsOn: "2028-08-02" }))),
		).not.toBe("OK");
		expect(
			await codeOf(
				owner.schedule.saveAbsence(absence(page, { startsOn: "2027-07-01", endsOn: "2027-07-14" })),
			),
		).toBe("PAST");

		const data = await owner.schedule.get({ organizationId: page.organizationId });
		expect(data).toMatchObject({ published: true, hasAgenda: false, today: "2027-07-15" });
		expect(data.places.map((place) => place.name)).toEqual(["Cabinet 1", "Cabinet 2"]);
		expect(data.absences.map((item) => [item.id, item.endsOn, item.phase])).toEqual([
			[id, "2027-08-22", "announced"],
			[works.id, "2027-08-25", "scheduled"],
		]);

		await owner.schedule.deleteAbsence({ organizationId: page.organizationId, id });
		expect(
			await codeOf(owner.schedule.deleteAbsence({ organizationId: page.organizationId, id })),
		).toBe("NOT_FOUND");
		const left = await owner.schedule.get({ organizationId: page.organizationId });
		expect(left.absences.map((item) => item.id)).toEqual([works.id]);
	});

	it("keeps one of ten identical absences sent at once", async () => {
		const page = await practice();
		const owner = caller(page.owner);
		const answers = await Promise.all(
			Array.from({ length: 10 }, () => codeOf(owner.schedule.saveAbsence(absence(page)))),
		);
		expect(answers.filter((answer) => answer === "OK")).toHaveLength(1);
		expect(answers.filter((answer) => answer === "OVERLAP")).toHaveLength(9);
		expect((await schedule(page))?.absences).toHaveLength(1);
	});

	it("shows nothing of a page not claimed or not published, nor of a hidden place", async () => {
		const page = await practice({ offices: 2 });
		const owner = caller(page.owner);
		const [first, second] = page.siteIds as [number, number];
		await owner.schedule.saveHours(hours(page, { siteId: first }));
		await owner.schedule.saveHours(hours(page, { siteId: second }));
		await owner.schedule.saveAbsence(absence(page, { siteId: first }));
		const sql = db.$client;

		await sql`UPDATE directory.activities SET hidden = true WHERE site_id = ${first}`;
		expect(await schedule(page)).toMatchObject({ hours: [{ siteId: second }], absences: [] });
		// Still the owner's to edit.
		const data = await owner.schedule.get({ organizationId: page.organizationId });
		expect(data.places.map((place) => [place.siteId, place.hidden])).toEqual([
			[second, false],
			[first, true],
		]);
		await sql`UPDATE directory.activities SET hidden = false WHERE site_id = ${first}`;

		await sql`UPDATE directory.practitioner_profiles SET published_at = NULL
			WHERE practitioner_id = ${page.id}`;
		expect(await schedule(page)).toBeNull();
		await sql`UPDATE directory.practitioner_profiles SET published_at = now()
			WHERE practitioner_id = ${page.id}`;
		await sql`UPDATE directory.practitioners SET withheld_at = now() WHERE id = ${page.id}`;
		expect(await schedule(page)).toBeNull();
		await sql`UPDATE directory.practitioners SET withheld_at = NULL, claim_status = 'unclaimed'
			WHERE id = ${page.id}`;
		expect(await schedule(page)).toBeNull();
	});

	it("leaves the page's read model as it was", async () => {
		const page = await practice();
		const payload = async () => {
			await db.$client`SELECT directory.refresh_practitioner(${[page.id]}::integer[])`;
			const [row] = await db.$client<{ payload: string; hash: string }[]>`
				SELECT payload::text AS payload, content_hash AS hash FROM directory.practitioner_pages
				WHERE practitioner_id = ${page.id}
			`;
			return row;
		};
		const before = await payload();
		expect(before).toBeDefined();
		await caller(page.owner).schedule.saveHours(hours(page));
		await caller(page.owner).schedule.saveAbsence(absence(page));
		expect(await payload()).toEqual(before);
	});

	it("announces, starts and ends an absence on its day, once, in the place's time zone", async () => {
		const paris = await practice();
		const reunion = await practice({ departmentCode: "974" });
		for (const page of [paris, reunion]) {
			await caller(page.owner).schedule.saveAbsence(
				absence(page, { startsOn: "2027-08-16", endsOn: "2027-08-17" }),
			);
		}
		const ids = [paris.id, reunion.id];
		const tick = async (accepts = true) => {
			const sent: string[] = [];
			const result = await refreshAbsences(db, clock.now, async (tags) => {
				sent.push(...tags.filter((tag) => ids.some((id) => tag === `schedule:${id}`)));
				return accepts ? tags.length : tags.length - 1;
			});
			return { sent, result };
		};
		const tagOf = (page: Practice) => `schedule:${page.id}`;

		// 32 days ahead: nothing to announce.
		expect((await schedule(paris))?.absences).toEqual([]);
		expect((await tick()).sent).toEqual([]);

		// 30 days ahead, in Réunion first (UTC+4; Paris is at UTC+2).
		at("2027-07-16T20:30:00Z");
		expect((await tick()).sent).toEqual([tagOf(reunion)]);
		expect((await schedule(reunion))?.absences).toMatchObject([{ phase: "announced" }]);
		expect((await schedule(paris))?.absences).toEqual([]);
		at("2027-07-16T22:30:00Z");
		expect((await tick()).sent).toEqual([tagOf(paris)]);
		expect((await tick()).sent).toEqual([]);

		// The first day. An app that did not take every tag is asked again.
		at("2027-08-15T22:30:00Z");
		expect((await tick(false)).sent).toEqual([tagOf(paris), tagOf(reunion)]);
		expect((await tick()).sent).toEqual([tagOf(paris), tagOf(reunion)]);
		expect((await tick()).result).toMatchObject({ changed: 0, revalidated: 0 });
		expect(await schedule(paris)).toMatchObject({
			absences: [{ phase: "running" }],
			awayUntil: "2027-08-17",
		});

		// The day after the last one.
		at("2027-08-17T21:30:00Z");
		expect((await tick()).sent).toEqual([tagOf(reunion)]);
		at("2027-08-17T22:30:00Z");
		expect((await tick()).sent).toEqual([tagOf(paris)]);
		expect(await schedule(paris)).toMatchObject({ absences: [], awayUntil: null });

		// Kept for the owner's export, then deleted.
		const rows = async () => {
			const [row] = await db.$client`SELECT count(*)::integer AS n
				FROM directory.practitioner_absences WHERE practitioner_id = ANY (${ids}::integer[])`;
			return row?.n;
		};
		at("2027-08-17T12:00:00Z");
		clock.now += ABSENCE_RETENTION_DAYS * DAY;
		await tick();
		expect(await rows()).toBe(2);
		clock.now += DAY;
		await tick();
		expect(await rows()).toBe(0);
	});

	it("caches a schedule for long only when no day changes it", async () => {
		const page = await practice({ offices: 2 });
		const owner = caller(page.owner);
		const payload = { id: page.id, claimStatus: "claimed", profile: {} } as never;
		const read = async () => {
			cache.tags.length = 0;
			cache.lives.length = 0;
			const shown = await getPractitionerSchedule(payload);
			return { shown, lives: [...cache.lives], tags: [...cache.tags] };
		};
		// The cached readers take the real clock.
		const day = (offset: number) => new Date(Date.now() + offset * DAY).toISOString().slice(0, 10);
		clock.now = Date.now();
		expect(await getPractitionerSchedule({ ...(payload as object), profile: null } as never)).toBe(
			null,
		);
		expect(cache.tags).toEqual([]);

		await owner.schedule.saveHours(hours(page));
		const stated = await read();
		// The days by date move on at the place's next midnight: never cached past it.
		const [life] = stated.lives as unknown as { revalidate: number; expire: number }[];
		expect(life?.expire).toBeGreaterThanOrEqual(3_600);
		expect(life?.expire).toBeLessThanOrEqual(25 * 3_600);
		expect(stated.tags).toContain(`schedule:${page.id}`);

		// Away from one place, then from both.
		const { id } = await owner.schedule.saveAbsence(
			absence(page, { siteId: page.siteId, startsOn: day(-3), endsOn: day(3) }),
		);
		const [away] = (await read()).lives as unknown as { revalidate: number; expire: number }[];
		expect(away?.revalidate).toBeLessThanOrEqual(3_600);
		cache.tags.length = 0;
		expect(await getResultSchedules([page.id])).toEqual({});
		expect(cache.tags).toContain(`schedule:${page.id}`);
		await owner.schedule.saveAbsence(
			absence(page, { id, startsOn: day(-3), endsOn: day(3), siteId: null }),
		);
		expect(await getResultSchedules([page.id])).toEqual({
			[page.id]: { awayUntil: day(3), newPatients: [] },
		});
	});

	it("prints the next 14 days by date: holidays, exceptions over them, absences over both", async () => {
		// Monday 20 December 2027, in Paris and in Strasbourg.
		at("2027-12-20T10:00:00Z");
		const page = await practice();
		const alsace = await practice({ departmentCode: "67" });
		const owner = caller(page.owner);
		const week = Object.fromEntries(
			["1", "2", "3", "4", "5", "6"].map((weekday) => [
				weekday,
				weekday === "6"
					? [{ start: "09:00", end: "12:00", kind: "walk_in" }]
					: [{ start: "09:00", end: "12:00" }],
			]),
		);
		await owner.schedule.saveHours(hours(page, { week }));
		await caller(alsace.owner).schedule.saveHours(hours(alsace, { week }));
		const days = async (of: Practice) =>
			Object.fromEntries(
				((await schedule(of))?.hours[0]?.days ?? []).map((day) => [day.date, day]),
			);

		let shown = await days(page);
		expect(Object.keys(shown)).toHaveLength(14);
		expect(Object.keys(shown)[0]).toBe("2027-12-20");
		expect(Object.keys(shown).at(-1)).toBe("2028-01-02");
		expect(shown["2027-12-20"]).toMatchObject({ status: "open", weekday: 1 });
		expect(shown["2027-12-25"]).toMatchObject({ status: "holiday", holiday: "christmas" });
		expect(shown["2027-12-26"]).toMatchObject({ status: "closed", holiday: null });
		expect(shown["2028-01-01"]).toMatchObject({ status: "holiday", holiday: "new_year" });
		expect((await days(alsace))["2027-12-26"]).toMatchObject({
			status: "holiday",
			holiday: "st_stephen",
		});

		// Special hours on a holiday, a day closed, then an absence over it.
		const exception = (values: Record<string, unknown>) => ({
			organizationId: page.organizationId,
			id: null,
			siteId: page.siteId,
			day: "",
			ranges: [],
			note: null,
			...values,
		});
		await owner.schedule.saveException(
			exception({
				day: "2027-12-25",
				ranges: [{ start: "10:00", end: "12:00", kind: "video" }],
				note: "Garde",
			}),
		);
		await owner.schedule.saveException(exception({ day: "2027-12-22", note: "Formation" }));
		shown = await days(page);
		expect(shown["2027-12-25"]).toMatchObject({
			status: "exception",
			holiday: "christmas",
			ranges: [{ start: "10:00", end: "12:00", kind: "video" }],
			note: "Garde",
		});
		expect(shown["2027-12-22"]).toMatchObject({
			status: "exception",
			ranges: [],
			note: "Formation",
		});
		await owner.schedule.saveAbsence(
			absence(page, { startsOn: "2027-12-22", endsOn: "2027-12-23", note: "Congés" }),
		);
		shown = await days(page);
		expect(shown["2027-12-22"]).toMatchObject({ status: "absent", ranges: [], note: "Congés" });
		expect(shown["2027-12-23"]).toMatchObject({ status: "absent" });

		// Open on holidays as any other day.
		await owner.schedule.saveHours(hours(page, { week, closesOnHolidays: false }));
		shown = await days(page);
		expect(shown["2028-01-01"]).toMatchObject({
			status: "open",
			holiday: "new_year",
			ranges: [{ start: "09:00", end: "12:00", kind: "walk_in" }],
		});

		// The day moves on at midnight in the place's time zone, not in UTC.
		at("2027-12-20T23:30:00Z");
		expect(Object.keys(await days(page))[0]).toBe("2027-12-21");
		expect((await schedule(page))?.daysUntil).toBe(Date.parse("2027-12-21T23:00:00Z"));
	});

	it("keeps special hours a day at a place, from today to a year ahead", async () => {
		const page = await practice({ offices: 2 });
		const other = await practice();
		const owner = caller(page.owner);
		const exception = (values: Record<string, unknown> = {}) => ({
			organizationId: page.organizationId,
			id: null,
			siteId: page.siteId,
			day: "2027-07-20",
			ranges: [],
			note: null,
			...values,
		});
		const { id } = await owner.schedule.saveException(exception());
		expect(await codeOf(owner.schedule.saveException(exception()))).toBe("OVERLAP");
		// The same day at the other place is another exception.
		await owner.schedule.saveException(exception({ siteId: page.siteIds[1] }));
		expect(await codeOf(owner.schedule.saveException(exception({ day: "2027-07-14" })))).toBe(
			"PAST",
		);
		expect(await codeOf(owner.schedule.saveException(exception({ day: "2028-07-20" })))).toBe(
			"TOO_FAR",
		);
		expect(await codeOf(owner.schedule.saveException(exception({ siteId: other.siteId })))).toBe(
			"NOT_FOUND",
		);
		expect(
			await codeOf(
				owner.schedule.saveException(
					exception({
						day: "2027-07-21",
						ranges: [
							{ start: "09:00", end: "12:00" },
							{ start: "11:00", end: "13:00" },
						],
					}),
				),
			),
		).not.toBe("OK");
		expect(
			await codeOf(caller(page.assistant).schedule.saveException(exception({ day: "2027-07-22" }))),
		).toBe("FORBIDDEN");
		expect(
			await codeOf(
				caller(other.owner).schedule.deleteException({
					organizationId: other.organizationId,
					id,
				}),
			),
		).toBe("NOT_FOUND");

		// Moved to another day; listed in the editor, soonest first.
		await owner.schedule.saveException(
			exception({ id, day: "2027-07-19", ranges: [{ start: "14:00", end: "16:00" }] }),
		);
		const data = await owner.schedule.get({ organizationId: page.organizationId });
		expect(data.places[0]).toMatchObject({
			closesOnHolidays: true,
			knowsHolidays: true,
			today: "2027-07-15",
			exceptions: [{ id, day: "2027-07-19", ranges: [{ start: "14:00", end: "16:00" }] }],
		});

		// A place's hours stating nothing stay while they hold an exception, and go with them.
		await owner.schedule.saveHours(hours(page, { week: {} }));
		const count = async () => {
			const [row] = await db.$client<{ n: number }[]>`SELECT count(*)::integer AS n
				FROM directory.practitioner_opening_hours WHERE practitioner_id = ${page.id}`;
			return row?.n;
		};
		expect(await count()).toBe(2);
		await owner.schedule.deleteException({ organizationId: page.organizationId, id });
		await owner.schedule.saveHours(hours(page, { week: {} }));
		expect(await count()).toBe(1);
	});

	it("expires the pages that print days by date at each place's midnight, once", async () => {
		const paris = await practice();
		const reunion = await practice({ departmentCode: "974" });
		for (const page of [paris, reunion]) await caller(page.owner).schedule.saveHours(hours(page));
		const ids = [paris.id, reunion.id];
		const tick = async (accepts = true) => {
			const sent: string[] = [];
			await refreshDatedHours(db, clock.now, async (tags) => {
				sent.push(...tags.filter((tag) => ids.some((id) => tag === `schedule:${id}`)));
				return accepts ? tags.length : tags.length - 1;
			});
			return sent;
		};
		// The first run tells every page; the next ones nothing until a day begins.
		expect((await tick()).sort()).toEqual(
			[`schedule:${paris.id}`, `schedule:${reunion.id}`].sort(),
		);
		expect(await tick()).toEqual([]);
		// Midnight in Réunion (UTC+4), then in Paris (UTC+2).
		at("2027-07-15T20:30:00Z");
		expect(await tick()).toEqual([`schedule:${reunion.id}`]);
		at("2027-07-15T22:30:00Z");
		// An app that did not take every tag is asked again.
		expect(await tick(false)).toEqual([`schedule:${paris.id}`]);
		expect(await tick()).toEqual([`schedule:${paris.id}`]);
		expect(await tick()).toEqual([]);
	});

	it("offers and accepts no appointment on the days of an absence that closes booking", async () => {
		const page = await practice({ offices: 2 });
		const owner = caller(page.owner);
		const { organizationId } = page;
		// Monday 2 August 2027, 08:00 in Paris.
		at("2027-08-02T06:00:00Z");
		const { id: calendarId } = await owner.calendar.create({
			organizationId,
			practitionerId: page.id,
			siteId: page.siteId,
			withPresets: true,
			locale: "fr",
			settings: { minNoticeMin: 60, stepMin: 30, horizonDays: 60, cancellationCutoffMin: 1440 },
		});
		await owner.calendar.replaceRules({
			organizationId,
			calendarId,
			rules: [1, 2, 3, 4, 5].map((weekday) => ({ weekday, startTime: "09:00", endTime: "10:00" })),
		});
		await owner.calendar.setStatus({ organizationId, calendarId, status: "open" });
		const [calendar] = await owner.calendar.list({ organizationId });
		const typeId = calendar?.types[0]?.id ?? "";

		const patient = caller(null);
		const slots = async () =>
			(await patient.booking.slots({ calendarId, typeId, fromDate: "2027-08-02", days: 7 })).slots;
		const daysOf = (found: Date[]) => [
			...new Set(found.map((slot) => slot.toISOString().slice(0, 10))),
		];
		const hold = async (startsAt: Date) => {
			const challenge = await createProofChallenge(
				{ algorithm: "SHA-256", cost: 1, counterMin: 1, counterMax: 30, ttlSeconds: 600 },
				Date.now(),
			);
			const solution = await solveChallenge({ challenge, deriveKey: sha });
			if (!solution) throw new Error("Proof of work not solved");
			return patient.booking.hold({
				calendarId,
				typeId,
				startsAt,
				patient: {
					firstName: "Alexis",
					lastName: "Synthetique",
					email: `alexis-${randomUUID()}@example.test`,
					phone: "06 12 34 56 00",
					isNew: true,
				},
				locale: "fr",
				idempotencyKey: randomUUID(),
				altcha: encodeProof(challenge, solution),
			});
		};

		const before = await slots();
		expect(daysOf(before)).toEqual([
			"2027-08-02",
			"2027-08-03",
			"2027-08-04",
			"2027-08-05",
			"2027-08-06",
		]);
		const wednesday = before.find((slot) => slot.toISOString().startsWith("2027-08-04"));
		if (!wednesday) throw new Error("No slot on Wednesday");
		const nextFree = async () => {
			const [row] = await db.$client<{ day: string | null }[]>`
				SELECT (next_free_at AT TIME ZONE 'Europe/Paris')::date::text AS day
				FROM directory.practitioners WHERE id = ${page.id}`;
			return row?.day;
		};

		// An appointment the practice already took on one of the days stays.
		const booked = await owner.agenda.create({
			organizationId,
			calendarId,
			typeId,
			startsAt: new Date(wednesday.getTime() + 4 * 3_600_000),
			patient: {
				firstName: "Alexis",
				lastName: "Synthetique",
				email: null,
				phone: null,
				homeAddress: null,
			},
			locale: "fr",
			idempotencyKey: randomUUID(),
		});
		expect(booked.status).not.toBe("slot_taken");

		const days = { startsOn: "2027-08-02", endsOn: "2027-08-05" };
		const { id } = await owner.schedule.saveAbsence(absence(page, days));
		expect(daysOf(await slots())).toEqual(["2027-08-06"]);
		expect(await nextFree()).toBe("2027-08-06");
		// A link kept from before, or a forged request: the time is refused where it is checked.
		expect(await codeOf(hold(wednesday))).not.toBe("OK");
		const data = await owner.schedule.get({ organizationId });
		expect(data.hasAgenda).toBe(true);
		expect(data.absences).toMatchObject([
			{ id, appointments: 1, firstAppointmentOn: "2027-08-04", phase: "running" },
		]);

		// At the other place only, or with booking left open: the times are back.
		await owner.schedule.saveAbsence(absence(page, { ...days, id, siteId: page.siteIds[1] }));
		expect(await slots()).toEqual(before);
		await owner.schedule.saveAbsence(absence(page, { ...days, id, blocksBooking: false }));
		expect(await slots()).toEqual(before);

		await owner.schedule.saveAbsence(absence(page, { ...days, id }));
		expect(daysOf(await slots())).toEqual(["2027-08-06"]);
		await owner.schedule.deleteAbsence({ organizationId, id });
		expect(await slots()).toEqual(before);
		expect(await nextFree()).toBe("2027-08-02");

		// A day the opening hours close leaves booking too; special hours change nothing in it.
		const closed = await owner.schedule.saveException({
			organizationId,
			id: null,
			siteId: page.siteId,
			day: "2027-08-04",
			ranges: [],
			note: null,
		});
		expect(daysOf(await slots())).toEqual(["2027-08-02", "2027-08-03", "2027-08-05", "2027-08-06"]);
		expect(await codeOf(hold(wednesday))).not.toBe("OK");
		await owner.schedule.saveException({
			organizationId,
			id: closed.id,
			siteId: page.siteId,
			day: "2027-08-04",
			ranges: [{ start: "15:00", end: "16:00" }],
			note: null,
		});
		expect(await slots()).toEqual(before);
		await owner.schedule.deleteException({ organizationId, id: closed.id });
		expect(await hold(wednesday)).toMatchObject({ status: "held" });
	});

	it("goes with the account: in its export, then deleted with the page's content", async () => {
		const page = await practice();
		const owner = caller(page.owner);
		await owner.schedule.saveHours(hours(page, { note: "Sonner deux fois." }));
		await owner.schedule.saveAbsence(absence(page, { note: "Congés" }));
		await owner.schedule.saveException({
			organizationId: page.organizationId,
			id: null,
			siteId: page.siteId,
			day: "2027-07-20",
			ranges: [],
			note: "Inventaire",
		});
		const exported = await exportAccount(db, page.owner);
		expect(JSON.stringify(exported)).toContain("Sonner deux fois.");
		expect(JSON.stringify(exported)).toContain("Congés");
		expect(JSON.stringify(exported)).toContain("Inventaire");

		// The colleague who typed an absence leaves; the absence stays.
		await db.$client`UPDATE directory.practitioner_absences SET created_by = ${page.assistant}
			WHERE practitioner_id = ${page.id}`;
		await db.delete(user).where(eq(user.id, page.assistant));
		expect((await schedule(page))?.absences).toHaveLength(1);

		await deleteAccount(db, memoryDriver(), {
			userId: page.owner,
			practices: { [page.organizationId]: { kind: "close" } },
			nowMs: clock.now,
		});
		for (const table of [
			"practitioner_opening_hours",
			"practitioner_hours_exceptions",
			"practitioner_absences",
		]) {
			const [row] = await db.$client.unsafe(
				`SELECT count(*)::integer AS n FROM directory.${table} WHERE practitioner_id = ${page.id}`,
			);
			expect(row?.n, table).toBe(0);
		}
	});
});
