/**
 * The administrators' figures against a real, migrated database (DATABASE_URL_TEST): the edges of
 * the weeks in Paris, the figures of each module with its flag on and off, the CSV and who may read
 * them. Synthetic data only, in a database of its own (they count whole tables). Skipped when the
 * variable is unset.
 */
import { randomUUID } from "node:crypto";
import { createDb, type Database } from "@apercura/db";
import {
	appointments,
	calendars,
	claims,
	locumEngagements,
	locumOpenings,
	practiceSites,
	user,
} from "@apercura/db/schema";
import { eq } from "drizzle-orm";
import { createTranslator } from "next-intl";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { isolatedDatabase } from "~/test/isolated-database";
import { locumWorld, type Person } from "~/test/locum-world";
import { type Context, createCallerFactory } from "~/trpc/init";
import { adminRouter } from "~/trpc/routers/admin";
import en from "../../../messages/en.json";
import { figuresCsv } from "./figures-csv";
import { type PlatformFigures, platformFigures } from "./platform-figures";

const url = process.env.DATABASE_URL_TEST;
const MINUTE = 60_000;
const DAY = 86_400_000;

const FLAGS = [
	"FEATURE_BOOKING",
	"FEATURE_PRACTICE_SITES",
	"FEATURE_STRUCTURES",
	"FEATURE_LOCUM",
	"FEATURE_OPENINGS",
] as const;
function switchOn(...flags: (typeof FLAGS)[number][]) {
	for (const flag of FLAGS) process.env[flag] = flags.includes(flag) ? "true" : "false";
}

const weekOf = (figures: PlatformFigures, id: string) =>
	figures.weeks.find((week) => week.id === id)?.counts;

describe.skipIf(!url)("platform figures (database)", { timeout: 60_000 }, () => {
	const database = isolatedDatabase("platform_figures");
	let db: Database;
	const world = locumWorld(() => db);
	const now = world.clock.now;

	beforeAll(async () => {
		db = createDb({ url: await database.create(), max: 8 });
	}, 60_000);
	afterAll(async () => {
		await db?.close();
		await database.drop();
	});

	it("reads zeros on an empty database", async () => {
		switchOn(...FLAGS);
		const figures = await platformFigures(db, now);
		expect(Object.values(figures.current)).toEqual(Array(10).fill(0));
		expect(figures.weeks).toHaveLength(12);
		for (const week of figures.weeks) expect(Object.values(week.counts)).toEqual(Array(6).fill(0));
	});

	it("puts an event in its week at midnight in Paris, across a change of clock and a year", async () => {
		switchOn();
		const account = (createdAt: string, emailVerified = true) => {
			const id = `edge-${randomUUID()}`;
			return {
				id,
				name: id,
				email: `${id}@example.test`,
				emailVerified,
				createdAt: new Date(createdAt),
			};
		};
		await db.insert(user).values([
			// Summer time, then the Sunday the clock goes back: 25 October 2026 lasts 25 hours.
			account("2026-10-18T21:59:59.999Z"),
			account("2026-10-18T22:00:00Z"),
			account("2026-10-25T22:59:59.999Z"),
			account("2026-10-25T23:00:00Z"),
			// The week across the years is week 53 until Sunday 3 January 2027.
			account("2026-12-27T23:00:00Z"),
			account("2026-12-31T23:00:00Z"),
			account("2027-01-03T22:59:59.999Z"),
			account("2027-01-03T23:00:00Z"),
			account("2027-01-04T10:00:00Z", false),
			account("2027-01-10T23:00:00Z"),
		]);
		const figures = await platformFigures(db, Date.parse("2027-01-06T12:00:00Z"));
		expect(figures.current.accounts).toBe(9);
		expect(figures.weeks.map((week) => [week.id, week.counts.accounts])).toEqual([
			["2027-W01", 1],
			["2026-W53", 3],
			["2026-W52", 0],
			["2026-W51", 0],
			["2026-W50", 0],
			["2026-W49", 0],
			["2026-W48", 0],
			["2026-W47", 0],
			["2026-W46", 0],
			["2026-W45", 0],
			["2026-W44", 1],
			["2026-W43", 2],
		]);
		await db.delete(user);
	});

	describe("with every module used", () => {
		let practice: Person;

		const opening = (person: Person, publishedAt: Date | null, confirmedAt = publishedAt) => ({
			organizationId: person.orgId,
			practitionerId: person.practitionerId,
			siteId: person.siteId,
			kind: "collaboration",
			status: publishedAt ? "published" : "draft",
			professionCode: "10",
			listingSlug: "medecin-generaliste",
			showName: true,
			publishedAt,
			confirmedAt,
		});

		beforeAll(async () => {
			switchOn(...FLAGS);
			practice = await world.practitioner("practice");
			const locum = await world.locum("locum", { findable: true });
			const inactive = await world.locum("inactive", { active: false });

			// Two agreements, one ended by the practice since, and a mission still open.
			await world.engaged(practice, locum);
			const ended = await world.engaged(practice, locum, { days: [world.day(20)] });
			await world.as(practice.userId).engagements.cancelForPractice({
				organizationId: practice.orgId,
				engagementId: ended.engagementId,
				reason: "Empêchement fictif.",
			});
			await world.published(practice, { days: [world.day(30)] });
			await world.as(practice.userId).missions.create({
				organizationId: practice.orgId,
				data: world.missionInput(practice),
			});

			await db
				.insert(locumOpenings)
				.values([
					opening(practice, new Date(now - MINUTE)),
					opening(practice, new Date(now - 100 * DAY)),
					opening(practice, null),
				]);

			const [calendar] = await db
				.insert(calendars)
				.values(
					[
						{ person: practice, status: "open" },
						{ person: locum, status: "paused" },
					].map(({ person, status }) => ({
						organizationId: person.orgId,
						practitionerId: person.practitionerId,
						siteId: person.siteId,
						timeZone: "Europe/Paris",
						status,
					})),
				)
				.returning({ id: calendars.id });
			const visit = (
				day: number,
				over: { source?: "online" | "practice"; status?: string; bookedAt?: Date | null } = {},
			) => {
				const startsAt = new Date(now + day * DAY);
				const endsAt = new Date(startsAt.getTime() + 15 * MINUTE);
				return {
					organizationId: practice.orgId,
					calendarId: calendar?.id ?? "",
					practitionerId: practice.practitionerId,
					startsAt,
					endsAt,
					occupiedFrom: startsAt,
					occupiedUntil: endsAt,
					status: "confirmed",
					source: "online",
					bookedAt: new Date(now),
					...over,
				};
			};
			await db.insert(appointments).values([
				visit(1),
				visit(2, { status: "cancelled_by_patient" }),
				// Taken by the practice itself, then one never completed by the patient.
				visit(3, { source: "practice" }),
				visit(4, { status: "expired", bookedAt: null }),
			]);

			await db.insert(practiceSites).values([
				{
					practitionerId: practice.practitionerId,
					organizationId: practice.orgId,
					userId: practice.userId,
					slug: "cabinet-exemple",
					legalName: "Camille Exemple",
					legalAddress: "1 rue de l’Exemple",
					legalConfirmedAt: new Date(now),
					publishedAt: new Date(now),
				},
				{
					practitionerId: locum.practitionerId,
					organizationId: locum.orgId,
					userId: locum.userId,
					slug: "cabinet-brouillon",
				},
			]);

			const [structure] = await db.$client<{ id: number }[]>`
				INSERT INTO directory.practitioners (id_scheme, national_id, first_name, last_name,
					first_name_source, last_name_source, profession_code, listing_slug, slug, claim_status)
				VALUES ('FR-FINESS', '999999999', '', 'Centre Exemple', '', 'Centre Exemple', '124',
					'centre-de-sante', 'centre-exemple', 'claimed')
				RETURNING id
			`;
			const claim = (practitionerId: number, status: string, verifiedAt: Date | null) => ({
				id: randomUUID(),
				practitionerId,
				userId: inactive.userId,
				status,
				verifiedAt,
			});
			await db.insert(claims).values([
				claim(structure?.id ?? 0, "verified", new Date(now)),
				// Approved, then lost to the page's owner; then one that waits, and one refused.
				claim(practice.practitionerId, "superseded", new Date(now)),
				claim(practice.practitionerId, "in_review", null),
				claim(practice.practitionerId, "rejected", null),
			]);
		}, 60_000);

		it("counts what stands and what happened this week", async () => {
			switchOn(...FLAGS);
			const figures = await platformFigures(db, now);
			expect(figures.current).toEqual({
				accounts: 3,
				pages: 3,
				claimsInReview: 1,
				structures: 1,
				agendas: 1,
				sites: 1,
				locums: 1,
				missions: 1,
				replacements: 1,
				openings: 1,
			});
			expect(figures.weeks[0]?.counts).toEqual({
				accounts: 3,
				claims: 5,
				missions: 3,
				replacements: 2,
				openings: 1,
				appointments: 2,
			});
			for (const week of figures.weeks.slice(1)) {
				expect(Object.values(week.counts)).toEqual(Array(6).fill(0));
			}
		});

		it("follows what ended: a frozen account, a replacement over, an opening expired", async () => {
			const later = await platformFigures(db, now + 95 * DAY);
			expect(later.current).toMatchObject({ missions: 0, replacements: 0, openings: 0 });
			await db
				.update(user)
				.set({ frozenAt: new Date(now) })
				.where(eq(user.id, practice.userId));
			const frozen = await platformFigures(db, now);
			expect(frozen.current).toMatchObject({ missions: 0, openings: 0, replacements: 1 });
			await db.update(user).set({ frozenAt: null }).where(eq(user.id, practice.userId));
		});

		it("has no figure, at zero or otherwise, for a module switched off", async () => {
			switchOn();
			const off = await platformFigures(db, now);
			expect(off.current).toEqual({ accounts: 3, pages: 3, claimsInReview: 1 });
			expect(off.columns).toEqual(["accounts", "claims"]);
			expect(off.weeks[0]?.counts).toEqual({ accounts: 3, claims: 5 });

			switchOn("FEATURE_BOOKING");
			const booking = await platformFigures(db, now);
			expect(Object.keys(booking.current)).toEqual([
				"accounts",
				"pages",
				"claimsInReview",
				"agendas",
			]);
			expect(booking.columns).toEqual(["accounts", "claims", "appointments"]);

			switchOn("FEATURE_PRACTICE_SITES", "FEATURE_STRUCTURES");
			const pages = await platformFigures(db, now);
			expect(pages.current).toMatchObject({ structures: 1, sites: 1 });
			expect(pages.columns).toEqual(["accounts", "claims"]);

			switchOn("FEATURE_OPENINGS");
			expect((await platformFigures(db, now)).columns).toEqual(["accounts", "claims", "openings"]);

			switchOn("FEATURE_LOCUM");
			const locum = await platformFigures(db, now);
			expect(locum.columns).toEqual(["accounts", "claims", "missions", "replacements"]);
			expect(locum.current).toMatchObject({ locums: 1, missions: 1, replacements: 1 });
			expect(locum.current).not.toHaveProperty("openings");
		});

		it("dates a replacement by the agreement, whatever the days replaced", async () => {
			switchOn("FEATURE_LOCUM");
			const figures = await platformFigures(db, now);
			const last = figures.weeks[1];
			const [one] = await db.select({ id: locumEngagements.id }).from(locumEngagements).limit(1);
			await db
				.update(locumEngagements)
				.set({ createdAt: new Date(`${last?.monday}T12:00:00Z`) })
				.where(eq(locumEngagements.id, one?.id ?? ""));
			const moved = await platformFigures(db, now);
			expect(moved.weeks.slice(0, 2).map((week) => week.counts.replacements)).toEqual([1, 1]);
			expect(weekOf(moved, last?.id ?? "")).toEqual({
				accounts: 0,
				claims: 0,
				missions: 0,
				replacements: 1,
			});
		});

		it("writes the weeks as a spreadsheet opens them, without a name", async () => {
			switchOn(...FLAGS);
			const figures = await platformFigures(db, now);
			const t = createTranslator({ locale: "en", messages: en, namespace: "Admin.figures" });
			const lines = figuresCsv(figures, t as Parameters<typeof figuresCsv>[1]).split("\r\n");
			expect(lines).toHaveLength(14);
			expect(lines[0]).toBe(
				"﻿Week;First day;Last day;State;New accounts;Claims approved;Missions published;Replacements agreed;Openings published;Appointments taken online",
			);
			const [current, before] = figures.weeks;
			expect(lines[1]).toBe(
				`${current?.id};${current?.monday};${current?.sunday};Not over yet;3;5;3;1;1;2`,
			);
			expect(lines[2]).toBe(`${before?.id};${before?.monday};${before?.sunday};Over;0;0;0;1;0;0`);
			expect(lines[13]).toBe("");
		});

		it("answers an administrator, and refuses everyone else", async () => {
			switchOn();
			const caller = (mfaVerifiedAt: Date | null) => {
				const ctx: Context = {
					headers: new Headers(),
					db: () => db,
					getSession: async () => ({
						session: {
							id: "session-figures",
							userId: practice.userId,
							expiresAt: new Date(Date.now() + DAY),
							mfaVerifiedAt,
						},
						user: {
							id: practice.userId,
							email: `${practice.userId}@example.test`,
							name: practice.userId,
							emailVerified: true,
						},
					}),
					rateLimit: async () => true,
					now: () => now,
				};
				return createCallerFactory(adminRouter)(ctx);
			};
			const admin = (isPlatformAdmin: boolean) =>
				db.update(user).set({ isPlatformAdmin }).where(eq(user.id, practice.userId));
			await expect(caller(new Date()).figures()).rejects.toMatchObject({ code: "FORBIDDEN" });
			await admin(true);
			await expect(caller(null).figures()).rejects.toMatchObject({ message: "MFA_REQUIRED" });
			expect(await caller(new Date()).figures()).toEqual(await platformFigures(db, now));
			await admin(false);
		});
	});
});
