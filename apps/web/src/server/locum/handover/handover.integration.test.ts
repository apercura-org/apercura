/**
 * Handing a practice over against a real, migrated database (DATABASE_URL_TEST): who reads the
 * agenda before, during and after a replacement, what closes it, what the public page and the
 * booking panel say at each step, who reads the notes, and what is left when someone leaves.
 * Synthetic data only, in a database of its own (it runs a global job). Skipped when the variable
 * is unset.
 */
import { randomBytes } from "node:crypto";
import { MAX_ACCESS_MARGIN_DAYS } from "@apercura/core/locum";
import { localToInstant, parseLocalDate } from "@apercura/core/time";
import { createDb, type Database } from "@apercura/db";
import {
	appointmentTypes,
	auditEvents,
	calendars,
	claimChecks,
	claims,
	locumAgendaAccess,
	locumHandoverSheets,
	member,
	notifications,
	practitionerAbsences,
	practitionerProfiles,
} from "@apercura/db/schema";
import { and, asc, eq, sql } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import type { HandoverSheetData } from "~/lib/locum-handover-schema";
import { isolatedDatabase } from "~/test/isolated-database";
import { locumWorld, type Person } from "~/test/locum-world";
import type { Context } from "~/trpc/init";

const url = process.env.DATABASE_URL_TEST;
process.env.FEATURE_LOCUM = "true";
process.env.FEATURE_BOOKING = "true";
process.env.FEATURE_NOTIFICATIONS = "true";
process.env.ENCRYPTION_KEYS = `1:${randomBytes(32).toString("base64")}`;
process.env.ENCRYPTION_ACTIVE_KEY = "1";
process.env.BLIND_INDEX_KEY = randomBytes(32).toString("base64");
process.env.APP_URL = "https://apercura.example";
process.env.MAIL_FROM = "Apercura <no-reply@apercura.example>";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

const SHEET: HandoverSheetData = {
	software: "Logiciel Exemple, sur le poste de l’accueil.",
	access: "Entrée par la cour. Clés remises la veille.",
	opening: null,
	alarm: "Boîtier à droite de la porte. Code donné par téléphone.",
	waste: null,
	laundry: null,
	onCall: null,
	contacts: [{ role: "Plombier", phone: "+33199000002" }],
};

describe.skipIf(!url)("locum handover (database)", { timeout: 60_000 }, async () => {
	const { deleteAccount, exportAccount } = await import("~/server/account/service");
	const { approveClaim, freezeAccount } = await import("~/server/claims/service");
	const { createCalendar, listCalendars } = await import("~/server/booking/calendar-settings");
	const { readSchedules } = await import("~/server/schedule/read");
	const { memoryDriver } = await import("~/server/storage");
	const { notify } = await import("~/server/notifications/notify");
	const { temporaryAccesses } = await import("./view");
	const { runLocumJob } = await import("../lifecycle");
	const { createCallerFactory } = await import("~/trpc/init");
	const { appRouter } = await import("~/trpc/routers/_app");
	const createCaller = createCallerFactory(appRouter);

	const database = isolatedDatabase("locum_handover");
	let db: Database;
	const world = locumWorld(() => db);
	const { clock, day, codeOf, practitioner, locum, engaged } = world;
	const start = clock.now;

	beforeAll(async () => {
		db = createDb({ url: await database.create(), max: 8 });
	}, 60_000);
	afterAll(async () => {
		await db?.close();
		await database.drop();
	});
	afterEach(() => {
		process.env.FEATURE_LOCUM = "true";
		process.env.FEATURE_BOOKING = "true";
		clock.now = start;
	});

	/** The whole API as a person, at the world's clock; signed out without one. */
	function api(userId: string | null, options: { secondFactor?: boolean } = {}) {
		const ctx: Context = {
			headers: new Headers(),
			db: () => db,
			getSession: async () =>
				userId
					? {
							session: {
								id: `session-${userId}`,
								userId,
								expiresAt: new Date(Date.now() + HOUR),
								mfaVerifiedAt: options.secondFactor === false ? null : new Date(),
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
			now: () => clock.now,
			defer: () => undefined,
		};
		return createCaller(ctx);
	}

	/** An instant of a day of the world, at the practice's clock. */
	const at = (offset: number, minutes = 0) =>
		localToInstant(parseLocalDate(day(offset).date), minutes, "Europe/Paris");

	async function openCalendar(of: Person) {
		const calendar = await createCalendar(db, of.orgId, {
			practitionerId: of.practitionerId,
			siteId: of.siteId,
			withPresets: true,
			locale: "fr",
		});
		await db.update(calendars).set({ status: "open" }).where(eq(calendars.id, calendar.id));
		const listed = (await listCalendars(db, of.orgId)).find((item) => item.id === calendar.id);
		const type = listed?.types.find((item) => item.location === "site");
		return { calendarId: calendar.id, typeId: type?.id ?? "" };
	}

	/** A published practice with an agenda, a locum with a published page, engaged on three days. */
	async function replacement(
		label: string,
		days = [day(10), day(11), day(12)],
	): Promise<{
		practice: Person;
		person: Person;
		calendar: { calendarId: string; typeId: string };
		engagementId: string;
		ours: { organizationId: string; engagementId: string };
	}> {
		const practice = await practitioner(`cabinet-${label}`);
		const person = await locum(`remplacant-${label}`);
		for (const { practitionerId } of [practice, person]) {
			await db
				.insert(practitionerProfiles)
				.values({ practitionerId, paymentMethods: [], publishedAt: new Date() });
		}
		const calendar = await openCalendar(practice);
		const { engagementId } = await engaged(practice, person, { days });
		const ours = { organizationId: practice.orgId, engagementId };
		return { practice, person, calendar, engagementId, ours };
	}
	type Replacement = Awaited<ReturnType<typeof replacement>>;

	const grant = ({ practice, ours }: Replacement, marginDays = 0) =>
		api(practice.userId).locumHandover.grantAccess({ ...ours, marginDays });

	const list = (r: Replacement, from = at(5), to = at(20)) =>
		api(r.person.userId).agenda.list({
			organizationId: r.practice.orgId,
			from: new Date(from),
			to: new Date(to),
		});

	const book = (as: Person, r: Replacement, startsAt: number, calendar = r.calendar) =>
		api(as.userId).agenda.create({
			organizationId: r.practice.orgId,
			...calendar,
			startsAt: new Date(startsAt),
			patient: { firstName: "Alexis", lastName: "Synthetique", email: null, phone: null },
		});

	const accessRows = (engagementId: string) =>
		db.select().from(locumAgendaAccess).where(eq(locumAgendaAccess.engagementId, engagementId));

	const events = (orgId: string) =>
		db
			.select({
				action: auditEvents.action,
				purpose: auditEvents.purpose,
				actor: auditEvents.actor,
				fields: auditEvents.fields,
			})
			.from(auditEvents)
			.where(eq(auditEvents.organizationId, orgId))
			.orderBy(asc(auditEvents.id));

	const absencesOf = ({ practice }: Replacement) =>
		db
			.select()
			.from(practitionerAbsences)
			.where(eq(practitionerAbsences.practitionerId, practice.practitionerId))
			.orderBy(asc(practitionerAbsences.startsOn));

	/** What the replaced practitioner's page prints, at the world's clock. */
	const printed = async ({ practice }: Replacement) => {
		const [schedule] = await readSchedules(db.$client, [practice.practitionerId], clock.now);
		return (schedule?.absences ?? []).map(({ startsOn, endsOn, replacement: shown }) => ({
			startsOn,
			endsOn,
			name: shown?.name ?? null,
			slug: shown?.slug ?? null,
		}));
	};

	describe("access to the agenda", () => {
		it("opens at the window's first instant, with its margin, and closes at its last", async () => {
			const r = await replacement("window");
			const { person, practice, engagementId } = r;
			const granted = await grant(r, 2);
			expect(granted).toEqual({ from: new Date(at(8)), until: new Date(at(15)) });

			clock.now = at(8) - 1;
			expect(await codeOf(list(r))).toBe("FORBIDDEN");
			clock.now = at(8);
			expect(await codeOf(list(r))).toBe("OK");
			clock.now = at(11, 600);
			expect(await codeOf(list(r))).toBe("OK");
			const view = await api(person.userId).locumHandover.get({ engagementId });
			expect(view.access).toMatchObject({ open: true, marginDays: 2 });
			clock.now = at(15) - 1;
			expect(await codeOf(list(r))).toBe("OK");
			// The job has not run: the row is still there, and opens nothing.
			clock.now = at(15);
			expect(await accessRows(engagementId)).toHaveLength(1);
			expect(await codeOf(list(r))).toBe("FORBIDDEN");
			expect(await temporaryAccesses(db, practice.orgId, clock.now)).toEqual([]);
		});

		it("follows the agenda's own rules: a second factor, and a log of every reading", async () => {
			const r = await replacement("factor");
			await grant(r);
			await book(r.practice, r, at(11, 600));
			clock.now = at(11);
			const input = {
				organizationId: r.practice.orgId,
				from: new Date(at(10)),
				to: new Date(at(13)),
			};
			const weak = api(r.person.userId, { secondFactor: false });
			expect(await codeOf(weak.agenda.list(input))).toBe("MFA_REQUIRED");
			expect(await codeOf(api(null).agenda.list(input))).toBe("UNAUTHORIZED");
			const entries = await api(r.person.userId).agenda.list(input);
			expect(entries).toHaveLength(1);
			expect(await events(r.practice.orgId)).toContainEqual(
				expect.objectContaining({
					action: "decrypt",
					purpose: "agenda_list",
					actor: `user:${r.person.userId}`,
				}),
			);
		});

		it("holds the locum to the practitioner and the dates", async () => {
			const r = await replacement("scope");
			const { person, practice } = r;
			// A colleague of the same practice, with an agenda of their own there.
			const colleague = await practitioner("collegue-scope");
			const [calendar] = await db
				.insert(calendars)
				.values({
					organizationId: practice.orgId,
					practitionerId: colleague.practitionerId,
					siteId: colleague.siteId,
					timeZone: "Europe/Paris",
				})
				.returning();
			const [type] = await db
				.insert(appointmentTypes)
				.values({
					organizationId: practice.orgId,
					calendarId: calendar?.id ?? "",
					name: "Consultation",
					durationMin: 20,
				})
				.returning();
			const other = { calendarId: calendar?.id ?? "", typeId: type?.id ?? "" };
			await grant(r, 1);
			const within = await book(practice, r, at(11, 600));
			const before = await book(practice, r, at(5, 600));
			const theirs = await book(practice, r, at(11, 660), other);
			const idOf = (result: Awaited<ReturnType<typeof book>>) => {
				if (!("appointmentId" in result)) throw new Error(result.status);
				return result.appointmentId;
			};

			clock.now = at(10, 480);
			const { agenda } = api(person.userId);
			const organizationId = practice.orgId;
			expect((await agenda.calendars({ organizationId })).map((item) => item.id)).toEqual([
				r.calendar.calendarId,
			]);
			const seen = await agenda.list({
				organizationId,
				from: new Date(at(0)),
				to: new Date(at(30)),
			});
			expect(seen.map((entry) => entry.id)).toEqual([idOf(within)]);
			expect(
				await codeOf(
					agenda.list({
						organizationId,
						calendarId: other.calendarId,
						from: new Date(at(10)),
						to: new Date(at(12)),
					}),
				),
			).toBe("NOT_FOUND");
			for (const result of [before, theirs]) {
				expect(await codeOf(agenda.cancel({ organizationId, appointmentId: idOf(result) }))).toBe(
					"NOT_FOUND",
				);
				expect(await codeOf(agenda.noShow({ organizationId, appointmentId: idOf(result) }))).toBe(
					"NOT_FOUND",
				);
			}
			expect(await codeOf(book(person, r, at(11, 720), other))).toBe("NOT_FOUND");
			expect(await codeOf(book(person, r, at(20, 600)))).toBe("OUTSIDE_ACCESS");
			expect((await book(person, r, at(12, 600))).status).toBe("created");
			const block = (from: number, until: number) =>
				agenda.block({
					organizationId,
					calendarId: r.calendar.calendarId,
					startsAt: new Date(from),
					endsAt: new Date(until),
				});
			expect(await codeOf(block(at(13, 1_380), at(14, 60)))).toBe("OUTSIDE_ACCESS");
			expect((await block(at(12, 720), at(12, 780))).status).toBe("created");
			expect(await codeOf(agenda.cancel({ organizationId, appointmentId: idOf(within) }))).toBe(
				"OK",
			);
		});

		it("reaches nothing else of the practice, and is no member of it", async () => {
			const r = await replacement("narrow");
			await grant(r);
			clock.now = at(11);
			const { person, practice, engagementId } = r;
			const organizationId = practice.orgId;
			const caller = api(person.userId);
			const refused = [
				caller.team.list({ organizationId }),
				caller.team.invite({
					organizationId,
					email: "autre@example.test",
					role: "assistant",
					locale: "fr",
				}),
				caller.audit.list({ organizationId }),
				caller.schedule.get({ organizationId }),
				caller.calendar.list({ organizationId }),
				caller.locum.missions.list({ organizationId }),
				caller.locumHandover.getForPractice({ organizationId, engagementId }),
				caller.locumHandover.appointments({ organizationId, engagementId }),
				caller.locumHandover.grantAccess({ organizationId, engagementId, marginDays: 7 }),
			];
			expect(new Set(await Promise.all(refused.map(codeOf)))).toEqual(new Set(["FORBIDDEN"]));
			expect((await caller.account.memberships()).map((item) => item.organizationId)).not.toContain(
				organizationId,
			);
			expect(
				await db
					.select()
					.from(member)
					.where(and(eq(member.organizationId, organizationId), eq(member.userId, person.userId))),
			).toEqual([]);
			// What the practice is told goes to its members only.
			await db.transaction((tx) =>
				notify(tx, {
					to: { membersWho: { agenda: ["read"] } },
					organizationId,
					kind: "claim_approved",
					params: { practitioner: "Camille Exemple" },
					path: "/pro/agenda",
					dedupeKey: `probe:${engagementId}`,
				}),
			);
			const told = await db
				.select({ userId: notifications.userId })
				.from(notifications)
				.where(eq(notifications.dedupeKey, `probe:${engagementId}`));
			expect(told).toEqual([{ userId: practice.userId }]);
			const team = await api(practice.userId).team.list({ organizationId });
			expect(team.members.map((item) => item.userId)).toEqual([practice.userId]);
			expect(team.temporary).toMatchObject([{ engagementId, open: true }]);
		});

		it("closes at once when the engagement is cancelled, by either side", async () => {
			for (const side of ["practice", "locum"] as const) {
				const r = await replacement(`cancel-${side}`);
				const { person, practice, engagementId, ours } = r;
				await grant(r);
				clock.now = at(11);
				expect(await codeOf(list(r))).toBe("OK");
				const reason = "Empêchement.";
				if (side === "practice") {
					await api(practice.userId).locum.engagements.cancelForPractice({ ...ours, reason });
				} else {
					await api(person.userId).locum.engagements.cancel({ engagementId, reason });
				}
				expect(await codeOf(list(r))).toBe("FORBIDDEN");
				expect(await accessRows(engagementId)).toEqual([]);
				expect(await codeOf(grant(r))).toBe("TRANSITION_REFUSED");
				expect((await events(practice.orgId)).map((event) => event.purpose)).toContain(
					"locum_access_cancelled",
				);
				clock.now = start;
			}
		});

		it("closes early, changes its dates, and refuses more than the margin", async () => {
			const r = await replacement("revoke");
			const { practice, ours, person } = r;
			await grant(r, 1);
			await grant(r, 3);
			expect(await accessRows(r.engagementId)).toMatchObject([
				{ marginDays: 3, startsAt: new Date(at(7)), expiresAt: new Date(at(16)) },
			]);
			expect(await codeOf(grant(r, MAX_ACCESS_MARGIN_DAYS + 1))).not.toBe("OK");
			clock.now = at(7);
			expect(await codeOf(list(r))).toBe("OK");
			await api(practice.userId).locumHandover.revokeAccess(ours);
			await api(practice.userId).locumHandover.revokeAccess(ours);
			expect(await codeOf(list(r))).toBe("FORBIDDEN");
			const log = await events(practice.orgId);
			expect(log.map((event) => event.purpose)).toEqual([
				"locum_access",
				"locum_access",
				"locum_access_revoked",
			]);
			expect(log[1]?.fields).toEqual([
				`locum:${person.userId}`,
				`practitioner:${practice.practitionerId}`,
				`from:${new Date(at(7)).toISOString()}`,
				`until:${new Date(at(16)).toISOString()}`,
			]);
		});

		it("keeps one access when two grants arrive at once", async () => {
			const r = await replacement("twice");
			const results = await Promise.all([grant(r, 1), grant(r, 1), grant(r, 1)]);
			expect(new Set(results.map((item) => item.until.getTime())).size).toBe(1);
			expect(await accessRows(r.engagementId)).toHaveLength(1);
		});

		it("is never left open by a grant that races a cancellation", async () => {
			const r = await replacement("race");
			await Promise.allSettled([
				grant(r, 1),
				api(r.practice.userId).locum.engagements.cancelForPractice({ ...r.ours, reason: "Non." }),
				grant(r, 2),
			]);
			clock.now = at(11);
			expect(await accessRows(r.engagementId)).toEqual([]);
			expect(await codeOf(list(r))).toBe("FORBIDDEN");
		});

		it("is refused without an agenda, to a member of the team, and by an assistant", async () => {
			const r = await replacement("refused");
			const { practice, person, ours } = r;
			const assistant = await world.addUser("assistante-refused");
			const join = (userId: string) =>
				db.insert(member).values({
					id: `member-${userId}-${practice.orgId}`,
					organizationId: practice.orgId,
					userId,
					role: "assistant",
				});
			await join(assistant);
			expect(
				await codeOf(api(assistant).locumHandover.grantAccess({ ...ours, marginDays: 0 })),
			).toBe("FORBIDDEN");
			process.env.FEATURE_BOOKING = "false";
			expect(await codeOf(grant(r))).toBe("AGENDA_OFF");
			process.env.FEATURE_BOOKING = "true";
			await join(person.userId);
			expect(await codeOf(grant(r))).toBe("ALREADY_MEMBER");

			const bare = await practitioner("cabinet-bare");
			const { engagementId } = await engaged(bare, await locum("remplacant-bare"));
			expect(
				await codeOf(
					api(bare.userId).locumHandover.grantAccess({
						organizationId: bare.orgId,
						engagementId,
						marginDays: 0,
					}),
				),
			).toBe("AGENDA_OFF");
			// Another practice names the engagement: unknown to it.
			expect(
				await codeOf(
					api(bare.userId).locumHandover.grantAccess({
						organizationId: bare.orgId,
						engagementId: r.engagementId,
						marginDays: 0,
					}),
				),
			).toBe("NOT_FOUND");
		});

		it("opens nothing while either feature is off, or the account is frozen", async () => {
			const r = await replacement("flags");
			await grant(r);
			clock.now = at(11);
			expect(await codeOf(list(r))).toBe("OK");
			for (const flag of ["FEATURE_LOCUM", "FEATURE_BOOKING"]) {
				process.env[flag] = "false";
				expect(await codeOf(list(r)), flag).toBe("FORBIDDEN");
				process.env[flag] = "true";
			}
			await db.transaction((tx) => freezeAccount(tx, r.person.userId));
			expect(await codeOf(list(r))).toBe("FORBIDDEN");
		});

		it("is deleted and logged by the job once over, even with the feature off", async () => {
			const r = await replacement("job");
			await grant(r);
			clock.now = at(13) - 1;
			await runLocumJob(db, clock.now);
			expect(await accessRows(r.engagementId)).toHaveLength(1);
			clock.now = at(13);
			process.env.FEATURE_LOCUM = "false";
			await runLocumJob(db, clock.now);
			expect(await accessRows(r.engagementId)).toEqual([]);
			expect((await events(r.practice.orgId)).at(-1)).toMatchObject({
				action: "end_access",
				purpose: "locum_access_expired",
				actor: "system:locum",
			});
		});
	});

	describe("the public page", () => {
		it("names the locum once both agreed, and no more when either changes their mind", async () => {
			const r = await replacement("page");
			const { practice, person, engagementId, ours } = r;
			const publish = () => api(practice.userId).locumHandover.publish(ours);
			const consent = (value: boolean) =>
				api(person.userId).locumHandover.setNameConsent({ engagementId, consent: value });
			const days = { startsOn: day(10).date, endsOn: day(12).date };
			const slug = `camille-${person.userId}`;
			const name = "Camille Exemple-remplacant-page";

			expect(await printed(r)).toEqual([]);
			expect(await codeOf(publish())).toBe("CONSENT_REQUIRED");
			await consent(true);
			expect(await printed(r)).toEqual([]);
			await publish();
			await publish();
			expect(await printed(r)).toEqual([{ ...days, name, slug }]);
			expect(await absencesOf(r)).toHaveLength(1);

			// Their page is taken down: the name stays, without a link.
			await db
				.update(practitionerProfiles)
				.set({ publishedAt: null })
				.where(eq(practitionerProfiles.practitionerId, person.practitionerId));
			await db.$client`
				UPDATE directory.practitioners SET withheld_at = now() WHERE id = ${person.practitionerId}
			`;
			expect(await printed(r)).toEqual([{ ...days, name, slug: null }]);

			await api(practice.userId).locumHandover.unpublish(ours);
			expect(await printed(r)).toEqual([]);
			expect(await absencesOf(r)).toEqual([]);

			await publish();
			await consent(false);
			expect(await printed(r)).toEqual([{ ...days, name: null, slug: null }]);
			expect(await codeOf(publish())).toBe("CONSENT_REQUIRED");
			await consent(true);
			// Agreeing again publishes nothing by itself.
			expect(await printed(r)).toEqual([{ ...days, name: null, slug: null }]);
			await publish();
			expect(await printed(r)).toEqual([{ ...days, name, slug: null }]);
			process.env.FEATURE_LOCUM = "false";
			expect(await printed(r)).toEqual([{ ...days, name: null, slug: null }]);
			process.env.FEATURE_LOCUM = "true";
			await api(practice.userId).locum.engagements.cancelForPractice({ ...ours, reason: "Non." });
			expect(await printed(r)).toEqual([{ ...days, name: null, slug: null }]);
			expect(await absencesOf(r)).toMatchObject([{ engagementId: null }]);
		});

		it("takes the owner's own absence when it covers the days, and gives it back", async () => {
			const r = await replacement("own", [day(10), day(11), day(12, "morning")]);
			const { practice, person, engagementId, ours } = r;
			await api(person.userId).locumHandover.setNameConsent({ engagementId, consent: true });
			const absence = (id: number | null, from: number, until: number) =>
				api(practice.userId).schedule.saveAbsence({
					organizationId: practice.orgId,
					id,
					siteId: null,
					startsOn: day(from).date,
					endsOn: day(until).date,
					note: "Congés.",
					blocksBooking: true,
				});
			const publish = () => api(practice.userId).locumHandover.publish(ours);

			const { id } = await absence(null, 11, 20);
			expect(await codeOf(publish())).toBe("ABSENCE_OVERLAP");
			await absence(id, 9, 20);
			await publish();
			expect(await absencesOf(r)).toMatchObject([
				{ id, engagementId, enteredForEngagement: false },
			]);
			const [schedule] = await readSchedules(db.$client, [practice.practitionerId], clock.now);
			// The half-day is not the locum's alone: it is not named for it.
			expect(schedule?.absences).toMatchObject([
				{
					note: "Congés.",
					replacement: { startsOn: day(10).date, endsOn: day(11).date, everyDay: true },
				},
			]);
			// The absence moves away from the days: nothing to name any more.
			await absence(id, 14, 20);
			expect(await printed(r)).toMatchObject([{ name: null }]);
			await absence(id, 9, 20);
			await api(practice.userId).locumHandover.unpublish(ours);
			expect(await absencesOf(r)).toMatchObject([{ id, engagementId: null }]);
		});

		it("has nothing to print for half-days", async () => {
			const r = await replacement("half", [day(10, "morning"), day(11, "afternoon")]);
			await api(r.person.userId).locumHandover.setNameConsent({
				engagementId: r.engagementId,
				consent: true,
			});
			expect(await codeOf(api(r.practice.userId).locumHandover.publish(r.ours))).toBe(
				"NO_WHOLE_DAY",
			);
		});

		it("enters the absence once when two presses arrive at once", async () => {
			const r = await replacement("press");
			await api(r.person.userId).locumHandover.setNameConsent({
				engagementId: r.engagementId,
				consent: true,
			});
			const press = () => api(r.practice.userId).locumHandover.publish(r.ours);
			expect(await Promise.all([codeOf(press()), codeOf(press()), codeOf(press())])).toEqual([
				"OK",
				"OK",
				"OK",
			]);
			expect(await absencesOf(r)).toHaveLength(1);
		});

		it("is told before booking on a replaced day, while the name is published", async () => {
			const r = await replacement("booking");
			const { practice, person, engagementId, ours } = r;
			const replaced = async () =>
				(await api(null).booking.options({ practitionerId: practice.practitionerId })).calendars[0]
					?.replacements;
			expect(await replaced()).toEqual([]);
			await api(person.userId).locumHandover.setNameConsent({ engagementId, consent: true });
			await api(practice.userId).locumHandover.publish(ours);
			expect(await replaced()).toEqual([
				{
					name: "Camille Exemple-remplacant-booking",
					student: null,
					dates: [day(10).date, day(11).date, day(12).date],
				},
			]);
			await api(person.userId).locumHandover.setNameConsent({ engagementId, consent: false });
			expect(await replaced()).toEqual([]);
		});
	});

	it("lists the appointments already taken, without the patients, and sends nothing", async () => {
		const r = await replacement("taken", [day(10), day(11, "morning")]);
		const { practice, ours } = r;
		await book(practice, r, at(10, 600));
		await book(practice, r, at(11, 900));
		await book(practice, r, at(12, 600));
		const before = await db.execute(sql`select count(*)::int as count from care.outbox`);
		const reads = (await events(practice.orgId)).length;
		const taken = await api(practice.userId).locumHandover.appointments(ours);
		expect(taken.map((item) => [item.day, item.status])).toEqual([
			[day(10).date, "confirmed"],
			[day(11).date, "confirmed"],
		]);
		expect(JSON.stringify(taken)).not.toMatch(/Alexis|Synthetique/);
		expect(await events(practice.orgId)).toHaveLength(reads);
		expect(await db.execute(sql`select count(*)::int as count from care.outbox`)).toEqual(before);
		process.env.FEATURE_BOOKING = "false";
		expect(await api(practice.userId).locumHandover.appointments(ours)).toEqual([]);
	});

	it("shows the notes to the locum while the engagement is confirmed only", async () => {
		const r = await replacement("sheet");
		const { practice, person, engagementId, ours } = r;
		const save = (sheet: HandoverSheetData) =>
			api(practice.userId).locumHandover.saveSheet({ ...ours, sheet });
		const read = async () => (await api(person.userId).locumHandover.get({ engagementId })).sheet;
		expect(await read()).toBeNull();
		await save(SHEET);
		expect(await read()).toEqual(SHEET);
		for (const alarm of ["Code 4512B", "Mot de passe : soleil"]) {
			expect(await codeOf(save({ ...SHEET, alarm }))).not.toBe("OK");
		}
		expect(await read()).toEqual(SHEET);
		await save({ ...SHEET, waste: "Local au sous-sol.", contacts: [] });
		expect(await read()).toMatchObject({ waste: "Local au sous-sol.", contacts: [] });

		const stranger = await locum("remplacant-stranger");
		expect(await codeOf(api(stranger.userId).locumHandover.get({ engagementId }))).toBe(
			"NOT_FOUND",
		);

		// The day after the last one, the practice still reads what it wrote; the locum does not.
		clock.now = at(13);
		expect(await read()).toBeNull();
		expect((await api(practice.userId).locumHandover.getForPractice(ours)).sheet).not.toBeNull();
		expect(await codeOf(save(SHEET))).toBe("TRANSITION_REFUSED");

		clock.now = start;
		await api(person.userId).locum.engagements.cancel({ engagementId, reason: "Empêchement." });
		expect(
			await db
				.select()
				.from(locumHandoverSheets)
				.where(eq(locumHandoverSheets.engagementId, engagementId)),
		).toEqual([]);
		expect(await codeOf(save(SHEET))).toBe("TRANSITION_REFUSED");
	});

	it("exports what was handed over, and takes it back when the locum leaves", async () => {
		const r = await replacement("leaves");
		const { practice, person, engagementId, ours } = r;
		await api(person.userId).locumHandover.setNameConsent({ engagementId, consent: true });
		await api(practice.userId).locumHandover.publish(ours);
		await api(practice.userId).locumHandover.saveSheet({ ...ours, sheet: SHEET });
		await grant(r);
		const theirs = JSON.stringify(await exportAccount(db, person.userId));
		expect(theirs).toContain("nameConsentAt");
		expect(theirs).toContain("agendaAccess");
		expect(theirs).not.toContain("Logiciel Exemple, sur le poste");
		expect(JSON.stringify(await exportAccount(db, practice.userId))).toContain(
			"Logiciel Exemple, sur le poste",
		);

		const gone = await deleteAccount(db, memoryDriver(), {
			userId: person.userId,
			practices: {},
		});
		expect(gone.namedOn).toEqual([practice.practitionerId]);
		expect(await printed(r)).toMatchObject([{ name: null }]);
		expect(await accessRows(engagementId)).toEqual([]);
		expect(
			await db
				.select()
				.from(locumHandoverSheets)
				.where(eq(locumHandoverSheets.engagementId, engagementId)),
		).toEqual([]);
	});

	it("takes everything back when the practice's page goes to its rightful owner", async () => {
		const r = await replacement("takeover");
		const { practice, person, engagementId, ours } = r;
		await api(person.userId).locumHandover.setNameConsent({ engagementId, consent: true });
		await api(practice.userId).locumHandover.publish(ours);
		await grant(r);
		clock.now = at(11);
		expect(await codeOf(list(r))).toBe("OK");
		const admin = await world.addUser("admin-takeover");
		const claimant = await world.addUser("titulaire-takeover");
		const claimId = `claim-${claimant}`;
		await db.insert(claims).values({
			id: claimId,
			practitionerId: practice.practitionerId,
			userId: claimant,
			status: "in_review",
			contest: true,
			submittedAt: new Date(),
		});
		await db.insert(claimChecks).values([
			{ claimId, method: "document", status: "passed", passedAt: new Date() },
			{ claimId, method: "phone_callback", status: "passed", passedAt: new Date() },
		]);
		const approval = await approveClaim(db, claimId, admin, null);
		expect(approval.namedOn).toContain(practice.practitionerId);
		expect(await codeOf(list(r))).toBe("FORBIDDEN");
		expect(await accessRows(engagementId)).toEqual([]);
		expect(await printed(r)).toMatchObject([{ name: null }]);
	});

	it("answers as unknown while the feature is off", async () => {
		const r = await replacement("off");
		process.env.FEATURE_LOCUM = "false";
		const practice = api(r.practice.userId).locumHandover;
		const person = api(r.person.userId).locumHandover;
		const refused = [
			practice.getForPractice(r.ours),
			practice.appointments(r.ours),
			practice.publish(r.ours),
			practice.unpublish(r.ours),
			practice.grantAccess({ ...r.ours, marginDays: 0 }),
			practice.revokeAccess(r.ours),
			practice.saveSheet({ ...r.ours, sheet: SHEET }),
			person.get({ engagementId: r.engagementId }),
			person.setNameConsent({ engagementId: r.engagementId, consent: true }),
		];
		expect(new Set(await Promise.all(refused.map(codeOf)))).toEqual(new Set(["LOCUM_DISABLED"]));
	});
});
