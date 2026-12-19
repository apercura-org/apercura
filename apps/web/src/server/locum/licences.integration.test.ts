/**
 * Students who hold a replacement licence, against a real, migrated database (DATABASE_URL_TEST):
 * the request and its document, the review, what an approved licence opens and for which days, its
 * renewal, revocation and end, and what is left when the person leaves. Synthetic data only, in a
 * database of its own (it runs global jobs). Skipped when the variable is unset.
 */
import { randomBytes } from "node:crypto";
import { addDays } from "@apercura/core/locum";
import type { ContractContent } from "@apercura/core/locum/contract";
import { localToInstant, parseLocalDate } from "@apercura/core/time";
import { createDb, type Database } from "@apercura/db";
import {
	calendars,
	claims,
	locumApplications,
	locumBillingDetails,
	locumContracts,
	locumEngagements,
	locumMissionMatches,
	locumProfiles,
	locumStudentLicences,
	notifications,
	platformAuditEvents,
	practitionerProfiles,
	storageDeletions,
	user,
} from "@apercura/db/schema";
import { TRPCError } from "@trpc/server";
import { and, asc, desc, eq } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { LicenceRequest } from "~/lib/locum-licence-schema";
import { isolatedDatabase } from "~/test/isolated-database";
import { locumWorld, type Person } from "~/test/locum-world";
import { type Context, createCallerFactory } from "~/trpc/init";

const url = process.env.DATABASE_URL_TEST;
const oldKey = `t1:${randomBytes(32).toString("base64")}`;
process.env.FEATURE_LOCUM = "true";
process.env.FEATURE_LOCUM_CONTRACTS = "true";
process.env.FEATURE_BOOKING = "true";
process.env.FEATURE_NOTIFICATIONS = "true";
process.env.ENCRYPTION_KEYS = oldKey;
process.env.ENCRYPTION_ACTIVE_KEY = "t1";
process.env.BLIND_INDEX_KEY = randomBytes(32).toString("base64");
process.env.APP_URL = "https://apercura.example";
process.env.BETTER_AUTH_SECRET = randomBytes(32).toString("base64");

interface Mail {
	to: string;
	kind: string;
	values?: Record<string, string | number>;
}
const mails: Mail[] = [];
vi.mock("~/server/mail/notices", () => ({
	sendNotice: async (mail: Mail) => {
		mails.push(mail);
	},
}));

const PDF = new TextEncoder().encode("%PDF-1.4 fictitious licence");

describe.skipIf(!url)("student licences (database)", { timeout: 60_000 }, async () => {
	const { deleteAccount, exportAccount } = await import("~/server/account/service");
	const { sendAdminAlert } = await import("~/server/admin-alerts");
	const { freezeAccount, purgeClaimDocuments } = await import("~/server/claims/service");
	const { rotateKeys } = await import("~/server/keys/rotation");
	const { createCalendar } = await import("~/server/booking/calendar-settings");
	const { readSchedules } = await import("~/server/schedule/read");
	const { memoryDriver, setStorage } = await import("~/server/storage");
	const { appRouter } = await import("~/trpc/routers/_app");
	const { adminRouter } = await import("~/trpc/routers/admin");
	const { todayIn } = await import("./clock");
	const { locumStanding } = await import("./eligibility");
	const { runLocumJob } = await import("./lifecycle");
	const { remindLicences } = await import("./licence-lifecycle");
	const { licenceForReview, readLicenceDocument, requestLicence } = await import("./licences");

	const database = isolatedDatabase("locum_licences");
	let db: Database;
	const world = locumWorld(() => db);
	const { clock, day, as, codeOf, addUser, practitioner, locum } = world;
	const { published, missionInput, apply, accept, missionRow } = world;
	const start = clock.now;
	const storage = memoryDriver();
	let admin = "";

	beforeAll(async () => {
		db = createDb({ url: await database.create(), max: 8 });
		await db.$client`
			INSERT INTO directory.places (kind, code, name, slug)
			VALUES ('department', '75', 'Paris', '75-paris'), ('department', '69', 'Rhône', '69-rhone')
		`;
		admin = await administrator();
		setStorage(storage);
	}, 60_000);
	afterAll(async () => {
		setStorage(undefined);
		await db?.close();
		await database.drop();
	});
	beforeEach(() => {
		mails.length = 0;
	});
	afterEach(() => {
		process.env.FEATURE_LOCUM = "true";
		process.env.ENCRYPTION_KEYS = oldKey;
		process.env.ENCRYPTION_ACTIVE_KEY = "t1";
		clock.now = start;
	});

	async function administrator() {
		const id = await addUser("admin");
		await db.update(user).set({ isPlatformAdmin: true }).where(eq(user.id, id));
		return id;
	}

	const createAdmin = createCallerFactory(adminRouter);
	const createApp = createCallerFactory(appRouter);
	const contextOf = (userId: string): Context => ({
		headers: new Headers(),
		db: () => db,
		getSession: async () => ({
			session: {
				id: `session-${userId}`,
				userId,
				expiresAt: new Date(Date.now() + 3_600_000),
				mfaVerifiedAt: new Date(clock.now),
			},
			user: { id: userId, email: `${userId}@example.test`, name: userId, emailVerified: true },
		}),
		rateLimit: async () => true,
		now: () => clock.now,
	});
	const review = (userId = admin) => createAdmin(contextOf(userId)).licences;
	/** The whole API as a person: the contract, the handover and the agenda. */
	const app = (userId: string) => createApp(contextOf(userId));

	const serviceCode = async (promise: Promise<unknown>) => {
		try {
			await promise;
			return "OK";
		} catch (error) {
			return error instanceof TRPCError || error instanceof Error ? error.message : "?";
		}
	};

	const typed = (over: Partial<LicenceRequest> = {}): LicenceRequest => ({
		firstName: "Noé",
		lastName: "Exemple",
		professionCode: "10",
		listingSlug: "medecin-generaliste",
		councilCode: "69",
		expiresOn: day(200).date,
		rpps: null,
		...over,
	});

	const send = (userId: string, over: Partial<LicenceRequest> = {}, bytes = PDF) =>
		requestLicence(db, storage, { userId, data: typed(over), bytes, nowMs: clock.now });

	const approval = () => ({
		documentChecked: true as const,
		councilChecked: true as const,
		channel: "phone" as const,
		confirmedOn: day(0).date,
	});

	/** A student whose licence is approved, with a locum profile around a practice's town. */
	async function student(
		label: string,
		near: Person | null,
		over: Partial<LicenceRequest> & { findable?: boolean } = {},
	) {
		const { findable = false, ...data } = over;
		const userId = await addUser(label);
		const licence = await send(userId, { lastName: `Exemple-${label}`, ...data });
		await review().approve({ id: licence.id, approval: approval() });
		if (near) {
			await as(userId).profile.save({
				basePlaceId: near.placeId,
				travelRadiusKm: 50,
				software: [],
				phone: "01 99 00 00 02",
				presentation: null,
				active: true,
				findable,
			});
		}
		return { userId, licenceId: licence.id };
	}

	const licenceRow = async (id: string) => {
		const [row] = await db
			.select()
			.from(locumStudentLicences)
			.where(eq(locumStudentLicences.id, id));
		return row;
	};

	const profileOf = async (userId: string) => {
		const [row] = await db.select().from(locumProfiles).where(eq(locumProfiles.userId, userId));
		return row;
	};

	const inbox = (userId: string, kind: string) =>
		db
			.select({ params: notifications.params, path: notifications.path })
			.from(notifications)
			.where(and(eq(notifications.userId, userId), eq(notifications.kind, kind)))
			.orderBy(asc(notifications.createdAt));

	const applyAs = (userId: string, mission: { id: string; revision: number }) =>
		apply({ userId } as Person, mission);

	const run = () => runLocumJob(db, clock.now);

	/** An instant of a day of the world, at the practice's clock. */
	const at = (offset: number, minutes = 0) =>
		localToInstant(parseLocalDate(day(offset).date), minutes, "Europe/Paris");

	describe("the request", () => {
		it("keeps what was typed and a sealed document, and shows them back", async () => {
			const userId = await addUser("asks");
			const { id } = await send(userId, { rpps: null });
			const row = await licenceRow(id);
			expect(row).toMatchObject({ status: "pending", contentType: "application/pdf", userId });
			const sealed = storage.objects.get(row?.storageKey ?? "");
			expect(row?.storageKey).toMatch(/^licences\//);
			expect(Buffer.from(sealed ?? []).toString("latin1")).not.toContain("fictitious");
			const mine = await as(userId).licence.mine();
			expect(mine).toMatchObject({
				approved: null,
				ended: null,
				pending: { council: "Rhône", firstName: "Noé", expiresOn: day(200).date },
			});
			expect(JSON.stringify(mine)).not.toContain("licences/");
			// Nothing opens before the review.
			expect((await as(userId).profile.get()).standing).toBeNull();
		});

		it("refuses another type, an empty file, a past last day and what does not exist", async () => {
			const userId = await addUser("wrong");
			const objects = storage.objects.size;
			const text = new TextEncoder().encode("plain text");
			expect(await serviceCode(send(userId, {}, text))).toBe("BAD_DOCUMENT");
			expect(await serviceCode(send(userId, {}, new Uint8Array()))).toBe("BAD_DOCUMENT");
			expect(await serviceCode(send(userId, { expiresOn: day(-1).date }))).toBe("LICENCE_OVER");
			expect(await serviceCode(send(userId, { expiresOn: "2090-01-01" }))).toBe("LICENCE_INVALID");
			expect(await serviceCode(send(userId, { councilCode: "13" }))).toBe("LICENCE_INVALID");
			// A specialty of doctors on a dentist's licence, and the bare profession on a doctor's.
			expect(await serviceCode(send(userId, { professionCode: "40" }))).toBe("LICENCE_INVALID");
			expect(await serviceCode(send(userId, { listingSlug: "medecin" }))).toBe("LICENCE_INVALID");
			expect(storage.objects.size).toBe(objects);
			const owner = await practitioner("owner");
			expect(await serviceCode(send(owner.userId))).toBe("PAGE_HELD");
		});

		it("keeps one live request, also when two arrive at once", async () => {
			const userId = await addUser("twice");
			const objects = storage.objects.size;
			const codes = await Promise.all([send(userId), send(userId), send(userId)].map(serviceCode));
			expect(codes.sort()).toEqual(["LICENCE_PENDING", "LICENCE_PENDING", "OK"]);
			// The document of a request that was not kept is not kept either.
			expect(storage.objects.size).toBe(objects + 1);
			await as(userId).licence.withdraw();
			expect(await codeOf(as(userId).licence.withdraw())).toBe("TRANSITION_REFUSED");
			expect(await serviceCode(send(userId))).toBe("OK");
		});
	});

	describe("the review", () => {
		it("is for administrators, never on their own licence, and only with the feature on", async () => {
			const userId = await addUser("reviewed");
			const { id } = await send(userId);
			expect(await codeOf(review(userId).detail({ id }))).toBe("FORBIDDEN");
			await db.update(user).set({ isPlatformAdmin: true }).where(eq(user.id, userId));
			expect((await review(userId).detail({ id })).own).toBe(true);
			expect(await codeOf(review(userId).approve({ id, approval: approval() }))).toBe(
				"OWN_LICENCE",
			);
			process.env.FEATURE_LOCUM = "false";
			expect(await codeOf(review().queue())).toBe("LOCUM_DISABLED");
			expect(await codeOf(as(userId).licence.mine())).toBe("LOCUM_DISABLED");
		});

		it("approves once the two checks are made, and writes who read and decided", async () => {
			const userId = await addUser("approved");
			const { id } = await send(userId, { firstName: "Alix", lastName: "Modèle" });
			const { pending } = await review().queue();
			expect(pending.find((item) => item.id === id)?.email).toBe(`${userId}@example.test`);
			expect(await review().detail({ id })).toMatchObject({
				status: "pending",
				own: false,
				renews: null,
				document: { purged: false },
			});
			const read = await readLicenceDocument(db, storage, { id, adminId: admin });
			expect(new TextDecoder().decode(read.body)).toContain("fictitious licence");

			const unchecked = { ...approval(), councilChecked: false as unknown as true };
			await expect(review().approve({ id, approval: unchecked })).rejects.toThrow();
			expect(
				await codeOf(
					review().approve({ id, approval: { ...approval(), confirmedOn: day(1).date } }),
				),
			).toBe("LICENCE_INVALID");
			await review().approve({ id, approval: approval() });

			expect(await licenceForReview(db, { id, adminId: admin, nowMs: clock.now })).toMatchObject({
				status: "approved",
				check: { channel: "phone", confirmedOn: day(0).date },
			});
			const { standing } = await as(userId).profile.get();
			expect(standing).toMatchObject({
				name: "Alix Modèle",
				slug: null,
				licence: { council: "Rhône", councilCode: "69", expiresOn: day(200).date },
			});
			const log = await db
				.select({ actor: platformAuditEvents.actor, action: platformAuditEvents.action })
				.from(platformAuditEvents)
				.where(eq(platformAuditEvents.subjectId, id))
				.orderBy(asc(platformAuditEvents.id));
			expect(log).toEqual([
				{ actor: admin, action: "student_licence.decrypt" },
				{ actor: admin, action: "student_licence.approve" },
			]);
			expect(mails).toMatchObject([{ to: `${userId}@example.test`, kind: "licenceApproved" }]);
			expect(await inbox(userId, "licence_approved")).toEqual([
				{ params: {}, path: "/pro/remplacements/licence" },
			]);
		});

		it("refuses with a reason the person reads, and lets them send another", async () => {
			const userId = await addUser("refused");
			const { id } = await send(userId);
			await review().refuse({ id, reason: "The document is cut at the last line." });
			expect((await as(userId).licence.mine()).ended).toMatchObject({
				status: "refused",
				reason: "The document is cut at the last line.",
			});
			expect((await as(userId).profile.get()).standing).toBeNull();
			expect(mails).toMatchObject([
				{ kind: "licenceRefused", values: { reason: "The document is cut at the last line." } },
			]);
			expect(await inbox(userId, "licence_refused")).toHaveLength(1);
			expect(await codeOf(review().approve({ id, approval: approval() }))).toBe(
				"TRANSITION_REFUSED",
			);
			expect(await serviceCode(send(userId))).toBe("OK");
		});

		it("takes one decision when two administrators answer at once", async () => {
			const other = await administrator();
			for (let round = 0; round < 4; round += 1) {
				const { id } = await send(await addUser(`race-${round}`));
				const codes = await Promise.all([
					codeOf(review().approve({ id, approval: approval() })),
					codeOf(review(other).refuse({ id, reason: "Not readable." })),
				]);
				expect(codes.sort()).toEqual(["OK", "TRANSITION_REFUSED"]);
			}
		});

		it("alerts the administrators of a new licence without naming anyone", async () => {
			await send(await addUser("alert"));
			const sent: unknown[] = [];
			const outcome = await sendAdminAlert(db, "licences", {
				nowMs: clock.now,
				env: { ADMIN_NOTIFY_EMAIL: "admin@example.test" },
				send: async (message) => void sent.push(message),
			});
			expect(outcome.status).toBe("sent");
			expect(JSON.stringify(sent)).not.toContain("Exemple");
			expect(sent).toMatchObject([
				{ kind: "licences", queueUrl: expect.stringContaining("/pro/admin/licences") },
			]);
		});
	});

	describe("what an approved licence opens", () => {
		it("lets a student find, apply and be accepted, the practice reading the licence", async () => {
			const practice = await practitioner("opens");
			const { userId } = await student("opens", practice, { findable: true });
			const mission = await published(practice);
			await run();
			const forYou = await as(userId).search.forYou({});
			expect(forYou.items.map((item) => item.id)).toContain(mission.id);

			const found = await as(practice.userId).proposals.locums({
				organizationId: practice.orgId,
				missionId: mission.id,
			});
			const note = { until: day(200).date, council: "Rhône", ended: false };
			expect(found.items).toMatchObject([{ name: "Noé Exemple-opens", slug: null, student: note }]);
			const profileId = found.items[0]?.profileId ?? "";
			await as(practice.userId).favourites.setLocum({
				organizationId: practice.orgId,
				profileId,
				keep: true,
			});
			expect(
				await as(practice.userId).favourites.locums({ organizationId: practice.orgId }),
			).toMatchObject([{ name: "Noé Exemple-opens", slug: null, student: note }]);

			const application = await applyAs(userId, mission);
			const [received] = await as(practice.userId).missions.applications({
				organizationId: practice.orgId,
				missionId: mission.id,
			});
			expect(received).toMatchObject({ name: "Noé Exemple-opens", slug: null, student: note });

			const conversation = await as(userId).messages.open({
				link: "application",
				id: application.id,
			});
			await as(userId).messages.send({ conversationId: conversation.id, text: "Bonjour." });
			const threads = await as(practice.userId).messages.ofPractice({
				organizationId: practice.orgId,
			});
			expect(threads.items[0]?.other).toBe("Noé Exemple-opens");

			const result = await accept(practice, application.id, mission.revision);
			if (result.status !== "confirmed") throw new Error(result.status);
			const [engagement] = await db
				.select()
				.from(locumEngagements)
				.where(eq(locumEngagements.id, result.engagementId));
			expect(engagement).toMatchObject({
				locumName: "Noé Exemple-opens",
				studentCouncilCode: "69",
				studentLicenceUntil: day(200).date,
			});
			const seen = await as(practice.userId).engagements.getForPractice({
				organizationId: practice.orgId,
				engagementId: result.engagementId,
			});
			expect(seen.student).toEqual(note);
		});

		it("lets a practice ask a student directly, and the student accept", async () => {
			const practice = await practitioner("asked");
			const { userId } = await student("asked", practice, { findable: true });
			const mission = await published(practice);
			const profile = await profileOf(userId);
			expect(
				await as(practice.userId).proposals.send({
					organizationId: practice.orgId,
					missionId: mission.id,
					revision: mission.revision,
					profileIds: [profile?.id ?? ""],
					delayHours: 48,
				}),
			).toEqual({ sent: 1, skipped: 0 });
			const sent = await as(practice.userId).proposals.sent({
				organizationId: practice.orgId,
				missionId: mission.id,
			});
			expect(sent).toMatchObject([{ slug: null, student: { council: "Rhône" } }]);
			const { items } = await as(userId).proposals.mine({});
			expect(
				await as(userId).proposals.accept({
					proposalId: items[0]?.id ?? "",
					revision: mission.revision,
				}),
			).toMatchObject({ status: "confirmed" });
		});

		it("keeps the specialty of the licence", async () => {
			const practice = await practitioner("specialty", { listing: "cardiologue" });
			const { userId } = await student("specialty", practice);
			expect(await codeOf(applyAs(userId, await published(practice)))).toBe("WRONG_SPECIALTY");
		});

		it("hides a mission for registered practitioners only, and refuses it by its address", async () => {
			const practice = await practitioner("registered");
			const { userId } = await student("registered", practice, { findable: true });
			const colleague = await locum("registered-colleague", { findable: true });
			const mission = await published(practice, { acceptsStudents: false });
			await run();
			const listed = await as(userId).search.list({});
			expect(listed.items.map((item) => item.id)).not.toContain(mission.id);
			const seen = await as(userId).search.get({ missionId: mission.id });
			expect(seen).toMatchObject({ refusal: "students", acceptsStudents: false });
			expect(await codeOf(applyAs(userId, mission))).toBe("STUDENTS_REFUSED");
			const offered = await as(practice.userId).proposals.locums({
				organizationId: practice.orgId,
				missionId: mission.id,
			});
			expect(offered.items.map((item) => item.slug)).toEqual([expect.stringContaining("camille")]);
			expect((await as(colleague.userId).search.get({ missionId: mission.id })).refusal).toBeNull();

			// Changed through the mission's revision, like its other terms.
			const opened = await as(practice.userId).missions.update({
				organizationId: practice.orgId,
				missionId: mission.id,
				revision: mission.revision,
				data: missionInput(practice, { acceptsStudents: true }),
			});
			expect(opened.revision).toBe(mission.revision + 1);
			await applyAs(userId, opened);
			await as(practice.userId).missions.update({
				organizationId: practice.orgId,
				missionId: mission.id,
				revision: opened.revision,
				data: missionInput(practice, { acceptsStudents: false }),
			});
			const [application] = await as(practice.userId).missions.applications({
				organizationId: practice.orgId,
				missionId: mission.id,
			});
			const { revision = 0 } = (await missionRow(mission.id)) ?? {};
			expect(await codeOf(accept(practice, application?.id ?? "", revision))).toBe(
				"STUDENTS_REFUSED",
			);
		});

		it("issues fee notes from the student's own details", async () => {
			const practice = await practitioner("notes");
			const { userId } = await student("notes", practice);
			const data = {
				name: "Noé Exemple",
				soleTrader: true,
				addressLine: "2 rue de l’Exemple",
				postcode: "69001",
				town: "Lyon",
				siren: "732829320",
			};
			await as(userId).statements.mine.saveBilling({ data });
			expect(await as(userId).statements.mine.billing()).toMatchObject({ siren: "732829320" });
			expect((await exportAccount(db, userId)).locum.billingDetails).toMatchObject([
				{ siren: "732829320", organizationId: null },
			]);
		});
	});

	describe("the last day of the licence", () => {
		it("counts whole, at the practice's clock, and refuses the days after it by its date", async () => {
			const practice = await practitioner("last-day");
			const { userId } = await student("last-day", practice, {
				expiresOn: day(12).date,
				findable: true,
			});
			const onIt = await published(practice, { days: [day(11), day(12)] });
			expect(await codeOf(applyAs(userId, onIt))).toBe("OK");

			const after = await published(practice, { days: [day(12), day(13)] });
			const named = `LICENCE_ENDS:${day(12).date}`;
			expect(await codeOf(applyAs(userId, after))).toBe(named);
			expect(await as(userId).search.get({ missionId: after.id })).toMatchObject({
				refusal: "licence",
				licenceUntil: day(12).date,
			});
			const profile = await profileOf(userId);
			expect(
				await codeOf(
					as(practice.userId).proposals.send({
						organizationId: practice.orgId,
						missionId: after.id,
						revision: after.revision,
						profileIds: [profile?.id ?? ""],
						delayHours: 48,
					}),
				),
			).toBe(named);
			await run();
			const matched = await db
				.select({ id: locumMissionMatches.missionId })
				.from(locumMissionMatches)
				.where(eq(locumMissionMatches.profileId, profile?.id ?? ""));
			expect(matched.map((row) => row.id)).toEqual([onIt.id]);

			// The practice moves the mission past the licence once the student has applied.
			const moved = await as(practice.userId).missions.update({
				organizationId: practice.orgId,
				missionId: onIt.id,
				revision: onIt.revision,
				data: missionInput(practice, { days: [day(13)] }),
			});
			const [application] = await as(practice.userId).missions.applications({
				organizationId: practice.orgId,
				missionId: onIt.id,
			});
			const applicationId = application?.id ?? "";
			expect(
				await codeOf(
					as(userId).applications.confirmTerms({ applicationId, revision: moved.revision }),
				),
			).toBe(named);
			// And again inside the transaction that commits both sides, whatever was agreed before.
			await db
				.update(locumApplications)
				.set({ termsRevision: moved.revision })
				.where(eq(locumApplications.id, applicationId));
			expect(await codeOf(accept(practice, applicationId, moved.revision))).toBe(named);
		});

		it("ends at midnight of the civil day, in each zone", async () => {
			const last = day(20).date;
			const { userId } = await student("midnight", null, { expiresOn: last });
			const at = (instant: string) => Date.parse(`${instant}Z`);
			const standing = async (zone: string, instant: string) =>
				(await locumStanding(db, userId, todayIn(zone, at(instant))))?.via ?? null;
			// The evening of the last day in Paris; then it is over there, not yet in Martinique.
			expect(await standing("Europe/Paris", `${last}T12:00:00`)).toBe("student_licence");
			const night = `${addDays(last, 1)}T00:30:00`;
			expect(await standing("Europe/Paris", night)).toBeNull();
			expect(await standing("America/Martinique", night)).toBe("student_licence");
			clock.now = at(`${last}T12:00:00`);
			expect((await as(userId).licence.mine()).approved?.status).toBe("approved");
			clock.now = at(night);
			const mine = await as(userId).licence.mine();
			expect(mine.approved).toBeNull();
			expect(mine.ended?.status).toBe("expired");
			expect(await codeOf(as(userId).search.list({}))).toBe("NOT_ELIGIBLE");
		});

		it("reminds once, a month before, and gives the slot back when the email fails", async () => {
			const { userId, licenceId } = await student("reminded", null, { expiresOn: day(120).date });
			const near = await student("near", null, { expiresOn: day(29).date });
			await run();
			expect((await licenceRow(licenceId))?.remindedAt).toBeNull();
			// Its approval already said so.
			expect(mails.some((mail) => mail.kind === "licenceReminder")).toBe(false);
			expect((await licenceRow(near.licenceId))?.remindedAt).not.toBeNull();

			clock.now = start + 90 * 86_400_000;
			const failing = async () => {
				throw new Error("down");
			};
			vi.spyOn(console, "error").mockImplementationOnce(() => undefined);
			await remindLicences(db, clock.now, failing);
			expect((await licenceRow(licenceId))?.remindedAt).toBeNull();
			await run();
			await run();
			const sent = mails.filter(
				(mail) => mail.kind === "licenceReminder" && mail.to === `${userId}@example.test`,
			);
			expect(sent).toHaveLength(1);
			expect(await inbox(userId, "licence_expiring")).toEqual([
				{ params: { until: day(120).date }, path: "/pro/remplacements/licence" },
			]);
		});
	});

	describe("a renewal", () => {
		it("leaves the licence it renews until it is approved, then replaces it", async () => {
			const practice = await practitioner("renews");
			const { userId, licenceId } = await student("renews", practice, { expiresOn: day(40).date });
			const renewal = await send(userId, { expiresOn: day(400).date, councilCode: "75" });
			expect((await review().detail({ id: renewal.id })).renews).toBe(day(40).date);
			expect((await as(userId).profile.get()).standing?.licence?.expiresOn).toBe(day(40).date);
			// Refused: the first one goes on.
			await review().refuse({ id: renewal.id, reason: "The council has not confirmed it." });
			expect((await as(userId).profile.get()).standing?.licence?.id).toBe(licenceId);
			const again = await send(userId, { expiresOn: day(400).date, councilCode: "75" });
			await review().approve({ id: again.id, approval: approval() });
			expect((await licenceRow(licenceId))?.status).toBe("replaced");
			expect((await as(userId).profile.get()).standing?.licence).toMatchObject({
				id: again.id,
				council: "Paris",
				expiresOn: day(400).date,
			});
			const far = await published(practice, { days: [day(90)] });
			expect(await codeOf(applyAs(userId, far))).toBe("OK");
		});
	});

	describe("when a licence ends early", () => {
		it("tells both sides of a confirmed replacement and leaves it as it is", async () => {
			const practice = await practitioner("revoked");
			const { userId, licenceId } = await student("revoked", practice);
			const mission = await published(practice, { days: [day(30)] });
			const application = await applyAs(userId, mission);
			const result = await accept(practice, application.id, mission.revision);
			if (result.status !== "confirmed") throw new Error(result.status);
			const waiting = await published(practice, { days: [day(33)] });
			const pending = await applyAs(userId, waiting);

			await review().revoke({ id: licenceId, reason: "The council withdrew it." });
			const path = `/pro/remplacements/engagements/${result.engagementId}`;
			for (const person of [userId, practice.userId]) {
				expect(await inbox(person, "locum_licence_ended")).toEqual([
					{ params: { startsOn: day(30).date }, path },
				]);
			}
			const seen = await as(practice.userId).engagements.getForPractice({
				organizationId: practice.orgId,
				engagementId: result.engagementId,
			});
			expect(seen).toMatchObject({ status: "confirmed", student: { ended: true } });
			// The person still reads what they agreed to, and takes nothing new.
			const own = await as(userId).engagements.get({ engagementId: result.engagementId });
			expect(own.status).toBe("confirmed");
			expect((await as(userId).licence.mine()).ended).toMatchObject({
				status: "revoked",
				reason: "The council withdrew it.",
			});
			expect(await codeOf(applyAs(userId, await published(practice)))).toBe("NOT_ELIGIBLE");
			expect(await codeOf(accept(practice, pending.id, waiting.revision))).toBe(
				"LOCUM_NOT_ELIGIBLE",
			);
			const [received] = await as(practice.userId).missions.applications({
				organizationId: practice.orgId,
				missionId: waiting.id,
			});
			expect(received).toMatchObject({ name: "Noé Exemple-revoked", student: { ended: true } });
			expect(mails.at(-1)).toMatchObject({ kind: "licenceRevoked" });
			expect(await codeOf(review().revoke({ id: licenceId, reason: "Again." }))).toBe(
				"TRANSITION_REFUSED",
			);
		});

		it("never confirms a replacement under a licence revoked at the same moment", async () => {
			for (let round = 0; round < 4; round += 1) {
				const practice = await practitioner(`at-once-${round}`);
				const { userId, licenceId } = await student(`at-once-${round}`, practice);
				const mission = await published(practice);
				const application = await applyAs(userId, mission);
				const [accepted] = await Promise.all([
					codeOf(accept(practice, application.id, mission.revision)),
					review().revoke({ id: licenceId, reason: "The council withdrew it." }),
				]);
				// Confirmed first, then both were told; or revoked first, and nothing was confirmed.
				const told = await inbox(practice.userId, "locum_licence_ended");
				expect([accepted, told.length]).toEqual(
					accepted === "OK" ? ["OK", 1] : ["LOCUM_NOT_ELIGIBLE", 0],
				);
			}
		});

		it("gives nothing to a frozen account", async () => {
			const practice = await practitioner("frozen");
			const { userId } = await student("frozen", practice, { findable: true });
			const profileId = (await profileOf(userId))?.id;
			await db.transaction((tx) => freezeAccount(tx, userId));
			expect((await as(userId).profile.get()).standing).toBeNull();
			const mission = await published(practice);
			const found = await as(practice.userId).proposals.locums({
				organizationId: practice.orgId,
				missionId: mission.id,
			});
			expect(found.items.map((item) => item.profileId)).not.toContain(profileId);
		});
	});

	it("goes on from the page the student claims once registered", async () => {
		const practice = await practitioner("registers");
		const { userId } = await student("registers", practice, { findable: true });
		await as(userId).statements.mine.saveBilling({
			data: {
				name: "Noé Exemple",
				soleTrader: true,
				addressLine: "2 rue de l’Exemple",
				postcode: "69001",
				town: "Lyon",
				siren: "732829320",
			},
		});
		const own = await practitioner("registers-page");
		await db.$client`UPDATE directory.member SET user_id = ${userId} WHERE user_id = ${own.userId}`;
		await db.update(claims).set({ userId }).where(eq(claims.userId, own.userId));
		const { standing } = await as(userId).profile.get();
		expect(standing).toMatchObject({ name: "Camille Exemple-registers-page", licence: null });
		// The practices already read the page, before the person saves anything again.
		const mission = await published(practice);
		const found = await as(practice.userId).proposals.locums({
			organizationId: practice.orgId,
			missionId: mission.id,
		});
		const profileId = (await profileOf(userId))?.id;
		expect(found.items.find((item) => item.profileId === profileId)).toMatchObject({
			student: null,
			slug: standing?.slug,
		});
		await as(userId).profile.save({
			basePlaceId: practice.placeId,
			travelRadiusKm: 50,
			software: [],
			phone: null,
			presentation: null,
			active: true,
			findable: true,
		});
		expect(await profileOf(userId)).toMatchObject({
			via: "claimed_page",
			practitionerId: own.practitionerId,
		});
		const [billing] = await db
			.select()
			.from(locumBillingDetails)
			.where(eq(locumBillingDetails.organizationId, own.orgId));
		expect(billing).toMatchObject({ siren: "732829320", profileId: null });
	});

	describe("the contract and the handover of a student", () => {
		/** A replacement in ten days, for two days, by a student whose licence ends on `until`. */
		async function replaced(label: string, until = day(30).date) {
			const practice = await practitioner(label);
			const { userId, licenceId } = await student(label, practice, { expiresOn: until });
			const mission = await published(practice, { days: [day(10), day(11)] });
			const application = await applyAs(userId, mission);
			const result = await accept(practice, application.id, mission.revision);
			if (result.status !== "confirmed") throw new Error(result.status);
			const { engagementId } = result;
			const ours = { organizationId: practice.orgId, engagementId };
			return { practice, userId, licenceId, engagementId, ours };
		}
		type Replaced = Awaited<ReturnType<typeof replaced>>;

		const contractOf = async ({ practice, ours }: Replaced) => {
			const view = await app(practice.userId).locum.contracts.practice.ofEngagement(ours);
			const [contract] = view.contracts;
			if (!contract) throw new Error("No contract");
			return { view, contract };
		};

		/** Proposed, then completed by the student: ready for both signatures. */
		async function ready(r: Replaced) {
			const { practice, ours, userId } = r;
			const { contracts } = app(practice.userId).locum;
			const { contractId } = await contracts.practice.save({
				...ours,
				draft: null,
				data: {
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
					},
				},
			});
			const { seenAt } = (await contractOf(r)).contract;
			await contracts.practice.propose({
				organizationId: practice.orgId,
				contractId,
				seenAt,
			});
			expect((await contractOf(r)).contract.incomplete).toBe(true);
			await app(userId).locum.contracts.mine.complete({
				contractId,
				version: 1,
				details: { address: "2 rue de l’Exemple, 69001 Lyon", council: "Conseil inventé" },
			});
			return contractId;
		}

		async function sign(r: Replaced, side: "practice" | "locum") {
			const { contract } = await contractOf(r);
			const input = {
				contractId: contract.id,
				documentSha256: contract.documentSha256 ?? "",
				consent: true as const,
			};
			return side === "practice"
				? app(r.practice.userId).locum.contracts.practice.sign({
						organizationId: r.practice.orgId,
						name: `Camille ${r.practice.userId.replace(/^(.*)-[^-]+$/, "Exemple-$1")}`,
						...input,
					})
				: app(r.userId).locum.contracts.mine.sign({
						name: `Noé ${r.userId.replace(/^(.*)-[^-]+$/, "Exemple-$1")}`,
						...input,
					});
		}

		it("is signed by the student, whose licence stands for a registration", async () => {
			const r = await replaced("signs");
			const id = await ready(r);
			const [row] = await db.select().from(locumContracts).where(eq(locumContracts.id, id));
			// The council is the one of the reviewed licence, whatever was typed; no RPPS is asked.
			const content = row?.content as ContractContent | undefined;
			expect(content?.locum).toEqual({
				name: "Noé Exemple-signs",
				rpps: "",
				address: "2 rue de l’Exemple, 69001 Lyon",
				council: "Conseil départemental de l’Ordre (Rhône)",
				licenceUntil: day(30).date,
			});
			expect((await contractOf(r)).contract.incomplete).toBe(false);
			// Nobody but the person the engagement names.
			const stranger = await student("signs-other", r.practice);
			expect(
				await codeOf(
					app(stranger.userId).locum.contracts.mine.ofEngagement({ engagementId: r.engagementId }),
				),
			).toBe("NOT_FOUND");
			await sign(r, "locum");
			await sign(r, "practice");
			const { contract } = await contractOf(r);
			expect(contract).toMatchObject({ status: "signed", council: { student: true } });

			// Only the replaced practitioner has a council to send it to.
			expect(
				await codeOf(
					app(r.userId).locum.contracts.mine.sentToCouncil({
						contractId: id,
						sentOn: day(0).date,
					}),
				),
			).toBe("TRANSITION_REFUSED");
			await runLocumJob(db, clock.now + 4 * 86_400_000);
			expect(await inbox(r.practice.userId, "locum_contract_council")).toHaveLength(1);
			expect(await inbox(r.userId, "locum_contract_council")).toHaveLength(0);
		});

		it("is signed by nobody once the licence is revoked or ends before the last day", async () => {
			const r = await replaced("unsigned");
			await ready(r);
			await sign(r, "practice");
			await review().revoke({ id: r.licenceId, reason: "The council withdrew it." });
			expect(await codeOf(sign(r, "locum"))).toBe("LICENCE_ENDS");
			expect((await contractOf(r)).view.signatureRefusal).toBe("LICENCE_ENDS");

			// A shorter licence approved since does not cover the second day.
			const shorter = await send(r.userId, {
				lastName: "Exemple-unsigned",
				expiresOn: day(10).date,
			});
			await review().approve({ id: shorter.id, approval: approval() });
			expect(await codeOf(sign(r, "locum"))).toBe("LICENCE_ENDS");
			const renewed = await send(r.userId, {
				lastName: "Exemple-unsigned",
				expiresOn: day(11).date,
			});
			await review().approve({ id: renewed.id, approval: approval() });
			expect(await codeOf(sign(r, "locum"))).toBe("OK");
		});

		it("never counts a signature under a licence revoked at the same moment", async () => {
			const r = await replaced("race");
			await ready(r);
			const [signed] = await Promise.all([
				codeOf(sign(r, "locum")),
				review().revoke({ id: r.licenceId, reason: "The council withdrew it." }),
			]);
			expect(["OK", "LICENCE_ENDS"]).toContain(signed);
			expect(await codeOf(sign(r, "practice"))).toBe("LICENCE_ENDS");
		});

		it("closes the agenda at once when the licence is revoked or past its last day", async () => {
			const r = await replaced("agenda", day(11).date);
			const { practice, userId, engagementId, ours } = r;
			await createCalendar(db, practice.orgId, {
				practitionerId: practice.practitionerId,
				siteId: practice.siteId,
				withPresets: true,
				locale: "fr",
			});
			const grant = () =>
				app(practice.userId).locumHandover.grantAccess({ ...ours, marginDays: 3 });
			const read = () =>
				codeOf(
					app(userId).agenda.list({
						organizationId: practice.orgId,
						from: new Date(at(10)),
						to: new Date(at(12)),
					}),
				);
			const view = () => app(practice.userId).locumHandover.getForPractice(ours);
			await grant();
			clock.now = at(12) - 1;
			expect(await read()).toBe("OK");
			expect(await view()).toMatchObject({ licenceEnded: false, access: { open: true } });
			// The margin goes on for three days, the licence does not.
			clock.now = at(12);
			expect(await read()).toBe("FORBIDDEN");

			// A renewal opens it again, and revoking that one closes it, the replacement unchanged.
			clock.now = at(10, 600);
			const renewal = await send(userId, {
				lastName: "Exemple-agenda",
				expiresOn: day(40).date,
			});
			await review().approve({ id: renewal.id, approval: approval() });
			clock.now = at(12);
			expect(await read()).toBe("OK");
			clock.now = at(10, 700);
			expect(await read()).toBe("OK");
			await review().revoke({ id: renewal.id, reason: "The council withdrew it." });
			expect(await read()).toBe("FORBIDDEN");
			expect(await view()).toMatchObject({
				status: "confirmed",
				student: true,
				licenceEnded: true,
				access: { open: false },
			});
			expect(await app(userId).locumHandover.get({ engagementId })).toMatchObject({
				licenceEnded: true,
			});
			expect(
				(await app(practice.userId).team.list({ organizationId: practice.orgId })).temporary,
			).toEqual([]);
			expect(await codeOf(grant())).toBe("LOCUM_NOT_ELIGIBLE");
		});

		it("prints the student's name without a page, and says they are a student", async () => {
			const r = await replaced("printed");
			const { practice, userId, engagementId, ours } = r;
			await db.insert(practitionerProfiles).values({
				practitionerId: practice.practitionerId,
				paymentMethods: [],
				publishedAt: new Date(),
			});
			const { id } = await createCalendar(db, practice.orgId, {
				practitionerId: practice.practitionerId,
				siteId: practice.siteId,
				withPresets: true,
				locale: "fr",
			});
			await db.update(calendars).set({ status: "open" }).where(eq(calendars.id, id));
			const { locumHandover } = app(practice.userId);
			expect(await codeOf(locumHandover.publish(ours))).toBe("CONSENT_REQUIRED");
			await app(userId).locumHandover.setNameConsent({ engagementId, consent: true });
			await locumHandover.publish(ours);
			const shown = async () => {
				const [schedule] = await readSchedules(db.$client, [practice.practitionerId], clock.now);
				return schedule?.absences.map((absence) => absence.replacement);
			};
			expect(await shown()).toEqual([
				{
					name: "Noé Exemple-printed",
					student: "10",
					practitionerId: null,
					slug: null,
					startsOn: day(10).date,
					endsOn: day(11).date,
					everyDay: true,
					dates: [day(10).date, day(11).date],
				},
			]);
			const { calendars: open } = await app(userId).booking.options({
				practitionerId: practice.practitionerId,
			});
			expect(open[0]?.replacements).toEqual([
				{ name: "Noé Exemple-printed", student: "10", dates: [day(10).date, day(11).date] },
			]);

			// Registered since, with a page of their own: no longer a student.
			const own = await practitioner("printed-page");
			await db.update(claims).set({ userId }).where(eq(claims.userId, own.userId));
			expect(await shown()).toMatchObject([{ name: "Noé Exemple-printed", student: null }]);
			await app(userId).locumHandover.setNameConsent({ engagementId, consent: false });
			expect(await shown()).toEqual([null]);
		});
	});

	describe("what is kept", () => {
		it("deletes the document 30 days after the decision, then what led to nothing", async () => {
			const refused = await send(await addUser("kept-refused"));
			await review().refuse({ id: refused.id, reason: "Not readable." });
			const { licenceId, userId } = await student("kept-approved", null);
			const withdrawnBy = await addUser("kept-withdrawn");
			const withdrawn = await send(withdrawnBy);
			await as(withdrawnBy).licence.withdraw();
			const keys = await Promise.all(
				[refused.id, licenceId, withdrawn.id].map(
					async (id) => (await licenceRow(id))?.storageKey ?? "",
				),
			);
			const held = () => keys.map((key) => storage.objects.has(key));
			await purgeClaimDocuments(db, storage, new Date(clock.now));
			expect(held()).toEqual([true, true, false]);
			clock.now = start + 31 * 86_400_000;
			await purgeClaimDocuments(db, storage, new Date(clock.now));
			expect(held()).toEqual([false, false, false]);
			await run();
			expect(await licenceRow(refused.id)).toBeUndefined();
			expect(await licenceRow(withdrawn.id)).toBeUndefined();
			// The approved one still lets them replace, without its document.
			expect((await as(userId).profile.get()).standing?.licence).toMatchObject({ id: licenceId });
			expect(
				await serviceCode(readLicenceDocument(db, storage, { id: licenceId, adminId: admin })),
			).toBe("NOT_FOUND");
		});

		it("writes the end down, and forgets the licence and the profile 24 months later", async () => {
			const practice = await practitioner("forgets");
			const { userId, licenceId } = await student("forgets", practice, {
				expiresOn: day(50).date,
			});
			clock.now = start + 53 * 86_400_000;
			await purgeClaimDocuments(db, storage, new Date(clock.now));
			await run();
			expect((await licenceRow(licenceId))?.status).toBe("expired");
			expect(await profileOf(userId)).toBeDefined();
			clock.now = start + 820 * 86_400_000;
			await run();
			expect(await licenceRow(licenceId)).toBeUndefined();
			expect(await profileOf(userId)).toBeUndefined();
		});

		it("exports a person's licences, and deletes them and the document with the account", async () => {
			const practice = await practitioner("leaves");
			const { userId, licenceId } = await student("leaves", practice);
			clock.now += 60_000;
			await send(userId, { expiresOn: day(300).date });
			const exported = await exportAccount(db, userId);
			expect(exported.locum.licences).toMatchObject([
				{ status: "approved", council: "Rhône", lastName: "Exemple-leaves" },
				{ status: "pending", document: { contentType: "application/pdf" } },
			]);
			expect(JSON.stringify(exported)).not.toContain("licences/");
			const rows = await db
				.select({ key: locumStudentLicences.storageKey })
				.from(locumStudentLicences)
				.where(eq(locumStudentLicences.userId, userId))
				.orderBy(desc(locumStudentLicences.createdAt));
			expect(rows).toHaveLength(2);
			// The storage does not answer at that moment: the job deletes what is left.
			const down = { ...storage, delete: async () => Promise.reject(new Error("down")) };
			await deleteAccount(db, down, { userId, practices: {}, nowMs: clock.now });
			expect(await licenceRow(licenceId)).toBeUndefined();
			expect(await profileOf(userId)).toBeUndefined();
			const queued = (await db.select().from(storageDeletions)).map((row) => row.key);
			for (const { key } of rows) expect(queued).toContain(key);
			await purgeClaimDocuments(db, storage, new Date(clock.now));
			for (const { key } of rows) expect(storage.objects.has(key)).toBe(false);
		});

		it("seals the documents again when the platform key changes", async () => {
			const { id } = await send(await addUser("rotates"));
			process.env.ENCRYPTION_KEYS = `${oldKey},t2:${randomBytes(32).toString("base64")}`;
			process.env.ENCRYPTION_ACTIVE_KEY = "t2";
			expect((await rotateKeys(db, storage)).documents).toBeGreaterThanOrEqual(1);
			expect((await rotateKeys(db, storage)).documents).toBe(0);
			const read = await readLicenceDocument(db, storage, { id, adminId: admin });
			expect(new TextDecoder().decode(read.body)).toContain("fictitious");
		});
	});
});
