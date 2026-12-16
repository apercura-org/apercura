/**
 * Replacement contracts against a real, migrated database (DATABASE_URL_TEST): every transition on
 * both sides, two signatures at once, an outdated version, who signs and who reads the file, the
 * reminders, and what leaving, the retention, the export and a key rotation do. Synthetic data
 * only, in a database of its own (it runs global jobs). Skipped when the variable is unset.
 */
import { randomBytes, randomUUID } from "node:crypto";
import { addDays } from "@apercura/core/locum";
import { instantToLocalDate } from "@apercura/core/time";
import { createDb, type Database } from "@apercura/db";
import {
	claims,
	locumContractEvents,
	locumContracts,
	locumEngagementDays,
	locumEngagements,
	locumFeeNotes,
	locumProfiles,
	locumStatements,
	member,
	notifications,
	organization,
	user,
} from "@apercura/db/schema";
import { TRPCError } from "@trpc/server";
import { and, eq, isNull, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { isolatedDatabase } from "~/test/isolated-database";
import { pdfText } from "~/test/pdf-text";
import { type Context, createCallerFactory, type SessionContext } from "~/trpc/init";
import { locumRouter } from "~/trpc/routers/locum";

const url = process.env.DATABASE_URL_TEST;
process.env.FEATURE_LOCUM = "true";
process.env.FEATURE_LOCUM_CONTRACTS = "true";
process.env.FEATURE_NOTIFICATIONS = "true";
// The links of the e-mails, the unsubscribe one included, are signed.
process.env.APP_URL = "https://apercura.example";
process.env.BETTER_AUTH_SECRET = randomBytes(32).toString("base64");
process.env.ENCRYPTION_KEYS = `1:${randomBytes(32).toString("base64")}`;
process.env.ENCRYPTION_ACTIVE_KEY = "1";

/** What the file route's checks read: the session of the request, and the database. */
const request: { current: SessionContext | null; db: Database | null } = {
	current: null,
	db: null,
};
vi.mock("next/server", async (original) => ({
	...(await original<typeof import("next/server")>()),
	connection: async () => {},
}));
vi.mock("~/server/auth/session", () => ({ getSessionFor: async () => request.current }));
vi.mock("~/server/db", () => ({ getDb: () => request.db }));

const createCaller = createCallerFactory(locumRouter);
type Caller = ReturnType<typeof createCaller>;
type Draft = Parameters<Caller["contracts"]["practice"]["save"]>[0]["data"];

interface Person {
	userId: string;
	orgId: string;
	practitionerId: number;
	name: string;
}

const PARIS = "Europe/Paris";
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

describe.skipIf(!url)("replacement contracts (database)", { timeout: 60_000 }, async () => {
	const { deleteAccount, exportAccount } = await import("~/server/account/service");
	const { drainStorageDeletions } = await import("~/server/claims/service");
	const { rotateKeys } = await import("~/server/keys/rotation");
	const { memoryDriver, setStorage } = await import("~/server/storage");
	const { resetPlatformKeyring } = await import("~/server/crypto/platform");
	const { runLocumJob } = await import("./lifecycle");
	const { GET } = await import("~/app/api/pro/locum/contracts/[id]/route");

	const database = isolatedDatabase("contracts");
	const storage = memoryDriver();
	let db: Database;
	const clock = { now: 0 };
	const START = Date.now();
	const today = instantToLocalDate(START, PARIS).toString();

	beforeAll(async () => {
		db = createDb({ url: await database.create(), max: 8 });
		request.db = db;
		setStorage(storage);
	}, 60_000);
	afterAll(async () => {
		setStorage(undefined);
		await db?.close();
		await database.drop();
	});
	beforeEach(() => {
		clock.now = START;
	});

	const sessionOf = (userId: string, mfaVerifiedAt = new Date(clock.now)): SessionContext => ({
		session: {
			id: `session-${userId}`,
			userId,
			expiresAt: new Date(Date.now() + 3_600_000),
			mfaVerifiedAt,
		},
		user: { id: userId, email: `${userId}@example.test`, name: userId, emailVerified: true },
	});

	function callerOf(userId: string, mfaVerifiedAt?: Date) {
		const ctx: Context = {
			headers: new Headers(),
			db: () => db,
			getSession: async () => sessionOf(userId, mfaVerifiedAt),
			rateLimit: async () => true,
			now: () => clock.now,
		};
		return createCaller(ctx);
	}
	const as = (userId: string, mfaVerifiedAt?: Date) => callerOf(userId, mfaVerifiedAt).contracts;

	async function codeOf(promise: Promise<unknown>) {
		try {
			await promise;
			return "OK";
		} catch (error) {
			if (error instanceof TRPCError) return error.message;
			throw error;
		}
	}

	let count = 0;

	/** A practitioner with a verified claim and a practice of their own. */
	async function practitioner(label: string, profession = "10"): Promise<Person> {
		count += 1;
		const userId = `${label}-${randomUUID().slice(0, 8)}`;
		const orgId = `org-${userId}`;
		await db
			.insert(user)
			.values({ id: userId, name: userId, email: `${userId}@example.test`, emailVerified: true });
		await db.insert(organization).values({ id: orgId, name: `Cabinet ${label}`, slug: orgId });
		await db
			.insert(member)
			.values({ id: `member-${userId}`, organizationId: orgId, userId, role: "owner" });
		const [page] = await db.$client<{ id: number }[]>`
			INSERT INTO directory.practitioners (national_id, first_name, last_name, first_name_source,
				last_name_source, profession_code, listing_slug, slug, claim_status, owner_org_id)
			VALUES (${`TEST${count}`}, 'Élodie', ${`Exemple-${label}`}, 'ELODIE', 'EXEMPLE',
				${profession}, 'fictif', ${`elodie-${userId}`}, 'claimed', ${orgId})
			RETURNING id
		`;
		const practitionerId = page?.id ?? 0;
		await db.insert(claims).values({
			id: `claim-${userId}`,
			practitionerId,
			userId,
			status: "verified",
			verifiedAt: new Date(),
		});
		return { userId, orgId, practitionerId, name: `Élodie Exemple-${label}` };
	}

	/** A confirmed replacement of `practice` by `locum`, in ten days. */
	async function engaged(
		options: { profession?: string; startsIn?: number; practice?: Person; locum?: Person } = {},
	) {
		const { profession = "10", startsIn = 10 } = options;
		const practice = options.practice ?? (await practitioner("practice", profession));
		const locum = options.locum ?? (await practitioner("locum", profession));
		const [profile] = await db
			.insert(locumProfiles)
			.values({ userId: locum.userId, practitionerId: locum.practitionerId })
			.onConflictDoUpdate({ target: locumProfiles.userId, set: { active: true } })
			.returning({ id: locumProfiles.id });
		const startsOn = addDays(today, startsIn);
		const endsOn = addDays(today, startsIn + 1);
		const [engagement] = await db
			.insert(locumEngagements)
			.values({
				organizationId: practice.orgId,
				profileId: profile?.id,
				locumName: locum.name,
				replacedName: practice.name,
				organizationName: "Cabinet fictif",
				addressLine: "1 rue de l’Exemple",
				postcode: "75011",
				town: "Paris",
				professionCode: profession,
				listingSlug: "fictif",
				retrocessionPercent: 80,
				startsOn,
				endsOn,
				timeZone: PARIS,
			})
			.returning({ id: locumEngagements.id });
		const engagementId = engagement?.id ?? "";
		await db.insert(locumEngagementDays).values([
			{ engagementId, profileId: profile?.id, date: startsOn, part: "full" },
			{ engagementId, profileId: profile?.id, date: endsOn, part: "morning" },
		]);
		return { practice, locum, engagementId };
	}
	type World = Awaited<ReturnType<typeof engaged>>;

	const draft = (over: Partial<Draft["terms"]> = {}): Draft => ({
		details: { address: "1 rue de l’Exemple, 75011 Paris", council: "Conseil de Paris" },
		terms: {
			collectedBy: "locum",
			retrocessionPercent: 80,
			dailyMinimumCents: null,
			paymentDays: 15,
			travelAllowances: "locum",
			equipment: "un cabinet équipé",
			absenceReason: null,
			noticeDays: null,
			nonInstallation: null,
			installationWaiver: false,
			...over,
		},
	});

	const practiceView = (world: World) =>
		as(world.practice.userId).practice.ofEngagement({
			organizationId: world.practice.orgId,
			engagementId: world.engagementId,
		});
	const locumView = (world: World) =>
		as(world.locum.userId).mine.ofEngagement({ engagementId: world.engagementId });
	async function current(world: World) {
		const [contract] = (await practiceView(world)).contracts;
		if (!contract) throw new Error("No contract");
		return contract;
	}

	/** Proposed by the practice and completed by the locum: ready for both signatures. */
	async function ready(world: World, data = draft()) {
		const { practice, locum, engagementId } = world;
		const { contractId } = await as(practice.userId).practice.save({
			organizationId: practice.orgId,
			engagementId,
			draft: null,
			data,
		});
		await propose(world);
		if ((await current(world)).incomplete) {
			await as(locum.userId).mine.complete({
				contractId,
				version: 1,
				details: { address: "2 rue de l’Exemple, 69001 Lyon", council: "Conseil du Rhône" },
			});
		}
		return contractId;
	}

	async function propose(world: World) {
		const contract = await current(world);
		await as(world.practice.userId).practice.propose({
			organizationId: world.practice.orgId,
			contractId: contract.id,
			seenAt: contract.seenAt,
		});
	}

	async function sign(
		world: World,
		side: "practice" | "locum",
		over: { name?: string; sha?: string; mfaVerifiedAt?: Date } = {},
	) {
		const contract = await current(world);
		const person = world[side];
		const input = {
			contractId: contract.id,
			documentSha256: over.sha ?? contract.documentSha256 ?? "",
			name: over.name ?? person.name,
			consent: true as const,
		};
		const caller = as(person.userId, over.mfaVerifiedAt);
		return side === "practice"
			? caller.practice.sign({ organizationId: person.orgId, ...input })
			: caller.mine.sign(input);
	}

	const get = (id: string, userId: string | null, query = "") => {
		request.current = userId ? sessionOf(userId) : null;
		return GET(new Request(`http://localhost/api/pro/locum/contracts/${id}${query}`), {
			params: Promise.resolve({ id }),
		});
	};
	const told = async (userId: string) => {
		const rows = await db.execute<{ kind: string }>(sql`
			select kind from directory.notifications where user_id = ${userId} order by created_at, kind
		`);
		return [...rows].map((row) => row.kind);
	};

	it("goes from a draft to a contract both signed, readable by them only", async () => {
		const world = await engaged();
		const { practice, locum } = world;
		const id = await ready(world);
		expect(await current(world)).toMatchObject({
			status: "proposed",
			version: 2,
			incomplete: false,
		});
		expect((await current(world)).content?.locum).toMatchObject({
			name: locum.name,
			council: "Conseil du Rhône",
		});

		expect(await sign(world, "locum", { name: "elodie exemple locum" })).toEqual({
			status: "partly_signed",
		});
		expect(await codeOf(sign(world, "locum"))).toBe("TRANSITION_REFUSED");
		expect(await sign(world, "practice")).toEqual({ status: "signed" });

		const contract = await current(world);
		expect(contract.signatures.map(({ side, name }) => [side, name])).toEqual([
			["locum", "elodie exemple locum"],
			["practice", practice.name],
		]);
		const signed = await get(id, locum.userId);
		expect(signed.headers.get("content-type")).toBe("application/pdf");
		expect(signed.headers.get("cache-control")).toBe("no-store, private");
		const text = pdfText(new Uint8Array(await signed.arrayBuffer())).replaceAll(" ", " ");
		expect(text).toContain("Page de signature");
		expect(text).toContain("elodie exemple locum");
		expect(text.replace(/\s/g, "")).toContain(contract.documentSha256);

		// The hash is the one of the document they were shown, which is kept.
		const { sha256 } = await import("./contract-pdf");
		const shown = await get(
			id,
			practice.userId,
			`?organizationId=${practice.orgId}&document=unsigned`,
		);
		expect(sha256(new Uint8Array(await shown.arrayBuffer()))).toBe(contract.documentSha256);

		// Stored encrypted, and nothing but the two documents is left once the queue is emptied.
		await drainStorageDeletions(db, storage);
		const [row] = await db.select().from(locumContracts).where(eq(locumContracts.id, id));
		expect([...storage.objects.keys()].sort()).toEqual([row?.documentKey, row?.signedKey].sort());
		for (const bytes of storage.objects.values()) {
			expect(Buffer.from(bytes).toString("latin1")).not.toContain("%PDF");
		}

		expect(await told(locum.userId)).toEqual(["locum_contract_proposed", "locum_contract_signed"]);
		expect(await told(practice.userId)).toEqual([
			"locum_contract_completed",
			"locum_contract_partly_signed",
			"locum_contract_signed",
		]);
	});

	it("gives the file to the two sides and to nobody else", async () => {
		const world = await engaged();
		const { practice, locum } = world;
		const id = await ready(world);
		const stranger = await practitioner("stranger");
		const status = async (userId: string | null, query?: string) =>
			(await get(id, userId, query)).status;
		expect(await status(null)).toBe(401);
		expect(await status(stranger.userId)).toBe(404);
		expect(await status(stranger.userId, `?organizationId=${practice.orgId}`)).toBe(403);
		expect(await status(stranger.userId, `?organizationId=${stranger.orgId}`)).toBe(404);
		expect(await status(practice.userId)).toBe(404);
		expect(await status(locum.userId)).toBe(200);
		expect(await status(practice.userId, `?organizationId=${practice.orgId}`)).toBe(200);
		expect((await get("not-a-uuid", locum.userId)).status).toBe(404);
		request.current = sessionOf(locum.userId);
		request.current.session.mfaVerifiedAt = null;
		expect(
			(await GET(new Request("http://localhost/"), { params: Promise.resolve({ id }) })).status,
		).toBe(403);
		process.env.FEATURE_LOCUM_CONTRACTS = "false";
		expect(await status(locum.userId)).toBe(404);
		expect(await codeOf(locumView(world))).toBe("LOCUM_CONTRACTS_DISABLED");
		process.env.FEATURE_LOCUM_CONTRACTS = "true";
		process.env.FEATURE_LOCUM = "false";
		expect(await status(locum.userId)).toBe(404);
		process.env.FEATURE_LOCUM = "true";
	});

	it("hides a first draft from the locum, then voids the signatures when a change is asked", async () => {
		const world = await engaged();
		const { practice, locum, engagementId } = world;
		const { contractId } = await as(practice.userId).practice.save({
			organizationId: practice.orgId,
			engagementId,
			draft: null,
			data: draft(),
		});
		expect((await locumView(world)).contracts).toEqual([]);
		expect(
			await codeOf(as(locum.userId).mine.requestChange({ contractId, version: 1, request: "Non" })),
		).toBe("NOT_FOUND");
		await propose(world);
		// The practice signs only once the locum's details are in.
		expect(await codeOf(sign(world, "practice"))).toBe("CONTRACT_INCOMPLETE");
		const details = { address: "2 rue de l’Exemple", council: "Conseil du Rhône" };
		await as(locum.userId).mine.complete({ contractId, version: 1, details });
		await sign(world, "practice");
		const before = (await current(world)).documentSha256 ?? "";

		expect(
			await codeOf(as(locum.userId).mine.requestChange({ contractId, version: 1, request: "Non" })),
		).toBe("STALE_REVISION");
		await as(locum.userId).mine.requestChange({
			contractId,
			version: 2,
			request: "Un préavis de huit jours.",
		});
		const reopened = await current(world);
		expect(reopened).toMatchObject({
			status: "draft",
			documentSha256: null,
			change: { by: "locum", text: "Un préavis de huit jours." },
		});
		expect((await locumView(world)).contracts[0]).toMatchObject({ status: "draft", content: null });
		expect((await get(contractId, locum.userId)).status).toBe(404);

		await as(practice.userId).practice.save({
			organizationId: practice.orgId,
			engagementId,
			draft: { contractId, seenAt: reopened.seenAt },
			data: draft({ noticeDays: 8 }),
		});
		// A colleague who still has the old draft open overwrites nothing.
		expect(
			await codeOf(
				as(practice.userId).practice.save({
					organizationId: practice.orgId,
					engagementId,
					draft: { contractId, seenAt: reopened.seenAt },
					data: draft(),
				}),
			),
		).toBe("STALE_REVISION");
		await propose(world);
		const proposed = await current(world);
		expect(proposed).toMatchObject({ version: 3, signatures: [], change: null, incomplete: false });
		expect(proposed.content?.terms.noticeDays).toBe(8);
		// The document read before the change can no longer be signed.
		expect(await codeOf(sign(world, "locum", { sha: before }))).toBe("STALE_REVISION");
		await sign(world, "locum");
		expect(await sign(world, "practice")).toEqual({ status: "signed" });
	});

	it("takes two signatures given at once, and one side's only once", async () => {
		const world = await engaged();
		await ready(world);
		const both = await Promise.all([sign(world, "practice"), sign(world, "locum")]);
		expect(both.map(({ status }) => status).sort()).toEqual(["partly_signed", "signed"]);
		expect((await current(world)).signatures).toHaveLength(2);

		const other = await engaged();
		await ready(other);
		const twice = await Promise.allSettled([sign(other, "locum"), sign(other, "locum")]);
		expect(twice.map(({ status }) => status).sort()).toEqual(["fulfilled", "rejected"]);
		expect((await current(other)).signatures).toHaveLength(1);
	});

	it("never signs a version that changes at the same moment", async () => {
		const world = await engaged();
		const id = await ready(world);
		await sign(world, "practice");
		const [signed, changed] = await Promise.allSettled([
			sign(world, "locum"),
			as(world.practice.userId).practice.reopen({
				organizationId: world.practice.orgId,
				contractId: id,
				version: 2,
			}),
		]);
		expect([signed.status, changed.status].sort()).toEqual(["fulfilled", "rejected"]);
		expect((await current(world)).status).toBe(signed.status === "fulfilled" ? "signed" : "draft");
	});

	it("lets only the practitioner named in the contract sign, freshly identified", async () => {
		const world = await engaged();
		const { practice } = world;
		await ready(world);
		const colleague = await practitioner("colleague");
		await db.insert(member).values({
			id: `member-of-${colleague.userId}`,
			organizationId: practice.orgId,
			userId: colleague.userId,
			role: "practitioner",
		});
		const contract = await current(world);
		const input = {
			organizationId: practice.orgId,
			contractId: contract.id,
			documentSha256: contract.documentSha256 ?? "",
			name: practice.name,
			consent: true as const,
		};
		expect(await codeOf(as(colleague.userId).practice.sign(input))).toBe("NOT_THE_SIGNER");
		await db
			.update(member)
			.set({ role: "assistant" })
			.where(eq(member.id, `member-of-${colleague.userId}`));
		expect(await codeOf(as(colleague.userId).practice.sign(input))).toBe("FORBIDDEN");
		expect(await codeOf(sign(world, "practice", { name: "Quelqu’un d’autre" }))).toBe(
			"SIGNER_NAME",
		);
		const stale = new Date(clock.now - 16 * MINUTE);
		expect(await codeOf(sign(world, "practice", { mfaVerifiedAt: stale }))).toBe("MFA_STALE");
		// @ts-expect-error: without the consent, the request is not even valid.
		await expect(as(practice.userId).practice.sign({ ...input, consent: false })).rejects.toThrow();
		expect((await current(world)).signatures).toEqual([]);
	});

	it("refuses a signature when the wording changed since the proposal", async () => {
		const world = await engaged();
		const id = await ready(world);
		await db
			.update(locumContracts)
			.set({ content: sql`jsonb_set(content, '{place}', '"Ailleurs"')` })
			.where(eq(locumContracts.id, id));
		expect(await codeOf(sign(world, "locum"))).toBe("CONTRACT_OUTDATED");
	});

	it("closes the workflow on a paper signature, which can be taken back", async () => {
		const world = await engaged();
		const { practice, locum } = world;
		const id = await ready(world);
		await as(locum.userId).mine.signedOnPaper({ contractId: id, version: 2 });
		expect(await current(world)).toMatchObject({ status: "signed_on_paper" });
		expect(await codeOf(sign(world, "practice"))).toBe("TRANSITION_REFUSED");
		await as(practice.userId).practice.reopen({
			organizationId: practice.orgId,
			contractId: id,
			version: 2,
		});
		expect(await current(world)).toMatchObject({ status: "draft", council: null });
		await as(practice.userId).practice.abandon({ organizationId: practice.orgId, contractId: id });
		expect((await current(world)).status).toBe("void");
		// A new one may then start from nothing.
		clock.now += MINUTE;
		expect(await ready(world)).not.toBe(id);
	});

	it("never changes a signed contract: an amendment is another one, linked to it", async () => {
		const world = await engaged();
		const { practice } = world;
		const id = await ready(world);
		await sign(world, "practice");
		await sign(world, "locum");
		expect(
			await codeOf(
				as(practice.userId).practice.reopen({
					organizationId: practice.orgId,
					contractId: id,
					version: 2,
				}),
			),
		).toBe("TRANSITION_REFUSED");
		for (const change of [
			sql`update locum.contracts set content = '{}' where id = ${id}::uuid`,
			sql`update locum.contracts set status = 'void' where id = ${id}::uuid`,
			sql`delete from locum.contracts where id = ${id}::uuid`,
		]) {
			await expect(db.execute(change)).rejects.toThrow();
		}

		clock.now += MINUTE;
		const amendment = await ready(world, draft({ retrocessionPercent: 85 }));
		const [latest, original] = (await practiceView(world)).contracts;
		expect(latest).toMatchObject({
			id: amendment,
			status: "proposed",
			version: 1,
			amends: { reference: original?.reference },
		});
		// The locum's details come from the contract it amends: nothing to type again.
		expect(latest?.content?.locum.council).toBe("Conseil du Rhône");
		await sign(world, "locum");
		await sign(world, "practice");
		const after = (await practiceView(world)).contracts;
		expect(after.map((contract) => [contract.status, contract.isLatest])).toEqual([
			["signed", true],
			["signed", false],
		]);
	});

	it("allows one contract in progress, whoever saves first", async () => {
		const world = await engaged();
		const save = () =>
			as(world.practice.userId).practice.save({
				organizationId: world.practice.orgId,
				engagementId: world.engagementId,
				draft: null,
				data: draft(),
			});
		const results = await Promise.allSettled([save(), save()]);
		expect(results.map(({ status }) => status).sort()).toEqual(["fulfilled", "rejected"]);
		expect((await practiceView(world)).contracts).toHaveLength(1);
	});

	it("has a contract for nurses with a reason, and none for dentists", async () => {
		const nurses = await engaged({ profession: "60" });
		const save = (world: World, data: Draft) =>
			as(world.practice.userId).practice.save({
				organizationId: world.practice.orgId,
				engagementId: world.engagementId,
				draft: null,
				data,
			});
		expect(await codeOf(save(nurses, draft()))).toBe("CONTRACT_INCOMPLETE");
		await save(
			nurses,
			draft({ absenceReason: "leave", nonInstallation: { months: 24, area: "Paris" } }),
		);
		// A clause their contract does not have is dropped, whatever was posted.
		expect((await current(nurses)).content?.terms).toMatchObject({
			absenceReason: "leave",
			nonInstallation: null,
		});
		const dentists = await engaged({ profession: "40" });
		expect(await codeOf(save(dentists, draft()))).toBe("WRONG_PROFESSION");
	});

	it("stops everything but reading when the replacement is cancelled", async () => {
		const world = await engaged();
		const id = await ready(world);
		await sign(world, "locum");
		await db
			.update(locumEngagements)
			.set({
				status: "cancelled",
				cancelledAt: new Date(),
				cancelledBy: "locum",
				cancelCause: "requested",
			})
			.where(eq(locumEngagements.id, world.engagementId));
		expect(await codeOf(sign(world, "practice"))).toBe("ENGAGEMENT_CANCELLED");
		expect((await locumView(world)).status).toBe("cancelled");
		expect((await get(id, world.locum.userId)).status).toBe(200);
	});

	it("reminds each side twice to send the contract, until it says it did", async () => {
		const world = await engaged({ startsIn: 60 });
		const { practice, locum } = world;
		const id = await ready(world);
		await sign(world, "practice");
		await sign(world, "locum");
		const reminders = async (userId: string) =>
			(await told(userId)).filter((kind) => kind === "locum_contract_council").length;
		expect((await current(world)).council).toMatchObject({ mine: null, other: null });

		await runLocumJob(db, START + 2 * DAY);
		expect(await reminders(locum.userId)).toBe(0);
		await runLocumJob(db, START + 3 * DAY);
		await runLocumJob(db, START + 4 * DAY);
		expect([await reminders(locum.userId), await reminders(practice.userId)]).toEqual([1, 1]);

		expect(
			await codeOf(
				as(locum.userId).mine.sentToCouncil({ contractId: id, sentOn: addDays(today, 1) }),
			),
		).toBe("INVALID_DAYS");
		await as(locum.userId).mine.sentToCouncil({ contractId: id, sentOn: today });
		expect((await current(world)).council).toMatchObject({ mine: null, other: today });
		await runLocumJob(db, START + 21 * DAY);
		await runLocumJob(db, START + 28 * DAY);
		expect([await reminders(locum.userId), await reminders(practice.userId)]).toEqual([1, 2]);
	});

	it("leaves the signed contract to the other side when one leaves, with its trail", async () => {
		const world = await engaged();
		const { practice, locum } = world;
		const id = await ready(world);
		await sign(world, "practice");
		await sign(world, "locum");
		await as(locum.userId).mine.keep({ engagementId: world.engagementId, keep: true });
		// An unfinished amendment goes with the person who could no longer sign it.
		clock.now += MINUTE;
		const unfinished = await ready(world, draft({ retrocessionPercent: 70 }));

		const exported = await exportAccount(db, locum.userId);
		const contracts = JSON.parse(JSON.stringify(exported)).locum.contracts;
		expect(contracts.map((contract: { id: string }) => contract.id)).toEqual([id, unfinished]);
		expect(contracts[0].events.map((event: { kind: string }) => event.kind)).toEqual([
			"proposed",
			"completed",
			"signed",
			"signed",
		]);

		await deleteAccount(db, storage, { userId: locum.userId, practices: {} });
		const view = await practiceView(world);
		expect(view.contracts.map((contract) => contract.id)).toEqual([id]);
		expect(view.contracts[0]?.signatures).toHaveLength(2);
		expect(view.kept).toEqual({ mine: false, other: false });
		expect((await get(id, practice.userId, `?organizationId=${practice.orgId}`)).status).toBe(200);
		const trail = await db
			.select()
			.from(locumContractEvents)
			.where(eq(locumContractEvents.contractId, id));
		expect(trail.filter((event) => event.side === "locum").map((event) => event.userId)).toEqual([
			null,
			null,
		]);
	});

	it("deletes the contract and its files with the replacement, unless a side keeps it all", async () => {
		const world = await engaged();
		const id = await ready(world);
		await sign(world, "practice");
		await sign(world, "locum");
		const [statement] = await db
			.insert(locumStatements)
			.values({
				engagementId: world.engagementId,
				startsOn: today,
				endsOn: today,
				collectedBy: "practice",
				status: "accepted",
				dueCents: 0,
				sentAt: new Date(START),
				acceptedAt: new Date(START),
				countedOn: today,
			})
			.returning({ id: locumStatements.id });
		const statementId = statement?.id ?? "";
		await db.insert(locumFeeNotes).values({
			statementId,
			number: 1,
			issuedOn: today,
			issuerName: "Exemple",
			issuerSoleTrader: true,
			issuerAddressLine: "1 rue de l’Exemple",
			issuerPostcode: "75011",
			issuerTown: "Paris",
			issuerSiren: "732829320",
			clientName: "Exemple",
			clientAddressLine: "1 rue de l’Exemple",
			clientPostcode: "75011",
			clientTown: "Paris",
			vat: "care",
		});
		const accounts = async () => [
			await db.$count(locumStatements, eq(locumStatements.id, statementId)),
			await db.$count(locumFeeNotes, eq(locumFeeNotes.statementId, statementId)),
		];
		const [row] = await db.select().from(locumContracts).where(eq(locumContracts.id, id));
		const late = START + 25 * 31 * DAY;
		const keep = (value: boolean) =>
			as(world.practice.userId).practice.keep({
				organizationId: world.practice.orgId,
				engagementId: world.engagementId,
				keep: value,
			});
		await keep(true);
		expect((await practiceView(world)).kept).toEqual({ mine: true, other: false });
		await runLocumJob(db, late);
		expect((await practiceView(world)).contracts).toHaveLength(1);
		expect(await accounts()).toEqual([1, 1]);
		await keep(false);
		await runLocumJob(db, late);
		expect(await accounts()).toEqual([0, 0]);
		expect(await codeOf(practiceView(world))).toBe("NOT_FOUND");
		await drainStorageDeletions(db, storage);
		expect(storage.objects.has(row?.documentKey ?? "")).toBe(false);
		expect(storage.objects.has(row?.signedKey ?? "")).toBe(false);
	});

	it("gives its terms to the statements of the replacement once it is concluded", async () => {
		const world = await engaged();
		const org = { organizationId: world.practice.orgId };
		const { engagementId } = world;
		await ready(
			world,
			draft({ retrocessionPercent: 72.5, dailyMinimumCents: 30_000, travelAllowances: "shared" }),
		);
		const statements = () => callerOf(world.practice.userId).statements.practice;
		await statements().setCollector({ ...org, engagementId, collectedBy: "practice" });
		const started = async () => {
			clock.now = START + 11 * DAY;
			const { id } = await statements().create({ ...org, engagementId, month: null });
			const view = await statements().get({ ...org, statementId: id });
			await statements().discard({ ...org, statementId: id, revision: view.revision });
			clock.now = START;
			return view;
		};
		// Proposed, it binds nobody yet.
		expect(await started()).toMatchObject({
			terms: { locumShareBps: 8_000, travelShareBps: null, dailyMinimumCents: null },
			agreed: { fromContract: false },
		});
		await sign(world, "practice");
		await sign(world, "locum");
		const terms = { locumShareBps: 7_250, travelShareBps: 7_250, dailyMinimumCents: 30_000 };
		expect(await started()).toMatchObject({ terms, agreed: { ...terms, fromContract: true } });
	});

	it("tells those who may act on it, until they have the contract on screen", async () => {
		const world = await engaged();
		const { practice, locum, engagementId } = world;
		const assistant = `assistant-${randomUUID().slice(0, 8)}`;
		await db.insert(user).values({
			id: assistant,
			name: assistant,
			email: `${assistant}@example.test`,
			emailVerified: true,
		});
		await db.insert(member).values({
			id: `member-${assistant}`,
			organizationId: practice.orgId,
			userId: assistant,
			role: "assistant",
		});
		await ready(world);
		// A version to sign is for those who commit the practice, a change for those who write.
		expect(await told(assistant)).toEqual([]);
		expect(await told(practice.userId)).toEqual(["locum_contract_completed"]);
		const unread = (userId: string) =>
			db.$count(notifications, and(eq(notifications.userId, userId), isNull(notifications.readAt)));
		const seenAt = (await locumView(world)).contracts[0]?.seenAt ?? 0;
		await sign(world, "practice");
		expect(await unread(locum.userId)).toBe(2);
		// The signature came after what they read.
		await as(locum.userId).mine.read({ engagementId, seenAt });
		expect(await unread(locum.userId)).toBe(2);
		const now = (await locumView(world)).contracts[0]?.seenAt ?? 0;
		expect(await codeOf(as(practice.userId).mine.read({ engagementId, seenAt: now }))).not.toBe(
			"OK",
		);
		await as(locum.userId).mine.read({ engagementId, seenAt: now });
		expect([await unread(locum.userId), await unread(practice.userId)]).toEqual([0, 1]);
		const { version, id: contractId } = await current(world);
		await as(locum.userId).mine.requestChange({ contractId, version, request: "Le préavis." });
		expect(await told(assistant)).toEqual(["locum_contract_change"]);
	});

	it("deletes what it wrote when the proposal fails", async () => {
		const world = await engaged();
		await as(world.practice.userId).practice.save({
			organizationId: world.practice.orgId,
			engagementId: world.engagementId,
			draft: null,
			data: draft(),
		});
		const before = storage.objects.size;
		const put = vi.spyOn(storage, "put").mockRejectedValueOnce(new Error("storage down"));
		await expect(propose(world)).rejects.toThrow();
		put.mockRestore();
		expect(storage.objects.size).toBe(before);
		expect((await current(world)).status).toBe("draft");
	});

	it("is encrypted again with the new master key", async () => {
		const world = await engaged();
		const id = await ready(world);
		const before = process.env.ENCRYPTION_KEYS;
		process.env.ENCRYPTION_KEYS = `${before},2:${randomBytes(32).toString("base64")}`;
		process.env.ENCRYPTION_ACTIVE_KEY = "2";
		resetPlatformKeyring();
		expect((await rotateKeys(db, storage)).documents).toBeGreaterThan(0);
		expect((await rotateKeys(db, storage)).documents).toBe(0);
		process.env.ENCRYPTION_KEYS = process.env.ENCRYPTION_KEYS.split(",")[1];
		resetPlatformKeyring();
		expect((await get(id, world.locum.userId)).status).toBe(200);
	});
});
