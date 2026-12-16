/**
 * Agendas a structure runs for its practitioners, against a real, migrated database
 * (DATABASE_URL_TEST): who asks and who accepts, whose key encrypts what and who may read it before
 * and after a hand-over, two bookings at once in two agendas, and what a closure, an account
 * deleted and a page lost make of it. Synthetic data only; skipped when the variable is unset.
 */
import { randomBytes, randomUUID } from "node:crypto";
import { createDb, type Database } from "@apercura/db";
import {
	appointments,
	appointmentTypes,
	availabilityRules,
	calendars,
	homeRoundSettings,
	homeVisits,
	member,
	notifications,
	organization,
	practitionerProfiles,
	smsConsents,
	smsOutbox,
	structureAgendas,
	user,
	videoConsultations,
	voiceBookings,
} from "@apercura/db/schema";
import { and, eq } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { isolatedDatabase } from "~/test/isolated-database";
import type { Context } from "~/trpc/init";

vi.mock("next/cache", () => ({ cacheLife: () => {}, cacheTag: () => {}, revalidateTag: () => {} }));
let database: Database;
vi.mock("../../db", async (original) => ({
	...(await original<typeof import("../../db")>()),
	getDb: () => database,
	getSql: () => database.$client,
}));

const url = process.env.DATABASE_URL_TEST;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

process.env.ENCRYPTION_KEYS = `1:${randomBytes(32).toString("base64")}`;
process.env.ENCRYPTION_ACTIVE_KEY = "1";
process.env.BLIND_INDEX_KEY = randomBytes(32).toString("base64");
process.env.APP_URL = "https://apercura.example";
process.env.MAIL_FROM = "Apercura <no-reply@apercura.example>";

/** A valid RPPS (Luhn) of the synthetic range. */
function rppsOf(number: number): string {
	const body = `1999${String(number).padStart(6, "0")}`;
	const sum = [...body].reverse().reduce((total, digit, index) => {
		const value = Number(digit) * (index % 2 === 0 ? 2 : 1);
		return total + (value > 9 ? value - 9 : value);
	}, 0);
	return `${body}${(10 - (sum % 10)) % 10}`;
}

describe.skipIf(!url)("agendas run by a structure (database)", { timeout: 30_000 }, async () => {
	const { createCallerFactory, createTRPCRouter } = await import("~/trpc/init");
	const { structuresRouter } = await import("~/trpc/routers/structures");
	const { structureAgendasRouter } = await import("~/trpc/routers/structure-agendas");
	const { agendaRouter } = await import("~/trpc/routers/agenda");
	const { bookingRouter } = await import("~/trpc/routers/booking");
	const { calendarRouter } = await import("~/trpc/routers/calendar");
	const { auditRouter } = await import("~/trpc/routers/audit");
	const { smsRouter } = await import("~/trpc/routers/sms");
	const { homeRoundsRouter } = await import("~/trpc/routers/home-rounds");
	const { teleconsultationRouter } = await import("~/trpc/routers/teleconsultation");
	const { bookingRuntime } = await import("~/trpc/booking-runtime");
	const { createCalendar, listCalendars } = await import("../../booking/calendar-settings");
	const { finalizeClosures } = await import("../../booking/closure");
	const { refreshNextFree } = await import("../../booking/next-free");
	const { bookingOptions } = await import("../../booking/public");
	const { communeIndex, manageTokenFor, readAppointmentPatients } = await import("../../phi");
	const { cancelByPhone, confirmByPhone, holdByPhone } = await import("../../voice/booking");
	const { runSms } = await import("../../sms/job");
	const { deleteAccount, exportAccount } = await import("../../account/service");
	const { setOwnerRemoval } = await import("../../gdpr/service");
	const { getEstablishment } = await import("../../queries/establishment");
	const { refreshPractitioners } = await import("../../refresh");
	const { memoryDriver } = await import("../../storage");
	const { deleteStructureLinks } = await import("../lifecycle");
	const { purgeStructureAgendas } = await import("./lifecycle");

	const createCaller = createCallerFactory(
		createTRPCRouter({
			structures: structuresRouter,
			structureAgendas: structureAgendasRouter,
			agenda: agendaRouter,
			booking: bookingRouter,
			calendar: calendarRouter,
			audit: auditRouter,
			sms: smsRouter,
			homeRounds: homeRoundsRouter,
			teleconsultation: teleconsultationRouter,
		}),
	);
	const isolated = isolatedDatabase("structure_agendas");
	const storage = memoryDriver();
	let db: Database;
	let now = 0;
	let next = 0;

	const contextOf = (userId: string): Context => ({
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
		// What follows an answer (next free time, emails) is not what is tested here.
		defer: () => {},
		now: () => now,
	});
	const caller = (userId: string) => createCaller(contextOf(userId));
	const codeOf = (promise: Promise<unknown>) =>
		promise.then(
			() => "OK",
			(error: { code?: string; message: string }) =>
				/^[A-Z_]+$/.test(error.message) ? error.message : (error.code ?? "ERROR"),
		);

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

	async function team(label: string, owner: string) {
		next += 1;
		const id = `${label}-org-${next}`;
		await db.insert(organization).values({ id, name: "Organisation Exemple", slug: id });
		await db
			.insert(member)
			.values({ id: `${id}-m`, organizationId: id, userId: owner, role: "owner" });
		return id;
	}

	/** A member who joined already. */
	async function colleague(organizationId: string, role: "practitioner" | "assistant") {
		const userId = await person(role);
		await db.insert(member).values({ id: `m-${userId}`, organizationId, userId, role });
		return userId;
	}

	/** A health centre whose page is managed. */
	async function structure() {
		const owner = await person("director");
		const organizationId = await team("centre", owner);
		const number = next;
		const finess = String(750_000_000 + number);
		const name = `Centre de Santé Exemple ${number}`;
		const slug = `centre-exemple-${finess}`;
		const sql = db.$client;
		const [place] = await sql<{ id: number }[]>`
			INSERT INTO directory.places (kind, code, name, slug, department_code)
			VALUES ('commune', ${`S${number}`}, 'Exempleville', ${`exempleville-${number}`}, '75')
			RETURNING id
		`;
		const [page] = await sql<{ id: number }[]>`
			INSERT INTO directory.practitioners (id_scheme, national_id, first_name, last_name,
				first_name_source, last_name_source, profession_code, listing_slug, slug, primary_place_id,
				claim_status, owner_org_id)
			VALUES ('FR-FINESS', ${finess}, '', ${name}, '', ${name}, 'FR_HEALTH_CENTRE',
				'centre-de-sante', ${slug}, ${place?.id ?? 0}, 'claimed', ${organizationId})
			RETURNING id
		`;
		const [site] = await sql<{ id: number }[]>`
			INSERT INTO directory.sites (source, source_key, kind, name, finess_et, finess_name, slug,
				address_line, postcode, place_id)
			VALUES ('finess', ${finess}, 'health_center', ${name}, ${finess}, ${name}, ${slug},
				'1 rue de l’Exemple', '75001', ${place?.id ?? 0})
			RETURNING id
		`;
		const id = page?.id ?? 0;
		await sql`
			INSERT INTO directory.activities (practitioner_id, site_id, source, source_key, practice_kind,
				is_primary)
			VALUES (${id}, ${site?.id ?? 0}, 'finess', ${finess}, 'health_center', true)
		`;
		await db.insert(practitionerProfiles).values({ practitionerId: id, publishedAt: new Date() });
		await refreshPractitioners(sql, [id]);
		return { id, owner, organizationId, finess, slug, name, siteId: site?.id ?? 0 };
	}
	type Structure = Awaited<ReturnType<typeof structure>>;

	/** A practitioner with their own office, who also works in `at` when given. */
	async function practitioner(at?: Structure) {
		const owner = await person("doctor");
		const organizationId = await team("practice", owner);
		const number = next;
		const rpps = rppsOf(number);
		const sql = db.$client;
		const [place] = await sql<{ id: number }[]>`
			INSERT INTO directory.places (kind, code, name, slug, department_code)
			VALUES ('commune', ${`P${number}`}, 'Autreville', ${`autreville-${number}`}, '75')
			RETURNING id
		`;
		const [page] = await sql<{ id: number }[]>`
			INSERT INTO directory.practitioners (national_id, first_name, last_name, first_name_source,
				last_name_source, profession_code, listing_slug, slug, claim_status, owner_org_id)
			VALUES (${rpps}, 'Camille', ${`Exemple${number}`}, 'CAMILLE', 'EXEMPLE', '10',
				'medecin-generaliste', ${`camille-exemple-${rpps}`}, 'claimed', ${organizationId})
			RETURNING id
		`;
		const id = page?.id ?? 0;
		const [office] = await sql<{ id: number }[]>`
			INSERT INTO directory.sites (source, source_key, kind, name, address_line, postcode, place_id)
			VALUES ('ans', ${rpps}, 'office', 'Cabinet Exemple', '2 rue de l’Exemple', '75001',
				${place?.id ?? 0})
			RETURNING id
		`;
		for (const [siteId, primary] of [
			[office?.id ?? 0, true],
			...(at ? [[at.siteId, false] as const] : []),
		] as const) {
			await sql`
				INSERT INTO directory.activities (practitioner_id, site_id, source, source_key,
					practice_kind, is_primary)
				VALUES (${id}, ${siteId}, 'ans', ${`${rpps}-${siteId}`}, 'office', ${primary})
			`;
		}
		await db.insert(practitionerProfiles).values({ practitionerId: id, publishedAt: new Date() });
		await refreshPractitioners(sql, [id]);
		return { id, rpps, owner, organizationId, siteId: office?.id ?? 0 };
	}
	type Practitioner = Awaited<ReturnType<typeof practitioner>>;

	/** An agenda of the practitioner's own practice, open, with its first reason. */
	async function ownAgenda(of: Practitioner, siteId: number) {
		const calendar = await createCalendar(db, of.organizationId, {
			practitionerId: of.id,
			siteId,
			withPresets: true,
			locale: "fr",
		});
		await db.update(calendars).set({ status: "open" }).where(eq(calendars.id, calendar.id));
		return agendaOf(of.organizationId, calendar.id);
	}

	async function agendaOf(organizationId: string, calendarId: string) {
		const listed = (await listCalendars(db, organizationId)).find((item) => item.id === calendarId);
		return { organizationId, calendarId, typeId: listed?.types[0]?.id ?? "" };
	}
	type Agenda = Awaited<ReturnType<typeof agendaOf>>;

	const rowOf = async (of: Structure, doctor: Practitioner) => {
		const [row] = await db
			.select()
			.from(structureAgendas)
			.where(
				and(
					eq(structureAgendas.organizationId, of.organizationId),
					eq(structureAgendas.practitionerId, doctor.id),
				),
			);
		return row;
	};

	/** The structure offers, the practitioner accepts. */
	async function host(of: Structure, doctor: Practitioner, handOver = false) {
		const { id } = await caller(of.owner).structureAgendas.invite({
			organizationId: of.organizationId,
			ref: doctor.rpps,
		});
		await caller(doctor.owner).structureAgendas.answer({
			organizationId: doctor.organizationId,
			agendaId: id,
			accept: true,
			handOver,
			locale: "fr",
		});
		const calendarId = (await rowOf(of, doctor))?.calendarId ?? "";
		return { id, agenda: await agendaOf(of.organizationId, calendarId) };
	}

	const book = (
		userId: string,
		agenda: Agenda,
		startsAt: number,
		lastName = "Synthetique",
		email: string | null = null,
	) =>
		caller(userId).agenda.create({
			organizationId: agenda.organizationId,
			calendarId: agenda.calendarId,
			typeId: agenda.typeId,
			startsAt: new Date(startsAt),
			patient: { firstName: "Alexis", lastName, email },
			locale: "fr",
		});
	async function booked(...args: Parameters<typeof book>) {
		const result = await book(...args);
		if (result.status !== "created") throw new Error(result.status);
		return result.appointmentId;
	}

	/** The names a person reads in an organization's agenda over the next month. */
	const namesRead = async (userId: string, organizationId: string) =>
		(
			await caller(userId).agenda.list({
				organizationId,
				from: new Date(now - DAY),
				to: new Date(now + 30 * DAY),
			})
		).flatMap((entry) => (entry.patient ? [entry.patient.lastName] : []));

	const appointment = async (id: string) => {
		const [row] = await db.select().from(appointments).where(eq(appointments.id, id));
		return row;
	};
	/** Whether an organization's key opens an appointment. */
	const opens = async (organizationId: string, appointmentId: string) => {
		const found = await readAppointmentPatients(
			db,
			{
				organizationId,
				actor: "system:test",
				userId: null,
				purpose: "agenda_list",
				requestId: null,
				ipHash: null,
			},
			[appointmentId],
		);
		return found.get(appointmentId)?.lastName ?? null;
	};
	const purposes = async (organizationId: string) =>
		(
			await db.$client<{ purpose: string }[]>`
				SELECT DISTINCT purpose FROM care.audit_events WHERE organization_id = ${organizationId}
			`
		).map((row) => row.purpose);
	const told = async (userId: string) =>
		(
			await db
				.select({ kind: notifications.kind })
				.from(notifications)
				.where(eq(notifications.userId, userId))
				.orderBy(notifications.createdAt)
		).map((row) => row.kind);

	/** The media server: what it was asked to do. */
	function mediaServer() {
		vi.stubEnv("FEATURE_TELECONSULTATION", "true");
		vi.stubEnv("LIVEKIT_URL", "wss://media.example.org");
		vi.stubEnv("LIVEKIT_API_KEY", "synthetic-key");
		vi.stubEnv("LIVEKIT_API_SECRET", randomBytes(32).toString("hex"));
		const asked: string[] = [];
		vi.stubGlobal("fetch", async (address: string) => {
			asked.push(address.split("/").at(-1) ?? "");
			return new Response("{}");
		});
		return asked;
	}
	/** The agenda's first type, held by video from now on, and an appointment of it. */
	async function bookedByVideo(userId: string, owner: string, agenda: Agenda, startsAt: number) {
		const { organizationId, typeId } = agenda;
		await caller(owner).teleconsultation.setType({ organizationId, typeId, video: true });
		return booked(userId, agenda, startsAt, "Distance");
	}
	const callOf = async (appointmentId: string) =>
		(
			await db
				.select()
				.from(videoConsultations)
				.where(eq(videoConsultations.appointmentId, appointmentId))
		)[0];

	beforeAll(async () => {
		db = createDb({ url: await isolated.create(), max: 8 });
		database = db;
	});
	beforeEach(() => {
		now = Math.ceil(Date.now() / HOUR) * HOUR;
		vi.stubEnv("FEATURE_BOOKING", "true");
		vi.stubEnv("FEATURE_STRUCTURES", "true");
		vi.stubEnv("FEATURE_NOTIFICATIONS", "true");
	});
	afterEach(() => {
		vi.unstubAllEnvs();
		vi.unstubAllGlobals();
	});
	afterAll(async () => {
		await db?.$client.end();
		await isolated.drop();
	});

	describe("the agreement", () => {
		it("starts only once the practitioner accepts, and leaves their own office alone", async () => {
			const centre = await structure();
			const doctor = await practitioner();
			const office = await ownAgenda(doctor, doctor.siteId);
			const { id } = await caller(centre.owner).structureAgendas.invite({
				organizationId: centre.organizationId,
				ref: doctor.rpps,
			});
			expect(
				await caller(centre.owner).agenda.calendars({ organizationId: centre.organizationId }),
			).toEqual([]);
			expect(await rowOf(centre, doctor)).toMatchObject({ status: "requested", calendarId: null });
			expect(await told(doctor.owner)).toEqual(["structure_agenda_requested"]);
			// The one who asks does not answer.
			expect(
				await codeOf(
					caller(centre.owner).structureAgendas.answerRequest({
						organizationId: centre.organizationId,
						agendaId: id,
						accept: true,
						locale: "fr",
					}),
				),
			).toBe("NOT_FOUND");
			const stranger = await practitioner();
			const answer = {
				agendaId: id,
				accept: true,
				handOver: false,
				locale: "fr" as const,
			};
			expect(
				await codeOf(
					caller(stranger.owner).structureAgendas.answer({
						...answer,
						organizationId: stranger.organizationId,
					}),
				),
			).toBe("NOT_FOUND");

			await caller(doctor.owner).structureAgendas.answer({
				...answer,
				organizationId: doctor.organizationId,
			});
			const row = await rowOf(centre, doctor);
			expect(row).toMatchObject({ status: "accepted" });
			const [hosted] = await db
				.select()
				.from(calendars)
				.where(eq(calendars.id, row?.calendarId ?? ""));
			// Never open before the structure has looked at it.
			expect(hosted).toMatchObject({
				organizationId: centre.organizationId,
				siteId: centre.siteId,
				status: "draft",
			});
			const listed = await agendaOf(centre.organizationId, hosted?.id ?? "");
			expect(listed.typeId).not.toBe("");
			const [own] = await db.select().from(calendars).where(eq(calendars.id, office.calendarId));
			expect(own).toMatchObject({ organizationId: doctor.organizationId, status: "open" });
			expect(await told(centre.owner)).toContain("structure_agenda_accepted");
		});

		it("makes one request of two at once, and respects a refusal for 90 days", async () => {
			const centre = await structure();
			const doctor = await practitioner();
			const invite = () =>
				codeOf(
					caller(centre.owner).structureAgendas.invite({
						organizationId: centre.organizationId,
						ref: doctor.rpps,
					}),
				);
			const outcomes = await Promise.all([invite(), invite(), invite()]);
			expect(outcomes.sort()).toEqual(["ALREADY_INVITED", "ALREADY_INVITED", "OK"]);
			const id = (await rowOf(centre, doctor))?.id ?? "";
			await caller(doctor.owner).structureAgendas.answer({
				organizationId: doctor.organizationId,
				agendaId: id,
				accept: false,
				handOver: false,
				locale: "fr",
			});
			expect(await invite()).toBe("DECLINED");
			// Whoever refused may change their mind.
			expect(
				await codeOf(
					caller(doctor.owner).structureAgendas.ask({
						organizationId: doctor.organizationId,
						finess: centre.finess,
						handOver: false,
					}),
				),
			).toBe("OK");
			expect(await rowOf(centre, doctor)).toMatchObject({
				status: "requested",
				requestedBy: "practitioner",
			});
			expect(await purgeStructureAgendas(db, now + 89 * DAY)).toBe(0);
			expect(await purgeStructureAgendas(db, now + 91 * DAY)).toBe(1);
		});

		it("is the owners' decision alone, between two claimed pages", async () => {
			const centre = await structure();
			const doctor = await practitioner();
			const { organizationId } = centre;
			for (const role of ["practitioner", "assistant"] as const) {
				const helper = await colleague(organizationId, role);
				expect(
					await codeOf(
						caller(helper).structureAgendas.invite({ organizationId, ref: doctor.rpps }),
					),
				).toBe("FORBIDDEN");
			}
			const assistant = await colleague(doctor.organizationId, "assistant");
			expect(
				await codeOf(
					caller(assistant).structureAgendas.ofPractice({ organizationId: doctor.organizationId }),
				),
			).toBe("FORBIDDEN");
			await db.$client`
				UPDATE directory.practitioners SET claim_status = 'unclaimed', owner_org_id = NULL
				WHERE id = ${doctor.id}
			`;
			const invite = (ref: string) =>
				codeOf(caller(centre.owner).structureAgendas.invite({ organizationId, ref }));
			expect(await invite(doctor.rpps)).toBe("NOT_CLAIMED");
			expect(await invite(rppsOf(999_999))).toBe("NOT_FOUND");
		});
	});

	describe("who handles and who reads", () => {
		it("opens it to the structure's team and to the practitioner, and to nobody else", async () => {
			const centre = await structure();
			const [doctor, other] = [await practitioner(), await practitioner()];
			const { agenda } = await host(centre, doctor);
			const second = await host(centre, other);
			const secretary = await colleague(centre.organizationId, "assistant");
			const assistant = await colleague(doctor.organizationId, "assistant");

			await booked(secretary, agenda, now + DAY, "Premier");
			await booked(secretary, second.agenda, now + DAY, "Second");
			expect((await namesRead(secretary, centre.organizationId)).sort()).toEqual([
				"Premier",
				"Second",
			]);
			// The practitioner: their own agenda there, not a colleague's.
			expect(await namesRead(doctor.owner, centre.organizationId)).toEqual(["Premier"]);
			expect(
				(
					await caller(doctor.owner).agenda.calendars({ organizationId: centre.organizationId })
				).map((item) => item.id),
			).toEqual([agenda.calendarId]);
			expect(await codeOf(book(doctor.owner, second.agenda, now + 2 * DAY))).not.toBe("OK");
			await booked(doctor.owner, agenda, now + 2 * DAY, "Troisieme");
			// Nothing else of the structure, and nothing for the rest of their practice.
			const { organizationId } = centre;
			const refused = [
				caller(doctor.owner).audit.list({ organizationId }),
				caller(doctor.owner).structures.get({ organizationId }),
				caller(doctor.owner).structureAgendas.ofStructure({ organizationId }),
				caller(assistant).agenda.calendars({ organizationId }),
				caller(secretary).agenda.calendars({ organizationId: doctor.organizationId }),
				caller(centre.owner).agenda.calendars({ organizationId: doctor.organizationId }),
			];
			expect(new Set(await Promise.all(refused.map(codeOf)))).toEqual(new Set(["FORBIDDEN"]));
			// Read in the structure's own access log, with the practitioner's name on it.
			const log = await db.$client<{ n: number }[]>`
				SELECT count(*)::int AS n FROM care.audit_events
				WHERE organization_id = ${organizationId} AND user_id = ${doctor.owner}
					AND purpose = 'agenda_list'
			`;
			expect(log[0]?.n).toBeGreaterThan(0);
		});

		it("never books the practitioner twice, whichever agenda the two people use", async () => {
			const centre = await structure();
			const doctor = await practitioner();
			const office = await ownAgenda(doctor, doctor.siteId);
			const { agenda } = await host(centre, doctor);
			const secretary = await colleague(centre.organizationId, "assistant");
			for (let round = 1; round <= 5; round += 1) {
				const slot = now + round * DAY;
				const outcomes = await Promise.all([
					book(secretary, agenda, slot),
					book(doctor.owner, office, slot),
					book(centre.owner, agenda, slot),
					book(doctor.owner, office, slot),
				]);
				expect(outcomes.filter((outcome) => outcome.status === "created")).toHaveLength(1);
			}
			const rows = await db
				.select({ id: appointments.id })
				.from(appointments)
				.where(eq(appointments.practitionerId, doctor.id));
			expect(rows).toHaveLength(5);
		});
	});

	describe("a hand-over", () => {
		it("keeps the practice's appointments where they are unless the practitioner says so", async () => {
			const centre = await structure();
			const doctor = await practitioner(centre);
			const own = await ownAgenda(doctor, centre.siteId);
			const kept = await booked(doctor.owner, own, now + DAY, "Garde");
			const { agenda } = await host(centre, doctor, false);

			expect(await appointment(kept)).toMatchObject({
				organizationId: doctor.organizationId,
				calendarId: own.calendarId,
				status: "confirmed",
			});
			expect(await namesRead(centre.owner, centre.organizationId)).toEqual([]);
			expect(await namesRead(doctor.owner, doctor.organizationId)).toEqual(["Garde"]);
			const [paused] = await db.select().from(calendars).where(eq(calendars.id, own.calendarId));
			expect(paused?.status).toBe("paused");
			// One agenda takes bookings at a place: the practice cannot open its own again.
			expect(
				await codeOf(
					caller(doctor.owner).calendar.setStatus({
						organizationId: doctor.organizationId,
						calendarId: own.calendarId,
						status: "open",
					}),
				),
			).toBe("AGENDA_NOT_READY");
			// The time is taken for the structure too, without a name.
			expect(await book(centre.owner, agenda, now + DAY)).toEqual({ status: "slot_taken" });
		});

		it("encrypts again under the structure's key, then under the practice's when it ends", async () => {
			const centre = await structure();
			const doctor = await practitioner(centre);
			const assistant = await colleague(doctor.organizationId, "assistant");
			const own = await ownAgenda(doctor, centre.siteId);
			const id = await booked(doctor.owner, own, now + 2 * DAY, "Transmis", "alexis@example.test");
			const before = await appointment(id);
			const emails = async () =>
				(
					await db.$client<{ n: number }[]>`
						SELECT count(*)::int AS n FROM care.outbox WHERE appointment_id = ${id}::uuid
					`
				)[0]?.n;
			const sent = await emails();

			const { id: agreement, agenda } = await host(centre, doctor, true);
			const moved = await appointment(id);
			expect(moved).toMatchObject({
				organizationId: centre.organizationId,
				calendarId: agenda.calendarId,
				status: "confirmed",
				revision: before?.revision,
				startsAt: before?.startsAt,
			});
			expect(moved?.patientLastNameEnc).not.toEqual(before?.patientLastNameEnc);
			expect(await opens(centre.organizationId, id)).toBe("Transmis");
			expect(await opens(doctor.organizationId, id)).toBeNull();
			expect(await namesRead(centre.owner, centre.organizationId)).toEqual(["Transmis"]);
			expect(await namesRead(assistant, doctor.organizationId)).toEqual([]);
			expect(await namesRead(doctor.owner, centre.organizationId)).toEqual(["Transmis"]);
			expect(await purposes(doctor.organizationId)).toContain("agenda_handover");
			expect(await purposes(centre.organizationId)).toContain("agenda_received");

			// Back, when the structure stops and hands its patients over.
			const block = await caller(centre.owner).agenda.block({
				organizationId: centre.organizationId,
				calendarId: agenda.calendarId,
				startsAt: new Date(now + 3 * DAY),
				endsAt: new Date(now + 3 * DAY + HOUR),
			});
			expect(block.status).toBe("created");
			expect(
				await caller(centre.owner).structureAgendas.end({
					organizationId: centre.organizationId,
					agendaId: agreement,
					handOver: true,
				}),
			).toEqual({ handedOver: 1, remaining: 0 });
			expect(await rowOf(centre, doctor)).toBeUndefined();
			expect(await opens(doctor.organizationId, id)).toBe("Transmis");
			expect(await opens(centre.organizationId, id)).toBeNull();
			expect(await appointment(id)).toMatchObject({
				calendarId: own.calendarId,
				status: "confirmed",
			});
			expect(await namesRead(centre.owner, centre.organizationId)).toEqual([]);
			expect(
				await codeOf(
					caller(doctor.owner).agenda.calendars({ organizationId: centre.organizationId }),
				),
			).toBe("FORBIDDEN");
			expect(await told(doctor.owner)).toContain("structure_agenda_handed_over");
			// No patient was written to on the way.
			expect(await emails()).toBe(sent);
		});

		it("takes the messages and the text reminder along, and leaves what was paid for", async () => {
			vi.stubEnv("FEATURE_PATIENT_MESSAGES", "true");
			vi.stubEnv("FEATURE_SMS", "true");
			vi.stubEnv("SMS_PROVIDER", "gateway");
			vi.stubEnv("SMS_GATEWAY_URL", "https://sms.example.org/messages");
			vi.stubEnv("SMS_GATEWAY_SECRET", randomBytes(32).toString("hex"));
			const centre = await structure();
			const doctor = await practitioner(centre);
			const assistant = await colleague(doctor.organizationId, "assistant");
			const own = await ownAgenda(doctor, centre.siteId);
			await db
				.update(calendars)
				.set({ patientMessagesEnabled: true })
				.where(eq(calendars.id, own.calendarId));
			// Noon in Paris or an hour later: the reminder, a day before, never falls at night.
			const start = Math.ceil(now / DAY) * DAY + 4 * DAY + 11 * HOUR;
			const toCome = async (startsAt: number) => {
				const created = await caller(doctor.owner).agenda.create({
					organizationId: doctor.organizationId,
					calendarId: own.calendarId,
					typeId: own.typeId,
					startsAt: new Date(startsAt),
					patient: {
						firstName: "Alexis",
						lastName: "Suivi",
						email: "alexis@example.test",
						phone: "06 12 34 56 78",
					},
					locale: "fr",
				});
				if (created.status !== "created") throw new Error(created.status);
				const id = created.appointmentId;
				await db
					.update(appointments)
					.set({ emailVerifiedAt: new Date(now) })
					.where(eq(appointments.id, id));
				await db.insert(smsConsents).values({
					appointmentId: id,
					organizationId: doctor.organizationId,
					consentedAt: new Date(now),
				});
				return id;
			};
			const [id, queued, sent] = [
				await toCome(start),
				await toCome(start + HOUR),
				await toCome(start + 2 * HOUR),
			];
			await db.insert(smsOutbox).values([
				{
					organizationId: doctor.organizationId,
					appointmentId: queued,
					nextAttemptAt: new Date(start - DAY),
				},
				{
					organizationId: doctor.organizationId,
					appointmentId: sent,
					status: "sent",
					segments: 2,
					month: "2026-01-01",
				},
			]);
			const nonce = (await appointment(id))?.manageTokenNonce ?? "";
			const token = manageTokenFor(id, nonce);
			const ours = { organizationId: doctor.organizationId, appointmentId: id };
			const theirs = { organizationId: centre.organizationId, appointmentId: id };
			const patient = caller(doctor.owner).booking.manage;
			await caller(assistant).agenda.messages.send({ ...ours, text: "Venez à jeun." });
			await patient.sendMessage({ token, text: "Entendu, merci." });
			expect(await told(assistant)).toContain("patient_message");
			const texts = ["Venez à jeun.", "Entendu, merci."];

			await host(centre, doctor, true);
			// The same link opens the same conversation.
			expect((await patient.get({ token })).messages).toMatchObject({
				state: "open",
				messages: texts.map((text) => ({ text })),
			});
			// Its new readers: the structure's team, told of what is unread, and the practitioner.
			const secretary = await colleague(centre.organizationId, "assistant");
			for (const reader of [centre.owner, secretary, doctor.owner]) {
				expect((await caller(reader).agenda.messages.get(theirs)).messages).toMatchObject(
					texts.map((text) => ({ text })),
				);
			}
			expect(await told(centre.owner)).toContain("patient_message");
			expect(await told(doctor.owner)).toContain("patient_message");
			// Its former ones: nothing any more, not even the alert.
			expect(await codeOf(caller(assistant).agenda.messages.get(ours))).toBe("NOT_FOUND");
			expect(await codeOf(caller(assistant).agenda.messages.get(theirs))).toBe("FORBIDDEN");
			expect(await told(assistant)).not.toContain("patient_message");
			await caller(secretary).agenda.messages.send({ ...theirs, text: "À bientôt." });
			expect((await patient.get({ token })).messages?.messages).toHaveLength(3);

			// Every table that names the appointment and an organization now names the structure.
			const named = await db.$client<{ table_name: string }[]>`
				SELECT table_name FROM information_schema.columns
				WHERE table_schema = 'care' AND column_name IN ('appointment_id', 'organization_id')
				GROUP BY table_name HAVING count(*) = 2
			`;
			expect(named.length).toBeGreaterThan(5);
			for (const { table_name: table } of named) {
				const left = await db.$client`
					SELECT 1 FROM ${db.$client(`care.${table}`)}
					WHERE appointment_id = ${id} AND organization_id <> ${centre.organizationId}
				`;
				expect(left, table).toHaveLength(0);
			}
			const smsOf = async (appointmentId: string) =>
				(await db.select().from(smsOutbox).where(eq(smsOutbox.appointmentId, appointmentId)))[0];
			expect(await smsOf(queued)).toMatchObject({ organizationId: centre.organizationId });
			expect(await smsOf(sent)).toMatchObject({ organizationId: doctor.organizationId });

			// Its owner decides of the reminders, which leave under its name and its count.
			const choice = { enabled: true, delayHours: 24 as const, monthlyCap: 100 };
			expect(await codeOf(caller(doctor.owner).sms.update({ ...theirs, ...choice }))).toBe(
				"FORBIDDEN",
			);
			await caller(centre.owner).sms.update({ ...theirs, ...choice });
			const taken: string[] = [];
			now = start - DAY + 2 * HOUR;
			await runSms(db, {
				now: () => now,
				provider: {
					name: "gateway",
					send: async ({ to }) => {
						taken.push(to);
						return { providerMessageId: `synthetic-${taken.length}` };
					},
					readReport: () => ({ kind: "invalid" }),
				},
			});
			expect(taken).toHaveLength(2);
			for (const appointmentId of [id, queued]) {
				expect(await smsOf(appointmentId)).toMatchObject({
					organizationId: centre.organizationId,
					status: "sent",
				});
			}
			expect(await smsOf(sent)).toMatchObject({
				organizationId: doctor.organizationId,
				segments: 2,
			});
		});

		it("takes a home visit, a booking by phone and a consultation by video along", async () => {
			mediaServer();
			vi.stubEnv("FEATURE_HOME_ROUNDS", "true");
			const centre = await structure();
			const doctor = await practitioner(centre);
			const own = await ownAgenda(doctor, centre.siteId);
			const { organizationId, calendarId } = own;
			const commune = "99201";
			await db.$client`
				INSERT INTO directory.places (kind, code, name, slug, department_code)
				VALUES ('commune', ${commune}, 'Visiteville', 'visiteville-99201', '75')
			`;
			await db.insert(availabilityRules).values(
				[1, 2, 3, 4, 5, 6, 7].map((weekday) => ({
					organizationId,
					calendarId,
					weekday,
					startTime: "08:00",
					endTime: "18:00",
				})),
			);
			const [home] = await db
				.insert(appointmentTypes)
				.values({
					organizationId,
					calendarId,
					name: "Visite",
					durationMin: 30,
					location: "home",
					travelMin: 15,
					serviceAreaCodes: [commune],
				})
				.returning();
			await caller(doctor.owner).homeRounds.saveSettings({
				organizationId,
				calendarId,
				travelMode: "distance",
				pace: "country",
			});
			// Noon or one o'clock in Paris, the consultation by video two hours before.
			const start = Math.ceil(now / DAY) * DAY + 4 * DAY + 11 * HOUR;
			const visit = await caller(doctor.owner).agenda.create({
				organizationId,
				calendarId,
				typeId: home?.id ?? "",
				startsAt: new Date(start),
				patient: {
					firstName: "Alexis",
					lastName: "Domicile",
					homeAddress: { street: "1 rue de l’Essai", communeCode: commune },
				},
				locale: "fr",
			});
			if (visit.status !== "created") throw new Error(visit.status);
			const visitId = visit.appointmentId;
			const visitOf = async () =>
				(await db.select().from(homeVisits).where(eq(homeVisits.appointmentId, visitId)))[0];
			expect(await visitOf()).toMatchObject({
				organizationId,
				communeBidx: communeIndex(organizationId, commune),
			});

			const rt = bookingRuntime(contextOf(doctor.owner));
			const line = { callId: randomUUID(), organizationId, practitionerId: doctor.id };
			const byPhone = (id: string, typeId: string, startsAt: number) =>
				holdByPhone(rt, line, {
					calendarId: id,
					typeId,
					startsAt: new Date(startsAt),
					patient: {
						firstName: "Alexis",
						lastName: "Appel",
						phone: "+33612345678",
						isNew: false,
					},
					language: "fr",
				});
			const phonedAt = start + DAY + 2 * HOUR;
			const held = await byPhone(calendarId, own.typeId, phonedAt);
			if (held.status !== "held") throw new Error(held.status);
			const phoned = held.appointmentId;
			const { code = "" } = (await confirmByPhone(rt, line, phoned)) ?? {};
			expect(code).toHaveLength(6);
			const day = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Paris" });
			const clock = new Intl.DateTimeFormat("fr-FR", {
				timeZone: "Europe/Paris",
				hour: "2-digit",
				minute: "2-digit",
			});
			const spoken = {
				date: day.format(phonedAt),
				time: clock.format(phonedAt),
				code,
			};

			const videoAt = start - 2 * HOUR;
			const video = await bookedByVideo(doctor.owner, doctor.owner, own, videoAt);
			const token = manageTokenFor(video, (await appointment(video))?.manageTokenNonce ?? "");

			const { id: agreement, agenda } = await host(centre, doctor, true);
			const there = { organizationId: centre.organizationId };
			const secretary = await colleague(centre.organizationId, "assistant");
			const assistant = await colleague(organizationId, "assistant");
			for (const id of [visitId, phoned, video]) {
				expect(await appointment(id)).toMatchObject({ ...there, status: "confirmed" });
			}

			// The visit: its commune under the structure's key, in a round its team and the
			// practitioner read, with the travel the practice had chosen.
			expect(await visitOf()).toMatchObject({
				...there,
				communeBidx: communeIndex(centre.organizationId, commune),
			});
			const [rounds] = await db
				.select()
				.from(homeRoundSettings)
				.where(eq(homeRoundSettings.calendarId, agenda.calendarId));
			expect(rounds).toMatchObject({ ...there, travelMode: "distance", pace: "country" });
			const round = { ...there, calendarId: agenda.calendarId, date: day.format(start) };
			for (const reader of [secretary, doctor.owner]) {
				const { stops } = await caller(reader).homeRounds.day(round);
				expect(stops.find((stop) => stop.id === visitId)).toMatchObject({
					kind: "visit",
					patient: { lastName: "Domicile", communeName: "Visiteville" },
				});
			}
			await caller(secretary).homeRounds.setMovable({
				...there,
				appointmentId: visitId,
				movable: true,
			});
			expect(await codeOf(caller(assistant).homeRounds.day(round))).toBe("FORBIDDEN");
			expect(await codeOf(caller(doctor.owner).homeRounds.settings(round))).toBe("FORBIDDEN");
			expect(await caller(centre.owner).homeRounds.settings(round)).toMatchObject({
				travelMode: "distance",
			});

			// The booking by phone: the practice's line neither cancels it nor books there any more.
			expect(await cancelByPhone(rt, line, spoken)).toEqual({ status: "not_found" });
			expect((await appointment(phoned))?.status).toBe("confirmed");
			const [secret] = await db
				.select()
				.from(voiceBookings)
				.where(eq(voiceBookings.appointmentId, phoned));
			expect(secret).toMatchObject(there);
			await db.update(calendars).set({ status: "open" }).where(eq(calendars.id, agenda.calendarId));
			expect(await codeOf(byPhone(agenda.calendarId, agenda.typeId, start + DAY))).toBe(
				"NOT_FOUND",
			);
			const offeredBy = async (of: { organizationId?: string }) =>
				(await bookingOptions(rt, { practitionerId: doctor.id, ...of })).calendars.map(
					(calendar) => calendar.id,
				);
			expect(await offeredBy({})).toEqual([agenda.calendarId]);
			expect(await offeredBy({ organizationId })).toEqual([]);

			// The consultation: still by video, of a type that still is, for the practitioner alone.
			const types = await caller(centre.owner).teleconsultation.types({
				...there,
				calendarId: agenda.calendarId,
			});
			expect(types).toEqual([(await appointment(video))?.appointmentTypeId]);
			now = videoAt - 5 * 60_000;
			const call = { ...there, appointmentId: video };
			const patient = caller(doctor.owner).teleconsultation.patient;
			expect((await patient.status({ token, waiting: true })).phase).toBe("open");
			const manager = await colleague(centre.organizationId, "practitioner");
			for (const member of [secretary, manager, centre.owner]) {
				expect(await caller(member).teleconsultation.state(call)).toMatchObject({
					patientWaiting: true,
					mayJoin: false,
				});
				expect(await codeOf(caller(member).teleconsultation.open(call))).toBe("OUTSIDE_ACCESS");
			}
			const { teleconsultation } = caller(doctor.owner);
			expect((await teleconsultation.open(call)).patient.lastName).toBe("Distance");
			await teleconsultation.admit(call);
			expect((await patient.status({ token, waiting: true })).phase).toBe("admitted");
			await teleconsultation.end(call);
			expect((await patient.status({ token, waiting: true })).phase).toBe("ended");

			// Given back, the code cancels again on the practice's line.
			await caller(centre.owner).structureAgendas.end({
				...there,
				agendaId: agreement,
				handOver: true,
			});
			expect(await visitOf()).toMatchObject({
				organizationId,
				communeBidx: communeIndex(organizationId, commune),
				movable: true,
			});
			expect((await cancelByPhone(rt, line, spoken)).status).toBe("cancelled");
		});

		it("neither cuts a call under way nor leaves its room behind", async () => {
			const asked = mediaServer();
			const centre = await structure();
			const doctor = await practitioner(centre);
			const own = await ownAgenda(doctor, centre.siteId);
			const start = now + 2 * DAY;
			const id = await bookedByVideo(doctor.owner, doctor.owner, own, start);
			const { teleconsultation } = caller(doctor.owner);
			const ours = { organizationId: doctor.organizationId, appointmentId: id };
			// Opened ahead of time: the hand-over leaves it with the practice.
			now = start - 5 * 60_000;
			await teleconsultation.open(ours);
			await teleconsultation.admit(ours);
			const { agenda } = await host(centre, doctor, true);
			expect((await appointment(id))?.organizationId).toBe(doctor.organizationId);
			expect(await teleconsultation.state(ours)).toMatchObject({ state: "open", admitted: true });
			await teleconsultation.end(ours);
			expect(asked).toEqual(["CreateRoom", "DeleteRoom"]);

			// The structure closes during a call: it goes on in the practice, which ends it.
			const later = now + 3 * DAY;
			const next = await bookedByVideo(doctor.owner, centre.owner, agenda, later);
			now = later + 60_000;
			const theirs = { organizationId: centre.organizationId, appointmentId: next };
			await teleconsultation.open(theirs);
			await teleconsultation.admit(theirs);
			const room = (await callOf(next))?.roomName;
			await caller(centre.owner).structures.close({ organizationId: centre.organizationId });
			expect(await callOf(next)).toMatchObject({
				organizationId: doctor.organizationId,
				roomName: room,
				endedAt: null,
			});
			const back = { organizationId: doctor.organizationId, appointmentId: next };
			expect(await teleconsultation.state(back)).toMatchObject({ state: "open", mayJoin: true });
			await teleconsultation.end(back);
			expect(asked.at(-1)).toBe("DeleteRoom");
			expect((await callOf(next))?.roomName).toBeNull();
		});

		it("leaves the practitioner a call that runs late until they end it", async () => {
			mediaServer();
			const centre = await structure();
			const doctor = await practitioner();
			const { id, agenda } = await host(centre, doctor);
			const start = now + DAY;
			const appointmentId = await bookedByVideo(doctor.owner, centre.owner, agenda, start);
			now = start + 60_000;
			await caller(doctor.owner).structureAgendas.leave({
				organizationId: doctor.organizationId,
				agendaId: id,
			});
			const call = { organizationId: centre.organizationId, appointmentId };
			const { teleconsultation } = caller(doctor.owner);
			await teleconsultation.open(call);
			await teleconsultation.admit(call);
			now = ((await appointment(appointmentId))?.endsAt.getTime() ?? 0) + 40 * 60_000;
			expect(await purgeStructureAgendas(db, now)).toBe(0);
			expect(await teleconsultation.state(call)).toMatchObject({ state: "open", mayJoin: true });
			await teleconsultation.end(call);
			expect(await purgeStructureAgendas(db, now)).toBe(1);
			expect(await codeOf(teleconsultation.state(call))).toBe("FORBIDDEN");
		});

		it("follows what the practitioner said when they asked", async () => {
			const centre = await structure();
			const doctor = await practitioner(centre);
			const own = await ownAgenda(doctor, centre.siteId);
			const id = await booked(doctor.owner, own, now + DAY);
			const request = await caller(doctor.owner).structureAgendas.ask({
				organizationId: doctor.organizationId,
				finess: centre.finess,
				handOver: true,
			});
			expect((await appointment(id))?.organizationId).toBe(doctor.organizationId);
			await caller(centre.owner).structureAgendas.answerRequest({
				organizationId: centre.organizationId,
				agendaId: request.id,
				accept: true,
				locale: "fr",
			});
			expect((await appointment(id))?.organizationId).toBe(centre.organizationId);
		});
	});

	describe("the end", () => {
		it("honours what is booked when the practitioner leaves, adds nothing, then is over", async () => {
			const centre = await structure();
			const doctor = await practitioner();
			const { id, agenda } = await host(centre, doctor);
			const appointmentId = await booked(centre.owner, agenda, now + DAY, "Attendu");
			expect(
				await caller(doctor.owner).structureAgendas.leave({
					organizationId: doctor.organizationId,
					agendaId: id,
				}),
			).toEqual({ remaining: 1 });
			expect(await appointment(appointmentId)).toMatchObject({
				organizationId: centre.organizationId,
				status: "confirmed",
			});
			expect(await rowOf(centre, doctor)).toMatchObject({ status: "ending" });
			expect(await told(centre.owner)).toContain("structure_agenda_ended");
			expect(await codeOf(book(centre.owner, agenda, now + 2 * DAY))).toBe("AGENDA_NOT_READY");
			expect(
				await codeOf(
					caller(centre.owner).calendar.setStatus({
						organizationId: centre.organizationId,
						calendarId: agenda.calendarId,
						status: "open",
					}),
				),
			).toBe("AGENDA_NOT_READY");
			// Both still see the patient who is expected.
			expect(await namesRead(doctor.owner, centre.organizationId)).toEqual(["Attendu"]);
			expect(await namesRead(centre.owner, centre.organizationId)).toEqual(["Attendu"]);

			expect(await purgeStructureAgendas(db, now)).toBe(0);
			expect(await purgeStructureAgendas(db, now + 2 * DAY)).toBe(1);
			expect(
				await codeOf(
					caller(doctor.owner).agenda.calendars({ organizationId: centre.organizationId }),
				),
			).toBe("FORBIDDEN");
			// The past stays the structure's.
			expect(await namesRead(centre.owner, centre.organizationId)).toEqual(["Attendu"]);
		});

		it("leaves the practitioner the appointment under way, until its end", async () => {
			const centre = await structure();
			const doctor = await practitioner();
			const { id, agenda } = await host(centre, doctor);
			const start = now;
			await booked(centre.owner, agenda, start - 2 * HOUR, "Parti");
			const underWay = await booked(centre.owner, agenda, start, "Présent");
			await booked(centre.owner, agenda, start + DAY, "Attendu");
			const end = (await appointment(underWay))?.endsAt.getTime() ?? 0;
			now = start + 60_000;
			await caller(doctor.owner).structureAgendas.leave({
				organizationId: doctor.organizationId,
				agendaId: id,
			});
			expect(await namesRead(doctor.owner, centre.organizationId)).toEqual(["Présent", "Attendu"]);
			now = end;
			expect(await namesRead(doctor.owner, centre.organizationId)).toEqual(["Attendu"]);
			expect(await namesRead(centre.owner, centre.organizationId)).toEqual([
				"Parti",
				"Présent",
				"Attendu",
			]);
		});

		it("gives the appointments to the practices when the structure closes", async () => {
			const centre = await structure();
			const doctor = await practitioner();
			const { agenda } = await host(centre, doctor);
			const id = await booked(centre.owner, agenda, now + DAY, "Rendu");
			await caller(centre.owner).structures.close({ organizationId: centre.organizationId });
			const row = await appointment(id);
			expect(row).toMatchObject({ organizationId: doctor.organizationId, status: "confirmed" });
			expect(await namesRead(doctor.owner, doctor.organizationId)).toEqual(["Rendu"]);
			const [calendar] = await db
				.select()
				.from(calendars)
				.where(eq(calendars.id, row?.calendarId ?? ""));
			expect(calendar).toMatchObject({ siteId: centre.siteId, status: "paused" });
			expect(await told(doctor.owner)).toContain("structure_agenda_handed_over");
			// What is left of the structure goes, not what it gave back.
			await finalizeClosures(db, now + 60 * DAY, [centre.organizationId]);
			expect(await opens(doctor.organizationId, id)).toBe("Rendu");
			const left = await db
				.select()
				.from(calendars)
				.where(eq(calendars.organizationId, centre.organizationId));
			expect(left).toEqual([]);
		});

		it("leaves the structure its patients when the practitioner deletes their account", async () => {
			const centre = await structure();
			const doctor = await practitioner();
			const { agenda } = await host(centre, doctor);
			const id = await booked(centre.owner, agenda, now + DAY, "Reste");
			const exported = await exportAccount(db, doctor.owner);
			expect(exported.pages[0]?.structureAgendas).toEqual([
				expect.objectContaining({ structure: centre.name, rpps: doctor.rpps, status: "accepted" }),
			]);
			await deleteAccount(db, storage, { userId: doctor.owner, practices: {}, nowMs: now });
			expect(await rowOf(centre, doctor)).toBeUndefined();
			expect(await appointment(id)).toMatchObject({
				organizationId: centre.organizationId,
				status: "confirmed",
			});
			expect(await namesRead(centre.owner, centre.organizationId)).toEqual(["Reste"]);
			expect(await told(centre.owner)).toContain("structure_agenda_ended");
			expect(await codeOf(book(centre.owner, agenda, now + 2 * DAY))).toBe("AGENDA_NOT_READY");
		});

		it("stops it when the practitioner removes their page, and keeps the structure's patients", async () => {
			const centre = await structure();
			const doctor = await practitioner();
			const { agenda } = await host(centre, doctor);
			const id = await booked(centre.owner, agenda, now + DAY, "Reste");
			await setOwnerRemoval(db, {
				practitionerId: doctor.id,
				userId: doctor.owner,
				removed: true,
			});
			expect(await rowOf(centre, doctor)).toBeUndefined();
			expect(await appointment(id)).toMatchObject({ status: "confirmed" });
			expect(await told(centre.owner)).toContain("structure_agenda_ended");
			expect(await namesRead(centre.owner, centre.organizationId)).toEqual(["Reste"]);
		});

		it("closes the former owner's access when the practitioner's page is lost", async () => {
			const centre = await structure();
			const doctor = await practitioner();
			const { agenda } = await host(centre, doctor);
			await booked(centre.owner, agenda, now + DAY, "Reste");
			await caller(centre.owner).agenda.block({
				organizationId: centre.organizationId,
				calendarId: agenda.calendarId,
				startsAt: new Date(now + 2 * DAY),
				endsAt: new Date(now + 2 * DAY + HOUR),
			});
			// What `approveInTx` calls when the page is verified for someone else.
			await db.transaction((tx) => deleteStructureLinks(tx, doctor.id, now));
			expect(
				await codeOf(
					caller(doctor.owner).agenda.calendars({ organizationId: centre.organizationId }),
				),
			).toBe("FORBIDDEN");
			const rows = await db
				.select({ kind: appointments.kind, status: appointments.status })
				.from(appointments)
				.where(eq(appointments.calendarId, agenda.calendarId));
			expect(rows).toHaveLength(2);
			expect(rows).toContainEqual({ kind: "appointment", status: "confirmed" });
			// A meeting left there would close the practitioner's time everywhere else.
			expect(rows).toContainEqual({ kind: "block", status: "cancelled_by_practice" });
		});
	});

	describe("for patients", () => {
		it("offers the place on both pages, and nothing once a feature is off", async () => {
			const centre = await structure();
			const doctor = await practitioner();
			const { agenda } = await host(centre, doctor);
			await db.update(calendars).set({ status: "open" }).where(eq(calendars.id, agenda.calendarId));
			for (let weekday = 1; weekday <= 7; weekday += 1) {
				await db.$client`
					INSERT INTO care.availability_rules (organization_id, calendar_id, weekday, start_time,
						end_time)
					VALUES (${centre.organizationId}, ${agenda.calendarId}, ${weekday}, '09:00', '18:00')
				`;
			}
			await refreshNextFree(db, doctor.id, now);
			const professionals = async () => {
				const found = await getEstablishment(centre.slug, centre.finess);
				if (found.kind !== "found") throw new Error(found.kind);
				return found.page.structure?.professionals;
			};
			const offered = async () =>
				JSON.stringify(
					await caller(doctor.owner).booking.options({ practitionerId: doctor.id }),
				).includes(agenda.calendarId);
			expect(await professionals()).toEqual([
				expect.objectContaining({
					bookable: true,
					here: {
						calendarId: agenda.calendarId,
						nextFreeAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T.*Z$/),
						timeZone: "Europe/Paris",
					},
				}),
			]);
			expect(await offered()).toBe(true);

			const teamAnswer = () =>
				codeOf(caller(centre.owner).agenda.calendars({ organizationId: centre.organizationId }));
			const practitionerAnswer = () =>
				codeOf(caller(doctor.owner).agenda.calendars({ organizationId: centre.organizationId }));
			vi.stubEnv("FEATURE_BOOKING", "false");
			expect(await teamAnswer()).toBe("STRUCTURE_AGENDAS_DISABLED");
			expect(await practitionerAnswer()).toBe("FORBIDDEN");
			expect((await professionals()) ?? []).toEqual([]);

			vi.stubEnv("FEATURE_BOOKING", "true");
			vi.stubEnv("FEATURE_STRUCTURES", "false");
			expect(await offered()).toBe(false);
			expect(await teamAnswer()).toBe("NOT_FOUND");
			expect(await practitionerAnswer()).toBe("FORBIDDEN");
			expect(await codeOf(book(centre.owner, agenda, now + DAY))).not.toBe("OK");
		});
	});
});
