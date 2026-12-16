/**
 * Openings end to end against a real, migrated database (DATABASE_URL_TEST): who may publish, what
 * another practitioner is answered and never is (the name a practice leaves out), expiry and
 * confirmation, one answer a person, decisions at once, contacts, and what a closed account or
 * practice, a lost contest and the retention leave behind. Synthetic data only, in a database of
 * its own (it runs global jobs). Skipped when the variable is unset.
 */
import { randomBytes, randomUUID } from "node:crypto";
import { MAX_LIVE_OPENINGS, OPENING_VALID_DAYS } from "@apercura/core/openings";
import { createDb, type Database } from "@apercura/db";
import {
	claimChecks,
	claims,
	locumOpeningAnswers,
	locumOpenings,
	locumStudentLicences,
	member,
	notifications,
} from "@apercura/db/schema";
import { and, eq } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { isolatedDatabase } from "~/test/isolated-database";
import { locumWorld, type Person } from "~/test/locum-world";
import { type Context, createCallerFactory, type SessionContext } from "~/trpc/init";
import { openingsRouter } from "~/trpc/routers/openings";

const url = process.env.DATABASE_URL_TEST;
process.env.FEATURE_OPENINGS = "true";
process.env.FEATURE_NOTIFICATIONS = "true";
const oldKey = `old:${randomBytes(32).toString("base64")}`;
const newKey = `new:${randomBytes(32).toString("base64")}`;
process.env.ENCRYPTION_KEYS = oldKey;
process.env.ENCRYPTION_ACTIVE_KEY = "old";
process.env.BLIND_INDEX_KEY ??= randomBytes(32).toString("base64");

const DAY = 86_400_000;

const createCaller = createCallerFactory(openingsRouter);
type Caller = ReturnType<typeof createCaller>;
type OpeningInput = Parameters<Caller["ofPractice"]["create"]>[0]["data"];

describe.skipIf(!url)("openings (database)", { timeout: 60_000 }, async () => {
	const { deleteAccount, exportAccount } = await import("~/server/account/service");
	const { approveClaim, freezeAccount } = await import("~/server/claims/service");
	const { memoryDriver } = await import("~/server/storage");
	const { locumStanding } = await import("~/server/locum/eligibility");
	const { rotateKeys } = await import("~/server/keys/rotation");
	const { runOpeningsJob } = await import("./lifecycle");
	const { publicOpenings } = await import("./public");

	const database = isolatedDatabase("openings");
	let db: Database;
	const { clock, codeOf, addUser, practitioner, east } = locumWorld(() => db);
	const start = clock.now;
	/** The rate limiter: the keys it was asked about, and its answer. */
	const limits = { allowed: true, keys: [] as string[] };

	beforeAll(async () => {
		db = createDb({ url: await database.create(), max: 8 });
	}, 60_000);
	afterAll(async () => {
		await db?.close();
		await database.drop();
	});
	afterEach(() => {
		process.env.FEATURE_OPENINGS = "true";
		process.env.ENCRYPTION_KEYS = oldKey;
		process.env.ENCRYPTION_ACTIVE_KEY = "old";
		clock.now = start;
		limits.allowed = true;
		limits.keys.length = 0;
	});

	function as(userId: string) {
		const session: SessionContext = {
			session: {
				id: `session-${userId}`,
				userId,
				expiresAt: new Date(Date.now() + 3_600_000),
				mfaVerifiedAt: new Date(),
			},
			user: { id: userId, email: `${userId}@example.test`, name: userId, emailVerified: true },
		};
		const ctx: Context = {
			headers: new Headers(),
			db: () => db,
			getSession: async () => session,
			rateLimit: async (key) => {
				limits.keys.push(key);
				return limits.allowed;
			},
			now: () => clock.now,
		};
		return createCaller(ctx);
	}

	const openingInput = (practice: Person, over: Partial<OpeningInput> = {}): OpeningInput => ({
		kind: "collaboration",
		siteId: practice.siteId,
		available: null,
		daysPerWeek: 3.5,
		description: "Deux cabinets et une salle d’attente fictive.",
		software: "Logiciel Exemple",
		secretariat: true,
		homeVisits: false,
		monthlyFeeCents: null,
		feePercent: 25,
		isPublic: false,
		showName: true,
		...over,
	});
	/** A succession that leaves the name out, as the form proposes it. */
	const anonymous = {
		kind: "succession",
		// The synthetic software holds the synthetic family name.
		software: null,
		feePercent: null,
		showName: false,
	} satisfies Partial<OpeningInput>;

	const draft = (practice: Person, over: Partial<OpeningInput> = {}) =>
		as(practice.userId).ofPractice.create({
			organizationId: practice.orgId,
			data: openingInput(practice, over),
		});
	const show = (
		practice: Person,
		opening: { id: string; revision: number },
		event: "publish" | "confirm" = "publish",
	) =>
		as(practice.userId).ofPractice.show({
			organizationId: practice.orgId,
			openingId: opening.id,
			revision: opening.revision,
			event,
		});
	const published = async (practice: Person, over: Partial<OpeningInput> = {}) =>
		show(practice, await draft(practice, over));
	const end = (
		practice: Person,
		opening: { id: string; revision: number },
		event: "fill" | "withdraw",
	) =>
		as(practice.userId).ofPractice.end({
			organizationId: practice.orgId,
			openingId: opening.id,
			revision: opening.revision,
			event,
		});
	const answer = (person: Person, opening: { id: string }, message = "Je souhaite en parler.") =>
		as(person.userId).answers.send({ openingId: opening.id, message });
	const received = (practice: Person, opening: { id: string }) =>
		as(practice.userId).ofPractice.answers({
			organizationId: practice.orgId,
			openingId: opening.id,
		});
	const decide = (practice: Person, answerId: string, decision: "accept" | "decline") =>
		as(practice.userId).ofPractice[decision]({ organizationId: practice.orgId, answerId });
	const listed = async (person: Person, filters: Parameters<Caller["list"]>[0] = {}) =>
		(await as(person.userId).list(filters)).items;
	const told = async (userId: string) =>
		(
			await db
				.select({ kind: notifications.kind, params: notifications.params })
				.from(notifications)
				.where(eq(notifications.userId, userId))
		).map((row) => {
			expect(row.params).toEqual({});
			return row.kind;
		});

	it("answers NOT_FOUND to everything while the feature is off", async () => {
		const practice = await practitioner("off");
		process.env.FEATURE_OPENINGS = "false";
		const caller = as(practice.userId);
		expect(await codeOf(caller.list({}))).toBe("OPENINGS_DISABLED");
		expect(await codeOf(caller.towns({ q: "Ville" }))).toBe("OPENINGS_DISABLED");
		expect(await codeOf(caller.ofPractice.list({ organizationId: practice.orgId }))).toBe(
			"OPENINGS_DISABLED",
		);
		expect(await codeOf(draft(practice))).toBe("OPENINGS_DISABLED");
	});

	it("lets the practice of a claimed page publish, with the role the replacements ask for", async () => {
		const practice = await practitioner("rights");
		const assistant = await addUser("assistant");
		const reader = await practitioner("rights-reader");
		await db.insert(member).values({
			id: `member-${assistant}`,
			organizationId: practice.orgId,
			userId: assistant,
			role: "assistant",
		});
		const opening = await published(practice);
		const theirs = { organizationId: practice.orgId, openingId: opening.id };
		// Another practice learns nothing of it, and nobody acts for a practice that is not theirs.
		expect(await codeOf(as(reader.userId).ofPractice.get(theirs))).toBe("FORBIDDEN");
		expect(
			await codeOf(
				as(reader.userId).ofPractice.get({ organizationId: reader.orgId, openingId: opening.id }),
			),
		).toBe("NOT_FOUND");
		expect(await codeOf(end(reader, opening, "withdraw"))).toBe("NOT_FOUND");
		// Accepting a contact gives the practice's address away: not an assistant's to do.
		const sent = await answer(reader, opening);
		expect(
			await codeOf(
				as(assistant).ofPractice.accept({ organizationId: practice.orgId, answerId: sent.id }),
			),
		).toBe("FORBIDDEN");
		// Someone else's place, an unclaimed page and a kind the profession has no contract for.
		expect(await codeOf(draft(practice, { siteId: reader.siteId }))).toBe("UNKNOWN_SITE");
		expect(await codeOf(draft(practice, { kind: "assistant" }))).toBe("KIND_NOT_OFFERED");
		await db.$client`
			UPDATE directory.practitioners SET claim_status = 'unclaimed'
			WHERE id = ${practice.practitionerId}
		`;
		expect(await codeOf(draft(practice))).toBe("PRACTICE_NOT_ELIGIBLE");
		expect(await codeOf(show(practice, opening, "confirm"))).toBe("PRACTICE_NOT_ELIGIBLE");
		// What was on show no longer is, and no contact is given under that name.
		expect((await listed(reader)).map((row) => row.id)).not.toContain(opening.id);
		expect(await codeOf(decide(practice, sent.id, "accept"))).toBe("PRACTICE_NOT_ELIGIBLE");
	});

	it("shows an opening with its facts, and refuses a start gone by and a stale change", async () => {
		const practice = await practitioner("facts");
		const person = await practitioner("facts-reader");
		const today = new Date(clock.now).toISOString().slice(0, 10);
		const past = `${Number(today.slice(0, 4)) - 1}${today.slice(4, 7)}-01`;
		expect(await codeOf(draft(practice, { available: { from: past, month: true } }))).toBe(
			"PAST_START",
		);
		const month = `${Number(today.slice(0, 4)) + 1}-03-01`;
		const first = await draft(practice, { available: { from: month, month: true } });
		// A draft is the practice's own.
		expect(await codeOf(as(person.userId).get({ openingId: first.id }))).toBe("NOT_FOUND");
		expect(await codeOf(answer(person, first))).toBe("NOT_FOUND");
		const opening = await show(practice, first);
		expect(await codeOf(show(practice, first))).toBe("STALE_REVISION");
		expect(await as(person.userId).get({ openingId: opening.id })).toMatchObject({
			kind: "collaboration",
			status: "published",
			open: true,
			available: { from: month, month: true },
			daysPerWeek: 3.5,
			feePercent: 25,
			monthlyFeeCents: null,
			practitioner: { name: "Camille Exemple-facts", slug: `camille-${practice.userId}` },
			site: { addressLine: "1 rue de l’Exemple" },
			refusal: null,
			answer: null,
		});
		// Published, it keeps its kind.
		const change = (data: Partial<OpeningInput>) =>
			as(practice.userId).ofPractice.update({
				organizationId: practice.orgId,
				openingId: opening.id,
				revision: opening.revision,
				data: openingInput(practice, data),
			});
		expect(await codeOf(change({ kind: "association" }))).toBe("KIND_LOCKED");
		const edited = await change({ daysPerWeek: 2 });
		expect(edited.revision).toBe(opening.revision + 1);
		expect(await as(person.userId).get({ openingId: opening.id })).toMatchObject({
			daysPerWeek: 2,
			available: null,
		});
	});

	it("never says whose succession it is unless the practice asks for it", async () => {
		const practice = await practitioner("secret", {
			town: { lon: 2.35, lat: 48.85 },
			site: await east({ lon: 2.35, lat: 48.85 }, 4_000),
		});
		const person = await practitioner("secret-reader");
		const opening = await published(practice, {
			...anonymous,
			description: "Patientèle fidèle, locaux rénovés.",
		});
		const hidden = new RegExp(
			[
				"Camille",
				"Exemple-secret",
				"Cabinet secret",
				"1 rue de",
				"75011",
				practice.userId,
				practice.orgId,
				`"(siteId|practitionerId|organizationId)"`,
			].join("|"),
		);
		const [row] = await listed(person, {
			kind: "succession",
			placeId: practice.placeId,
			sort: "distance",
		});
		// The place is 4 km away: the distance is the town's, whose own is printed as 1 km.
		expect(row).toMatchObject({ id: opening.id, town: "Ville-secret", distanceKm: 1 });
		expect(JSON.stringify(row)).not.toMatch(hidden);
		const seen = await as(person.userId).get({ openingId: opening.id });
		expect(seen).toMatchObject({ practitioner: null, site: null, town: "Ville-secret" });
		expect(JSON.stringify(seen)).not.toMatch(hidden);

		// Once the contact is accepted, the address shown is the only thing that is new.
		const sent = await answer(person, opening);
		expect(JSON.stringify((await as(person.userId).answers.mine({})).items)).not.toMatch(hidden);
		await decide(practice, sent.id, "accept");
		const accepted = await as(person.userId).get({ openingId: opening.id });
		expect(accepted.answer?.email).toBe(`${practice.userId}@example.test`);
		expect(JSON.stringify({ ...accepted, answer: null })).not.toMatch(hidden);

		// The text may not give it away either, whatever the case and the accents.
		for (const [description, code] of [
			["Le cabinet du docteur EXEMPLE.", "TEXT_NAMES_YOU"],
			["Demandez camille.", "TEXT_NAMES_YOU"],
			["Écrivez à cabinet@example.test", "TEXT_HAS_CONTACT"],
			["Appelez le 01 99 00 00 01.", "TEXT_HAS_CONTACT"],
		] as const) {
			expect(await codeOf(draft(practice, { ...anonymous, description })), description).toBe(code);
		}
		// The page was renamed since the draft was saved: checked again when it is shown.
		const renamed = await draft(practice, { ...anonymous, description: "Maison Durand." });
		await db.$client`
			UPDATE directory.practitioners SET last_name = 'Durand' WHERE id = ${practice.practitionerId}
		`;
		expect(await codeOf(show(practice, renamed))).toBe("TEXT_NAMES_YOU");

		// With the switch on, the name, the page and the address are there.
		const named = await published(practice, {
			...anonymous,
			description: "Le cabinet du docteur Durand.",
			showName: true,
		});
		expect(await as(person.userId).get({ openingId: named.id })).toMatchObject({
			practitioner: { name: "Camille Durand" },
			site: { addressLine: "1 rue de l’Exemple" },
		});
		// Every other kind prints it, whatever the form sends.
		const collaboration = await published(practice, { showName: false });
		expect(await as(person.userId).get({ openingId: collaboration.id })).toMatchObject({
			practitioner: { name: "Camille Durand" },
		});
	});

	it("shows the public what a practice turned on, and whose only for a succession that says so", async () => {
		const practice = await practitioner("public");
		const publicly = async () =>
			(await publicOpenings(db, clock.now)).filter((item) => created.includes(item.id));
		const created: string[] = [];
		const add = async (over: Partial<OpeningInput>) => {
			clock.now += 1_000;
			const opening = await published(practice, over);
			created.push(opening.id);
			return opening;
		};
		await add(anonymous);
		expect(await publicly()).toEqual([]);

		const unnamed = await add({ ...anonymous, isPublic: true });
		const person = await db.query.practitioners.findFirst({
			where: (table, { eq: is }) => is(table.id, practice.practitionerId),
		});
		const [item, ...others] = await publicly();
		expect(others).toEqual([]);
		expect(item).toMatchObject({ id: unnamed.id, kind: "succession", practitioner: null });
		expect(item?.town).toBeTruthy();
		const printed = JSON.stringify(item);
		for (const secret of [person?.slug, person?.firstName, practice.orgId]) {
			expect(printed).not.toContain(secret);
		}

		const named = await add({ ...anonymous, showName: true, isPublic: true });
		expect((await publicly()).find((found) => found.id === named.id)?.practitioner?.slug).toBe(
			person?.slug,
		);

		// Members read whose a collaboration is; the public does not, so its text is checked too.
		const text = { description: `Le cabinet de ${person?.lastName} s’agrandit.`, software: null };
		await add(text);
		await expect(draft(practice, { ...text, isPublic: true })).rejects.toThrow("TEXT_NAMES_YOU");
		const collaboration = await add({ software: null, isPublic: true });
		expect(
			(await publicly()).find((found) => found.id === collaboration.id)?.practitioner,
		).toBeNull();

		// The latest first; gone once withdrawn, expired, or the page frozen.
		expect((await publicly()).map((found) => found.id)).toEqual([
			collaboration.id,
			named.id,
			unnamed.id,
		]);
		await end(practice, collaboration, "withdraw");
		expect(await publicly()).toHaveLength(2);
		clock.now += OPENING_VALID_DAYS * DAY + 1;
		expect(await publicly()).toEqual([]);
	});

	it("filters and orders by distance or by date, page after page", async () => {
		// Physiotherapists, so the other tests' openings stay out of these lists.
		const profession = { profession: "70", listing: "masseur-kinesitherapeute" };
		const centre = { lon: 2.35, lat: 48.85 };
		const person = await practitioner("list-reader", { ...profession, town: centre });
		const ids: string[] = [];
		for (const [index, meters] of [30_000, 10_000, 20_000].entries()) {
			const place = await east(centre, meters);
			const practice = await practitioner(`list-${index}`, {
				...profession,
				town: place,
				site: place,
			});
			clock.now += 60_000;
			const kind = index === 1 ? "assistant" : "premises";
			ids.push((await published(practice, { kind })).id);
		}
		const [far, near, middle] = ids;
		const filters = { professionCode: "70", placeId: person.placeId } as const;
		const order = async (over: Parameters<Caller["list"]>[0]) =>
			(await listed(person, { ...filters, ...over })).map((row) => row.id);
		expect(await order({ sort: "date" })).toEqual([middle, near, far]);
		expect(await order({ sort: "distance" })).toEqual([near, middle, far]);
		expect(await order({ sort: "distance", radiusKm: 25 })).toEqual([near, middle]);
		expect(await order({ kind: "assistant" })).toEqual([near]);
		expect(await order({ availableBy: "2020-01-01" })).toEqual([middle, near, far]);
		const { items } = await as(person.userId).list({ ...filters, sort: "distance" });
		expect(items.map((row) => row.distanceKm)).toEqual([10, 20, 30]);

		const [last] = await db.$client<{ at: string }[]>`
			SELECT published_at::text AS at FROM locum.openings WHERE id = ${near ?? ""}
		`;
		const cursor = { meters: 10_000, at: last?.at ?? "", id: near ?? "" };
		expect(await order({ sort: "distance", cursor })).toEqual([middle, far]);
		expect(await order({ sort: "date", cursor })).toEqual([far]);
		expect(await codeOf(as(person.userId).list({ sort: "distance" }))).not.toBe("OK");

		// Read by anyone of the five professions, answered by those it is for.
		const doctor = await practitioner("list-doctor");
		const seen = await listed(doctor, { professionCode: "70" });
		expect(seen.map((row) => [row.id, row.refusal])).toEqual([
			[middle, null],
			[near, "profession"],
			[far, null],
		]);
		expect(await codeOf(answer(doctor, { id: near ?? "" }))).toBe("WRONG_PROFESSION");
		// Not by an account without a verified page.
		const visitor = await addUser("visitor");
		expect(await codeOf(as(visitor).list({}))).toBe("NOT_ELIGIBLE");
		expect(await codeOf(as(visitor).get({ openingId: near ?? "" }))).toBe("NOT_ELIGIBLE");
		// A student's licence lets them replace, not settle in a practice.
		await db.insert(locumStudentLicences).values({
			userId: visitor,
			status: "approved",
			firstName: "Noé",
			lastName: "Exemple",
			professionCode: "10",
			listingSlug: "medecin-generaliste",
			councilCode: "75",
			expiresOn: new Date(clock.now + 200 * DAY).toISOString().slice(0, 10),
			storageKey: "licences/openings-test",
			contentType: "application/pdf",
			byteSize: 1,
			decidedAt: new Date(clock.now),
			approvedAt: new Date(clock.now),
			councilChannel: "phone",
			councilConfirmedOn: new Date(clock.now).toISOString().slice(0, 10),
		});
		expect(
			await locumStanding(db, visitor, new Date(clock.now).toISOString().slice(0, 10)),
		).toMatchObject({ via: "student_licence" });
		expect(await codeOf(as(visitor).list({}))).toBe("NOT_ELIGIBLE");
		expect(
			await codeOf(as(visitor).answers.send({ openingId: far ?? "", message: "Bonjour." })),
		).toBe("NOT_ELIGIBLE");
	});

	it("stops showing an opening 90 days after its last confirmation, a week after the reminder", async () => {
		const practice = await practitioner("expiry");
		const person = await practitioner("expiry-reader");
		const opening = await published(practice);
		const seen = async () => (await listed(person)).some((row) => row.id === opening.id);
		const status = async () =>
			(
				await as(practice.userId).ofPractice.get({
					organizationId: practice.orgId,
					openingId: opening.id,
				})
			).status;

		clock.now = start + 82 * DAY;
		await runOpeningsJob(db, clock.now);
		expect(await told(practice.userId)).toEqual([]);
		clock.now = start + 84 * DAY;
		await runOpeningsJob(db, clock.now);
		await runOpeningsJob(db, clock.now);
		expect(await told(practice.userId)).toEqual(["opening_expiring"]);

		// One press, and it stands for 90 more days, at the same place in the list by date.
		const confirmed = await show(practice, opening, "confirm");
		clock.now = start + (84 + OPENING_VALID_DAYS) * DAY - 60_000;
		expect(await seen()).toBe(true);
		const [row] = await db.select().from(locumOpenings).where(eq(locumOpenings.id, opening.id));
		expect(row?.publishedAt?.getTime()).toBe(start);

		clock.now += 120_000;
		expect(await seen()).toBe(false);
		expect(await status()).toBe("expired");
		expect(await codeOf(answer(person, opening))).toBe("OPENING_CLOSED");
		// Late, but still the same opening.
		await show(practice, confirmed, "confirm");
		expect(await status()).toBe("published");
		expect(await seen()).toBe(true);
	});

	it("keeps a practice to ten openings on show, even with two published at once", async () => {
		const practice = await practitioner("many");
		for (let index = 0; index < MAX_LIVE_OPENINGS - 1; index += 1) await published(practice);
		const [one, two] = [await draft(practice), await draft(practice)];
		const codes = await Promise.all([codeOf(show(practice, one)), codeOf(show(practice, two))]);
		expect(codes.sort()).toEqual(["OK", "TOO_MANY_LIVE"]);
	});

	it("takes one answer a person, even two at once, and none from the practice itself", async () => {
		const practice = await practitioner("once");
		const person = await practitioner("once-reader");
		const opening = await published(practice);
		const codes = await Promise.all([
			codeOf(answer(person, opening)),
			codeOf(answer(person, opening)),
		]);
		expect(codes.sort()).toEqual(["ALREADY_ANSWERED", "OK"]);
		expect(await codeOf(answer(practice, opening))).toBe("OWN_PRACTICE");
		expect(await told(practice.userId)).toEqual(["opening_answer_received"]);

		const [row] = await received(practice, opening);
		expect(row).toMatchObject({
			status: "pending",
			name: "Camille Exemple-once-reader",
			slug: `camille-${person.userId}`,
			message: "Je souhaite en parler.",
			email: null,
		});
		// Encrypted at rest.
		const [stored] = await db
			.select()
			.from(locumOpeningAnswers)
			.where(eq(locumOpeningAnswers.openingId, opening.id));
		expect(stored?.messageEnc).not.toContain("souhaite");
	});

	it("shows each side the other's address once accepted, and settles two decisions at once", async () => {
		const practice = await practitioner("decide");
		const person = await practitioner("decide-reader");
		const other = await practitioner("decide-other");
		const opening = await published(practice);
		const sent = await answer(person, opening);
		const second = await answer(other, opening);
		expect((await as(person.userId).get({ openingId: opening.id })).answer).toMatchObject({
			status: "pending",
			email: null,
		});
		const codes = await Promise.all([
			codeOf(decide(practice, sent.id, "accept")),
			codeOf(decide(practice, sent.id, "decline")),
		]);
		expect(codes.sort()).toEqual(["ANSWER_CLOSED", "OK"]);
		// Whoever won, the rest follows from it: settle on an acceptance to read the addresses.
		await db
			.update(locumOpeningAnswers)
			.set({ status: "accepted" })
			.where(eq(locumOpeningAnswers.id, sent.id));
		expect((await as(person.userId).get({ openingId: opening.id })).answer?.email).toBe(
			`${practice.userId}@example.test`,
		);
		expect((await received(practice, opening)).map((row) => row.email)).toEqual([
			`${person.userId}@example.test`,
			null,
		]);
		await decide(practice, second.id, "decline");
		expect(await told(other.userId)).toEqual(["opening_answer_declined"]);
		expect((await as(other.userId).get({ openingId: opening.id })).answer).toMatchObject({
			status: "declined",
			email: null,
		});
		// Nobody decides for another practice.
		expect(await codeOf(decide(other, second.id, "accept"))).toBe("NOT_FOUND");
		// The addresses go a month after the opening is over.
		await end(practice, opening, "fill");
		clock.now = start + 29 * DAY;
		expect((await received(practice, opening))[0]?.email).toBe(`${person.userId}@example.test`);
		clock.now = start + 31 * DAY;
		expect((await received(practice, opening))[0]?.email).toBeNull();
		expect((await as(person.userId).get({ openingId: opening.id })).answer?.email).toBeNull();
	});

	it("gives no contact of an account frozen since it answered", async () => {
		const practice = await practitioner("freeze");
		const person = await practitioner("freeze-reader");
		const sent = await answer(person, await published(practice));
		await db.transaction((tx) => freezeAccount(tx, person.userId, new Date(clock.now)));
		expect(await codeOf(decide(practice, sent.id, "accept"))).toBe("LOCUM_NOT_ELIGIBLE");
		await decide(practice, sent.id, "decline");
	});

	it("erases the text of an answer taken back, and closes those an ended opening leaves", async () => {
		const practice = await practitioner("ends");
		const person = await practitioner("ends-reader");
		const waiting = await practitioner("ends-waiting");
		const opening = await published(practice);
		const sent = await answer(person, opening);
		await answer(waiting, opening);
		await decide(practice, sent.id, "accept");
		await as(person.userId).answers.withdraw({ answerId: sent.id });
		const [row] = await db
			.select()
			.from(locumOpeningAnswers)
			.where(eq(locumOpeningAnswers.id, sent.id));
		expect(row).toMatchObject({ status: "withdrawn", messageEnc: null });
		const left = await received(practice, opening);
		expect(left.map((item) => item.name)).toEqual(["Camille Exemple-ends-waiting"]);
		expect((await as(person.userId).get({ openingId: opening.id })).answer?.email).toBeNull();
		expect(await codeOf(answer(person, opening))).toBe("ALREADY_ANSWERED");
		expect(await codeOf(as(person.userId).answers.withdraw({ answerId: sent.id }))).toBe(
			"ANSWER_CLOSED",
		);
		// Nobody takes back another person's.
		expect(await codeOf(as(person.userId).answers.withdraw({ answerId: left[0]?.id ?? "" }))).toBe(
			"ANSWER_CLOSED",
		);

		const ended = await end(practice, opening, "fill");
		expect(await told(waiting.userId)).toEqual(["opening_closed"]);
		expect(await codeOf(show(practice, ended, "confirm"))).toBe("TRANSITION_REFUSED");
		// Who answered still reads what became of it; the others no longer find it.
		expect(await as(waiting.userId).get({ openingId: opening.id })).toMatchObject({
			open: false,
			status: "filled",
			answer: { status: "closed" },
		});
		const late = await practitioner("ends-late");
		expect(await codeOf(as(late.userId).get({ openingId: opening.id }))).toBe("NOT_FOUND");
	});

	it("limits what a practice publishes and a person answers in a day", async () => {
		const practice = await practitioner("limited");
		const person = await practitioner("limited-reader");
		const opening = await published(practice);
		await answer(person, opening);
		expect(limits.keys.filter((key) => key.startsWith("openings-"))).toEqual([
			`openings-publish:${practice.orgId}`,
			`openings-answer:${person.userId}`,
		]);
		limits.allowed = false;
		expect(await codeOf(answer(person, opening))).toBe("TOO_MANY_REQUESTS");
	});

	it("exports both sides, and takes the answers along with the account", async () => {
		const practice = await practitioner("leave");
		const person = await practitioner("leave-reader");
		const opening = await published(practice);
		await answer(person, opening, "Un message à emporter.");
		const own = (await exportAccount(db, person.userId)).openings;
		expect(own.answers).toMatchObject([{ message: "Un message à emporter.", status: "pending" }]);
		const theirs = (await exportAccount(db, practice.userId)).openings;
		expect(theirs.openings).toMatchObject([{ id: opening.id, answersReceived: 1 }]);
		// Who answered is another person: only counted.
		expect(JSON.stringify(theirs)).not.toMatch(/emporter|leave-reader/);

		await deleteAccount(db, memoryDriver(), { userId: person.userId, practices: {} });
		expect(await received(practice, opening)).toEqual([]);
	});

	it("withdraws the openings of a practice that closes, and tells who was waiting", async () => {
		const practice = await practitioner("close");
		const person = await practitioner("close-reader");
		await answer(person, await published(practice));
		await deleteAccount(db, memoryDriver(), { userId: practice.userId, practices: {} });
		expect(await told(person.userId)).toEqual(["opening_closed"]);
		expect(
			await db.select().from(locumOpenings).where(eq(locumOpenings.organizationId, practice.orgId)),
		).toEqual([]);
	});

	it("withdraws what an impostor published, and erases what they answered", async () => {
		const impostor = await practitioner("impostor");
		const practice = await practitioner("impostor-host");
		const opening = await published(impostor, anonymous);
		const elsewhere = await published(practice);
		await answer(impostor, elsewhere);
		const rightful = await addUser("rightful");
		const contest = randomUUID();
		await db.insert(claims).values({
			id: contest,
			practitionerId: impostor.practitionerId,
			userId: rightful,
			status: "in_review",
			contest: true,
			submittedAt: new Date(),
		});
		await db.insert(claimChecks).values([
			{ claimId: contest, method: "document", status: "passed", passedAt: new Date() },
			{ claimId: contest, method: "phone_callback", status: "passed", passedAt: new Date() },
		]);
		await approveClaim(db, contest, await addUser("admin"), "contest");
		const [row] = await db.select().from(locumOpenings).where(eq(locumOpenings.id, opening.id));
		expect(row?.status).toBe("withdrawn");
		expect(await received(practice, elsewhere)).toEqual([]);
	});

	it("moves the messages to a new master key", async () => {
		const practice = await practitioner("rotation");
		const opening = await published(practice);
		await answer(await practitioner("rotation-reader"), opening, "Sous une autre clé.");
		process.env.ENCRYPTION_KEYS = `${oldKey},${newKey}`;
		process.env.ENCRYPTION_ACTIVE_KEY = "new";
		expect((await rotateKeys(db, null)).texts).toBeGreaterThanOrEqual(1);
		expect((await rotateKeys(db, null)).texts).toBe(0);
		process.env.ENCRYPTION_KEYS = newKey;
		expect((await received(practice, opening))[0]?.message).toBe("Sous une autre clé.");
		// The tests that follow read and write under the old key.
		process.env.ENCRYPTION_KEYS = `${oldKey},${newKey}`;
		process.env.ENCRYPTION_ACTIVE_KEY = "old";
		await rotateKeys(db, null);
	});

	it("deletes an opening and its answers twelve months after its end, with the feature off too", async () => {
		const practice = await practitioner("keep");
		const person = await practitioner("keep-reader");
		const filled = await published(practice);
		await answer(person, filled);
		await end(practice, filled, "fill");
		const expired = await published(practice);
		process.env.FEATURE_OPENINGS = "false";
		const left = async () =>
			(
				await db
					.select({ id: locumOpenings.id })
					.from(locumOpenings)
					.where(
						and(
							eq(locumOpenings.organizationId, practice.orgId),
							eq(locumOpenings.status, "published"),
						),
					)
			).length +
			(
				await db
					.select({ id: locumOpeningAnswers.id })
					.from(locumOpeningAnswers)
					.where(eq(locumOpeningAnswers.userId, person.userId))
			).length;
		await runOpeningsJob(db, start + 360 * DAY);
		expect(await left()).toBe(2);
		await runOpeningsJob(db, start + 370 * DAY);
		expect(await left()).toBe(1);
		await runOpeningsJob(db, start + (OPENING_VALID_DAYS + 370) * DAY);
		expect(await left()).toBe(0);
		expect(expired.id).not.toBe(filled.id);
	});
});
