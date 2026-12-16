/**
 * Practice sites against a real, migrated database (DATABASE_URL_TEST): who may make one, two
 * owners wanting one address, what a visitor reads, everything that takes a site down, and what the
 * account export, the closure and the deletion make of it. Synthetic data only; skipped when the
 * variable is unset.
 */
import { randomBytes } from "node:crypto";
import { createDb, type Database } from "@apercura/db";
import { member, organization, practitionerProfiles, user } from "@apercura/db/schema";
import { createTranslator } from "next-intl";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { messagesFor } from "~/i18n/catalogs";
import { isolatedDatabase } from "~/test/isolated-database";

vi.mock("next/cache", () => ({ cacheLife: () => {}, cacheTag: () => {}, revalidateTag: () => {} }));
vi.mock("next/server", async (original) => ({
	...(await original<typeof import("next/server")>()),
	connection: async () => {},
}));
vi.mock("next-intl/server", () => ({
	getTranslations: async ({ locale, namespace }: { locale: "fr"; namespace: string }) =>
		createTranslator({ locale, messages: messagesFor(locale), namespace: namespace as never }),
}));
/** The signed-in account of the route handlers, by a test header. */
vi.mock("../auth/session", () => ({
	getSessionFor: async (headers: Headers) => {
		const id = headers.get("x-test-user");
		return id
			? {
					user: { id },
					session: { mfaVerifiedAt: headers.has("x-test-no-mfa") ? null : new Date() },
				}
			: null;
	},
}));

const url = process.env.DATABASE_URL_TEST;

process.env.FEATURE_PRACTICE_SITES = "true";
process.env.PRACTICE_SITE_DOMAIN = "sites.example.org";
process.env.APP_URL = "https://apercura.example";
process.env.ENCRYPTION_KEYS = `1:${randomBytes(32).toString("base64")}`;
process.env.ENCRYPTION_ACTIVE_KEY = "1";
process.env.S3_ENDPOINT = "http://storage.invalid";
process.env.S3_BUCKET = "test";
process.env.S3_ACCESS_KEY_ID = "test";
process.env.S3_SECRET_ACCESS_KEY = "test";

describe.skipIf(!url)("practice sites (database)", { timeout: 30_000 }, async () => {
	const { defaultPracticeSiteSections } = await import("@apercura/core/practice-site");
	const { createCallerFactory, createTRPCRouter } = await import("~/trpc/init");
	const { practiceSiteRouter } = await import("~/trpc/routers/practice-site");
	const { deleteAccount, exportAccount } = await import("../account/service");
	const { closeOrganization } = await import("../booking/closure");
	const { setOwnerRemoval } = await import("../gdpr/service");
	const { refreshPractitioners } = await import("../refresh");
	const { memoryDriver, setStorage } = await import("../storage");
	const site = await import("~/app/site/[slug]/[[...path]]/route");
	const preview = await import("~/app/api/pro/site/[organizationId]/preview/[[...path]]/route");
	const archive = await import("~/app/api/pro/site/[organizationId]/export/route");

	const createCaller = createCallerFactory(createTRPCRouter({ practiceSite: practiceSiteRouter }));
	const storage = memoryDriver();
	const isolated = isolatedDatabase("practice_sites");
	let db: Database;
	let next = 0;

	/** A claimed and published page at one office, its owner, a colleague and an assistant. */
	async function practice({ published = true } = {}) {
		next += 1;
		const number = next;
		const label = `site-${number}`;
		const sql = db.$client;
		const [owner, colleague, assistant] = ["owner", "colleague", "assistant"].map(
			(role) => `${label}-${role}`,
		) as [string, string, string];
		await db.insert(user).values(
			[owner, colleague, assistant].map((id) => ({
				id,
				name: id,
				email: `${id}@example.test`,
				emailVerified: true,
			})),
		);
		await db.insert(organization).values({ id: label, name: `Cabinet ${number}`, slug: label });
		await db.insert(member).values([
			{ id: `${label}-m1`, organizationId: label, userId: owner, role: "owner" },
			{ id: `${label}-m2`, organizationId: label, userId: colleague, role: "practitioner" },
			{ id: `${label}-m3`, organizationId: label, userId: assistant, role: "assistant" },
		]);
		const [place] = await sql<{ id: number }[]>`
			INSERT INTO directory.places (kind, code, name, slug, department_code)
			VALUES ('commune', ${`P${number}`}, 'Exempleville', ${`exempleville-${number}`}, '75')
			RETURNING id
		`;
		const [person] = await sql<{ id: number }[]>`
			INSERT INTO directory.practitioners (national_id, first_name, last_name, first_name_source,
				last_name_source, profession_code, listing_slug, slug, primary_place_id, claim_status,
				owner_org_id)
			VALUES (${`SITE${number}`}, 'Camille', ${`Exemple${number}`}, 'CAMILLE', ${`EXEMPLE${number}`}, '10',
				'medecin-generaliste', ${`camille-exemple-${number}`}, ${place?.id ?? 0}, 'claimed', ${label})
			RETURNING id
		`;
		const id = person?.id ?? 0;
		const [office] = await sql<{ id: number }[]>`
			INSERT INTO directory.sites (source, source_key, kind, name, address_line, postcode, place_id,
				phone)
			VALUES ('owner', ${label}, 'office', 'Cabinet Exemple', '1 rue de l’Exemple', '99999',
				${place?.id ?? 0}, '+33100000000')
			RETURNING id
		`;
		await sql`
			INSERT INTO directory.activities (practitioner_id, site_id, source, source_key, practice_kind,
				is_primary)
			VALUES (${id}, ${office?.id ?? 0}, 'owner', ${label}, 'office', true)
		`;
		const photoKey = `photos/${label}.webp`;
		await storage.put(photoKey, new TextEncoder().encode("photo"), "image/webp");
		await db.insert(practitionerProfiles).values({
			practitionerId: id,
			bio: "Médecine générale & suivi <3",
			photoKey,
			languages: ["fr", "en"],
			fees: { items: [{ label: "Consultation", amount: 30 }] },
			paymentMethods: ["card"],
			publishedAt: published ? new Date() : null,
		});
		await sql`
			INSERT INTO directory.practitioner_opening_hours (practitioner_id, site_id, hours)
			VALUES (${id}, ${office?.id ?? 0}, ${JSON.stringify({ "1": [{ start: "09:00", end: "12:30" }] })}::jsonb)
		`;
		await refreshPractitioners(sql, [id]);
		return {
			id,
			organizationId: label,
			owner,
			colleague,
			assistant,
			slug: `cabinet-${number}`,
			number,
		};
	}
	type Practice = Awaited<ReturnType<typeof practice>>;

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
		}).practiceSite;
	const codeOf = (promise: Promise<unknown>) =>
		promise.then(
			() => "OK",
			(error: { code?: string; message: string }) =>
				/^[A-Z_]+$/.test(error.message) ? error.message : (error.code ?? "ERROR"),
		);
	const values = (of: Practice, patch: Record<string, unknown> = {}) => ({
		organizationId: of.organizationId,
		slug: of.slug,
		theme: "paper" as const,
		sections: defaultPracticeSiteSections(),
		welcome: "Bienvenue au cabinet.",
		legalName: "Camille Exemple",
		legalAddress: "1 rue de l’Exemple\n99999 Exempleville",
		legalSiret: null,
		legalConfirmed: true,
		...patch,
	});
	async function online() {
		const page = await practice();
		await caller(page.owner).save(values(page));
		await caller(page.owner).publish({ organizationId: page.organizationId });
		return page;
	}
	const visit = (slug: string, path?: string[], host = "apercura.example") =>
		site.GET(new Request(`https://${host}/`, { headers: { host } }), {
			params: Promise.resolve({ slug, path }),
		});
	const statusOf = async (slug: string) => (await visit(slug)).status;

	beforeAll(async () => {
		const database = await isolated.create();
		db = createDb({ url: database, max: 10 });
		process.env.DATABASE_URL = database;
		setStorage(storage);
	}, 60_000);

	afterAll(async () => {
		setStorage(undefined);
		await db?.$client.end();
		await isolated.drop();
	});

	it("is the owner's alone, with proposals from the page", async () => {
		const page = await practice();
		const other = await practice();
		const of = { organizationId: page.organizationId };
		for (const stranger of [page.colleague, page.assistant, other.owner]) {
			expect(await codeOf(caller(stranger).get(of)), stranger).toBe("FORBIDDEN");
			expect(await codeOf(caller(stranger).save(values(page))), stranger).toBe("FORBIDDEN");
			expect(await codeOf(caller(stranger).publish(of)), stranger).toBe("FORBIDDEN");
		}
		const data = await caller(page.owner).get(of);
		expect(data).toMatchObject({
			saved: false,
			pagePublished: true,
			publishedAt: null,
			url: null,
			values: {
				slug: `camille-exemple${page.number}`,
				legalAddress: "1 rue de l’Exemple\n99999 Exempleville",
				legalConfirmed: false,
			},
		});
		expect(data.filled).toEqual([
			"presentation",
			"practitioners",
			"hours",
			"fees",
			"languages",
			"access",
			"practical",
		]);
		expect(await codeOf(caller(page.owner).publish(of))).toBe("NOT_FOUND");
		expect(await codeOf(caller(page.owner).unpublish(of))).toBe("NOT_FOUND");
	});

	it("is public once its legal notice is confirmed and its page published", async () => {
		const page = await practice();
		const owner = caller(page.owner);
		const of = { organizationId: page.organizationId };
		await owner.save(values(page, { legalConfirmed: false }));
		expect(await codeOf(owner.publish(of))).toBe("LEGAL_REQUIRED");
		expect(await statusOf(page.slug)).toBe(404);

		await owner.save(values(page));
		expect(await statusOf(page.slug)).toBe(404);
		expect(await owner.publish(of)).toEqual({ url: `https://${page.slug}.sites.example.org/` });
		expect(await statusOf(page.slug)).toBe(200);
		expect(await statusOf(page.slug.toUpperCase())).toBe(200);

		// A public site keeps a confirmed notice; its first publication date does not move.
		expect(await codeOf(owner.save(values(page, { legalConfirmed: false })))).toBe(
			"LEGAL_REQUIRED",
		);
		const { publishedAt } = await owner.get(of);
		await owner.save(values(page, { welcome: "Nouveau texte." }));
		await owner.publish(of);
		expect((await owner.get(of)).publishedAt).toEqual(publishedAt);
		expect(await (await visit(page.slug)).text()).toContain("Nouveau texte.");

		await owner.unpublish(of);
		expect(await statusOf(page.slug)).toBe(404);
		expect((await owner.get(of)).values.welcome).toBe("Nouveau texte.");

		const draft = await practice({ published: false });
		await caller(draft.owner).save(values(draft));
		expect(
			await codeOf(caller(draft.owner).publish({ organizationId: draft.organizationId })),
		).toBe("PAGE_NOT_PUBLISHED");
	});

	it("prints the live page, and gives every file of the site", async () => {
		const page = await online();
		const response = await visit(page.slug);
		const html = await response.text();
		expect(response.headers.get("cache-control")).toBe("private, no-cache");
		expect(response.headers.get("x-robots-tag")).toBe("noindex");
		expect(response.headers.get("set-cookie")).toBeNull();
		expect(response.headers.get("content-security-policy")).toContain("default-src 'none'");
		for (const text of [
			`Camille Exemple${page.number}`,
			"Médecine générale &amp; suivi &lt;3",
			"09:00–12:30",
			"30 €",
			"Français, Anglais",
			"Bienvenue au cabinet.",
		]) {
			expect(html).toContain(text);
		}
		const data = /<script type="application\/ld\+json">(.*?)<\/script>/s.exec(html)?.[1];
		expect(JSON.parse(data ?? "")).toMatchObject({ "@context": "https://schema.org" });

		// A correction of the page is on the site at the next visit.
		await db.$client`UPDATE directory.practitioner_profiles SET bio = 'Texte corrigé'
			WHERE practitioner_id = ${page.id}`;
		await refreshPractitioners(db.$client, [page.id]);
		expect(await (await visit(page.slug)).text()).toContain("Texte corrigé");

		for (const [file, type] of [
			["mentions-legales", "text/html; charset=utf-8"],
			["style.css", "text/css; charset=utf-8"],
			["photo.webp", "image/webp"],
			["allo-latin.woff2", "font/woff2"],
			["allo-latin-ext.woff2", "font/woff2"],
		] as const) {
			const answer = await visit(page.slug, [file]);
			expect(answer.status, file).toBe(200);
			expect(answer.headers.get("content-type"), file).toBe(type);
		}
		for (const path of [["OFL.txt"], ["style.css", "x"], ["robots.txt"], ["not-found"]]) {
			expect((await visit(page.slug, path)).status, path.join("/")).toBe(404);
		}
		expect(await statusOf("www")).toBe(404);
	});

	it("may be found by search engines on its own host only", async () => {
		const page = await online();
		const own = `${page.slug}.sites.example.org`;
		const response = await visit(page.slug, undefined, own);
		const html = await response.text();
		expect(response.headers.get("x-robots-tag")).toBeNull();
		expect(html).toContain(`<link rel="canonical" href="https://${own}/">`);
		expect(html).toContain('href="/mentions-legales"');
		// Another site's host does not lend its address.
		const other = await visit(page.slug, undefined, "autre.sites.example.org");
		expect(other.headers.get("x-robots-tag")).toBe("noindex");
	});

	it("gives an address to one site, even when two owners save at once", async () => {
		const pages = await Promise.all(Array.from({ length: 4 }, () => practice()));
		const results = await Promise.all(
			pages.map((page) => codeOf(caller(page.owner).save(values(page, { slug: "cabinet-voulu" })))),
		);
		expect(results.toSorted()).toEqual(["OK", "SLUG_TAKEN", "SLUG_TAKEN", "SLUG_TAKEN"]);

		// One page has one site, even saved twice at once; changing its address frees the former.
		const winner = pages[results.indexOf("OK")] as Practice;
		await Promise.all([
			caller(winner.owner).save(values(winner)),
			caller(winner.owner).save(values(winner)),
		]);
		const [row] = await db.$client`
			SELECT count(*)::integer AS n FROM directory.practice_sites
			WHERE practitioner_id = ${winner.id}`;
		expect(row?.n).toBe(1);
		const second = pages.find((page) => page !== winner) as Practice;
		expect(await codeOf(caller(second.owner).save(values(second, { slug: "cabinet-voulu" })))).toBe(
			"OK",
		);
	});

	it("goes down with its page, its claim or its owner", async () => {
		const sql = db.$client;
		const down: [string, (page: Practice) => Promise<unknown>][] = [
			[
				"the owner withdraws the page",
				(page) =>
					setOwnerRemoval(db, { practitionerId: page.id, userId: page.owner, removed: true }),
			],
			[
				"the page is withheld while a request is checked",
				(page) => sql`UPDATE directory.practitioners SET withheld_at = now() WHERE id = ${page.id}`,
			],
			[
				"the claim no longer stands",
				(page) =>
					sql`UPDATE directory.practitioners SET claim_status = 'pending' WHERE id = ${page.id}`,
			],
			[
				"the page changes hands",
				async (page) => {
					const other = await practice();
					return sql`UPDATE directory.practitioners SET owner_org_id = ${other.organizationId}
						WHERE id = ${page.id}`;
				},
			],
			[
				"its publisher is no longer the owner",
				(page) =>
					sql`UPDATE directory.member SET role = 'practitioner' WHERE user_id = ${page.owner}`,
			],
			[
				"the page's content is unpublished",
				(page) => sql`UPDATE directory.practitioner_profiles SET published_at = NULL
					WHERE practitioner_id = ${page.id}`,
			],
			[
				"the practice closes",
				(page) =>
					db.transaction((tx) =>
						closeOrganization(tx, {
							organizationId: page.organizationId,
							actor: "user:test",
							nowMs: Date.now(),
						}),
					),
			],
			[
				"the account is deleted, the practice closed",
				(page) =>
					deleteAccount(db, storage, {
						userId: page.owner,
						practices: { [page.organizationId]: { kind: "close" } },
					}),
			],
			[
				"the account is deleted, the practice handed over",
				(page) =>
					deleteAccount(db, storage, {
						userId: page.owner,
						practices: {
							[page.organizationId]: { kind: "transfer", memberUserId: page.colleague },
						},
					}),
			],
		];
		for (const [reason, happen] of down) {
			const page = await online();
			expect(await statusOf(page.slug), reason).toBe(200);
			await happen(page);
			// Neither its pages nor its files, whatever the caches of the page itself hold.
			expect(await statusOf(page.slug), reason).toBe(404);
			expect((await visit(page.slug, ["photo.webp"])).status, reason).toBe(404);
		}
	});

	it("is in the account's export, and deleted with the account", async () => {
		const page = await online();
		const exported = await exportAccount(db, page.owner);
		expect(exported.pages[0]?.site).toMatchObject({
			slug: page.slug,
			welcome: "Bienvenue au cabinet.",
			legal_name: "Camille Exemple",
		});
		expect(JSON.stringify(exported.pages[0]?.site)).not.toContain(page.organizationId);
		await deleteAccount(db, storage, {
			userId: page.owner,
			practices: { [page.organizationId]: { kind: "close" } },
		});
		const [row] = await db.$client`
			SELECT count(*)::integer AS n FROM directory.practice_sites WHERE slug = ${page.slug}`;
		expect(row?.n).toBe(0);
	});

	describe("the preview and the export", () => {
		const ask = (headers: Record<string, string>) =>
			new Request("https://apercura.example/", { headers });
		const previewOf = (page: Practice, headers: Record<string, string>, path?: string[]) =>
			preview.GET(ask(headers), {
				params: Promise.resolve({ organizationId: page.organizationId, path }),
			});
		const exportOf = (page: Practice, headers: Record<string, string>) =>
			archive.GET(ask(headers), {
				params: Promise.resolve({ organizationId: page.organizationId }),
			});

		it("answer the owner alone, with a second factor", async () => {
			const page = await practice();
			await caller(page.owner).save(values(page));
			const other = await practice();
			for (const open of [previewOf, exportOf]) {
				expect((await open(page, {})).status).toBe(401);
				expect((await open(page, { "x-test-user": page.owner, "x-test-no-mfa": "1" })).status).toBe(
					403,
				);
				for (const stranger of [page.colleague, page.assistant, other.owner]) {
					expect((await open(page, { "x-test-user": stranger })).status, stranger).toBe(403);
				}
				expect((await open(other, { "x-test-user": other.owner })).status).toBe(404);
				expect((await open(page, { "x-test-user": page.owner })).status).toBe(200);
			}
			// A draft's preview is a preview, and the site itself stays unknown.
			const html = await (await previewOf(page, { "x-test-user": page.owner })).text();
			expect(html).toContain("personne d’autre que vous");
			expect(html).toContain(`/api/pro/site/${page.organizationId}/preview/style.css`);
			expect(await statusOf(page.slug)).toBe(404);
		});

		it("gives the same archive for the same site, without its host nor any script", async () => {
			const page = await online();
			const headers = { "x-test-user": page.owner };
			const first = await exportOf(page, headers);
			expect(first.headers.get("content-type")).toBe("application/zip");
			expect(first.headers.get("content-disposition")).toBe(
				`attachment; filename="site-${page.slug}.zip"`,
			);
			expect(first.headers.get("cache-control")).toBe("no-store, private");
			const bytes = Buffer.from(await first.arrayBuffer());
			expect(Buffer.from(await (await exportOf(page, headers)).arrayBuffer()).equals(bytes)).toBe(
				true,
			);
			const files = entriesOf(bytes);
			expect([...files.keys()]).toEqual([
				"index.html",
				"mentions-legales.html",
				"style.css",
				"photo.webp",
				"allo-latin.woff2",
				"allo-latin-ext.woff2",
				"OFL.txt",
				"robots.txt",
				"README.txt",
			]);
			for (const name of ["index.html", "mentions-legales.html", "style.css"]) {
				const text = files.get(name) ?? "";
				expect(text, name).not.toMatch(/<script|noindex|\/api\//i);
				const origins = [...text.matchAll(/https?:\/\/[^/"\s]+/g)].map((match) => match[0]);
				expect(
					origins.filter((origin) => origin !== "https://apercura.example"),
					name,
				).toEqual([]);
			}
			expect(files.get("README.txt")).toContain("mentions-legales.html");
		});

		it("refuses an unconfirmed notice, and too many exports", async () => {
			const draft = await practice();
			await caller(draft.owner).save(values(draft, { legalConfirmed: false }));
			const refused = await exportOf(draft, { "x-test-user": draft.owner });
			expect([refused.status, await refused.json()]).toEqual([409, { error: "LEGAL_REQUIRED" }]);

			const page = await online();
			const statuses: number[] = [];
			for (let count = 0; count < 11; count += 1) {
				statuses.push((await exportOf(page, { "x-test-user": page.owner })).status);
			}
			expect(statuses).toEqual([...Array(10).fill(200), 429]);
		});

		it("is not there at all with the feature off", async () => {
			const page = await online();
			process.env.FEATURE_PRACTICE_SITES = "false";
			try {
				const owner = caller(page.owner);
				const of = { organizationId: page.organizationId };
				const calls = [
					owner.get(of),
					owner.save(values(page)),
					owner.publish(of),
					owner.unpublish(of),
				];
				expect(await Promise.all(calls.map(codeOf))).toEqual(Array(4).fill("NOT_FOUND"));
				expect((await previewOf(page, { "x-test-user": page.owner })).status).toBe(404);
				expect((await exportOf(page, { "x-test-user": page.owner })).status).toBe(404);
				await expect(visit(page.slug)).rejects.toThrow("NEXT_HTTP_ERROR_FALLBACK;404");
			} finally {
				process.env.FEATURE_PRACTICE_SITES = "true";
			}
		});
	});
});

/** The files of a stored archive, by name, read from their local headers. */
function entriesOf(bytes: Buffer): Map<string, string> {
	const files = new Map<string, string>();
	for (let offset = 0; bytes.readUInt32LE(offset) === 0x04034b50; ) {
		const size = bytes.readUInt32LE(offset + 18);
		const start = offset + 30 + bytes.readUInt16LE(offset + 26);
		files.set(
			bytes.toString("ascii", offset + 30, start),
			bytes.toString("utf8", start, start + size),
		);
		offset = start + size;
	}
	return files;
}
