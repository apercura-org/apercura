/**
 * Pages managed by their structure against a real, migrated database (DATABASE_URL_TEST): the claim
 * and its refusals, two people claiming one establishment, the team, what a structure may reach,
 * the practitioners it invites, and what handing over, closing, deleting an account and exporting
 * make of it. Synthetic data only; skipped when the variable is unset.
 */
import { randomBytes } from "node:crypto";
import { createDb, type Database } from "@apercura/db";
import {
	claimDocuments,
	claims,
	invitation,
	member,
	organization,
	practitionerProfiles,
	practitioners,
	structureProfessionals,
	user,
} from "@apercura/db/schema";
import { and, eq } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { isolatedDatabase } from "~/test/isolated-database";

vi.mock("next/cache", () => ({ cacheLife: () => {}, cacheTag: () => {}, revalidateTag: () => {} }));
let database: Database;
vi.mock("../db", async (original) => ({
	...(await original<typeof import("../db")>()),
	getDb: () => database,
	getSql: () => database.$client,
}));

const url = process.env.DATABASE_URL_TEST;
const DAY = 86_400_000;
const PHONE = "+33199000321";

process.env.ENCRYPTION_KEYS = `1:${randomBytes(32).toString("base64")}`;
process.env.ENCRYPTION_ACTIVE_KEY = "1";

/** A valid RPPS (Luhn) of the synthetic range. */
function rppsOf(number: number): string {
	const body = `1999${String(number).padStart(6, "0")}`;
	const sum = [...body].reverse().reduce((total, digit, index) => {
		const value = Number(digit) * (index % 2 === 0 ? 2 : 1);
		return total + (value > 9 ? value - 9 : value);
	}, 0);
	return `${body}${(10 - (sum % 10)) % 10}`;
}

describe.skipIf(!url)("structures (database)", { timeout: 30_000 }, async () => {
	const { createCallerFactory, createTRPCRouter } = await import("~/trpc/init");
	const { structuresRouter } = await import("~/trpc/routers/structures");
	const { claimsRouter } = await import("~/trpc/routers/claims");
	const { adminRouter } = await import("~/trpc/routers/admin");
	const { teamRouter } = await import("~/trpc/routers/team");
	const { scheduleRouter } = await import("~/trpc/routers/schedule");
	const { profileRouter } = await import("~/trpc/routers/profile");
	const { statsRouter } = await import("~/trpc/routers/stats");
	const claim = await import("../claims/service");
	const { purgeStructureLinks } = await import("./lifecycle");
	const { deleteAccount, deletionPlan, exportAccount } = await import("../account/service");
	const { requireMember } = await import("../auth/route-guard");
	const { getEstablishment, getStructuresOf } = await import("../queries/establishment");
	const { refreshPractitioners } = await import("../refresh");
	const { memoryDriver } = await import("../storage");

	const createCaller = createCallerFactory(
		createTRPCRouter({
			structures: structuresRouter,
			claims: claimsRouter,
			admin: adminRouter,
			team: teamRouter,
			schedule: scheduleRouter,
			profile: profileRouter,
			stats: statsRouter,
		}),
	);
	const isolated = isolatedDatabase("structures");
	const storage = memoryDriver();
	const admin = "structures-admin";
	let db: Database;
	let now = Date.now();
	let next = 0;

	const caller = (userId: string) =>
		createCaller({
			headers: new Headers(),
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
			now: () => now,
		});
	const codeOf = (promise: Promise<unknown>) =>
		promise.then(
			() => "OK",
			(error: { code?: string; message: string }) =>
				/^[A-Z_]+$/.test(error.message) ? error.message : (error.code ?? "ERROR"),
		);

	const codesOf = (promises: Promise<unknown>[]) => Promise.all(promises.map(codeOf));

	async function person(label: string) {
		next += 1;
		const id = `${label}-${next}`;
		await db.insert(user).values({
			id,
			name: id,
			email: `${id}@example.test`,
			emailVerified: true,
			twoFactorEnabled: true,
		});
		return id;
	}

	/** An establishment of FINESS+ as the import leaves it, unclaimed. */
	async function establishment({
		phone = null,
		ameliPhone = PHONE,
		kind = "FR_HEALTH_CENTRE",
	}: {
		phone?: string | null;
		ameliPhone?: string | null;
		kind?: string;
	} = {}) {
		next += 1;
		const number = next;
		const finess = String(750_000_000 + number);
		const sql = db.$client;
		const [place] = await sql<{ id: number }[]>`
			INSERT INTO directory.places (kind, code, name, slug, department_code)
			VALUES ('commune', ${`S${number}`}, 'Exempleville', ${`exempleville-${number}`}, '75')
			RETURNING id
		`;
		const slug = `centre-exemple-${finess}`;
		const name = `Centre de Santé Exemple ${number}`;
		const [page] = await sql<{ id: number }[]>`
			INSERT INTO directory.practitioners (id_scheme, national_id, first_name, last_name,
				first_name_source, last_name_source, profession_code, listing_slug, slug, primary_place_id)
			VALUES ('FR-FINESS', ${finess}, '', ${name}, '', ${name}, ${kind}, 'centre-de-sante', ${slug},
				${place?.id ?? 0})
			RETURNING id
		`;
		const [site] = await sql<{ id: number }[]>`
			INSERT INTO directory.sites (source, source_key, kind, name, finess_et, finess_name, slug,
				address_line, postcode, place_id, phone)
			VALUES ('finess', ${finess}, 'health_center', ${name}, ${finess}, ${name}, ${slug},
				'1 rue de l’Exemple', '75001', ${place?.id ?? 0}, ${phone})
			RETURNING id
		`;
		const id = page?.id ?? 0;
		await sql`
			INSERT INTO directory.activities (practitioner_id, site_id, source, source_key, practice_kind,
				is_primary, ameli_phone)
			VALUES (${id}, ${site?.id ?? 0}, 'finess', ${finess}, 'health_center', true, ${ameliPhone})
		`;
		await refreshPractitioners(sql, [id]);
		return { id, finess, slug, name, siteId: site?.id ?? 0 };
	}
	type Establishment = Awaited<ReturnType<typeof establishment>>;

	/** The claim of a structure with both proofs in, waiting for the administrator. */
	async function claimed(page: Establishment, userId: string) {
		const { id } = await caller(userId).structures.startClaim({ finess: page.finess });
		await claim.addClaimDocument(db, storage, {
			claimId: id,
			userId,
			kind: "structure_mandate",
			bytes: Buffer.from("%PDF-1.4\n% synthetic mandate\n%%EOF\n"),
		});
		const { code } = await claim.issuePhoneCode(db, id, userId);
		await claim.submitClaim(db, id, userId);
		await claim.verifyPhoneCallback(db, { claimId: id, adminId: admin, code, phone: PHONE });
		return id;
	}

	/** A structure whose claim is verified, its owner and its organization. */
	async function structure() {
		const page = await establishment();
		const owner = await person("owner");
		const claimId = await claimed(page, owner);
		const { organizationId } = await claim.approveClaim(db, claimId, admin, null);
		return { ...page, owner, organizationId, claimId };
	}

	/** Someone the owner invited to keep the page up to date. */
	async function manager(of: Awaited<ReturnType<typeof structure>>) {
		const id = await person("manager");
		const { id: invitationId } = await caller(of.owner).team.invite({
			organizationId: of.organizationId,
			email: `${id}@example.test`,
			role: "practitioner",
		});
		await caller(id).team.accept({ invitationId });
		return id;
	}

	/** A practitioner whose page is claimed and published, with the owner of their practice. */
	async function practitioner({ claimed: isClaimed = true } = {}) {
		next += 1;
		const rpps = rppsOf(next);
		const owner = await person("practitioner");
		const organizationId = `practice-${next}`;
		await db
			.insert(organization)
			.values({ id: organizationId, name: "Cabinet Exemple", slug: organizationId });
		await db
			.insert(member)
			.values({ id: `${organizationId}-m`, organizationId, userId: owner, role: "owner" });
		const slug = `camille-exemple-${rpps}`;
		const [row] = await db.$client<{ id: number }[]>`
			INSERT INTO directory.practitioners (national_id, first_name, last_name, first_name_source,
				last_name_source, profession_code, listing_slug, slug, claim_status, owner_org_id)
			VALUES (${rpps}, 'Camille', ${`Exemple${next}`}, 'CAMILLE', 'EXEMPLE', '10',
				'medecin-generaliste', ${slug}, ${isClaimed ? "claimed" : "unclaimed"},
				${isClaimed ? organizationId : null})
			RETURNING id
		`;
		const id = row?.id ?? 0;
		const [site] = await db.$client<{ id: number }[]>`
			INSERT INTO directory.sites (source, source_key, kind, name, postcode)
			VALUES ('ans', ${rpps}, 'office', 'Cabinet Exemple', '75001') RETURNING id
		`;
		await db.$client`
			INSERT INTO directory.activities (practitioner_id, site_id, source, source_key, practice_kind,
				is_primary)
			VALUES (${id}, ${site?.id ?? 0}, 'ans', ${rpps}, 'office', true)
		`;
		if (isClaimed) {
			await db
				.insert(practitionerProfiles)
				.values({ practitionerId: id, bio: "Ma page.", publishedAt: new Date() });
		}
		await refreshPractitioners(db.$client, [id]);
		return { id, rpps, slug, owner, organizationId };
	}

	const content = {
		bio: "Soins de premier recours, sur rendez-vous.",
		languages: ["fr", "en"] as ("fr" | "en")[],
		accessibility: { stepFree: true, lift: null, parking: null, notes: null },
		website: "https://centre.example.org/",
		phone: "01 99 00 04 56",
		showPhone: true,
	};
	const publicPage = async (page: Establishment) => {
		const found = await getEstablishment(page.slug, page.finess);
		if (found.kind !== "found") throw new Error(found.kind);
		return found.page;
	};
	const linksOf = (structureId: number) =>
		db
			.select()
			.from(structureProfessionals)
			.where(eq(structureProfessionals.structureId, structureId));
	const notified = async (userId: string) =>
		(
			await db.$client<{ kind: string }[]>`
				SELECT kind FROM directory.notifications WHERE user_id = ${userId} ORDER BY created_at, id
			`
		).map((row) => row.kind);

	beforeAll(async () => {
		db = createDb({ url: await isolated.create(), max: 4 });
		database = db;
		await db.insert(user).values({
			id: admin,
			name: admin,
			email: `${admin}@example.test`,
			emailVerified: true,
			twoFactorEnabled: true,
			isPlatformAdmin: true,
		});
	});
	beforeEach(() => {
		now = Date.now();
		vi.stubEnv("FEATURE_STRUCTURES", "true");
		vi.stubEnv("FEATURE_NOTIFICATIONS", "true");
	});
	afterEach(() => vi.unstubAllEnvs());
	afterAll(async () => {
		await db?.$client.end();
		await isolated.drop();
	});

	describe("the claim", () => {
		it("needs the mandate, the call to the register's number and an administrator", async () => {
			const page = await establishment();
			const owner = await person("owner");
			expect(await caller(owner).structures.preview({ finess: page.slug })).toMatchObject({
				finess: page.finess,
				claimStatus: "unclaimed",
				claimable: true,
			});
			const { id } = await caller(owner).structures.startClaim({ finess: page.finess });
			const opened = await caller(owner).claims.get({ claimId: id });
			expect(opened).toMatchObject({ isStructure: true, methods: ["document", "phone_callback"] });
			// A card of a practitioner proves nothing about an establishment.
			const pdf = Buffer.from("%PDF-1.4\n%%EOF\n");
			const send = (kind: "cps_card" | "structure_mandate") =>
				claim.addClaimDocument(db, storage, { claimId: id, userId: owner, kind, bytes: pdf });
			expect(await codeOf(send("cps_card"))).not.toBe("OK");
			expect(await codeOf(claim.submitClaim(db, id, owner))).toBe("NOT_SUBMITTABLE");
			await send("structure_mandate");
			const { code } = await claim.issuePhoneCode(db, id, owner);
			await claim.submitClaim(db, id, owner);
			// Nothing approves it without the call, whoever asks.
			expect(await claim.evaluateClaim(db, id)).toBeNull();
			expect(await codeOf(claim.approveClaim(db, id, admin, null))).toBe("NOT_APPROVABLE");
			await claim.verifyPhoneCallback(db, { claimId: id, adminId: admin, code, phone: PHONE });
			expect(await claim.evaluateClaim(db, id)).toBeNull();
			expect((await caller(admin).admin.claims.queue()).map((item) => item.id)).toContain(id);

			const approval = await claim.approveClaim(db, id, admin, null);
			expect(approval).toMatchObject({ isStructure: true, practitionerId: page.id });
			const [row] = await db.select().from(practitioners).where(eq(practitioners.id, page.id));
			expect(row).toMatchObject({
				claimStatus: "claimed",
				ownerOrgId: approval.organizationId,
			});
			expect((await publicPage(page)).structure).toMatchObject({ bio: null, professionals: [] });
		});

		it("is refused to the claimant with the reason, and leaves the page unclaimed", async () => {
			const page = await establishment();
			const claimant = await person("claimant");
			const id = await claimed(page, claimant);
			await claim.rejectClaim(db, id, admin, "Le mandat n’est pas signé.");
			expect((await caller(claimant).claims.get({ claimId: id })).claim).toMatchObject({
				status: "rejected",
				decisionReason: "Le mandat n’est pas signé.",
			});
			expect((await publicPage(page)).structure).toBeNull();
			expect(await codeOf(claim.approveClaim(db, id, admin, null))).not.toBe("OK");
		});

		it("is impossible without a number to call, or for another kind of establishment", async () => {
			const claimant = await person("claimant");
			const silent = await establishment({ ameliPhone: null });
			expect((await caller(claimant).structures.preview({ finess: silent.finess })).claimable).toBe(
				false,
			);
			expect(await codeOf(caller(claimant).structures.startClaim({ finess: silent.finess }))).toBe(
				"METHOD_UNAVAILABLE",
			);
			const pharmacy = await establishment({ kind: "FR_PHARMACY" });
			for (const finess of [pharmacy.finess, "759999999"]) {
				expect(await codeOf(caller(claimant).structures.preview({ finess }))).toBe("NOT_FOUND");
				expect(await codeOf(caller(claimant).structures.startClaim({ finess }))).toBe("NOT_FOUND");
			}
			// Nor through the practitioners' claim.
			expect(await codeOf(caller(claimant).claims.start({ ref: silent.finess }))).not.toBe("OK");
		});

		it("goes to one of two claimants; the other may contest it, and the former team leaves", async () => {
			const page = await establishment();
			const [first, second] = [await person("first"), await person("second")];
			const ids = [await claimed(page, first), await claimed(page, second)] as const;
			// Both approved at once: one wins.
			const outcomes = await Promise.allSettled(
				ids.map((id) => claim.approveClaim(db, id, admin, null)),
			);
			const won = outcomes.flatMap((item) => (item.status === "fulfilled" ? [item.value] : []));
			const current = await db.select().from(practitioners).where(eq(practitioners.id, page.id));
			expect(current[0]?.claimStatus).toBe("claimed");
			const verified = await db
				.select()
				.from(claims)
				.where(and(eq(claims.practitionerId, page.id), eq(claims.status, "verified")));
			expect(verified).toHaveLength(1);
			expect(won.length).toBeGreaterThan(0);

			// A third person contests: the structure's team goes, its accounts and content stay.
			const holder = { ...page, owner: verified[0]?.userId ?? "", claimId: "" };
			const organizationId = current[0]?.ownerOrgId ?? "";
			await caller(holder.owner).structures.save({ organizationId, content });
			const helper = await manager({ ...holder, organizationId });
			const waiting = await person("waiting");
			await caller(holder.owner).team.invite({
				organizationId,
				email: `${waiting}@example.test`,
				role: "practitioner",
			});
			const heir = await person("heir");
			const contest = await claimed(page, heir);
			expect((await caller(heir).claims.get({ claimId: contest })).claim.contest).toBe(true);
			const taken = await claim.approveClaim(db, contest, admin, "nouvelle direction");
			const team = await db
				.select({ userId: member.userId })
				.from(member)
				.where(eq(member.organizationId, taken.organizationId));
			expect(team).toEqual([{ userId: heir }]);
			for (const former of [holder.owner, helper]) {
				expect(await codeOf(caller(former).structures.get({ organizationId }))).toBe("FORBIDDEN");
				const [account] = await db.select().from(user).where(eq(user.id, former));
				expect(account?.frozenAt).toBeNull();
			}
			const open = await db
				.select()
				.from(invitation)
				.where(
					and(eq(invitation.organizationId, organizationId), eq(invitation.status, "pending")),
				);
			expect(open).toEqual([]);
			expect((await publicPage(page)).structure?.bio).toBe(content.bio);
		});
	});

	describe("the page and its team", () => {
		it("states its facts, its hours and its closures, with the date", async () => {
			const centre = await structure();
			const { organizationId } = centre;
			const helper = await manager(centre);
			const before = await publicPage(centre);
			expect(before).toMatchObject({ phone: PHONE, phoneSource: "ameli" });

			await caller(helper).structures.save({ organizationId, content });
			await caller(helper).schedule.saveHours({
				organizationId,
				siteId: centre.siteId,
				week: { 1: [{ start: "08:30", end: "18:00" }] },
				byAppointmentOnly: false,
				note: null,
			});
			const starts = new Date(now + 5 * DAY).toISOString().slice(0, 10);
			await caller(helper).schedule.saveAbsence({
				organizationId,
				id: null,
				siteId: null,
				startsOn: starts,
				endsOn: starts,
				note: "Travaux",
				blocksBooking: false,
			});
			const after = await publicPage(centre);
			expect(after).toMatchObject({ phone: "+33199000456", phoneSource: "structure" });
			expect(after.structure).toMatchObject({
				bio: content.bio,
				languages: ["fr", "en"],
				website: "https://centre.example.org/",
				statedOn: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
			});
			const schedule = await caller(helper).schedule.get({ organizationId });
			expect(schedule).toMatchObject({ published: true, statesNewPatients: false });
			expect(schedule.absences).toHaveLength(1);

			// Hidden, the number the structure states goes with the register's of its own page.
			await caller(helper).structures.save({
				organizationId,
				content: { ...content, showPhone: false },
			});
			expect((await publicPage(centre)).phoneSource).not.toBe("structure");
			for (const bad of [
				{ phone: "12" },
				{ website: "javascript:alert(1)" },
				{ bio: "<b>x</b>" },
			]) {
				expect(
					await codeOf(
						caller(helper).structures.save({ organizationId, content: { ...content, ...bad } }),
					),
				).toBe("BAD_REQUEST");
			}
		});

		it("keeps the team, the professionals and the ownership for its owner", async () => {
			const centre = await structure();
			const { organizationId } = centre;
			const helper = await manager(centre);
			const doctor = await practitioner();
			const asHelper = caller(helper);
			const refused = await codesOf([
				asHelper.structures.professionals({ organizationId }),
				asHelper.structures.invite({ organizationId, ref: doctor.rpps }),
				asHelper.structures.removeProfessional({ organizationId, linkId: 1 }),
				asHelper.structures.transfer({ organizationId, memberUserId: helper }),
				asHelper.structures.close({ organizationId }),
				asHelper.team.list({ organizationId }),
			]);
			expect(new Set(refused)).toEqual(new Set(["FORBIDDEN"]));
			const stranger = await person("stranger");
			expect(await codeOf(caller(stranger).structures.get({ organizationId }))).toBe("FORBIDDEN");
		});

		it("reaches nothing of a practice, and a practice nothing of it", async () => {
			const centre = await structure();
			const { organizationId, owner } = centre;
			const asOwner = caller(owner);
			const refused = await codesOf([
				asOwner.profile.get({ organizationId }),
				asOwner.stats.page({ organizationId }),
				asOwner.structures.ofPractice({ organizationId }),
				asOwner.schedule.saveNewPatients({
					organizationId,
					siteId: centre.siteId,
					status: "open",
					asFamilyDoctor: null,
				}),
			]);
			expect(new Set(refused)).toEqual(new Set(["FORBIDDEN"]));
			expect(await requireMember(db, owner, organizationId, { page: ["update"] })).toMatchObject({
				ok: false,
			});
			const doctor = await practitioner();
			expect(
				await codeOf(
					caller(doctor.owner).structures.get({ organizationId: doctor.organizationId }),
				),
			).toBe("FORBIDDEN");
		});
	});

	describe("the professionals", () => {
		it("shows a practitioner on both pages once they accept, and no more once they leave", async () => {
			const centre = await structure();
			const doctor = await practitioner();
			const { organizationId } = centre;
			const asOwner = caller(centre.owner);
			const asDoctor = caller(doctor.owner);
			const practice = { organizationId: doctor.organizationId };

			await asOwner.structures.invite({ organizationId, ref: doctor.rpps });
			expect(await codeOf(asOwner.structures.invite({ organizationId, ref: doctor.rpps }))).toBe(
				"ALREADY_INVITED",
			);
			expect((await publicPage(centre)).structure?.professionals).toEqual([]);
			expect(await getStructuresOf(doctor.id)).toEqual([]);
			expect(await notified(doctor.owner)).toEqual(["structure_invitation"]);

			const [invited] = await asDoctor.structures.ofPractice(practice);
			expect(invited).toMatchObject({ name: centre.name, status: "pending" });
			const linkId = invited?.id ?? 0;
			await asDoctor.structures.answer({ ...practice, linkId, accept: true });
			expect((await publicPage(centre)).structure?.professionals).toEqual([
				expect.objectContaining({ slug: doctor.slug, bookable: false }),
			]);
			expect(await getStructuresOf(doctor.id)).toEqual([
				{ id: centre.id, slug: centre.slug, name: centre.name },
			]);
			expect(await notified(centre.owner)).toContain("structure_link_accepted");
			expect(await codeOf(asOwner.structures.invite({ organizationId, ref: doctor.rpps }))).toBe(
				"ALREADY_LINKED",
			);
			// Being presented opens nothing of the practitioner's to the structure.
			expect(await codeOf(asOwner.profile.get(practice))).toBe("FORBIDDEN");

			await asDoctor.structures.answer({ ...practice, linkId, accept: false });
			expect((await publicPage(centre)).structure?.professionals).toEqual([]);
			expect(await getStructuresOf(doctor.id)).toEqual([]);
			expect(await asDoctor.structures.ofPractice(practice)).toEqual([]);
			// Not asked again at once, whatever the structure does; 90 days later, it may.
			expect(await codeOf(asOwner.structures.removeProfessional({ organizationId, linkId }))).toBe(
				"NOT_FOUND",
			);
			expect(await codeOf(asOwner.structures.invite({ organizationId, ref: doctor.rpps }))).toBe(
				"DECLINED",
			);
			now += 91 * DAY;
			expect(await codeOf(asOwner.structures.invite({ organizationId, ref: doctor.rpps }))).toBe(
				"OK",
			);
		});

		it("lets the practitioner decline, and the structure withdraw or stop", async () => {
			const centre = await structure();
			const { organizationId } = centre;
			const asOwner = caller(centre.owner);
			const [refusing, forgotten, removed] = [
				await practitioner(),
				await practitioner(),
				await practitioner(),
			];
			const linkTo = async (doctor: typeof refusing) =>
				(await asOwner.structures.invite({ organizationId, ref: doctor.slug })).id;

			await caller(refusing.owner).structures.answer({
				organizationId: refusing.organizationId,
				linkId: await linkTo(refusing),
				accept: false,
			});
			const withdrawn = await linkTo(forgotten);
			await asOwner.structures.removeProfessional({ organizationId, linkId: withdrawn });
			expect(
				await codeOf(
					caller(forgotten.owner).structures.answer({
						organizationId: forgotten.organizationId,
						linkId: withdrawn,
						accept: true,
					}),
				),
			).toBe("NOT_FOUND");
			const linked = await linkTo(removed);
			// Someone else's invitation cannot be answered.
			expect(
				await codeOf(
					caller(refusing.owner).structures.answer({
						organizationId: refusing.organizationId,
						linkId: linked,
						accept: true,
					}),
				),
			).toBe("NOT_FOUND");
			await caller(removed.owner).structures.answer({
				organizationId: removed.organizationId,
				linkId: linked,
				accept: true,
			});
			await asOwner.structures.removeProfessional({ organizationId, linkId: linked });
			expect(await getStructuresOf(removed.id)).toEqual([]);
			expect(await notified(removed.owner)).toEqual([
				"structure_invitation",
				"structure_link_ended",
			]);
			expect((await linksOf(centre.id)).map((row) => row.status)).toEqual(["declined"]);
		});

		it("invites once when asked twice at once, and only a claimed page", async () => {
			const centre = await structure();
			const { organizationId } = centre;
			const doctor = await practitioner();
			const asOwner = caller(centre.owner);
			const outcomes = await Promise.all(
				[1, 2, 3].map(() =>
					codeOf(asOwner.structures.invite({ organizationId, ref: doctor.rpps })),
				),
			);
			expect(outcomes.sort()).toEqual(["ALREADY_INVITED", "ALREADY_INVITED", "OK"]);
			expect(await linksOf(centre.id)).toHaveLength(1);

			const unclaimed = await practitioner({ claimed: false });
			expect(await codeOf(asOwner.structures.invite({ organizationId, ref: unclaimed.rpps }))).toBe(
				"NOT_CLAIMED",
			);
			expect(
				await codeOf(asOwner.structures.invite({ organizationId, ref: rppsOf(999_999) })),
			).toBe("NOT_FOUND");
		});

		it("forgets the links of a practitioner who deletes their account, and old refusals", async () => {
			const centre = await structure();
			const { organizationId } = centre;
			const [leaving, refusing] = [await practitioner(), await practitioner()];
			for (const [doctor, accept] of [
				[leaving, true],
				[refusing, false],
			] as const) {
				const { id } = await caller(centre.owner).structures.invite({
					organizationId,
					ref: doctor.rpps,
				});
				await caller(doctor.owner).structures.answer({
					organizationId: doctor.organizationId,
					linkId: id,
					accept,
				});
			}
			const exported = await exportAccount(db, leaving.owner);
			expect(exported.pages[0]?.structureLinks).toEqual([
				expect.objectContaining({ structure: centre.name, rpps: leaving.rpps, status: "accepted" }),
			]);
			await deleteAccount(db, storage, { userId: leaving.owner, practices: {} });
			expect((await linksOf(centre.id)).map((row) => row.practitionerId)).toEqual([refusing.id]);
			expect(await purgeStructureLinks(db, now + 80 * DAY)).toBe(0);
			expect(await purgeStructureLinks(db, now + 91 * DAY)).toBeGreaterThan(0);
			expect(await linksOf(centre.id)).toEqual([]);
		});
	});

	describe("handing over, closing, leaving", () => {
		it("goes to a member with everything it states, without the former proofs", async () => {
			const centre = await structure();
			const { organizationId } = centre;
			const helper = await manager(centre);
			await caller(centre.owner).structures.save({ organizationId, content });
			const stranger = await person("stranger");
			const transfer = (memberUserId: string) =>
				caller(centre.owner).structures.transfer({ organizationId, memberUserId });
			expect(await codeOf(transfer(stranger))).toBe("NO_SUCH_MEMBER");
			expect(await codeOf(transfer(centre.owner))).toBe("NO_SUCH_MEMBER");
			const other = await manager(centre);
			// Asked twice at once, for two people: one owner.
			const outcomes = await Promise.all([codeOf(transfer(helper)), codeOf(transfer(other))]);
			expect(outcomes.filter((outcome) => outcome === "OK")).toHaveLength(1);
			const heir = outcomes[0] === "OK" ? helper : other;

			expect(await codeOf(caller(centre.owner).structures.close({ organizationId }))).toBe(
				"FORBIDDEN",
			);
			expect(await codeOf(caller(centre.owner).structures.get({ organizationId }))).toBe("OK");
			expect(await codeOf(caller(heir).team.list({ organizationId }))).toBe("OK");
			expect((await caller(heir).claims.mine()).map((item) => item.status)).toEqual(["verified"]);
			const [proof] = await db
				.select()
				.from(claimDocuments)
				.where(eq(claimDocuments.claimId, centre.claimId));
			expect(proof?.purgeAfter?.getTime()).toBeLessThanOrEqual(Date.now());
			expect(await notified(heir)).toContain("structure_handed_over");
			expect((await publicPage(centre)).structure?.bio).toBe(content.bio);
		});

		it("gives the page back to the register when closed, and can be claimed again", async () => {
			const centre = await structure();
			const { organizationId } = centre;
			const helper = await manager(centre);
			const doctor = await practitioner();
			await caller(centre.owner).structures.save({ organizationId, content });
			const { id } = await caller(centre.owner).structures.invite({
				organizationId,
				ref: doctor.rpps,
			});
			await caller(doctor.owner).structures.answer({
				organizationId: doctor.organizationId,
				linkId: id,
				accept: true,
			});
			await caller(centre.owner).structures.close({ organizationId });
			for (const former of [centre.owner, helper]) {
				expect(await codeOf(caller(former).structures.get({ organizationId }))).toBe("FORBIDDEN");
			}
			expect(await publicPage(centre)).toMatchObject({ structure: null, phone: PHONE });
			expect(await getStructuresOf(doctor.id)).toEqual([]);
			expect(await linksOf(centre.id)).toEqual([]);
			const [account] = await db.select().from(user).where(eq(user.id, centre.owner));
			expect(account?.frozenAt).toBeNull();
			const again = await person("again");
			expect((await caller(again).structures.preview({ finess: centre.finess })).claimStatus).toBe(
				"unclaimed",
			);
			await claimed(centre, again);
		});

		it("survives the last owner's account only when handed over", async () => {
			const kept = await structure();
			const helper = await manager(kept);
			await caller(kept.owner).structures.save({ organizationId: kept.organizationId, content });
			expect(await deletionPlan(db, kept.owner)).toEqual([
				expect.objectContaining({ isStructure: true, others: 1 }),
			]);
			const exported = await exportAccount(db, kept.owner);
			expect(JSON.stringify(exported.pages)).toContain(content.website);
			expect(await codeOf(deleteAccount(db, storage, { userId: kept.owner, practices: {} }))).toBe(
				"HAS_TEAM",
			);
			await deleteAccount(db, storage, {
				userId: kept.owner,
				practices: { [kept.organizationId]: { kind: "transfer", memberUserId: helper } },
			});
			expect((await publicPage(kept)).structure?.bio).toBe(content.bio);
			expect(
				await codeOf(
					caller(helper).structures.professionals({ organizationId: kept.organizationId }),
				),
			).toBe("OK");

			const closed = await structure();
			await deleteAccount(db, storage, { userId: closed.owner, practices: {} });
			expect((await publicPage(closed)).structure).toBeNull();
			const [page] = await db.select().from(practitioners).where(eq(practitioners.id, closed.id));
			expect(page).toMatchObject({ claimStatus: "unclaimed", ownerOrgId: null, status: "active" });
		});
	});

	it("is not there at all when switched off, and still lets an account go", async () => {
		const centre = await structure();
		const { organizationId, owner } = centre;
		const doctor = await practitioner();
		await caller(owner).structures.save({ organizationId, content });
		vi.stubEnv("FEATURE_STRUCTURES", "false");
		const asOwner = caller(owner);
		const hidden = await codesOf([
			asOwner.structures.preview({ finess: centre.finess }),
			asOwner.structures.startClaim({ finess: centre.finess }),
			asOwner.structures.get({ organizationId }),
			asOwner.schedule.get({ organizationId }),
			asOwner.team.list({ organizationId }),
			asOwner.claims.get({ claimId: centre.claimId }),
			caller(doctor.owner).structures.ofPractice({ organizationId: doctor.organizationId }),
		]);
		for (const code of hidden) expect(["NOT_FOUND", "STRUCTURES_DISABLED"]).toContain(code);
		expect(await asOwner.claims.mine()).toEqual([]);
		expect(await publicPage(centre)).toMatchObject({ structure: null, phone: PHONE });
		await deleteAccount(db, storage, { userId: owner, practices: {} });
		const [page] = await db.select().from(practitioners).where(eq(practitioners.id, centre.id));
		expect(page?.claimStatus).toBe("unclaimed");
	});
});
