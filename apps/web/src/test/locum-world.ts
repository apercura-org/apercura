/**
 * Synthetic practices and locums for the integration tests of the replacements: each helper goes
 * through the real procedures, as the person it names.
 */
import { randomUUID } from "node:crypto";
import { addDays, type LocumDay } from "@apercura/core/locum";
import { instantToLocalDate } from "@apercura/core/time";
import type { Database } from "@apercura/db";
import { claims, locumMissions, member, organization, user } from "@apercura/db/schema";
import { TRPCError } from "@trpc/server";
import { eq } from "drizzle-orm";
import { type Context, createCallerFactory, type SessionContext } from "~/trpc/init";
import { locumRouter } from "~/trpc/routers/locum";

const createCaller = createCallerFactory(locumRouter);
type Caller = ReturnType<typeof createCaller>;
export type MissionInput = Parameters<Caller["missions"]["create"]>[0]["data"];
type ProfileInput = Parameters<Caller["profile"]["save"]>[0];

export interface Person {
	userId: string;
	orgId: string;
	practitionerId: number;
	siteId: number;
	placeId: number;
}

export function locumWorld(database: () => Database) {
	/** What the procedures read as now; a test may move it. */
	const clock = { now: Date.now() };
	const today = instantToLocalDate(clock.now, "Europe/Paris").toString();
	const day = (offset: number, part: LocumDay["part"] = "full"): LocumDay => ({
		date: addDays(today, offset),
		part,
	});
	/** The rate limiter: the keys it was asked about, and its answer. */
	const limits = { allowed: true, keys: [] as string[] };

	/** Signed in as this person, for a router other than the replacements' too. */
	function contextOf(userId: string): Context {
		const current: SessionContext = {
			session: {
				id: `session-${userId}`,
				userId,
				expiresAt: new Date(Date.now() + 3_600_000),
				mfaVerifiedAt: new Date(),
			},
			user: { id: userId, email: `${userId}@example.test`, name: userId, emailVerified: true },
		};
		return {
			headers: new Headers(),
			db: database,
			getSession: async () => current,
			rateLimit: async (key) => {
				if (!key.startsWith("locum-")) return true;
				limits.keys.push(key);
				return limits.allowed;
			},
			now: () => clock.now,
		};
	}
	const as = (userId: string) => createCaller(contextOf(userId));

	async function codeOf(promise: Promise<unknown>) {
		try {
			await promise;
			return "OK";
		} catch (error) {
			if (error instanceof TRPCError) return error.message;
			throw error;
		}
	}

	const addUser = async (label: string) => {
		const userId = `${label}-${randomUUID().slice(0, 8)}`;
		await database()
			.insert(user)
			.values({ id: userId, name: userId, email: `${userId}@example.test`, emailVerified: true });
		return userId;
	};

	let nationalId = 0;

	/** A practitioner with a verified claim, a practice of their own and one office. */
	async function practitioner(
		label: string,
		options: {
			profession?: string;
			listing?: string;
			/** Position of the site: null for none. */
			site?: { lon: number; lat: number } | null;
			/** Centre of the town: null for none. */
			town?: { lon: number; lat: number } | null;
		} = {},
	): Promise<Person> {
		nationalId += 1;
		const number = nationalId;
		const sqlc = database().$client;
		const userId = await addUser(label);
		const orgId = `org-${userId}`;
		const { profession = "10", listing = "medecin-generaliste" } = options;
		const town = options.town === undefined ? { lon: 2.35, lat: 48.85 } : options.town;
		const site = options.site === undefined ? { lon: 2.36, lat: 48.86 } : options.site;
		const point = (at: { lon: number; lat: number } | null) =>
			at ? `SRID=4326;POINT(${at.lon} ${at.lat})` : null;
		await database()
			.insert(organization)
			.values({ id: orgId, name: `Cabinet ${label}`, slug: orgId });
		await database()
			.insert(member)
			.values({ id: `member-${userId}`, organizationId: orgId, userId, role: "owner" });
		const [place] = await sqlc<{ id: number }[]>`
			INSERT INTO directory.places (kind, code, name, slug, department_code, centroid, postcodes)
			VALUES ('commune', ${`T${number}`}, ${`Ville-${label}`}, ${`ville-${userId}`}, '75',
				${point(town)}::geography, ARRAY['75011'])
			RETURNING id
		`;
		const [person] = await sqlc<{ id: number }[]>`
			INSERT INTO directory.practitioners (national_id, first_name, last_name, first_name_source,
				last_name_source, profession_code, listing_slug, slug, claim_status, owner_org_id)
			VALUES (${`TEST${number}`}, 'Camille', ${`Exemple-${label}`}, 'CAMILLE', 'EXEMPLE',
				${profession}, ${listing}, ${`camille-${userId}`}, 'claimed', ${orgId})
			RETURNING id
		`;
		const [office] = await sqlc<{ id: number }[]>`
			INSERT INTO directory.sites (source, source_key, kind, name, address_line, postcode,
				commune_label, place_id, location)
			VALUES ('owner', ${`site-${userId}`}, 'office', ${`Cabinet ${label}`}, '1 rue de l’Exemple',
				'75011', 'Paris', ${place?.id ?? 0}, ${point(site)}::geography)
			RETURNING id
		`;
		await sqlc`
			INSERT INTO directory.activities (practitioner_id, site_id, source, source_key, practice_kind)
			VALUES (${person?.id ?? 0}, ${office?.id ?? 0}, 'owner', ${`act-${userId}`}, 'office')
		`;
		await database()
			.insert(claims)
			.values({
				id: `claim-${userId}`,
				practitionerId: person?.id ?? 0,
				userId,
				status: "verified",
				verifiedAt: new Date(),
			});
		return {
			userId,
			orgId,
			practitionerId: person?.id ?? 0,
			siteId: office?.id ?? 0,
			placeId: place?.id ?? 0,
		};
	}

	/** Someone who takes replacements: 50 km around their town, hidden from the practices. */
	async function locum(
		label: string,
		options: Parameters<typeof practitioner>[1] & Partial<ProfileInput> = {},
	) {
		const person = await practitioner(label, options);
		await saveProfile(person, options);
		return person;
	}

	/** Writes the whole profile again, with what changes. */
	const saveProfile = (person: Person, over: Partial<ProfileInput> = {}) =>
		as(person.userId).profile.save({
			basePlaceId: over.basePlaceId === undefined ? person.placeId : over.basePlaceId,
			travelRadiusKm: over.travelRadiusKm ?? 50,
			software: ["Logiciel Exemple"],
			phone: "01 99 00 00 01",
			presentation: "Dix ans de remplacements fictifs.",
			active: over.active ?? true,
			findable: over.findable ?? false,
		});

	const missionInput = (practice: Person, over: Partial<MissionInput> = {}): MissionInput => ({
		siteId: practice.siteId,
		title: null,
		description: "Consultations sur rendez-vous.",
		retrocessionPercent: 79.99,
		dailyMinimumCents: null,
		software: null,
		patientsPerDay: 25,
		homeVisits: false,
		secretariat: true,
		housing: null,
		onCall: null,
		days: [day(10), day(11, "morning")],
		...over,
	});

	async function published(practice: Person, over: Partial<MissionInput> = {}) {
		const caller = as(practice.userId);
		const draft = await caller.missions.create({
			organizationId: practice.orgId,
			data: missionInput(practice, over),
		});
		return caller.missions.open({
			organizationId: practice.orgId,
			missionId: draft.id,
			revision: draft.revision,
			event: "publish",
		});
	}

	const apply = (person: Person, mission: { id: string; revision: number }) =>
		as(person.userId).applications.send({
			missionId: mission.id,
			revision: mission.revision,
			message: "Disponible sur ces dates.",
		});

	const accept = (practice: Person, applicationId: string, revision: number) =>
		as(practice.userId).applications.accept({
			organizationId: practice.orgId,
			applicationId,
			revision,
		});

	const missionRow = async (missionId: string) => {
		const [row] = await database()
			.select()
			.from(locumMissions)
			.where(eq(locumMissions.id, missionId));
		return row;
	};

	/** A confirmed replacement, from the mission to the acceptance. */
	async function engaged(practice: Person, person: Person, over: Partial<MissionInput> = {}) {
		const mission = await published(practice, over);
		const application = await apply(person, mission);
		const result = await accept(practice, application.id, mission.revision);
		if (result.status !== "confirmed") throw new Error(result.status);
		return { missionId: mission.id, engagementId: result.engagementId };
	}

	/** The point `meters` east of another, as PostGIS measures them. */
	const east = async (from: { lon: number; lat: number }, meters: number) => {
		const [row] = await database().$client<{ lon: number; lat: number }[]>`
			SELECT ST_X(p::geometry) AS lon, ST_Y(p::geometry) AS lat FROM (
				SELECT ST_Project(ST_MakePoint(${from.lon}, ${from.lat})::geography, ${meters}::float8,
					radians(90)::float8) AS p
			) x
		`;
		if (!row) throw new Error("No point");
		return row;
	};

	return {
		clock,
		limits,
		day,
		contextOf,
		as,
		codeOf,
		addUser,
		practitioner,
		locum,
		saveProfile,
		east,
		missionInput,
		published,
		apply,
		accept,
		missionRow,
		engaged,
	};
}
