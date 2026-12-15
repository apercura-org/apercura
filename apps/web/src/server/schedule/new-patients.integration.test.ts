/**
 * "Takes new patients" against a real, migrated database (DATABASE_URL_TEST): what an owner may
 * state and what is refused, what the public pages and the search then read, the 90 days a
 * statement is shown, the reminder sent once before them, and what the account export and the
 * erasure make of it. Synthetic data only; skipped when the variable is unset.
 */
import { randomBytes } from "node:crypto";
import { createDb, type Database } from "@apercura/db";
import { member, organization, practitionerProfiles, user } from "@apercura/db/schema";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { isolatedDatabase } from "~/test/isolated-database";
import type { NewPatientsReminder } from "./new-patients-job";

const cache = vi.hoisted(() => ({ tags: [] as string[], lives: [] as unknown[] }));
vi.mock("next/cache", () => ({
	cacheLife: (life: unknown) => cache.lives.push(life),
	cacheTag: (...tags: string[]) => cache.tags.push(...tags),
	revalidateTag: () => {},
}));

const url = process.env.DATABASE_URL_TEST;

process.env.FEATURE_BOOKING = "true";
process.env.ENCRYPTION_KEYS = `1:${randomBytes(32).toString("base64")}`;
process.env.ENCRYPTION_ACTIVE_KEY = "1";
process.env.BLIND_INDEX_KEY = randomBytes(32).toString("base64");
process.env.ALTCHA_HMAC_KEY = randomBytes(32).toString("base64");
process.env.APP_URL = "https://apercura.example";
process.env.MAIL_FROM = "Apercura <no-reply@apercura.example>";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

describe.skipIf(!url)("new patients (database)", { timeout: 30_000 }, async () => {
	const { createCallerFactory, createTRPCRouter } = await import("~/trpc/init");
	const { scheduleRouter } = await import("~/trpc/routers/schedule");
	const { deleteAccount, exportAccount } = await import("../account/service");
	const { memoryDriver } = await import("../storage");
	const { getPractitionerSchedule, getResultSchedules } = await import("../queries/schedule");
	const { countNewPatientsStated, searchPractitioners } = await import("../queries/search");
	const { searchOutcome } = await import("../search-outcome");
	const { refreshNewPatients } = await import("./new-patients-job");
	const { readSchedules } = await import("./read");

	const createCaller = createCallerFactory(createTRPCRouter({ schedule: scheduleRouter }));

	let db: Database;
	// A database of its own: the job reads the statements of every practitioner.
	const isolated = isolatedDatabase("new_patients");
	const clock = { now: 0 };
	let next = 0;

	async function town(name: string, country = "FR") {
		next += 1;
		const [place] = await db.$client<{ id: number }[]>`
			INSERT INTO directory.places (country, kind, code, name, slug, department_code)
			VALUES (${country}, 'commune', ${`N${next}`}, ${name}, ${`town-${next}`}, '75')
			RETURNING id
		`;
		return place?.id ?? 0;
	}

	/** A published page with a place in each of `towns`, its owner and an assistant. */
	async function practice(
		input: {
			towns?: number[];
			listingSlug?: string;
			lastName?: string;
			country?: string;
			modeCode?: string;
		} = {},
	) {
		const { listingSlug = "medecin-generaliste", lastName = "Martin", country = "FR" } = input;
		const towns = input.towns ?? [await town("Exempleville", country)];
		next += 1;
		const label = `np-${next}`;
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
		const [person] = await sql<{ id: number }[]>`
			INSERT INTO directory.practitioners (country, national_id, first_name, last_name,
				first_name_source, last_name_source, profession_code, listing_slug, slug,
				primary_place_id, claim_status, owner_org_id, status)
			VALUES (${country}, ${`TEST${next}`}, 'Exemple', ${lastName}, 'EXEMPLE', ${lastName}, '10',
				${listingSlug}, ${`exemple-${next}`}, ${towns[0] ?? 0}, 'claimed', ${label}, 'active')
			RETURNING id
		`;
		const id = person?.id ?? 0;
		const siteIds: number[] = [];
		for (const [index, placeId] of towns.entries()) {
			const [site] = await sql<{ id: number }[]>`
				INSERT INTO directory.sites (source, source_key, kind, name, address_line, postcode,
					place_id, country_code, location)
				VALUES ('owner', ${`${label}-${index}`}, 'office', ${`Cabinet ${index + 1}`},
					'1 rue de l’Exemple', '99999', ${placeId}, ${country},
					ST_SetSRID(ST_MakePoint(${2 + index}, 48), 4326)::geography)
				RETURNING id
			`;
			await sql`
				INSERT INTO directory.activities (practitioner_id, site_id, source, source_key,
					practice_kind, is_primary, mode_code)
				VALUES (${id}, ${site?.id ?? 0}, 'owner', ${`${label}-${index}`}, 'office',
					${index === 0}, ${input.modeCode ?? null})
			`;
			siteIds.push(site?.id ?? 0);
		}
		await db.insert(practitionerProfiles).values({
			practitionerId: id,
			fees: { items: [{ label: "Consultation", amount: 30 }] },
			paymentMethods: ["card"],
			publishedAt: new Date(clock.now),
		});
		await sql`SELECT directory.refresh_practitioner(${[id]}::integer[])`;
		return { id, organizationId: label, owner, assistant, siteIds, siteId: siteIds[0] ?? 0 };
	}
	type Practice = Awaited<ReturnType<typeof practice>>;

	const caller = (userId: string) =>
		createCaller({
			headers: new Headers(),
			db: () => db,
			getSession: async () => ({
				session: {
					id: `session-${userId}`,
					userId,
					expiresAt: new Date(Date.now() + HOUR),
					mfaVerifiedAt: new Date(),
				},
				user: { id: userId, email: `${userId}@example.test`, name: userId, emailVerified: true },
			}),
			rateLimit: async () => true,
			resHeaders: new Headers(),
			defer: () => {},
			now: () => clock.now,
		}).schedule;

	const codeOf = async (promise: Promise<unknown>) => {
		try {
			await promise;
			return "OK";
		} catch (error) {
			const { code, message } = error as { code?: string; message?: string };
			return message && !message.startsWith("[") ? message : (code ?? "ERROR");
		}
	};

	const statement = (of: Practice, values: Record<string, unknown> = {}) => ({
		organizationId: of.organizationId,
		siteId: of.siteId,
		status: "open" as const,
		asFamilyDoctor: null,
		...values,
	});
	const stated = async (of: Practice) =>
		(await readSchedules(db.$client, [of.id], clock.now))[0]?.newPatients ?? [];

	beforeAll(async () => {
		const database = await isolated.create();
		db = createDb({ url: database, max: 20 });
		process.env.DATABASE_URL = database;
	}, 60_000);

	beforeEach(async () => {
		clock.now = Date.parse("2027-07-15T10:00:00Z");
		cache.tags.length = 0;
		cache.lives.length = 0;
		await db.$client`DELETE FROM directory.practitioner_new_patients`;
	});

	afterAll(async () => {
		await db?.close();
		const { getSql } = await import("~/server/db");
		await getSql().end();
		await isolated.drop();
	}, 60_000);

	it("states it place by place, with its day, and forgets it once withdrawn", async () => {
		const page = await practice({ towns: [await town("Ici"), await town("Là")] });
		const [first, second] = page.siteIds as [number, number];
		const owner = caller(page.owner);
		await owner.saveNewPatients(statement(page, { siteId: second, asFamilyDoctor: true }));
		expect(await stated(page)).toEqual([
			{ siteId: second, status: "open", asFamilyDoctor: true, statedOn: "2027-07-15" },
		]);
		await owner.saveNewPatients(statement(page, { siteId: first, status: "waiting_list" }));
		expect((await stated(page)).map((item) => [item.siteId, item.status])).toEqual([
			[first, "waiting_list"],
			[second, "open"],
		]);

		const data = await owner.get({ organizationId: page.organizationId });
		expect(data).toMatchObject({ statesNewPatients: true, statesFamilyDoctor: true });
		expect(data.places.map((place) => place.newPatients)).toMatchObject([
			{ status: "waiting_list", shownUntil: "2027-10-13", lapsed: false },
			{ status: "open", asFamilyDoctor: true, statedOn: "2027-07-15" },
		]);

		await owner.saveNewPatients(statement(page, { siteId: first, status: null }));
		expect((await stated(page)).map((item) => item.siteId)).toEqual([second]);
		// A place its owner hides says nothing, nor a page no longer published.
		await db.$client`UPDATE directory.activities SET hidden = true WHERE site_id = ${second}`;
		expect(await stated(page)).toEqual([]);
		await db.$client`UPDATE directory.activities SET hidden = false WHERE site_id = ${second}`;
		await db.$client`UPDATE directory.practitioner_profiles SET published_at = NULL
			WHERE practitioner_id = ${page.id}`;
		expect(await stated(page)).toEqual([]);
	});

	it("refuses who may not edit the page, another practice's place, and what does not apply", async () => {
		const page = await practice();
		const other = await practice({ listingSlug: "chirurgien-dentiste" });
		for (const userId of [other.owner, page.assistant]) {
			expect(await codeOf(caller(userId).saveNewPatients(statement(page)))).toBe("FORBIDDEN");
		}
		const owner = caller(page.owner);
		expect(await codeOf(owner.saveNewPatients(statement(page, { siteId: other.siteId })))).toBe(
			"NOT_FOUND",
		);
		// "As their family doctor" only goes with yes, and only for a general practitioner.
		expect(
			await codeOf(
				owner.saveNewPatients(statement(page, { status: "closed", asFamilyDoctor: true })),
			),
		).not.toBe("OK");
		expect(
			await codeOf(
				caller(other.owner).saveNewPatients(statement(other, { asFamilyDoctor: false })),
			),
		).toBe("NOT_APPLICABLE");
		// A pharmacy holds no list of patients; Slovenia's insurer publishes the fact itself.
		for (const refused of [
			await practice({ listingSlug: "pharmacie" }),
			await practice({ country: "SI", listingSlug: "druzinski-zdravnik" }),
		]) {
			const theirs = caller(refused.owner);
			expect(await codeOf(theirs.saveNewPatients(statement(refused)))).toBe("NOT_APPLICABLE");
			expect((await theirs.get({ organizationId: refused.organizationId })).statesNewPatients).toBe(
				false,
			);
		}
		const [row] = await db.$client`
			SELECT count(*)::integer AS n FROM directory.practitioner_new_patients`;
		expect(row?.n).toBe(0);
	});

	it("keeps one statement of ten sent at once", async () => {
		const page = await practice();
		const answers = await Promise.all(
			Array.from({ length: 10 }, (_, index) =>
				codeOf(
					caller(page.owner).saveNewPatients(
						statement(page, { status: index % 2 ? "open" : "closed" }),
					),
				),
			),
		);
		expect(new Set(answers)).toEqual(new Set(["OK"]));
		expect(await stated(page)).toHaveLength(1);
	});

	it("leaves the page's read model as it was", async () => {
		const page = await practice();
		const payload = async () => {
			await db.$client`SELECT directory.refresh_practitioner(${[page.id]}::integer[])`;
			const [row] = await db.$client`
				SELECT payload::text AS payload, content_hash AS hash FROM directory.practitioner_pages
				WHERE practitioner_id = ${page.id}`;
			return row;
		};
		const before = await payload();
		expect(before).toBeDefined();
		await caller(page.owner).saveNewPatients(statement(page));
		expect(await payload()).toEqual(before);
	});

	it("warns when the place's open agenda does the opposite, and changes neither", async () => {
		const page = await practice();
		const owner = caller(page.owner);
		const disagrees = async () =>
			(await owner.get({ organizationId: page.organizationId })).places[0]?.agendaDisagrees;
		const agenda = async (accepts: boolean, status: string) => {
			await db.$client`DELETE FROM care.calendars WHERE practitioner_id = ${page.id}`;
			await db.$client`
				INSERT INTO care.calendars (organization_id, practitioner_id, site_id, time_zone, status,
					accepts_new_patients)
				VALUES (${page.organizationId}, ${page.id}, ${page.siteId}, 'Europe/Paris', ${status},
					${accepts})`;
		};
		await agenda(true, "open");
		expect(await disagrees()).toBe(false);
		await owner.saveNewPatients(statement(page, { status: "closed" }));
		expect(await disagrees()).toBe(true);
		await agenda(false, "open");
		expect(await disagrees()).toBe(false);
		await owner.saveNewPatients(statement(page));
		expect(await disagrees()).toBe(true);
		const [calendar] = await db.$client`
			SELECT accepts_new_patients AS accepts FROM care.calendars
			WHERE practitioner_id = ${page.id}`;
		expect(calendar?.accepts).toBe(false);
		// An agenda that takes no booking says nothing to anyone.
		await agenda(false, "draft");
		expect(await disagrees()).toBe(false);
	});

	it("is shown 90 days, its owner told once two weeks before, and withdrawn by the job", async () => {
		const page = await practice({ towns: [await town("Ici"), await town("Là")] });
		const [first, second] = page.siteIds as [number, number];
		const owner = caller(page.owner);
		await owner.saveNewPatients(statement(page, { siteId: first }));
		const start = clock.now;
		clock.now = start + 2 * DAY;
		await owner.saveNewPatients(statement(page, { siteId: second, status: "closed" }));

		const sent: NewPatientsReminder[] = [];
		const tick = async (options: { mail?: boolean; app?: boolean } = {}) => {
			const tags: string[] = [];
			sent.length = 0;
			const result = await refreshNewPatients(db, clock.now, {
				revalidate: async (all) => {
					tags.push(...all);
					return options.app === false ? 0 : all.length;
				},
				send: async (reminder) => {
					if (options.mail === false) throw new Error("SMTP down");
					sent.push(reminder);
				},
			});
			return { result, tags };
		};

		// Roles are a list in one column.
		await db.$client`UPDATE directory.member SET role = 'admin, owner'
			WHERE organization_id = ${page.organizationId} AND role = 'owner'`;
		clock.now = start + 76 * DAY - HOUR;
		expect((await tick()).result).toEqual({ reminded: 0, failed: 0, lapsed: 0, revalidated: 0 });

		// Two weeks before: a mail that fails is tried again, one that left is not.
		clock.now = start + 76 * DAY;
		const error = vi.spyOn(console, "error").mockImplementation(() => {});
		expect((await tick({ mail: false })).result).toMatchObject({ reminded: 0, failed: 1 });
		expect(String(error.mock.calls[0]?.[0])).not.toContain("example.test");
		error.mockRestore();
		expect((await tick()).result).toMatchObject({ reminded: 1, failed: 0 });
		expect(sent).toEqual([
			{
				to: `${page.owner}@example.test`,
				name: page.owner,
				locale: "fr",
				statedOn: "2027-07-15",
				shownUntil: "2027-10-13",
			},
		]);
		expect((await tick()).result.reminded).toBe(0);
		// Two runs at once tell the owner of the other place once.
		clock.now = start + 78 * DAY;
		const both = await Promise.all([tick(), tick()]);
		expect(both.reduce((sum, { result }) => sum + result.reminded, 0)).toBe(1);

		// Confirmed: shown from today again, and its owner told again when its time comes.
		await owner.saveNewPatients(statement(page, { siteId: second, status: "closed" }));
		clock.now = start + 90 * DAY - 1;
		expect((await stated(page)).map((item) => item.siteId)).toEqual([first, second]);
		clock.now = start + 90 * DAY;
		expect((await stated(page)).map((item) => item.siteId)).toEqual([second]);
		const data = await owner.get({ organizationId: page.organizationId });
		expect(data.places.map((place) => place.newPatients?.lapsed)).toEqual([true, false]);

		// An app that did not take the tag is asked again; then there is nothing left to do.
		expect(await tick({ app: false })).toMatchObject({
			result: { lapsed: 0 },
			tags: [`schedule:${page.id}`],
		});
		expect(await tick()).toMatchObject({
			result: { lapsed: 1, revalidated: 1 },
			tags: [`schedule:${page.id}`],
		});
		expect(await tick()).toMatchObject({ result: { lapsed: 0, revalidated: 0 }, tags: [] });

		clock.now = start + (78 + 76) * DAY;
		expect((await tick()).result.reminded).toBe(1);
	});

	it("tells nobody of a statement no page shows", async () => {
		const page = await practice();
		await caller(page.owner).saveNewPatients(statement(page));
		await db.$client`UPDATE directory.practitioner_profiles SET published_at = NULL
			WHERE practitioner_id = ${page.id}`;
		clock.now += 80 * DAY;
		const send = vi.fn(async () => {});
		await refreshNewPatients(db, clock.now, { revalidate: async (all) => all.length, send });
		expect(send).not.toHaveBeenCalled();
	});

	it("keeps no cached page longer than the statement it prints", async () => {
		const page = await practice();
		const payload = { id: page.id, claimStatus: "claimed", profile: {} } as never;
		// The cached readers take the real clock.
		clock.now = Date.now() - 90 * DAY + 10 * HOUR;
		await caller(page.owner).saveNewPatients(statement(page));
		for (const read of [
			() => getPractitionerSchedule(payload),
			() => getResultSchedules([page.id]),
		]) {
			cache.tags.length = 0;
			cache.lives.length = 0;
			await read();
			expect(cache.tags).toContain(`schedule:${page.id}`);
			const [life] = cache.lives as { revalidate: number; expire: number }[];
			expect(cache.lives).toHaveLength(1);
			expect(life?.expire).toBeLessThanOrEqual(10 * 3_600);
			expect(life?.revalidate).toBeLessThan(life?.expire ?? 0);
		}
	});

	it("filters a search on the place searched, and never moves anyone without the filter", async () => {
		clock.now = Date.now();
		const here = await town("Filtreville");
		const there = await town("Ailleursville");
		const open = await practice({ towns: [there, here], lastName: "Zoe" });
		const closed = await practice({ towns: [here], lastName: "Yann" });
		const elsewhere = await practice({ towns: [here, there], lastName: "Xavier" });
		const silent = await practice({ towns: [here], lastName: "Alba" });
		const late = await practice({ towns: [here], lastName: "Wanda" });
		await caller(open.owner).saveNewPatients(statement(open, { siteId: open.siteIds[1] }));
		await caller(closed.owner).saveNewPatients(statement(closed, { status: "closed" }));
		await caller(elsewhere.owner).saveNewPatients(
			statement(elsewhere, { siteId: elsewhere.siteIds[1] }),
		);
		await caller(late.owner).saveNewPatients(statement(late));
		await db.$client`UPDATE directory.practitioner_new_patients
			SET confirmed_at = now() - interval '91 days' WHERE practitioner_id = ${late.id}`;

		const search = { listingSlug: "medecin-generaliste", placeId: here, page: 1 };
		const ids = (found: { results: { id: number }[] }) => found.results.map((row) => row.id);
		const all = [silent.id, late.id, elsewhere.id, closed.id, open.id];
		expect(ids(await searchPractitioners(search))).toEqual(all);
		const filtered = await searchPractitioners({ ...search, newPatients: true });
		expect(ids(filtered)).toEqual([open.id]);
		// Its place there, which is the one it states it of, not its primary one.
		expect(filtered.results[0]).toMatchObject({ siteId: open.siteIds[1], inPlace: true });
		expect(await countNewPatientsStated({ ...search, nowMs: Date.now() })).toBe(2);

		// Without a place, and by distance: measured to the place that takes new patients.
		const anywhere = { listingSlug: "medecin-generaliste", page: 1, newPatients: true };
		expect(ids(await searchPractitioners(anywhere))).toEqual([elsewhere.id, open.id]);
		const near = await searchPractitioners({ ...anywhere, near: { lat: 48, lon: 3 } });
		expect(near.results.map((row) => [row.id, Math.round(row.distance ?? -1)])).toEqual(
			[open.id, elsewhere.id].sort((a, b) => a - b).map((id) => [id, 0]),
		);
		expect(ids(await searchPractitioners({ page: 1, name: "Zoe", newPatients: true }))).toEqual([
			open.id,
		]);

		// The search page's rules: the count beside the filter, and no other answer to nobody.
		const query = { who: "médecin généraliste", where: "Filtreville" };
		expect(await searchOutcome(query, 1, "fr")).toMatchObject({
			kind: "results",
			newPatients: { on: false, stated: 2 },
		});
		const on = await searchOutcome({ ...query, newPatients: true }, 1, "fr");
		expect(on).toMatchObject({ kind: "results", newPatients: { on: true, stated: 2 } });
		expect(on.kind === "results" ? ids(on) : null).toEqual([open.id]);
		expect(
			await searchOutcome({ who: "dentiste", where: "Filtreville", newPatients: true }, 1, "fr"),
		).toMatchObject({ kind: "results", results: [], newPatients: { on: true, stated: 0 } });
	});

	it("ignores the filter for care without a list of patients", async () => {
		const here = await town("Pharmaville");
		const pharmacy = await practice({ towns: [here], listingSlug: "pharmacie" });
		const found = await searchOutcome(
			{ who: "pharmacie", where: "Pharmaville", newPatients: true },
			1,
			"fr",
		);
		expect(found).toMatchObject({
			kind: "results",
			results: [{ id: pharmacy.id }],
			newPatients: null,
		});
	});

	it("reads Slovenia's insurer's list, and counts nobody's statement there", async () => {
		const ljubljana = await town("Ljubljana", "SI");
		const doctor = (lastName: string, modeCode?: string) =>
			practice({
				towns: [ljubljana],
				country: "SI",
				listingSlug: "druzinski-zdravnik",
				lastName,
				modeCode,
			});
		const accepting = await doctor("Novak", "accepting");
		await doctor("Kos", "closed");
		await doctor("Zajc");
		const query = { who: "družinski zdravnik", where: "Ljubljana" };
		const all = await searchOutcome(query, 1, "sl-SI");
		expect(all).toMatchObject({ kind: "results", newPatients: { on: false, stated: null } });
		expect(
			all.kind === "results"
				? all.results.map((row) => [row.lastName, row.acceptsNewPatients])
				: null,
		).toEqual([
			["Kos", false],
			["Novak", true],
			["Zajc", null],
		]);
		const filtered = await searchOutcome({ ...query, newPatients: true }, 1, "sl-SI");
		expect(filtered).toMatchObject({ kind: "results", results: [{ id: accepting.id }] });
	});

	it("goes with the account: in its export, then deleted with the page's content", async () => {
		const page = await practice();
		await caller(page.owner).saveNewPatients(statement(page, { status: "waiting_list" }));
		expect(JSON.stringify(await exportAccount(db, page.owner))).toContain("waiting_list");
		await deleteAccount(db, memoryDriver(), {
			userId: page.owner,
			practices: { [page.organizationId]: { kind: "close" } },
			nowMs: clock.now,
		});
		const [row] = await db.$client`SELECT count(*)::integer AS n
			FROM directory.practitioner_new_patients WHERE practitioner_id = ${page.id}`;
		expect(row?.n).toBe(0);
	});
});
