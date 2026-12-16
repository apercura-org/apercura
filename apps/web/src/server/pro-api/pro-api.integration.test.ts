/**
 * The API for professionals' software against a real, migrated database of its own
 * (DATABASE_URL_TEST): keys and their quotas under concurrency, what each endpoint answers and
 * whom it must never show, the opt-outs a pasted list is checked against, and the requests for
 * access. The route handlers are called as Next.js calls them. Synthetic rows only; skipped when
 * the variable is unset.
 */
import { randomBytes, randomUUID } from "node:crypto";
import { createDb, type Database } from "@apercura/db";
import {
	apiKeys,
	apiKeyUsage,
	apiRequests,
	contactOptouts,
	platformAuditEvents,
	user,
} from "@apercura/db/schema";
import { TRPCError } from "@trpc/server";
import { solveChallenge } from "altcha-lib";
import { deriveKey as sha } from "altcha-lib/algorithms/sha";
import { eq } from "drizzle-orm";
import { createTranslator } from "next-intl";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { messagesFor } from "~/i18n/catalogs";
import type { Locale } from "~/i18n/locales";
import { isolatedDatabase } from "~/test/isolated-database";
import type { ApiScope } from "./config";
import type { ApiKeyInput } from "./keys";
import {
	dutyListSchema,
	establishmentAnswerSchema,
	placeListSchema,
	practitionerAnswerSchema,
	practitionerListSchema,
} from "./schemas";

vi.mock("next/cache", () => ({ cacheLife: () => {}, cacheTag: () => {}, revalidateTag: () => {} }));
vi.mock("next/server", async (original) => ({
	...(await original<typeof import("next/server")>()),
	connection: async () => {},
}));
vi.mock("next-intl/server", () => ({
	getTranslations: async ({ locale, namespace }: { locale: Locale; namespace: string }) =>
		createTranslator({ locale, messages: messagesFor(locale), namespace: namespace as never }),
}));

const url = process.env.DATABASE_URL_TEST;

// Test-only keys, new for each run.
process.env.ENCRYPTION_KEYS = `t1:${randomBytes(32).toString("base64")}`;
process.env.ENCRYPTION_ACTIVE_KEY = "t1";
process.env.BLIND_INDEX_KEY = randomBytes(32).toString("base64");

const DAY = 86_400_000;
const ALL: ApiScope[] = ["practitioners", "establishments", "duty", "places"];
const PHONE = "+33199000999";
/** What an owner wrote on their page: never in an answer. */
const OWNER_TEXT = "Texte du praticien, jamais dans l’API";

type Json = Record<string, unknown>;
type Item = Json & { id: string | number; locations: Json[] };

/** A valid RPPS (Luhn) with a random body, so runs never collide. */
function syntheticRpps(): string {
	const body = `1997${String(Math.floor(Math.random() * 1e6)).padStart(6, "0")}`;
	for (let check = 0; check <= 9; check++) {
		const candidate = `${body}${check}`;
		let sum = 0;
		for (let index = 0; index < 11; index++) {
			let digit = Number(candidate[10 - index]);
			if (index % 2 === 1) {
				digit *= 2;
				if (digit > 9) digit -= 9;
			}
			sum += digit;
		}
		if (sum % 10 === 0) return candidate;
	}
	throw new Error("unreachable");
}

describe.skipIf(!url)("the API for professionals' software (database)", async () => {
	const keys = await import("./keys");
	const optouts = await import("./optouts");
	const requests = await import("./requests");
	const practitioners = await import("~/app/api/v1/practitioners/route");
	const practitionerById = await import("~/app/api/v1/practitioners/[id]/route");
	const establishments = await import("~/app/api/v1/establishments/route");
	const establishmentById = await import("~/app/api/v1/establishments/[id]/route");
	const duty = await import("~/app/api/v1/pharmacies-on-duty/route");
	const places = await import("~/app/api/v1/places/route");
	const openapi = await import("~/app/api/v1/openapi.json/route");
	const { createProofChallenge, encodeProof } = await import("~/server/booking/proof");
	const { consumeRateLimit } = await import("~/server/rate-limit");
	const { createCallerFactory, createTRPCRouter } = await import("~/trpc/init");
	const { proApiRouter } = await import("~/trpc/routers/pro-api");

	let db: Database;
	const isolated = isolatedDatabase("pro_api");
	const admin = `admin-${randomUUID().slice(0, 8)}`;
	let next = 0;
	let key = "";
	const ids = { town: 0, department: 0, otherTown: 0 };

	const refresh = (id: number) =>
		db.$client`SELECT directory.refresh_practitioner(${[id]}::integer[])`;

	const place = async (kind: string, code: string, name: string, department: string) => {
		const [row] = await db.$client<{ id: number }[]>`
			INSERT INTO directory.places (kind, code, name, slug, department_code, postcodes, centroid)
			VALUES (${kind}, ${code}, ${name}, ${`${kind}-${code.toLowerCase()}`}, ${department}, '{99999}',
				'SRID=4326;POINT(2.35 48.85)')
			RETURNING id
		`;
		return row?.id ?? 0;
	};

	/** A register's page with one place of practice and its phone, refreshed into the read model. */
	const page = async (
		options: {
			placeId?: number;
			phone?: string;
			phoneKind?: string;
			establishment?: boolean;
			/** Degrees north of the towns' centre: 0.01 is about 1.1 km. */
			north?: number;
		} = {},
	) => {
		next += 1;
		const { establishment = false, phone = PHONE, placeId = ids.town } = options;
		const number = establishment ? String(759_990_000 + next) : syntheticRpps();
		const slug = establishment ? `pharmacie-exemple-${number}` : `exemple-martin-${number}`;
		const [person] = await db.$client<{ id: number }[]>`
			INSERT INTO directory.practitioners (id_scheme, national_id, first_name, last_name,
				first_name_source, last_name_source, profession_code, listing_slug, slug,
				primary_place_id, indexable)
			VALUES (${establishment ? "FR-FINESS" : "RPPS"}, ${number}, ${establishment ? "" : "Exemple"},
				${establishment ? "Pharmacie Exemple" : "Martin"}, ${establishment ? "" : "EXEMPLE"},
				${establishment ? "PHARMACIE EXEMPLE" : "MARTIN"}, ${establishment ? "FR_PHARMACY" : "10"},
				${establishment ? "pharmacie" : "medecin-generaliste"}, ${slug}, ${placeId}, true)
			RETURNING id
		`;
		const point = `SRID=4326;POINT(2.35 ${48.85 + (options.north ?? 0)})`;
		const source = establishment ? "finess" : "ans";
		const [site] = await db.$client<{ id: number }[]>`
			INSERT INTO directory.sites (source, source_key, kind, name, address_line, postcode, place_id,
				location, geo_precision, phone, phone_kind)
			VALUES (${source}, ${`api-${number}`}, 'office', 'Cabinet Exemple', '1 rue de l’Exemple',
				'99999', ${placeId}, ${point}, 'address', ${phone}, ${options.phoneKind ?? "direct"})
			RETURNING id
		`;
		const id = person?.id ?? 0;
		await db.$client`
			INSERT INTO directory.activities (practitioner_id, site_id, source, source_key, practice_kind, is_primary)
			VALUES (${id}, ${site?.id ?? 0}, ${source}, ${`api-${number}`}, 'office', true)
		`;
		await refresh(id);
		return { id, number, slug, siteId: site?.id ?? 0 };
	};

	const newKey = (input: Partial<ApiKeyInput> = {}) =>
		keys.createApiKey(db, {
			organizationName: "Éditeur Exemple",
			scopes: ALL,
			quotaPerMinute: 1_000,
			quotaPerDay: 10_000,
			expiresAt: new Date(Date.now() + 30 * DAY),
			...input,
			adminId: admin,
		});

	const request = (
		path: string,
		bearer: string | null = key,
		headers: Record<string, string> = {},
	) =>
		new Request(`http://localhost:3000/api/v1${path}`, {
			headers: { ...(bearer ? { authorization: `Bearer ${bearer}` } : {}), ...headers },
		});
	const read = async (answer: Promise<Response>) => {
		const response = await answer;
		return { status: response.status, body: (await response.json()) as Json, response };
	};
	const list = async (handler: typeof practitioners.GET, query: string) => {
		const { status, body } = await read(handler(request(query)));
		expect(status, JSON.stringify(body)).toBe(200);
		return body as { data: Item[]; next_cursor: string | null; sources: { id: string }[] };
	};
	const one = (handler: typeof practitionerById.GET, id: string, query = "") =>
		read(handler(request(`/one${query}`), { params: Promise.resolve({ id }) }));

	beforeAll(async () => {
		const database = await isolated.create();
		process.env.DATABASE_URL = database;
		db = createDb({ url: database, max: 8 });
		await db.insert(user).values({
			id: admin,
			name: admin,
			email: `${admin}@example.test`,
			emailVerified: true,
			twoFactorEnabled: true,
			isPlatformAdmin: true,
		});
		ids.department = await place("department", "99", "Département Exemple", "99");
		ids.town = await place("commune", "99001", "Exempleville", "99");
		ids.otherTown = await place("commune", "98001", "Autreville", "98");
	}, 120_000);

	beforeEach(async () => {
		vi.stubEnv("FEATURE_PRO_API", "true");
		vi.stubEnv("FEATURE_PRO_API_PAGE", "true");
		key = (await newKey()).key;
	});
	afterEach(() => vi.unstubAllEnvs());

	afterAll(async () => {
		await db?.close();
		const { getSql } = await import("~/server/db");
		await getSql().end();
		await isolated.drop();
	}, 60_000);

	describe("keys", () => {
		it("keeps the hash of a key, never the key, and says who created it", async () => {
			const created = await newKey({ organizationName: "Clé Exemple" });
			expect(created.key).toMatch(/^apk_[A-Za-z0-9_-]{43}$/);
			const [row] = await db.select().from(apiKeys).where(eq(apiKeys.id, created.id));
			expect(row?.keyHash).not.toContain(created.key.slice(4));
			expect(JSON.stringify(row)).not.toContain(created.key);
			expect(created.key.startsWith(row?.keyPrefix ?? "-")).toBe(true);
			const listed = (await keys.listApiKeys(db, Date.now())).find((k) => k.id === created.id);
			expect(listed).toMatchObject({ status: "active", requestsToday: 0 });
			expect(JSON.stringify(listed)).not.toContain(row?.keyHash ?? "-");
			const events = await db
				.select()
				.from(platformAuditEvents)
				.where(eq(platformAuditEvents.subjectId, created.id));
			expect(events.map((event) => event.action)).toEqual(["api_key.create"]);
			expect(JSON.stringify(events)).not.toContain(created.key);
		});

		it("refuses a missing, wrong, expired or stopped key, and one without the scope", async () => {
			const expired = await newKey({ expiresAt: new Date(Date.now() - 1_000) });
			const stopped = await newKey();
			expect(await keys.revokeApiKey(db, { id: stopped.id, adminId: admin })).toBe(true);
			expect(await keys.revokeApiKey(db, { id: stopped.id, adminId: admin })).toBe(false);
			for (const bearer of [null, `${key}x`, `${key.slice(0, -1)}_`, expired.key, stopped.key]) {
				const answer = await read(places.GET(request("/places", bearer)));
				expect(answer.status, bearer ?? "none").toBe(401);
				expect(answer.body).toMatchObject({ status: 401, code: "INVALID_KEY" });
				expect(answer.response.headers.get("content-type")).toBe("application/problem+json");
				expect(answer.response.headers.get("www-authenticate")).toBe("Bearer");
			}
			const narrow = await newKey({ scopes: ["places"] });
			const refused = await read(practitioners.GET(request("/practitioners", narrow.key)));
			expect(refused.body).toMatchObject({ status: 403, code: "SCOPE_NOT_GRANTED" });
			// A request refused for its scope is not counted.
			expect(await db.select().from(apiKeyUsage).where(eq(apiKeyUsage.keyId, narrow.id))).toEqual(
				[],
			);
		});

		it("never lets requests sent together pass the day's quota", async () => {
			const small = await newKey({ quotaPerDay: 5 });
			const answers = await Promise.all(
				Array.from({ length: 20 }, () => places.GET(request("/places?limit=1", small.key))),
			);
			const statuses = answers.map((answer) => answer.status);
			expect(statuses.filter((status) => status === 200)).toHaveLength(5);
			expect(statuses.filter((status) => status === 429)).toHaveLength(15);
			const [usage] = await db.select().from(apiKeyUsage).where(eq(apiKeyUsage.keyId, small.id));
			expect(usage?.requests).toBe(5);
			const refused = await read(places.GET(request("/places", small.key)));
			expect(refused.body.code).toBe("DAILY_QUOTA_EXCEEDED");
			expect(Number(refused.response.headers.get("retry-after"))).toBeGreaterThan(0);
		});

		it("never lets requests sent together pass the minute's quota, nor counts them for the day", async () => {
			const small = await newKey({ quotaPerMinute: 4 });
			const active = await keys.findApiKey(db, `Bearer ${small.key}`, Date.now());
			if (!active) throw new Error("The key was not found");
			const now = Date.now();
			const results = await Promise.all(
				Array.from({ length: 12 }, () => keys.consumeApiQuota(db, active, now)),
			);
			expect(results.filter((result) => result.allowed)).toHaveLength(4);
			expect(results.find((result) => !result.allowed)).toMatchObject({ quota: "minute" });
			const [usage] = await db.select().from(apiKeyUsage).where(eq(apiKeyUsage.keyId, small.id));
			expect(usage?.requests).toBe(4);
		});

		it("counts the days in UTC, each with its own quota", async () => {
			const small = await newKey({ quotaPerDay: 1 });
			const active = await keys.findApiKey(db, `Bearer ${small.key}`, Date.now());
			if (!active) throw new Error("The key was not found");
			const late = Date.parse("2026-12-16T23:59:00Z");
			expect((await keys.consumeApiQuota(db, active, late)).allowed).toBe(true);
			expect(await keys.consumeApiQuota(db, active, late)).toEqual({
				allowed: false,
				quota: "day",
				retryAfterSeconds: 60,
			});
			expect((await keys.consumeApiQuota(db, active, late + 60_000)).allowed).toBe(true);
		});
	});

	describe("the directory", () => {
		it("answers 404 everywhere while the API is off", async () => {
			vi.stubEnv("FEATURE_PRO_API", "false");
			for (const answer of [
				await read(practitioners.GET(request("/practitioners"))),
				await read(places.GET(request("/places"))),
				await read(openapi.GET(request("/openapi.json"))),
			]) {
				expect(answer.status).toBe(404);
				expect(answer.body.code).toBe("NOT_FOUND");
			}
		});

		it("gives a practitioner's register facts, by number and by slug, with their sources", async () => {
			const person = await page();
			const { status, body } = await one(practitionerById.GET, person.number);
			expect(status).toBe(200);
			// Every field described, and no other.
			expect(practitionerAnswerSchema.parse(body)).toEqual(body);
			expect(body.data).toMatchObject({
				id: person.number,
				register: "RPPS",
				country: "FR",
				first_name: "Exemple",
				last_name: "Martin",
				listing: "medecin-generaliste",
				distance_m: null,
				locations: [{ postcode: "99999", place_id: ids.town, phone: PHONE, primary: true }],
			});
			expect(String((body.data as Json).url)).toMatch(new RegExp(`/fr/praticien/${person.slug}$`));
			const credits = body.sources as Json[];
			expect(credits.map((credit) => credit.id)).toContain("annuaire-sante");
			for (const credit of credits) {
				expect(credit.licence, String(credit.id)).toContain("Licence Ouverte");
				expect(credit.attribution, String(credit.id)).toBeTruthy();
			}
			expect((await one(practitionerById.GET, person.slug)).body.data).toMatchObject({
				id: person.number,
			});
			expect((await one(practitionerById.GET, "10000000000")).body.code).toBe("NOT_FOUND");
		});

		it("keeps people and establishments apart", async () => {
			const person = await page();
			const pharmacy = await page({ establishment: true });
			const { body } = await one(establishmentById.GET, pharmacy.number);
			expect(establishmentAnswerSchema.parse(body)).toEqual(body);
			expect(body.data).toMatchObject({ id: pharmacy.number, register: "FR-FINESS" });
			expect((await one(practitionerById.GET, pharmacy.number)).status).toBe(404);
			expect((await one(establishmentById.GET, person.number)).status).toBe(404);
			const found = await list(establishments.GET, "/establishments?limit=200");
			expect(found.data.every((item) => item.register === "FR-FINESS")).toBe(true);
			expect(found.sources.map((source) => source.id)).not.toContain("annuaire-sante");
		});

		it("never shows a withheld, suppressed, removed or unindexed page, in any endpoint", async () => {
			const hidden = {
				withheld: await page(),
				withheldUnrefreshed: await page(),
				suppressed: await page(),
				removed: await page(),
				locum: await page(),
				pharmacy: await page({ establishment: true }),
			};
			const sql = db.$client;
			await sql`UPDATE directory.practitioners SET withheld_at = now()
				WHERE id = ANY (${[hidden.withheld.id, hidden.pharmacy.id]}::integer[])`;
			await refresh(hidden.withheld.id);
			await refresh(hidden.pharmacy.id);
			// Hidden at once: not only after its page was computed again.
			await sql`UPDATE directory.practitioners SET withheld_at = now()
				WHERE id = ${hidden.withheldUnrefreshed.id}`;
			// A suppression an import would not have applied yet.
			await sql`INSERT INTO directory.suppressions (national_id, reason)
				VALUES (${hidden.suppressed.number}, 'test')`;
			await sql`UPDATE directory.practitioners SET status = 'removed', removed_at = now()
				WHERE id = ${hidden.removed.id}`;
			await sql`UPDATE directory.activities SET practice_kind = 'locum'
				WHERE practitioner_id = ${hidden.locum.id}`;
			await refresh(hidden.locum.id);

			const numbers = Object.values(hidden).map((item) => item.number);
			const answers: string[] = [];
			const filters = [
				"limit=200",
				`limit=200&place=${ids.town}`,
				"limit=200&profession=medecin-generaliste",
				"limit=200&lat=48.85&lon=2.35&radius_km=5",
			];
			for (const filter of filters) {
				for (const handler of [practitioners.GET, establishments.GET]) {
					let cursor = "";
					do {
						const body = await list(handler, `/list?${filter}${cursor}`);
						answers.push(JSON.stringify(body));
						cursor = body.next_cursor ? `&cursor=${body.next_cursor}` : "";
					} while (cursor);
				}
			}
			for (const number of numbers) {
				for (const answer of answers) expect(answer).not.toContain(number);
			}
			for (const item of Object.values(hidden)) {
				for (const id of [item.number, item.slug]) {
					expect((await one(practitionerById.GET, id)).status, id).toBe(404);
					expect((await one(establishmentById.GET, id)).status, id).toBe(404);
				}
			}
		});

		it("gives neither what an owner wrote, nor a phone they hid, nor a place they added", async () => {
			const person = await page();
			const sql = db.$client;
			await sql`
				INSERT INTO directory.practitioner_profiles (practitioner_id, bio, headline, show_phone,
					languages, published_at)
				VALUES (${person.id}, ${OWNER_TEXT}, ${OWNER_TEXT}, false, '{it}', now())
			`;
			const [added] = await sql<{ id: number }[]>`
				INSERT INTO directory.sites (source, source_key, kind, name, address_line, postcode, place_id)
				VALUES ('owner', ${`owner-${person.number}`}, 'office', 'Lieu ajouté', '2 rue ajoutée',
					'99999', ${ids.otherTown})
				RETURNING id
			`;
			await sql`
				INSERT INTO directory.activities (practitioner_id, site_id, source, source_key, practice_kind)
				VALUES (${person.id}, ${added?.id ?? 0}, 'owner', ${`owner-${person.number}`}, 'office')
			`;
			await refresh(person.id);
			const { body } = await one(practitionerById.GET, person.number);
			const text = JSON.stringify(body);
			expect(text).not.toContain(OWNER_TEXT);
			expect(text).not.toContain("ajouté");
			expect((body.data as Item).locations).toHaveLength(1);
			expect((body.data as Item).locations[0]?.phone).toBeNull();
			// Nor is the person found by the place they added: the API would be telling it.
			const elsewhere = await list(practitioners.GET, `/practitioners?place=${ids.otherTown}`);
			expect(elsewhere.data.map((item) => item.id)).not.toContain(person.number);
		});

		it("reads a list page after page, each row once", async () => {
			const town = await place("commune", `99${100 + next}`, "Pagesville", "97");
			const made: string[] = [];
			for (let index = 0; index < 5; index++) made.push((await page({ placeId: town })).number);
			const seen: unknown[] = [];
			let path: string | null = `/practitioners?place=${town}&limit=2`;
			let pages = 0;
			while (path) {
				const body: Awaited<ReturnType<typeof list>> = await list(practitioners.GET, path);
				seen.push(...body.data.map((item) => item.id));
				pages += 1;
				path = body.next_cursor
					? `/practitioners?place=${town}&limit=2&cursor=${body.next_cursor}`
					: null;
			}
			expect(pages).toBe(3);
			expect(seen).toEqual(made);
		});

		it("finds by department, and by distance with the nearest first", async () => {
			const town = await place("commune", `99${200 + next}`, "Distanceville", "99");
			const far = await page({ placeId: town, north: 1.02 });
			const near = await page({ placeId: town, north: 1.01 });
			const out = await page({ placeId: town, north: 1.5 });
			const around = "/practitioners?lat=49.85&lon=2.35&radius_km=5&limit=1";
			const first = await list(practitioners.GET, around);
			expect(first.data.map((item) => item.id)).toEqual([near.number]);
			expect(Number(first.data[0]?.distance_m)).toBeGreaterThan(1_000);
			expect(Number(first.data[0]?.distance_m)).toBeLessThan(1_300);
			const second = await list(practitioners.GET, `${around}&cursor=${first.next_cursor}`);
			expect(second.data.map((item) => item.id)).toEqual([far.number]);
			expect(second.next_cursor).toBeNull();
			expect(practitionerListSchema.parse(second)).toEqual(second);
			const department = await list(
				practitioners.GET,
				`/practitioners?place=${ids.department}&limit=200`,
			);
			expect(department.data.map((item) => item.id)).toEqual(
				expect.arrayContaining([near.number, far.number, out.number]),
			);
		});

		it("says what is wrong with a request", async () => {
			const code = async (query: string) =>
				(await read(practitioners.GET(request(`/practitioners?${query}`)))).body.code;
			expect(await code("unknown=1")).toBe("INVALID_PARAMETER");
			expect(await code("limit=201")).toBe("INVALID_PARAMETER");
			expect(await code("limit=1&limit=2")).toBe("INVALID_PARAMETER");
			expect(await code("lat=48.85")).toBe("INVALID_PARAMETER");
			expect(await code("lat=48.85&lon=2.35&radius_km=51")).toBe("INVALID_PARAMETER");
			// Estonia and Ireland are no country of the API.
			expect(await code("country=EE")).toBe("INVALID_PARAMETER");
			expect(await code("country=IE")).toBe("INVALID_PARAMETER");
			expect(await code("cursor=nothing")).toBe("INVALID_CURSOR");
			const nul = await read(places.GET(request("/places?q=a%00b")));
			expect(nul.body).toMatchObject({ status: 400, code: "INVALID_PARAMETER" });
			expect(await code("place=2147483647")).toBe("PLACE_NOT_FOUND");
		});

		it("answers 304 to whoever holds the same answer, and counts it", async () => {
			const first = await places.GET(request("/places?limit=1"));
			const etag = first.headers.get("etag") ?? "";
			expect(etag).toMatch(/^"[\w-]+"$/);
			expect(first.headers.get("cache-control")).toBe("private, no-cache");
			const again = await places.GET(
				request("/places?limit=1", key, { "if-none-match": `W/${etag}` }),
			);
			expect(again.status).toBe(304);
			expect(await again.text()).toBe("");
			expect(Number(again.headers.get("x-quota-remaining"))).toBe(
				Number(first.headers.get("x-quota-remaining")) - 1,
			);
		});
	});

	it("lists the places, by id and by name", async () => {
		const all = await list(places.GET, "/places?limit=200");
		expect(placeListSchema.parse(all)).toEqual(all);
		expect(all.data.map((item) => item.id)).toEqual(
			expect.arrayContaining([ids.department, ids.town, ids.otherTown]),
		);
		const named = await list(places.GET, "/places?q=Exempleville");
		expect(named.data[0]).toMatchObject({ id: ids.town, code: "99001", kind: "commune" });
		expect(named.next_cursor).toBeNull();
	});

	it("gives the rotas it may, with their credits, and none of a country without one", async () => {
		const sql = db.$client;
		await sql`
			INSERT INTO directory.places (country, kind, code, name, slug, department_code)
			VALUES ('CY', 'department', '1', 'Δοκιμή', 'dokimi', '1')
		`;
		const [town] = await sql<{ id: number }[]>`
			INSERT INTO directory.places (country, kind, code, name, slug, department_code)
			VALUES ('CY', 'commune', '1901', 'Πόλη', 'poli', '1') RETURNING id
		`;
		const [run] = await sql<{ id: number }[]>`
			INSERT INTO directory.etl_runs (source, status, scope)
			VALUES ('cy-diimereyonta', 'success', '{}'::jsonb) RETURNING id
		`;
		for (const source of ["cy-diimereyonta", "cy-unread-rota"]) {
			await sql`
				INSERT INTO directory.pharmacy_duty (country, source, source_key, place_id, name, address,
					phone_public, starts_at, ends_at, kind, fetched_at, run_id)
				VALUES ('CY', ${source}, '1', ${town?.id ?? 0}, ${`Φαρμακείο ${source}`},
					'Οδός Παραδείγματος 1, Πόλη', '+35722000101', now() - interval '1 hour',
					now() + interval '1 hour', 'night', now(), ${run?.id ?? 0})
			`;
		}
		const { body } = await read(duty.GET(request("/pharmacies-on-duty?country=CY")));
		expect(dutyListSchema.parse(body)).toEqual(body);
		expect(body.data).toEqual([
			expect.objectContaining({
				name: "Φαρμακείο cy-diimereyonta",
				on_duty_now: true,
				source: "cy-diimereyonta",
				place_id: town?.id,
			}),
		]);
		expect((body.sources as Json[]).map((source) => source.id)).toEqual([
			"cy-diimereyonta",
			"cy-farmakeia",
		]);
		const france = await read(duty.GET(request("/pharmacies-on-duty?country=FR")));
		expect(france.body.code).toBe("INVALID_PARAMETER");
	});

	describe("objections to commercial contact", () => {
		const by = { adminId: admin };

		it("keeps a keyed hash, once, however it is written", async () => {
			await optouts.addOptout(db, { email: " Exemple.Martin@Example.TEST " }, null);
			await optouts.addOptout(db, { email: "exemple.martin@example.test" }, by);
			await optouts.addOptout(db, { phone: "01 99 00 01 01" }, null);
			await optouts.addOptout(db, { phone: "+33199000101" }, null);
			const rows = await db.select().from(contactOptouts);
			const hashed = rows.filter((row) => row.valueHash !== null);
			expect(hashed).toHaveLength(2);
			expect(JSON.stringify(rows)).not.toMatch(/martin|199000101/i);
			for (const [input, code] of [
				[{ email: "not an address" }, "INVALID_EMAIL"],
				[{ phone: "12" }, "INVALID_PHONE"],
				[{ page: "https://example.test/nobody" }, "INVALID_PAGE"],
				[{}, "EMPTY"],
			] as const) {
				await expect(optouts.addOptout(db, input, null)).rejects.toMatchObject({ code });
			}
		});

		it("finds in a pasted list who objected, by address, number or page", async () => {
			const phone = "+33199000201";
			const objected = await page({ phone });
			const shared = await page({ phone: "+33199000202", phoneKind: "switchboard" });
			const withheld = await page({ phone: "+33199000203" });
			const free = await page({ phone: "+33199000204" });
			const byPhone = await page({ phone: "+33199000205" });
			const sql = db.$client;
			await sql`UPDATE directory.practitioners SET withheld_at = now() WHERE id = ${withheld.id}`;
			await optouts.addOptout(db, { page: objected.number }, null);
			await optouts.addOptout(
				db,
				{ page: `https://apercura.org/fr/praticien/${shared.slug}?utm=1` },
				null,
			);
			await optouts.addOptout(db, { email: "stop@example.test", phone: "01 99 00 02 05" }, null);
			const list = [
				"Nom;E-mail;Téléphone",
				`A;a@example.test;${objected.number}`,
				"B;b@example.test;01.99.00.02.01",
				"C;STOP@example.test;",
				`D;d@example.test;${free.number}`,
				"",
				"E;e@example.test;199000205",
				`F;;${byPhone.number}`,
				`G;;https://apercura.org/fr/praticien/${shared.slug}`,
				"H;;01 99 00 02 02",
				`I;;${withheld.number}`,
			].join("\r\n");
			const result = await optouts.checkOptouts(db, list, by);
			expect(result).toEqual({
				checked: 10,
				remove: [
					{ line: 2, reasons: ["page"] },
					// The number of a page that objected, without its page.
					{ line: 3, reasons: ["page"] },
					{ line: 4, reasons: ["email"] },
					{ line: 7, reasons: ["phone"] },
					// The page of a number that objected.
					{ line: 8, reasons: ["phone"] },
					{ line: 9, reasons: ["page"] },
					{ line: 11, reasons: ["removed"] },
				],
				unread: [1],
			});
			const events = await db
				.select()
				.from(platformAuditEvents)
				.where(eq(platformAuditEvents.action, "contact_optout.check"));
			expect(events).toHaveLength(1);
			expect(JSON.stringify(events)).not.toContain("example.test");
		});
	});

	describe("the forms and the administrators' screens", () => {
		const router = createTRPCRouter({ proApi: proApiRouter });
		const caller = (userId: string | null) =>
			createCallerFactory(router)({
				headers: new Headers({ "x-forwarded-for": "203.0.113.80" }),
				db: () => db,
				getSession: async () =>
					userId
						? {
								session: {
									id: `session-${userId}`,
									userId,
									expiresAt: new Date(Date.now() + 3_600_000),
									mfaVerifiedAt: new Date(),
								},
								user: {
									id: userId,
									email: `${userId}@example.test`,
									name: userId,
									emailVerified: true,
								},
							}
						: null,
				rateLimit: (name, rule) => consumeRateLimit(db, name, rule),
			});
		const proof = async () => {
			const challenge = await createProofChallenge(
				{ algorithm: "SHA-256", cost: 1, counterMin: 1, counterMax: 30, ttlSeconds: 600 },
				Date.now(),
			);
			const solution = await solveChallenge({ challenge, deriveKey: sha });
			if (!solution) throw new Error("Proof of work not solved");
			return encodeProof(challenge, solution);
		};
		const messageOf = async (promise: Promise<unknown>) => {
			try {
				await promise;
				return "OK";
			} catch (error) {
				if (error instanceof TRPCError) return error.message;
				throw error;
			}
		};
		const input = {
			organization: "Éditeur Exemple",
			role: "Responsable produit",
			need: "Trouver un praticien depuis notre logiciel.",
			volume: "2 000 requêtes par jour",
			email: "Contact@Example.test",
			locale: "fr" as const,
		};

		it("stores a request encrypted, shows it to an administrator, audited", async () => {
			const visitor = caller(null);
			expect(await messageOf(visitor.proApi.request({ ...input, altcha: "x".repeat(40) }))).toBe(
				"PROOF",
			);
			await visitor.proApi.request({ ...input, altcha: await proof() });
			const rows = await db.select().from(apiRequests);
			expect(rows).toHaveLength(1);
			expect(JSON.stringify(rows)).not.toMatch(/example|Responsable/i);

			expect(await messageOf(visitor.proApi.admin.requests({}))).not.toBe("OK");
			const staff = caller(admin);
			const queue = await staff.proApi.admin.requests({});
			expect(queue.counts).toEqual({ new: 1, contacted: 0, closed: 0 });
			const id = queue.items[0]?.id ?? "";
			expect(await staff.proApi.admin.readRequest({ id })).toEqual({
				id,
				organization: input.organization,
				role: input.role,
				need: input.need,
				volume: input.volume,
				email: "contact@example.test",
			});
			await staff.proApi.admin.setRequestStatus({ id, status: "contacted" });
			const events = await db
				.select()
				.from(platformAuditEvents)
				.where(eq(platformAuditEvents.subjectId, id));
			expect(events.map((event) => event.action).sort()).toEqual([
				"api_request.decrypt",
				"api_request.status",
			]);
		});

		it("takes an objection without an account, and the same answer twice", async () => {
			const visitor = caller(null);
			const objection = { email: null, phone: "01 99 00 03 01", page: null };
			for (let time = 0; time < 2; time++) {
				expect(await visitor.proApi.optOut({ ...objection, altcha: await proof() })).toEqual({
					ok: true,
				});
			}
			expect(
				await messageOf(
					visitor.proApi.optOut({ ...objection, phone: null, altcha: await proof() }),
				),
			).toBe("EMPTY");
			const { remove } = await caller(admin).proApi.admin.checkList({ list: "X;0199000301" });
			expect(remove).toEqual([{ line: 1, reasons: ["phone"] }]);
		});

		it("gives a key once, then only its first characters", async () => {
			const staff = caller(admin);
			const created = await staff.proApi.admin.createKey({
				organizationName: "Établissement Exemple",
				scopes: ["duty"],
				quotaPerMinute: 60,
				quotaPerDay: 100,
				validDays: 30,
			});
			expect((await read(places.GET(request("/places", created.key)))).status).toBe(403);
			const listed = await staff.proApi.admin.keys();
			expect(listed.find((item) => item.id === created.id)?.prefix).toBe(created.prefix);
			expect(JSON.stringify(listed)).not.toContain(created.key);
			await staff.proApi.admin.revokeKey({ id: created.id });
			expect((await read(places.GET(request("/places", created.key)))).status).toBe(401);
		});

		it("answers NOT_FOUND while the features are off", async () => {
			vi.stubEnv("FEATURE_PRO_API_PAGE", "false");
			expect(await messageOf(caller(null).proApi.challenge())).toBe("PRO_API_DISABLED");
			// The administrators' screens stay with either of them.
			expect(await messageOf(caller(admin).proApi.admin.keys())).toBe("OK");
			vi.stubEnv("FEATURE_PRO_API", "false");
			expect(await messageOf(caller(admin).proApi.admin.keys())).toBe("PRO_API_DISABLED");
		});
	});

	it("moves the requests to a new master key", async () => {
		const { rotateKeys } = await import("~/server/keys/rotation");
		const { id } = await requests.submitApiRequest(db, {
			organization: "Éditeur Exemple",
			role: "Test",
			need: "Rotation",
			volume: "1",
			email: "rotation@example.test",
			locale: "fr",
		});
		const newKey = `t2:${randomBytes(32).toString("base64")}`;
		process.env.ENCRYPTION_KEYS = `${process.env.ENCRYPTION_KEYS},${newKey}`;
		process.env.ENCRYPTION_ACTIVE_KEY = "t2";
		expect((await rotateKeys(db, null)).texts).toBeGreaterThanOrEqual(1);
		process.env.ENCRYPTION_KEYS = newKey;
		expect((await requests.readApiRequest(db, { id, adminId: admin }))?.need).toBe("Rotation");
	});

	it("deletes a request 12 months after it was sent, whatever its status", async () => {
		const content = {
			organization: "Éditeur Exemple",
			role: "Test",
			need: "Essai",
			volume: "1",
			email: "purge@example.test",
			locale: "fr",
		};
		const now = Date.parse("2026-12-16T12:00:00Z");
		const old = await requests.submitApiRequest(db, content);
		const recent = await requests.submitApiRequest(db, content);
		await db
			.update(apiRequests)
			.set({ createdAt: new Date("2025-12-16T11:59:00Z"), status: "closed" })
			.where(eq(apiRequests.id, old.id));
		await db
			.update(apiRequests)
			.set({ createdAt: new Date("2025-12-16T12:01:00Z") })
			.where(eq(apiRequests.id, recent.id));
		expect(await requests.purgeApiRequests(db, now)).toBe(1);
		const left = (await db.select({ id: apiRequests.id }).from(apiRequests)).map((row) => row.id);
		expect(left).toContain(recent.id);
		expect(left).not.toContain(old.id);
	});
});
