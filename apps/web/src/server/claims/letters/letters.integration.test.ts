/**
 * Claims proved by a code sent by post, against a real, migrated database (DATABASE_URL_TEST): what
 * may be asked for, the administrators' queue and their file, the code and its refusals, two people
 * after one page, an address that changed, what time does, and what the export and a key rotation
 * make of a letter. Synthetic data only, in a database of its own (it runs global jobs). Skipped
 * when the variable is unset.
 */
import { randomBytes } from "node:crypto";
import { formatLetterCode, LETTER_CODE_ATTEMPTS } from "@apercura/core/claim-letter";
import { createDb, type Database } from "@apercura/db";
import { claimChecks, claimLetters, claims, practitioners, user } from "@apercura/db/schema";
import { and, eq, sql } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { todayInParis } from "~/server/locum/clock";
import { isolatedDatabase } from "~/test/isolated-database";
import { pdfText } from "~/test/pdf-text";
import type { SessionContext } from "~/trpc/init";

interface Mail {
	to: string;
	kind: string;
	values?: Record<string, string | number>;
	actionUrl?: string;
}
const mails: Mail[] = [];
vi.mock("~/server/mail/notices", () => ({
	sendNotice: async (mail: Mail) => {
		mails.push(mail);
	},
}));
vi.mock("next/cache", () => ({ cacheLife: () => {}, cacheTag: () => {}, revalidateTag: () => {} }));
vi.mock("next/server", async (original) => ({
	...(await original<typeof import("next/server")>()),
	connection: async () => {},
}));
/** What the file route's checks read: the session of the request, and the database. */
const request: { current: SessionContext | null; db: Database | null } = {
	current: null,
	db: null,
};
vi.mock("~/server/auth/session", () => ({ getSessionFor: async () => request.current }));
vi.mock("~/server/db", () => ({ getDb: () => request.db }));

const url = process.env.DATABASE_URL_TEST;
const DAY = 86_400_000;
const keyOne = `1:${randomBytes(32).toString("base64")}`;

process.env.ENCRYPTION_KEYS = keyOne;
process.env.ENCRYPTION_ACTIVE_KEY = "1";
process.env.BLIND_INDEX_KEY = randomBytes(32).toString("base64");

/** A valid RPPS (Luhn) of the synthetic range. */
function rppsOf(number: number): string {
	const body = `1999${String(number).padStart(6, "0")}`;
	const sum = [...body].reverse().reduce((total, digit, index) => {
		const value = Number(digit) * (index % 2 === 0 ? 2 : 1);
		return total + (value > 9 ? value - 9 : value);
	}, 0);
	return `${body}${(10 - (sum % 10)) % 10}`;
}

describe.skipIf(!url)("claims by post (database)", { timeout: 60_000 }, async () => {
	const { createCallerFactory, createTRPCRouter } = await import("~/trpc/init");
	const { claimLettersRouter } = await import("~/trpc/routers/claim-letters");
	const { claimsRouter } = await import("~/trpc/routers/claims");
	const { adminRouter } = await import("~/trpc/routers/admin");
	const { structuresRouter } = await import("~/trpc/routers/structures");
	const { deleteAccount, exportAccount } = await import("~/server/account/service");
	const { resetPlatformKeyring } = await import("~/server/crypto/platform");
	const { rotateKeys } = await import("~/server/keys/rotation");
	const { refreshPractitioners } = await import("~/server/refresh");
	const { memoryDriver } = await import("~/server/storage");
	const { GET } = await import("~/app/api/admin/claim-letters/[day]/route");
	const claim = await import("../service");
	const { runClaimLetters } = await import("./job");
	const { letterReference, printLetters } = await import("./queue");
	const { claimAwaitingCode, requestLetter } = await import("./service");

	const createCaller = createCallerFactory(
		createTRPCRouter({
			letters: claimLettersRouter,
			claims: claimsRouter,
			admin: adminRouter,
			structures: structuresRouter,
		}),
	);
	const isolated = isolatedDatabase("claim_letters");
	let db: Database;
	let admin: string;
	let now = Date.now();
	let next = 0;

	const sessionOf = (userId: string, mfa = true): SessionContext => ({
		session: {
			id: `session-${userId}`,
			userId,
			expiresAt: new Date(Date.now() + 3_600_000),
			mfaVerifiedAt: mfa ? new Date() : null,
		},
		user: { id: userId, email: `${userId}@example.test`, name: userId, emailVerified: true },
	});
	const as = (userId: string, mfa = true) =>
		createCaller({
			headers: new Headers(),
			db: () => db,
			getSession: async () => sessionOf(userId, mfa),
			rateLimit: async () => true,
			defer: () => {},
			now: () => now,
		});
	const codeOf = (promise: Promise<unknown>) =>
		promise.then(
			() => "OK",
			(error: { code?: string; message: string }) =>
				/^[A-Z_]+$/.test(error.message) ? error.message : (error.code ?? "ERROR"),
		);

	async function person(label: string, isPlatformAdmin = false) {
		next += 1;
		const id = `${label}-${next}`;
		await db.insert(user).values({
			id,
			name: id,
			email: `${id}@example.test`,
			emailVerified: true,
			twoFactorEnabled: true,
			isPlatformAdmin,
		});
		return id;
	}

	/** A page of the register with one place, as the import leaves it. */
	async function page({
		kind = "office",
		street = "1 rue de l’Exemple",
		source = "ans",
		structure = false,
	}: {
		kind?: string;
		street?: string | null;
		source?: string;
		structure?: boolean;
	} = {}) {
		next += 1;
		const number = next;
		const ref = structure ? String(750_000_000 + number) : rppsOf(number);
		const name = structure ? `Centre de Santé Exemple ${number}` : "Martin";
		const query = db.$client;
		const [place] = await query<{ id: number }[]>`
			INSERT INTO directory.places (kind, code, name, slug, department_code)
			VALUES ('commune', ${`L${number}`}, 'Exempleville', ${`exempleville-${number}`}, '75')
			RETURNING id
		`;
		const [row] = await query<{ id: number }[]>`
			INSERT INTO directory.practitioners (id_scheme, national_id, first_name, last_name,
				first_name_source, last_name_source, profession_code, listing_slug, slug, primary_place_id)
			VALUES (${structure ? "FR-FINESS" : "RPPS"}, ${ref}, ${structure ? "" : "Zoë"}, ${name},
				${structure ? "" : "ZOE"}, ${name}, ${structure ? "FR_HEALTH_CENTRE" : "10"},
				${structure ? "centre-de-sante" : "medecin"}, ${`exemple-${ref}`}, ${place?.id ?? 0})
			RETURNING id
		`;
		const [site] = await query<{ id: number }[]>`
			INSERT INTO directory.sites (source, source_key, kind, name, address_line, postcode, place_id)
			VALUES (${source}, ${`letters-${number}`}, ${kind}, ${structure ? name : "Cabinet Exemple"},
				${street}, '75001', ${place?.id ?? 0})
			RETURNING id
		`;
		const id = row?.id ?? 0;
		await query`
			INSERT INTO directory.activities (practitioner_id, site_id, source, source_key, practice_kind,
				is_primary)
			VALUES (${id}, ${site?.id ?? 0}, ${source}, ${`letters-${number}`}, ${kind}, true)
		`;
		await refreshPractitioners(query, [id]);
		return { id, ref, siteId: site?.id ?? 0 };
	}
	type Page = Awaited<ReturnType<typeof page>>;

	/** A claim opened on the page by a new account, or by the one given. */
	async function claimOf(target: Page, userId?: string) {
		const claimant = userId ?? (await person("claimant"));
		const { id } = await claim.startClaim(db, claimant, target.ref);
		return { id, claimant };
	}
	type Claim = Awaited<ReturnType<typeof claimOf>>;

	const ask = ({ id, claimant }: Claim) => as(claimant).letters.request({ claimId: id });
	const view = ({ id, claimant }: Claim) => as(claimant).letters.get({ claimId: id });
	const type = ({ id, claimant }: Claim, code: string) =>
		as(claimant).letters.redeem({ claimId: id, code });

	async function rowOf({ id }: Claim) {
		const [row] = await db
			.select()
			.from(claimLetters)
			.where(eq(claimLetters.claimId, id))
			.orderBy(sql`${claimLetters.requestedAt} desc`)
			.limit(1);
		if (!row) throw new Error("No letter");
		return row;
	}
	const checkOf = async ({ id }: Claim) => {
		const [check] = await db
			.select({ status: claimChecks.status })
			.from(claimChecks)
			.where(and(eq(claimChecks.claimId, id), eq(claimChecks.method, "letter")));
		return check?.status ?? null;
	};
	const statusOf = async ({ id }: Claim) => {
		const [row] = await db
			.select({ status: claims.status, contest: claims.contest })
			.from(claims)
			.where(eq(claims.id, id));
		return row;
	};

	/** Prints the day's letters, and returns the one of this claim. */
	async function print(of: Claim, by = admin) {
		const row = await rowOf(of);
		const day = todayInParis(row.requestedAt.getTime());
		const { letters } = await printLetters(db, { day, adminId: by, nowMs: now });
		return letters.find((letter) => letter.reference === letterReference(row.id)) ?? null;
	}

	/** Asked for, printed and posted: returns the code as the letter carries it. */
	async function post(of: Claim) {
		await ask(of);
		const letter = await print(of);
		if (!letter) throw new Error("Not printed");
		await as(admin).letters.markSent({ ids: [(await rowOf(of)).id] });
		return letter.code;
	}
	/** A well-formed code that is not this one. */
	const wrong = (code: string) => (code.startsWith("A") ? "C" : "A") + code.slice(1);

	beforeAll(async () => {
		db = createDb({ url: await isolated.create(), max: 4 });
		request.db = db;
		admin = await person("admin", true);
	});
	beforeEach(async () => {
		now = Date.now();
		mails.length = 0;
		request.current = null;
		vi.stubEnv("APP_URL", "https://apercura.example");
		vi.stubEnv("FEATURE_CLAIM_BY_POST", "true");
		vi.stubEnv("FEATURE_STRUCTURES", "true");
		// No test inherits the letters of another: the queue and the job read them all.
		await db.delete(claimLetters);
	});
	afterEach(() => {
		vi.unstubAllEnvs();
		resetPlatformKeyring();
	});
	afterAll(async () => {
		await db?.$client.end();
		await isolated.drop();
	});

	describe("asking for a letter", () => {
		it("writes to the register's address, and shows no code to anyone", async () => {
			const target = await page();
			const own = await claimOf(target);
			expect((await as(own.claimant).claims.get({ claimId: own.id })).methods).toContain("letter");
			expect(await view(own)).toMatchObject({
				address: {
					recipient: "Zoë Martin",
					lines: ["Cabinet Exemple", "1 rue de l’Exemple", "75001 Exempleville"],
				},
				letter: null,
				limitReached: false,
			});
			await ask(own);
			const seen = await view(own);
			expect(seen.letter).toMatchObject({
				status: "requested",
				canType: false,
				attemptsLeft: LETTER_CODE_ATTEMPTS,
			});
			expect(await checkOf(own)).toBe("pending");

			const letter = await print(own);
			const row = await rowOf(own);
			const code = letter?.code ?? "";
			expect(code).toMatch(/^[A-Z0-9]{8}$/);
			// Neither the database in clear nor what a page receives.
			expect(JSON.stringify(row)).not.toContain(code);
			const queue = await as(admin).letters.queue();
			for (const said of [seen, await view(own), queue]) {
				const text = JSON.stringify(said);
				expect(text).not.toContain(code);
				expect(text).not.toContain(row.codeHash);
				expect(text).not.toContain(row.codeEnc);
			}
		});

		it("needs a second factor, and one's own claim", async () => {
			const own = await claimOf(await page());
			const other = await person("other");
			expect(await codeOf(as(own.claimant, false).letters.request({ claimId: own.id }))).toBe(
				"MFA_REQUIRED",
			);
			for (const call of [
				() => as(other).letters.get({ claimId: own.id }),
				() => as(other).letters.request({ claimId: own.id }),
				() => as(other).letters.giveUp({ claimId: own.id }),
				() => as(other).letters.redeem({ claimId: own.id, code: "ACDEFGHJ" }),
			]) {
				expect(await codeOf(call())).toBe("NOT_FOUND");
			}
		});

		it("is not offered without a whole address, in a hospital, or at a place the owner added", async () => {
			for (const target of [
				await page({ street: null }),
				await page({ kind: "hospital" }),
				await page({ source: "owner" }),
			]) {
				const own = await claimOf(target);
				expect((await view(own)).address).toBeNull();
				expect((await as(own.claimant).claims.get({ claimId: own.id })).methods).not.toContain(
					"letter",
				);
				expect(await codeOf(ask(own))).toBe("METHOD_UNAVAILABLE");
			}
		});

		it("goes one at a time, two requests at once included", async () => {
			const own = await claimOf(await page());
			const answers = await Promise.all([codeOf(ask(own)), codeOf(ask(own))]);
			expect(answers.sort()).toEqual(["LETTER_PENDING", "OK"]);
			expect(await codeOf(ask(own))).toBe("LETTER_PENDING");
			// Given up before it was posted: it counts for nothing, and another can be asked for.
			await as(own.claimant).letters.giveUp({ claimId: own.id });
			expect(await checkOf(own)).toBeNull();
			expect((await view(own)).letter).toMatchObject({
				status: "cancelled",
				cancelReason: "claimant",
			});
			expect(await codeOf(ask(own))).toBe("OK");
		});

		it("stops at three letters a year for a page, whoever asks", async () => {
			const target = await page();
			const own = await claimOf(target);
			for (let count = 0; count < 3; count += 1) {
				await post(own);
				await as(admin).letters.stop({ id: (await rowOf(own)).id, outcome: "returned" });
				now += DAY;
			}
			expect((await view(own)).limitReached).toBe(true);
			expect(await codeOf(ask(own))).toBe("LETTER_LIMIT");
			expect(await codeOf(ask(await claimOf(target)))).toBe("LETTER_LIMIT");
			now += 366 * DAY;
			expect(await codeOf(ask(own))).toBe("OK");
		});

		it("stops at five letters a year for an account, whatever the pages", async () => {
			const claimant = await person("claimant");
			for (let count = 0; count < 5; count += 1) await ask(await claimOf(await page(), claimant));
			expect(await codeOf(ask(await claimOf(await page(), claimant)))).toBe("LETTER_LIMIT");
		});

		it("is refused to a frozen account", async () => {
			const own = await claimOf(await page());
			await db.update(user).set({ frozenAt: new Date() }).where(eq(user.id, own.claimant));
			expect(
				await codeOf(requestLetter(db, { claimId: own.id, userId: own.claimant, nowMs: now })),
			).toBe("FROZEN");
		});

		it("marks the letter sent at once when a postal service says so", async () => {
			const own = await claimOf(await page());
			await requestLetter(
				db,
				{ claimId: own.id, userId: own.claimant, nowMs: now },
				{ id: "synthetic", submit: async () => "sent" },
			);
			expect(await rowOf(own)).toMatchObject({ status: "sent", codeEnc: null });
			expect((await view(own)).letter?.canType).toBe(true);
		});
	});

	describe("the administrators' queue", () => {
		it("is theirs alone, and never a letter of their own claim", async () => {
			const claimant = await person("claimant");
			const id = "0b6f6f5e-4d1c-4c55-9a57-3a2f7d8e9c10";
			for (const call of [
				() => as(claimant).letters.queue(),
				() => as(claimant).letters.markSent({ ids: [id] }),
				() => as(claimant).letters.stop({ id, outcome: "cancelled" }),
			]) {
				expect(await codeOf(call())).toBe("FORBIDDEN");
			}

			const judge = await person("judge", true);
			const own = await claimOf(await page(), judge);
			await ask(own);
			const row = await rowOf(own);
			const [day] = (await as(judge).letters.queue()).days;
			expect(day?.letters).toMatchObject([{ id: row.id, own: true }]);
			expect(await print(own, judge)).toBeNull();
			expect(await codeOf(as(judge).letters.stop({ id: row.id, outcome: "cancelled" }))).toBe(
				"NOT_FOUND",
			);
			expect(await print(own, admin)).not.toBeNull();
			expect(await as(judge).letters.markSent({ ids: [row.id] })).toEqual({ sent: 0 });
			expect(await as(admin).letters.markSent({ ids: [row.id] })).toEqual({ sent: 1 });
		});

		it("groups the letters by day in Paris, prints them twice alike, then posts them", async () => {
			// Half past midnight in Paris is still the day before in UTC.
			now = Date.parse("2027-01-14T23:30:00Z");
			const first = await claimOf(await page());
			await ask(first);
			now += DAY;
			const second = await claimOf(await page());
			await ask(second);
			const { days, sent } = await as(admin).letters.queue();
			expect(days.map(({ day, letters }) => [day, letters.length])).toEqual([
				["2027-01-15", 1],
				["2027-01-16", 1],
			]);
			expect(sent).toEqual([]);

			const firstId = (await rowOf(first)).id;
			// Nothing on paper yet: nothing can have left, nor come back.
			expect(await as(admin).letters.markSent({ ids: [firstId] })).toEqual({ sent: 0 });
			expect(await codeOf(as(admin).letters.stop({ id: firstId, outcome: "returned" }))).toBe(
				"METHOD_UNAVAILABLE",
			);
			const printed = await print(first);
			const printedAt = (await rowOf(first)).printedAt;
			now += DAY;
			expect((await print(first))?.code).toBe(printed?.code);
			expect((await rowOf(first)).printedAt).toEqual(printedAt);
			expect((await rowOf(second)).printedAt).toBeNull();

			expect(await as(admin).letters.markSent({ ids: [firstId] })).toEqual({ sent: 1 });
			expect(await as(admin).letters.markSent({ ids: [firstId] })).toEqual({ sent: 0 });
			const row = await rowOf(first);
			expect(row).toMatchObject({ status: "sent", codeEnc: null, handledBy: admin });
			expect(row.expiresAt?.getTime()).toBe(now + 30 * DAY);
			expect(await print(first)).toBeNull();
			expect(mails).toMatchObject([
				{ to: `${first.claimant}@example.test`, kind: "claimLetterSent" },
			]);

			const audit = await db.$client<{ action: string; n: number }[]>`
				SELECT action, count(*)::integer AS n FROM directory.platform_audit_events
				WHERE subject_id = ${firstId} AND actor = ${admin} GROUP BY action ORDER BY action
			`;
			expect([...audit].map(({ action, n }) => [action, n])).toEqual([
				["claim_letter.print", 2],
				["claim_letter.sent", 1],
			]);
		});

		it("says a letter came back, whose code then opens nothing", async () => {
			const own = await claimOf(await page());
			const code = await post(own);
			mails.length = 0;
			await as(admin).letters.stop({ id: (await rowOf(own)).id, outcome: "returned" });
			expect(await rowOf(own)).toMatchObject({ status: "returned", codeHash: null, codeEnc: null });
			expect(await checkOf(own)).toBe("failed");
			expect(mails.map((mail) => mail.kind)).toEqual(["claimLetterReturned"]);
			expect(await codeOf(type(own, code))).toBe("METHOD_UNAVAILABLE");
			expect((await statusOf(own))?.status).toBe("open");
		});

		it("gives the day's file to an administrator with a second factor only", async () => {
			const own = await claimOf(await page());
			await ask(own);
			const day = todayInParis(now);
			const get = (userId: string | null, options: { day?: string; mfa?: boolean } = {}) => {
				request.current = userId ? sessionOf(userId, options.mfa ?? true) : null;
				return GET(new Request("https://apercura.example/api/admin/claim-letters"), {
					params: Promise.resolve({ day: options.day ?? day }),
				});
			};
			expect((await get(null)).status).toBe(401);
			expect((await get(admin, { mfa: false })).status).toBe(403);
			expect((await get(own.claimant)).status).toBe(403);
			expect((await rowOf(own)).printedAt).toBeNull();
			expect((await get(admin, { day: "2020-01-01" })).status).toBe(404);
			expect((await get(admin, { day: "yesterday" })).status).toBe(404);

			const file = await get(admin);
			expect(file.status).toBe(200);
			expect(file.headers.get("content-type")).toBe("application/pdf");
			expect(file.headers.get("cache-control")).toContain("no-store");
			const text = pdfText(new Uint8Array(await file.arrayBuffer()));
			const letter = await print(own);
			expect(text).toContain(formatLetterCode(letter?.code ?? ""));
			expect(text).toContain("75001 Exempleville");
			expect(text).toContain("apercura.example/");

			vi.stubEnv("FEATURE_CLAIM_BY_POST", "false");
			expect((await get(admin)).status).toBe(404);
		});
	});

	describe("the code", () => {
		it("verifies the claim once, as the registry email does", async () => {
			const target = await page();
			const own = await claimOf(target);
			const code = await post(own);
			expect(await claimAwaitingCode(db, own.claimant)).toBe(own.id);
			mails.length = 0;
			// As people type it.
			const typed = ` ${formatLetterCode(code).toLowerCase()} `;
			expect(await type(own, typed)).toEqual({ verified: true });
			expect(await rowOf(own)).toMatchObject({ status: "used", codeHash: null, codeEnc: null });
			expect(await checkOf(own)).toBe("passed");
			expect(await statusOf(own)).toMatchObject({ status: "verified" });
			const [row] = await db.select().from(practitioners).where(eq(practitioners.id, target.id));
			expect(row?.claimStatus).toBe("claimed");
			const [verified] = await db.select().from(claims).where(eq(claims.id, own.id));
			expect(
				((verified?.bookingOpensAt?.getTime() ?? 0) - (verified?.verifiedAt?.getTime() ?? 0)) / DAY,
			).toBe(7);
			expect(mails.map((mail) => mail.kind)).toEqual(["claimVerified"]);
			expect(await codeOf(type(own, code))).toBe("NOT_OPEN");
			expect(await claimAwaitingCode(db, own.claimant)).toBeNull();
		});

		it("cannot be typed before its letter is printed", async () => {
			const own = await claimOf(await page());
			await ask(own);
			expect(await codeOf(type(own, "ACDEFGHJ"))).toBe("METHOD_UNAVAILABLE");
			expect((await rowOf(own)).attempts).toBe(0);
		});

		it("bears four wrong answers, and the fifth ends it", async () => {
			const own = await claimOf(await page());
			const code = await post(own);
			for (let attempt = 1; attempt < LETTER_CODE_ATTEMPTS; attempt += 1) {
				expect(await codeOf(type(own, attempt === 1 ? "not a code" : wrong(code)))).toBe(
					"INVALID_CODE",
				);
				expect((await view(own)).letter?.attemptsLeft).toBe(LETTER_CODE_ATTEMPTS - attempt);
			}
			expect(await codeOf(type(own, wrong(code)))).toBe("TOO_MANY_ATTEMPTS");
			expect(await rowOf(own)).toMatchObject({ status: "failed", codeHash: null });
			expect(await codeOf(type(own, code))).toBe("METHOD_UNAVAILABLE");
			expect((await statusOf(own))?.status).toBe("open");
		});

		it("counts every one of several wrong answers sent at once", async () => {
			const own = await claimOf(await page());
			const code = await post(own);
			const answers = await Promise.all(
				Array.from({ length: 8 }, () => codeOf(type(own, wrong(code)))),
			);
			expect(answers.filter((answer) => answer === "INVALID_CODE")).toHaveLength(4);
			expect(answers.filter((answer) => answer === "TOO_MANY_ATTEMPTS")).toHaveLength(1);
			expect((await rowOf(own)).status).toBe("failed");
		});

		it("stops working after 30 days, whether or not the job ran", async () => {
			const own = await claimOf(await page());
			const code = await post(own);
			now += 30 * DAY - 1;
			expect((await view(own)).letter?.canType).toBe(true);
			now += 1;
			expect((await view(own)).letter).toMatchObject({ status: "expired", canType: false });
			expect(await codeOf(type(own, code))).toBe("EXPIRED");
			expect(await rowOf(own)).toMatchObject({ status: "expired", codeHash: null });
			expect(await codeOf(ask(own))).toBe("OK");
		});

		it("is cancelled when the register's address changed, not when it is only respelled", async () => {
			const target = await page();
			const own = await claimOf(target);
			const code = await post(own);
			const move = (street: string) =>
				db.$client`UPDATE directory.sites SET address_line = ${street} WHERE id = ${target.siteId}`;
			await move("1 RUE DE L'EXEMPLE");
			expect(await codeOf(type(own, wrong(code)))).toBe("INVALID_CODE");
			await move("2 rue Nouvelle");
			expect(await codeOf(type(own, code))).toBe("ADDRESS_CHANGED");
			expect(await rowOf(own)).toMatchObject({
				status: "cancelled",
				cancelReason: "address_changed",
				codeHash: null,
			});
			expect((await statusOf(own))?.status).toBe("open");
		});

		it("ends with its claim", async () => {
			const withdrawn = await claimOf(await page());
			const code = await post(withdrawn);
			await claim.withdrawClaim(db, withdrawn.id, withdrawn.claimant);
			expect(await rowOf(withdrawn)).toMatchObject({
				status: "cancelled",
				cancelReason: "claim_closed",
				codeHash: null,
			});
			expect(await codeOf(type(withdrawn, code))).toBe("NOT_OPEN");

			const rejected = await claimOf(await page());
			await ask(rejected);
			await claim.rejectClaim(db, rejected.id, admin, "Synthetic reason");
			expect(await rowOf(rejected)).toMatchObject({ cancelReason: "claim_closed", codeEnc: null });
		});
	});

	describe("two people after one page", () => {
		it("gives it to one of them when both type their code at once", async () => {
			const target = await page();
			const both = [await claimOf(target), await claimOf(target)] as const;
			const codes = [await post(both[0]), await post(both[1])] as const;
			const answers = await Promise.all([type(both[0], codes[0]), type(both[1], codes[1])]);
			expect(answers.map((answer) => answer.verified).sort()).toEqual([false, true]);
			const states = [await statusOf(both[0]), await statusOf(both[1])];
			expect(states.filter((state) => state?.status === "verified")).toHaveLength(1);
			expect(states).toContainEqual({ status: "in_review", contest: true });
		});

		it("sends the second one to an administrator when the page was claimed meanwhile", async () => {
			const target = await page();
			const late = await claimOf(target);
			const code = await post(late);
			const early = await claimOf(target);
			await type(early, await post(early));
			expect(await type(late, code)).toEqual({ verified: false });
			expect(await statusOf(late)).toEqual({ status: "in_review", contest: true });
			expect((await as(admin).admin.claims.queue()).map((item) => item.id)).toContain(late.id);

			// Decided as any contest: the one who held the page is told, by the same email.
			const approval = await claim.approveClaim(db, late.id, admin, null);
			expect(approval.supersededUserId).toBe(early.claimant);
		});
	});

	describe("a structure", () => {
		it("is written to by its own name; the code stands for the call, and an administrator decides", async () => {
			const target = await page({ structure: true, kind: "health_center", source: "finess" });
			const claimant = await person("claimant");
			expect(await as(claimant).structures.preview({ finess: target.ref })).toMatchObject({
				claimable: true,
				byPost: true,
			});
			const { id } = await as(claimant).structures.startClaim({ finess: target.ref });
			const own = { id, claimant };
			const code = await post(own);
			const row = await rowOf(own);
			expect(row.recipient).toMatch(/^Centre de Santé Exemple/);
			expect(row.addressLines).toEqual(["1 rue de l’Exemple", "75001 Exempleville"]);
			// The address proves the place, not who may act for it.
			expect(await type(own, code)).toEqual({ verified: false });
			expect(await checkOf(own)).toBe("passed");
			expect(await statusOf(own)).toEqual({ status: "open", contest: false });
			expect(await codeOf(claim.submitClaim(db, id, claimant))).toBe("NOT_SUBMITTABLE");
			expect(await codeOf(claim.approveClaim(db, id, admin, null))).toBe("NOT_APPROVABLE");

			await claim.addClaimDocument(db, memoryDriver(), {
				claimId: id,
				userId: claimant,
				kind: "structure_mandate",
				bytes: Buffer.from("%PDF-1.4\n% synthetic mandate\n%%EOF\n"),
			});
			await claim.submitClaim(db, id, claimant);
			expect(await claim.evaluateClaim(db, id)).toBeNull();
			expect(await statusOf(own)).toEqual({ status: "in_review", contest: false });
			expect(await claim.approveClaim(db, id, admin, null)).toMatchObject({
				isStructure: true,
				via: "review",
			});
			expect((await statusOf(own))?.status).toBe("verified");
		});
	});

	describe("what time does", () => {
		const send = (sent: string[]) => async (_db: Database, _letter: unknown, kind: string) => {
			sent.push(kind);
		};

		it("reminds once, a week before the end, then ends the code and forgets the letter", async () => {
			const own = await claimOf(await page());
			await post(own);
			const sent: string[] = [];
			now += 22 * DAY;
			expect(await runClaimLetters(db, now, send(sent))).toMatchObject({ reminded: 0 });
			now += DAY;
			// An email that fails leaves the reminder to the next run.
			const broken = await runClaimLetters(db, now, async () => {
				throw new Error("Synthetic failure");
			});
			expect(broken).toMatchObject({ reminded: 0 });
			expect(await runClaimLetters(db, now, send(sent))).toMatchObject({ reminded: 1 });
			expect(await runClaimLetters(db, now, send(sent))).toMatchObject({ reminded: 0 });
			expect(sent).toEqual(["claimLetterReminder"]);

			now += 7 * DAY;
			expect(await runClaimLetters(db, now, send(sent))).toMatchObject({ expired: 1, purged: 0 });
			expect(await rowOf(own)).toMatchObject({ status: "expired", codeHash: null });
			expect(await checkOf(own)).toBe("failed");
			now += 367 * DAY;
			expect(await runClaimLetters(db, now, send(sent))).toMatchObject({ purged: 1 });
			expect(sent).toHaveLength(1);
		});

		it("cancels a letter not printed yet whose address left the register, and says so", async () => {
			const target = await page();
			const own = await claimOf(target);
			await ask(own);
			await db.$client`UPDATE directory.activities SET removed_at = now() WHERE practitioner_id = ${target.id}`;
			expect(await runClaimLetters(db, now)).toMatchObject({ moved: 1 });
			expect((await view(own)).letter).toMatchObject({
				status: "cancelled",
				cancelReason: "address_changed",
			});
			expect(mails.map((mail) => mail.kind)).toEqual(["claimLetterCancelled"]);
		});

		it("still ends the codes once the feature is off, and reminds nobody", async () => {
			const own = await claimOf(await page());
			await post(own);
			vi.stubEnv("FEATURE_CLAIM_BY_POST", "false");
			const sent: string[] = [];
			now += 25 * DAY;
			expect(await runClaimLetters(db, now, send(sent))).toMatchObject({ reminded: 0 });
			now += 5 * DAY;
			expect(await runClaimLetters(db, now, send(sent))).toMatchObject({ expired: 1 });
			expect(sent).toEqual([]);
		});
	});

	it("is in the account's export without its code, and goes with the account", async () => {
		const own = await claimOf(await page());
		const code = await post(own);
		const { codeHash } = await rowOf(own);
		const file = JSON.stringify(await exportAccount(db, own.claimant));
		expect(file).toContain("75001 Exempleville");
		expect(file).not.toContain(code);
		expect(file).not.toContain(codeHash);
		await deleteAccount(db, memoryDriver(), { userId: own.claimant, practices: {} });
		expect(await db.select().from(claimLetters)).toEqual([]);
	});

	it("can still be printed after a key rotation", async () => {
		const own = await claimOf(await page());
		await ask(own);
		const before = await print(own);
		vi.stubEnv("ENCRYPTION_KEYS", `${keyOne},2:${randomBytes(32).toString("base64")}`);
		vi.stubEnv("ENCRYPTION_ACTIVE_KEY", "2");
		resetPlatformKeyring();
		expect((await rotateKeys(db, null)).texts).toBe(1);
		expect((await rotateKeys(db, null)).texts).toBe(0);
		expect((await print(own))?.code).toBe(before?.code);
	});

	it("does not exist with the feature off", async () => {
		const own = await claimOf(await page());
		vi.stubEnv("FEATURE_CLAIM_BY_POST", "false");
		for (const call of [
			() => view(own),
			() => ask(own),
			() => type(own, "ACDEFGHJ"),
			() => as(own.claimant).letters.giveUp({ claimId: own.id }),
			() => as(admin).letters.queue(),
			() => as(admin).letters.markSent({ ids: [own.id] }),
			() => as(admin).letters.stop({ id: own.id, outcome: "cancelled" }),
		]) {
			expect(await codeOf(call())).toBe("CLAIM_BY_POST_DISABLED");
		}
		expect((await as(own.claimant).claims.get({ claimId: own.id })).methods).not.toContain(
			"letter",
		);
	});
});
