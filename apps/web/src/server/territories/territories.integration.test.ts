/**
 * Territories end to end against a real, migrated database (DATABASE_URL_TEST): what an area holds
 * (a department's towns, an overseas department, a city's arrondissements, a commune that merged),
 * who writes and who decides, the review, what people without an account read of the openings and of
 * the replacements, and the figures. Synthetic data only, in a database of its own. Skipped when
 * the variable is unset.
 */
import { createDb, type Database } from "@apercura/db";
import { member, platformAuditEvents, territories, user } from "@apercura/db/schema";
import { eq } from "drizzle-orm";
import sharp from "sharp";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { isolatedDatabase } from "~/test/isolated-database";
import { locumWorld, type Person } from "~/test/locum-world";
import { type Context, createCallerFactory } from "~/trpc/init";
import { openingsRouter } from "~/trpc/routers/openings";
import { territoriesRouter } from "~/trpc/routers/territories";

const url = process.env.DATABASE_URL_TEST;

const territoriesCaller = createCallerFactory(territoriesRouter);
const openingsCaller = createCallerFactory(openingsRouter);

const CONTENT = {
	introduction: "## Nos aides\n\nUn logement pour les remplaçants.",
	website: "https://www.example.org/",
	contactName: "Service attractivité",
	contactEmail: "contact@example.org",
	contactPhone: "+33199000001",
};

describe.skipIf(!url)("territories (database)", { timeout: 60_000 }, async () => {
	const { memoryDriver } = await import("~/server/storage");
	const { territoryArea } = await import("./area");
	const { readTerritoryFacts } = await import("./facts");
	const { territoryOffers } = await import("./offers");
	const { publishedTerritory, publishedTerritorySlugs } = await import("./public");
	const { setDraftLogo } = await import("./logo");

	const database = isolatedDatabase("territories");
	let db: Database;
	const { clock, codeOf, addUser, practitioner, published } = locumWorld(() => db);
	const places: Record<string, number> = {};
	let admin = "";
	let number = 0;

	function context(userId: string, mfa = true): Context {
		return {
			headers: new Headers(),
			db: () => db,
			getSession: async () => ({
				session: {
					id: `session-${userId}`,
					userId,
					expiresAt: new Date(Date.now() + 3_600_000),
					mfaVerifiedAt: mfa ? new Date() : null,
				},
				user: { id: userId, email: `${userId}@example.test`, name: userId, emailVerified: true },
			}),
			rateLimit: async () => true,
			now: () => clock.now,
		};
	}
	const as = (userId: string, mfa = true) => territoriesCaller(context(userId, mfa));

	async function place(
		kind: "department" | "commune" | "arrondissement",
		code: string,
		department: string,
		over: { parent?: string; successor?: string } = {},
	) {
		const [row] = await db.$client<{ id: number }[]>`
			INSERT INTO directory.places (kind, code, name, slug, department_code, parent_id,
				successor_id, removed_at)
			VALUES (${kind}, ${code}, ${`Lieu ${code}`}, ${`lieu-${code.toLowerCase()}`},
				${kind === "department" ? null : department}, ${places[over.parent ?? ""] ?? null},
				${places[over.successor ?? ""] ?? null}, ${over.successor ? new Date().toISOString() : null})
			RETURNING id
		`;
		places[code] = row?.id ?? 0;
	}

	/** A territory of these codes, named after a number of its own. */
	async function territory(codes: string, online = true) {
		number += 1;
		const setup = { name: `Pays ${number}`, slug: `pays-${number}`, places: codes };
		const { id } = await as(admin).create(setup);
		if (online) await as(admin).setOnline({ territoryId: id, online: true });
		return { id, setup };
	}
	/** Someone who writes the page of a territory. */
	async function editorOf(territoryId: string) {
		const userId = await addUser("editor");
		await as(admin).addEditor({ territoryId, email: `${userId}@example.test` });
		return userId;
	}
	/** A practice whose place is in this town. */
	async function practiceIn(code: string, label: string): Promise<Person> {
		const practice = await practitioner(label);
		await db.$client`
			UPDATE directory.sites SET place_id = ${places[code] ?? 0} WHERE id = ${practice.siteId}
		`;
		await db.$client`
			UPDATE directory.practitioners SET indexable = true WHERE id = ${practice.practitionerId}
		`;
		return practice;
	}
	async function publicOpening(practice: Person) {
		const caller = openingsCaller(context(practice.userId));
		const draft = await caller.ofPractice.create({
			organizationId: practice.orgId,
			data: {
				kind: "collaboration",
				siteId: practice.siteId,
				available: null,
				daysPerWeek: 3,
				description: "Une salle d’attente fictive.",
				software: null,
				secretariat: true,
				homeVisits: false,
				monthlyFeeCents: null,
				feePercent: 25,
				isPublic: true,
				showName: true,
			},
		});
		return caller.ofPractice.show({
			organizationId: practice.orgId,
			openingId: draft.id,
			revision: draft.revision,
			event: "publish",
		});
	}

	beforeAll(async () => {
		process.env.FEATURE_TERRITORIES = "true";
		process.env.FEATURE_OPENINGS = "true";
		process.env.FEATURE_LOCUM = "true";
		db = createDb({ url: await database.create(), max: 8 });
		admin = await addUser("admin");
		await db.update(user).set({ isPlatformAdmin: true }).where(eq(user.id, admin));
		await place("department", "29", "29");
		await place("commune", "29019", "29");
		await place("commune", "29232", "29");
		// Merged into the second one.
		await place("commune", "29001", "29", { successor: "29232" });
		await place("department", "974", "974");
		await place("commune", "97411", "974");
		await place("department", "69", "69");
		await place("commune", "69123", "69");
		await place("arrondissement", "69381", "69", { parent: "69123" });
		await place("commune", "69266", "69");
	}, 60_000);
	afterAll(async () => {
		await db?.close();
		await database.drop();
	});
	afterEach(() => {
		process.env.FEATURE_TERRITORIES = "true";
		process.env.FEATURE_OPENINGS = "true";
		process.env.FEATURE_LOCUM = "true";
	});

	const codesOf = (ids: readonly number[]) =>
		Object.entries(places)
			.filter(([, id]) => ids.includes(id))
			.map(([code]) => code)
			.sort();

	it("covers what is inside the places chosen, and nothing next to them", async () => {
		const area = async (codes: string) =>
			codesOf(await territoryArea(db, (await territory(codes, false)).id));
		// A department's towns; the one that merged keeps the rows that still name it.
		expect(await area("29")).toEqual(["29", "29001", "29019", "29232"]);
		// An overseas department has three digits: no town of another one starts like it.
		expect(await area("974")).toEqual(["974", "97411"]);
		// A city holds its arrondissements, not its department.
		expect(await area("69123")).toEqual(["69123", "69381"]);
		expect(await area("69381")).toEqual(["69381"]);
		// A former commune is the one it merged into.
		expect(await area("29001")).toEqual(["29232"]);
		expect(await area("29019 974")).toEqual(["29019", "974", "97411"]);
		expect(await area("")).toEqual([]);
	});

	it("names the codes no place bears and refuses an address taken", async () => {
		const { setup } = await territory("29", false);
		const caller = as(admin);
		expect(
			await codeOf(caller.create({ name: "Ailleurs", slug: "ailleurs", places: "29 29999 2A004" })),
		).toBe("UNKNOWN_PLACES:29999,2A004");
		expect(await codeOf(caller.create({ ...setup, places: "29" }))).toBe("SLUG_TAKEN");
	});

	it("is published with a place, keeps its address and answers nothing once suspended", async () => {
		const caller = as(admin);
		const { id, setup } = await territory("", false);
		expect(await codeOf(caller.setOnline({ territoryId: id, online: true }))).toBe("NO_PLACES");
		await caller.update({ territoryId: id, setup: { ...setup, places: "29", slug: "pays-neuf" } });
		expect(await publishedTerritory(db, "pays-neuf")).toBeNull();
		await caller.setOnline({ territoryId: id, online: true });
		expect((await publishedTerritory(db, "pays-neuf"))?.name).toBe(setup.name);
		expect(await publishedTerritorySlugs(db)).toContain("pays-neuf");

		expect(
			await codeOf(caller.update({ territoryId: id, setup: { ...setup, places: "29" } })),
		).toBe("SLUG_LOCKED");
		const online = { ...setup, slug: "pays-neuf" };
		expect(await codeOf(caller.update({ territoryId: id, setup: { ...online, places: "" } }))).toBe(
			"NO_PLACES",
		);

		await caller.setOnline({ territoryId: id, online: false });
		expect(await publishedTerritory(db, "pays-neuf")).toBeNull();
		expect(await publishedTerritorySlugs(db)).not.toContain("pays-neuf");
		expect(await codeOf(caller.setOnline({ territoryId: id, online: false }))).toBe(
			"TRANSITION_REFUSED",
		);
		const events = await db
			.select({ action: platformAuditEvents.action })
			.from(platformAuditEvents)
			.where(eq(platformAuditEvents.subjectId, id));
		expect(events.map(({ action }) => action).sort()).toEqual([
			"territory.create",
			"territory.publish",
			"territory.suspend",
			"territory.update",
		]);
	});

	it("lets its editors write its page, and nobody else anything", async () => {
		const mine = await territory("29");
		const other = await territory("974");
		const editor = await editorOf(mine.id);
		const stranger = await addUser("stranger");
		expect(await as(editor).mine()).toEqual([{ id: mine.id, name: mine.setup.name }]);
		expect(await as(stranger).mine()).toEqual([]);

		const write = { revision: 1, content: CONTENT };
		expect(await codeOf(as(editor).save({ territoryId: other.id, ...write }))).toBe("FORBIDDEN");
		expect(await codeOf(as(stranger).get({ territoryId: mine.id }))).toBe("FORBIDDEN");
		expect(await codeOf(as(stranger).figures({ territoryId: mine.id }))).toBe("FORBIDDEN");
		// Being an administrator is another right: it is not one to write in a territory's name.
		expect(await codeOf(as(admin).save({ territoryId: mine.id, ...write }))).toBe("FORBIDDEN");
		expect(await codeOf(as(editor, false).save({ territoryId: mine.id, ...write }))).toBe(
			"MFA_REQUIRED",
		);
		for (const attempt of [
			() => as(editor).adminList(),
			() => as(editor).adminGet({ territoryId: mine.id }),
			() => as(editor).setOnline({ territoryId: mine.id, online: false }),
			() => as(editor).approve({ territoryId: mine.id, revision: 1 }),
			() => as(editor).update({ territoryId: mine.id, setup: { ...mine.setup, places: "974" } }),
			() => as(editor).addEditor({ territoryId: mine.id, email: `${stranger}@example.test` }),
		]) {
			expect(await codeOf(attempt())).toBe("FORBIDDEN");
		}

		await as(admin).removeEditor({ territoryId: mine.id, userId: editor });
		expect(await codeOf(as(editor).get({ territoryId: mine.id }))).toBe("FORBIDDEN");
	});

	it("links confirmed accounts only, and once", async () => {
		const { id } = await territory("29", false);
		const unconfirmed = await addUser("unconfirmed");
		await db.update(user).set({ emailVerified: false }).where(eq(user.id, unconfirmed));
		for (const email of [`${unconfirmed}@example.test`, "nobody@example.test"]) {
			expect(await codeOf(as(admin).addEditor({ territoryId: id, email }))).toBe("UNKNOWN_ACCOUNT");
		}
		const editor = await editorOf(id);
		await as(admin).addEditor({ territoryId: id, email: `${editor}@EXAMPLE.test` });
		expect((await as(admin).adminGet({ territoryId: id })).editors).toHaveLength(1);
		// The membership opens nothing of a practice: its role is none of theirs.
		const [membership] = await db.select().from(member).where(eq(member.userId, editor));
		expect(membership?.role).toBe("territory");
	});

	it("puts a text online once an administrator has read that very text", async () => {
		const { id, setup } = await territory("29");
		const editor = as(await editorOf(id));
		const online = async () => (await publishedTerritory(db, setup.slug))?.introduction ?? null;

		expect(await codeOf(editor.submit({ territoryId: id, revision: 1 }))).toBe("NOTHING_TO_REVIEW");
		const first = await editor.save({ territoryId: id, revision: 1, content: CONTENT });
		expect(await codeOf(editor.save({ territoryId: id, revision: 1, content: CONTENT }))).toBe(
			"STALE_REVISION",
		);
		// A draft is not for an administrator to publish.
		expect(await codeOf(as(admin).approve({ territoryId: id, ...first }))).toBe(
			"NOTHING_TO_REVIEW",
		);
		await editor.submit({ territoryId: id, ...first });
		expect(await online()).toBeNull();

		// Changed while the administrator was reading: what they approve is no longer the text.
		const second = await editor.save({
			territoryId: id,
			...first,
			content: { ...CONTENT, introduction: "Un autre texte." },
		});
		expect(await codeOf(as(admin).approve({ territoryId: id, ...first }))).toBe("STALE_REVISION");
		await editor.submit({ territoryId: id, ...second });
		await as(admin).refuse({ territoryId: id, ...second, reason: "Retirez la dernière phrase." });
		expect((await editor.get({ territoryId: id })).draft).toMatchObject({
			status: "refused",
			reason: "Retirez la dernière phrase.",
		});
		expect(await online()).toBeNull();

		const third = await editor.save({ territoryId: id, ...second, content: CONTENT });
		await editor.submit({ territoryId: id, ...third });
		expect((await as(admin).adminList())[0]?.draft).toBe("submitted");
		await as(admin).approve({ territoryId: id, ...third });
		expect(await online()).toBe(CONTENT.introduction);
		// The next draft changes nothing online.
		await editor.save({
			territoryId: id,
			...third,
			content: { ...CONTENT, introduction: "Plus tard." },
		});
		expect(await online()).toBe(CONTENT.introduction);
	});

	it("keeps the logo online until another one is approved, then deletes it", async () => {
		const { id, setup } = await territory("29");
		const editor = as(await editorOf(id));
		const storage = memoryDriver();
		const picture = new Uint8Array(
			await sharp({ create: { width: 900, height: 300, channels: 3, background: "#123456" } })
				.png()
				.toBuffer(),
		);
		const online = async () => (await publishedTerritory(db, setup.slug))?.logoKey ?? null;
		const queued = async () =>
			(await db.$client<{ key: string }[]>`SELECT key FROM directory.storage_deletions`).map(
				({ key }) => key,
			);

		const first = await setDraftLogo(db, storage, id, picture);
		expect(await online()).toBeNull();
		await editor.submit({ territoryId: id, revision: first.revision });
		await as(admin).approve({ territoryId: id, revision: first.revision });
		const shown = await online();
		expect(shown).toMatch(/^photos\/[0-9a-f-]+\.webp$/);

		const second = await setDraftLogo(db, storage, id, picture);
		expect(await online()).toBe(shown);
		expect(await queued()).not.toContain(shown);
		await editor.submit({ territoryId: id, revision: second.revision });
		await as(admin).approve({ territoryId: id, revision: second.revision });
		expect(await online()).not.toBe(shown);
		expect(await queued()).toContain(shown);

		await expect(
			setDraftLogo(db, storage, id, new TextEncoder().encode("<svg/>")),
		).rejects.toMatchObject({ code: "UNSUPPORTED" });
	});

	it("shows the area's openings and counts its replacements without saying whose", async () => {
		const { id } = await territory("974", false);
		const area = await territoryArea(db, id);
		const offers = () => territoryOffers(db, area, clock.now);
		expect(await offers()).toEqual({ openings: [], missions: { count: 0, dates: [] } });

		const practices: Person[] = [];
		for (let index = 0; index < 5; index += 1) {
			practices.push(await practiceIn("97411", `island-${index}`));
		}
		const [first, ...others] = practices as [Person, ...Person[]];
		await publicOpening(first);
		await publicOpening(await practiceIn("29019", "mainland"));
		await published(first);
		const few = await offers();
		expect(few.openings).toHaveLength(1);
		expect(few.openings?.[0]).toMatchObject({ town: "Lieu 97411", practitioner: null });
		// One mission is one practice away for days: neither its number nor its days are printed.
		expect(few.missions).toEqual({ count: "few", dates: [] });

		for (const practice of others) await published(practice);
		const enough = (await offers()).missions;
		expect(enough?.count).toBe(5);
		expect(enough?.dates).toEqual([
			{ startsOn: expect.any(String), endsOn: expect.any(String), missions: 5 },
		]);

		const figures = await as(await editorOf(id)).figures({ territoryId: id });
		expect(figures.columns).toEqual(["openings", "missions", "claimed"]);
		expect(figures.current).toEqual({ openings: 1, missions: 5, claimed: 5 });
		expect(figures.weeks).toHaveLength(12);
		expect(figures.weeks[0]?.counts).toEqual({ openings: 1, missions: 5, claimed: 5 });
		expect(figures.weeks[1]?.counts).toEqual({ openings: 0, missions: 0, claimed: 0 });

		process.env.FEATURE_LOCUM = "false";
		process.env.FEATURE_OPENINGS = "false";
		expect(await offers()).toEqual({ openings: null, missions: null });
	});

	it("counts who practises in the area once, under the directory's own conditions", async () => {
		const { id } = await territory("69266 69123", false);
		const here = await practiceIn("69266", "rhone");
		const both = await practiceIn("69381", "lyon");
		const hidden = await practiceIn("69266", "hidden");
		await db.$client`
			UPDATE directory.practitioners SET indexable = false WHERE id = ${hidden.practitionerId}
		`;
		// A second place in the area: still one person.
		await db.$client`
			INSERT INTO directory.activities (practitioner_id, site_id, source, source_key, practice_kind)
			VALUES (${both.practitionerId}, ${here.siteId}, 'owner', ${`second-${both.userId}`}, 'office')
		`;
		await db.$client`
			INSERT INTO directory.place_counts (key, country, place_id, practitioner_count)
			VALUES (${String(places["69266"])}, 'FR', ${places["69266"] ?? 0}, 2)
		`;
		// Their pages are published: what an owner states is shown there first.
		await db.$client`
			INSERT INTO directory.practitioner_profiles (practitioner_id, published_at)
			VALUES (${here.practitionerId}, now()), (${both.practitionerId}, now())
		`;
		const states = (who: typeof here, on: Date) => db.$client`
			INSERT INTO directory.practitioner_new_patients (practitioner_id, site_id, status, confirmed_at)
			VALUES (${who.practitionerId}, ${who.siteId}, 'open', ${on.toISOString()})
		`;
		const read = async () =>
			readTerritoryFacts(db.$client, id, await territoryArea(db, id), clock.now);
		// A statement this old is not believed any more.
		await states(both, new Date(clock.now - 200 * 86_400_000));
		expect((await read()).newPatients).toBe(0);
		await states(here, new Date(clock.now));
		const facts = await read();
		expect(facts.practitioners).toEqual([{ listingSlug: "medecin-generaliste", count: 2 }]);
		expect(facts.establishments).toEqual([]);
		expect(facts.newPatients).toBe("few");
		// A place whose directory page lists nobody has no link.
		expect(facts.places.map(({ code, departmentSlug }) => [code, departmentSlug])).toEqual([
			["69266", "lieu-69"],
		]);
		expect(facts.departments.map(({ code }) => code)).toEqual(["69"]);
	});

	it("answers NOT_FOUND to everything while the feature is off, and keeps the rows", async () => {
		const { id } = await territory("29");
		const editor = await editorOf(id);
		process.env.FEATURE_TERRITORIES = "false";
		for (const attempt of [
			() => as(editor).mine(),
			() => as(editor).get({ territoryId: id }),
			() => as(editor).save({ territoryId: id, revision: 1, content: CONTENT }),
			() => as(admin).adminList(),
			() => as(admin).create({ name: "Pays", slug: "pays-ferme", places: "29" }),
		]) {
			expect(await codeOf(attempt())).toBe("TERRITORIES_DISABLED");
		}
		const [row] = await db.select().from(territories).where(eq(territories.id, id));
		expect(row?.status).toBe("published");
	});
});
