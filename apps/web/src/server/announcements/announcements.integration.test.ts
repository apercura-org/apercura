/**
 * Announcements against a real, migrated database (DATABASE_URL_TEST): who may write them, the
 * five at most current or to come, what the public pages read on a civil day, the job that starts
 * and ends them on their day and deletes them later, the audit log, and what the account export
 * and the erasure make of them. Synthetic data only; skipped when the variable is unset.
 */
import { createDb, type Database } from "@apercura/db";
import { member, organization, practitionerProfiles, user } from "@apercura/db/schema";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { isolatedDatabase } from "~/test/isolated-database";

const cache = vi.hoisted(() => ({ expired: [] as string[] }));
vi.mock("next/cache", () => ({
	cacheLife: () => {},
	cacheTag: () => {},
	revalidateTag: (tag: string) => cache.expired.push(tag),
}));

const url = process.env.DATABASE_URL_TEST;

process.env.FEATURE_ANNOUNCEMENTS = "true";
process.env.APP_URL = "https://apercura.example";

describe.skipIf(!url)("announcements (database)", { timeout: 30_000 }, async () => {
	const { createCallerFactory, createTRPCRouter } = await import("~/trpc/init");
	const { announcementsRouter } = await import("~/trpc/routers/announcements");
	const { deleteAccount, exportAccount } = await import("../account/service");
	const { memoryDriver } = await import("../storage");
	const { ANNOUNCEMENT_RETENTION_DAYS, refreshAnnouncements } = await import("./job");
	const { readAnnouncements } = await import("./read");

	const createCaller = createCallerFactory(
		createTRPCRouter({ announcements: announcementsRouter }),
	);

	let db: Database;
	// A database of its own: the job reads and purges the announcements of every practitioner.
	const isolated = isolatedDatabase("announcements");
	const clock = { now: 0 };
	let next = 0;

	/** A claimed and published page in France, its owner and an assistant. */
	async function practice({ departmentCode = "75" } = {}) {
		next += 1;
		const label = `announcing-${next}`;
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
			VALUES ('commune', ${`A${next}`}, 'Exempleville', ${`exempleville-a${next}`}, ${departmentCode})
			RETURNING id
		`;
		const [person] = await sql<{ id: number }[]>`
			INSERT INTO directory.practitioners (national_id, first_name, last_name, first_name_source,
				last_name_source, profession_code, listing_slug, slug, primary_place_id, claim_status,
				owner_org_id)
			VALUES (${`ANNOUNCE${next}`}, 'Exemple', 'Martin', 'EXEMPLE', 'MARTIN', '10',
				'medecin-generaliste', ${`exemple-martin-a${next}`}, ${place?.id ?? 0}, 'claimed', ${label})
			RETURNING id
		`;
		const id = person?.id ?? 0;
		const [site] = await sql<{ id: number }[]>`
			INSERT INTO directory.sites (source, source_key, kind, name, address_line, postcode, place_id)
			VALUES ('owner', ${label}, 'office', 'Cabinet', '1 rue de l’Exemple', '99999', ${place?.id ?? 0})
			RETURNING id
		`;
		await sql`
			INSERT INTO directory.activities (practitioner_id, site_id, source, source_key,
				practice_kind, is_primary)
			VALUES (${id}, ${site?.id ?? 0}, 'owner', ${label}, 'office', true)
		`;
		await db.insert(practitionerProfiles).values({
			practitionerId: id,
			fees: { items: [{ label: "Consultation", amount: 30 }] },
			paymentMethods: ["card"],
			publishedAt: new Date(clock.now),
		});
		return { id, organizationId: label, owner, assistant };
	}
	type Practice = Awaited<ReturnType<typeof practice>>;

	const caller = (userId: string) =>
		createCaller({
			headers: new Headers({ "x-forwarded-for": "192.0.2.1" }),
			db: () => db,
			getSession: async () => ({
				session: {
					id: `session-${userId}`,
					userId,
					expiresAt: new Date(Date.now() + 3_600_000),
					mfaVerifiedAt: new Date(),
				},
				user: { id: userId, email: `${userId}@example.test`, name: userId, emailVerified: true },
			}),
			rateLimit: async () => true,
			resHeaders: new Headers(),
			defer: () => {},
			now: () => clock.now,
		}).announcements;

	const codeOf = async (promise: Promise<unknown>) => {
		try {
			await promise;
			return "OK";
		} catch (error) {
			const { code, message } = error as { code?: string; message?: string };
			return message && !message.startsWith("[") ? message : (code ?? "ERROR");
		}
	};

	const announcement = (of: Practice, values: Record<string, unknown> = {}) => ({
		organizationId: of.organizationId,
		id: null,
		kind: "info" as const,
		title: "Le cabinet déménage",
		body: "À partir du 2 août, le cabinet passe au **2e étage**.",
		startsOn: "2027-07-15",
		endsOn: "2027-08-31",
		pinned: false,
		...values,
	});
	const shown = async (of: Practice) =>
		(await readAnnouncements(db.$client, of.id, clock.now))?.shown ?? null;
	const at = (iso: string) => {
		clock.now = Date.parse(iso);
	};

	beforeAll(async () => {
		const database = await isolated.create();
		db = createDb({ url: database, max: 10 });
		process.env.DATABASE_URL = database;
	}, 60_000);

	beforeEach(() => {
		// A Thursday, 12:00 in Paris.
		at("2027-07-15T10:00:00Z");
		cache.expired.length = 0;
		process.env.FEATURE_ANNOUNCEMENTS = "true";
	});

	afterAll(async () => {
		await db?.close();
		const { getSql } = await import("~/server/db");
		await getSql().end();
		await isolated.drop();
	}, 60_000);

	it("saves an announcement, shows it on the page, expires the page, and logs who did it", async () => {
		const page = await practice();
		const owner = caller(page.owner);
		const { id } = await owner.save(
			announcement(page, { title: "  Le cabinet   déménage ", pinned: true }),
		);
		expect(await shown(page)).toEqual([
			{
				id,
				kind: "info",
				title: "Le cabinet déménage",
				body: "À partir du 2 août, le cabinet passe au **2e étage**.",
				startsOn: "2027-07-15",
				endsOn: "2027-08-31",
				pinned: true,
			},
		]);
		expect(cache.expired).toEqual([`practitioner:${page.id}`, `announcements:${page.id}`]);
		expect(await owner.get({ organizationId: page.organizationId })).toMatchObject({
			published: true,
			today: "2027-07-15",
			latestEnd: "2028-01-15",
			limit: 5,
			announcements: [{ id, phase: "shown", pinned: true }],
		});

		await owner.save(announcement(page, { id, kind: "urgent", title: "Canicule" }));
		await owner.delete({ organizationId: page.organizationId, id });
		expect(await shown(page)).toEqual([]);
		const events = await db.$client<{ actor: string; action: string; details: unknown }[]>`
			SELECT actor, action, details FROM directory.platform_audit_events
			WHERE subject_type = 'practitioner_announcement' AND subject_id = ${String(id)}
			ORDER BY id
		`;
		expect(events).toEqual(
			["announcement.create", "announcement.update", "announcement.delete"].map((action) => ({
				actor: page.owner,
				action,
				details: { practitionerId: page.id },
			})),
		);
	});

	it("refuses an assistant, another practice, and everyone with the feature off", async () => {
		const page = await practice();
		const other = await practice();
		const { id } = await caller(page.owner).save(announcement(page));
		for (const api of [caller(other.owner), caller(page.assistant)]) {
			expect(await codeOf(api.save(announcement(page, { id })))).toBe("FORBIDDEN");
			expect(await codeOf(api.delete({ organizationId: page.organizationId, id }))).toBe(
				"FORBIDDEN",
			);
		}
		// From their own practice, an announcement of this one does not exist.
		const stranger = caller(other.owner);
		expect(await codeOf(stranger.save(announcement(other, { id })))).toBe("NOT_FOUND");
		expect(await codeOf(stranger.delete({ organizationId: other.organizationId, id }))).toBe(
			"NOT_FOUND",
		);
		expect(await shown(page)).toHaveLength(1);

		process.env.FEATURE_ANNOUNCEMENTS = "false";
		expect(await codeOf(caller(page.owner).get({ organizationId: page.organizationId }))).toBe(
			"NOT_FOUND",
		);
		expect(await codeOf(caller(page.owner).save(announcement(page)))).toBe("NOT_FOUND");
	});

	it("refuses what is over, too long, unsafe, or a sixth one at a time", async () => {
		const page = await practice();
		const owner = caller(page.owner);
		expect(
			await codeOf(
				owner.save(announcement(page, { startsOn: "2027-07-01", endsOn: "2027-07-14" })),
			),
		).toBe("PAST");
		expect(await codeOf(owner.save(announcement(page, { endsOn: "2028-01-16" })))).toBe(
			"BAD_REQUEST",
		);
		expect(
			await codeOf(owner.save(announcement(page, { body: "[clic](javascript:alert(1))" }))),
		).toBe("BAD_REQUEST");
		expect(await codeOf(owner.save(announcement(page, { body: "<b>gras</b>" })))).toBe(
			"BAD_REQUEST",
		);

		// One already over does not count.
		await db.$client`
			INSERT INTO directory.practitioner_announcements (practitioner_id, kind, title, body,
				starts_on, ends_on, displayed_phase)
			VALUES (${page.id}, 'info', 'Ancienne', 'Texte.', '2027-06-01', '2027-07-14', 'ended')
		`;
		const ids: number[] = [];
		for (let index = 0; index < 5; index += 1) {
			// Some shown, some to come: both count.
			const startsOn = index % 2 === 0 ? "2027-07-15" : "2027-09-01";
			const { id } = await owner.save(
				announcement(page, { title: `Information ${index}`, startsOn, endsOn: "2027-10-31" }),
			);
			ids.push(id);
		}
		expect(await codeOf(owner.save(announcement(page)))).toBe("TOO_MANY");
		// Changing one of the five is still allowed.
		expect(await codeOf(owner.save(announcement(page, { id: ids[0], title: "Changée" })))).toBe(
			"OK",
		);
		// Two requests at once cannot both take the fifth place.
		await owner.delete({ organizationId: page.organizationId, id: ids[4] ?? 0 });
		const results = await Promise.all([
			codeOf(owner.save(announcement(page, { title: "Première" }))),
			codeOf(owner.save(announcement(page, { title: "Seconde" }))),
		]);
		expect(results.sort()).toEqual(["OK", "TOO_MANY"]);
	});

	it("shows one from its first day to its last, pinned first, and only while the page stands", async () => {
		const page = await practice();
		const owner = caller(page.owner);
		await owner.save(announcement(page, { title: "Plus tard", startsOn: "2027-07-20" }));
		await owner.save(announcement(page, { title: "Aujourd’hui", endsOn: "2027-07-16" }));
		await owner.save(
			announcement(page, { title: "Épinglée", startsOn: "2027-07-10", pinned: true }),
		);
		expect((await shown(page))?.map((item) => item.title)).toEqual(["Épinglée", "Aujourd’hui"]);

		at("2027-07-20T10:00:00Z");
		expect((await shown(page))?.map((item) => item.title)).toEqual(["Épinglée", "Plus tard"]);

		// Withheld, then unpublished: nothing.
		await db.$client`UPDATE directory.practitioners SET withheld_at = now() WHERE id = ${page.id}`;
		expect(await shown(page)).toBeNull();
		await db.$client`UPDATE directory.practitioners SET withheld_at = NULL WHERE id = ${page.id}`;
		await db.$client`
			UPDATE directory.practitioner_profiles SET published_at = NULL WHERE practitioner_id = ${page.id}
		`;
		expect(await shown(page)).toBeNull();
	});

	it("starts and ends an announcement on its day, once, then deletes it", async () => {
		const paris = await practice();
		const reunion = await practice({ departmentCode: "974" });
		for (const page of [paris, reunion]) {
			await caller(page.owner).save(
				announcement(page, { startsOn: "2027-08-16", endsOn: "2027-08-17" }),
			);
		}
		const ids = [paris.id, reunion.id];
		const tick = async (accepts = true) => {
			const sent: string[] = [];
			const result = await refreshAnnouncements(db, clock.now, async (tags) => {
				sent.push(...tags.filter((tag) => ids.some((id) => tag === `announcements:${id}`)));
				return accepts ? tags.length : tags.length - 1;
			});
			return { sent, result };
		};
		const tagOf = (page: Practice) => `announcements:${page.id}`;

		expect((await tick()).sent).toEqual([]);
		expect(await shown(paris)).toEqual([]);

		// The first day, in Réunion first (UTC+4; Paris is at UTC+2). An app that did not take every
		// tag is asked again.
		at("2027-08-15T20:30:00Z");
		expect((await tick()).sent).toEqual([tagOf(reunion)]);
		expect(await shown(reunion)).toHaveLength(1);
		expect(await shown(paris)).toEqual([]);
		at("2027-08-15T22:30:00Z");
		expect((await tick(false)).sent).toEqual([tagOf(paris)]);
		expect((await tick()).sent).toEqual([tagOf(paris)]);
		expect((await tick()).result).toMatchObject({ changed: 0, revalidated: 0 });

		// The day after the last one.
		at("2027-08-17T22:30:00Z");
		expect((await tick()).sent).toEqual([tagOf(paris), tagOf(reunion)]);
		expect(await shown(paris)).toEqual([]);

		// Kept for a while, then deleted.
		const left = async () => {
			const [row] = await db.$client<{ n: number }[]>`
				SELECT count(*)::integer AS n FROM directory.practitioner_announcements
				WHERE practitioner_id = ANY (${ids}::integer[])
			`;
			return row?.n;
		};
		const daysAfter = (iso: string) =>
			at(new Date(Date.parse(iso) + ANNOUNCEMENT_RETENTION_DAYS * 86_400_000).toISOString());
		daysAfter("2027-08-17T12:00:00Z");
		await tick();
		expect(await left()).toBe(2);
		daysAfter("2027-08-18T12:00:00Z");
		await tick();
		expect(await left()).toBe(0);
	});

	it("goes with the account: in its export, then deleted with the page's content", async () => {
		const page = await practice();
		await caller(page.owner).save(announcement(page, { title: "Nouvelle adresse" }));
		expect(JSON.stringify(await exportAccount(db, page.owner))).toContain("Nouvelle adresse");
		await deleteAccount(db, memoryDriver(), {
			userId: page.owner,
			practices: { [page.organizationId]: { kind: "close" } },
			nowMs: clock.now,
		});
		const [row] = await db.$client<{ n: number }[]>`
			SELECT count(*)::integer AS n FROM directory.practitioner_announcements
			WHERE practitioner_id = ${page.id}
		`;
		expect(row?.n).toBe(0);
	});
});
