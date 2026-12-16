/**
 * A town's frame against a real, migrated database of its own (DATABASE_URL_TEST): that it prints
 * the figures of the town's page and the pharmacies on duty as the market's pages may, its
 * redirects and 404s, and the snippets the builder gives for a place. Synthetic rows only;
 * skipped when the variable is unset.
 */
import { createTranslator } from "next-intl";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { messagesFor } from "~/i18n/catalogs";
import type { Locale } from "~/i18n/locales";
import { isolatedDatabase } from "~/test/isolated-database";

vi.mock("next/cache", () => ({ cacheLife: () => {}, cacheTag: () => {} }));
vi.mock("next-intl/server", () => ({
	getTranslations: async ({ locale, namespace }: { locale: Locale; namespace: string }) =>
		createTranslator({ locale, messages: messagesFor(locale), namespace: namespace as never }),
}));

const url = process.env.DATABASE_URL_TEST;

describe.skipIf(!url)("a town's frame (database)", () => {
	const isolated = isolatedDatabase("town_widget");
	const ids: Record<string, number> = {};
	let sql: ReturnType<typeof postgres>;

	const place = async (
		slug: string,
		row: { country?: string; kind?: string; code: string; name: string; department: string },
	) => {
		const [inserted] = await sql<{ id: number }[]>`
			INSERT INTO directory.places (country, kind, code, name, slug, department_code)
			VALUES (${row.country ?? "FR"}, ${row.kind ?? "commune"}, ${row.code}, ${row.name}, ${slug},
				${row.department})
			RETURNING id
		`;
		ids[slug] = inserted?.id ?? 0;
	};

	/** The read models of a place's page: its lists and its total. */
	const listed = async (slug: string, country: string, lists: Record<string, number>) => {
		const id = ids[slug] ?? 0;
		for (const [listing, count] of Object.entries(lists)) {
			await sql`
				INSERT INTO directory.landing_pages (key, listing_slug, place_id, practitioner_count,
					payload, indexable, content_hash, country)
				VALUES (${`${listing}:${id}`}, ${listing}, ${id}, ${count}, '{}', true, '-', ${country})
			`;
		}
		const total = Object.values(lists).reduce((sum, count) => sum + count, 0);
		await sql`
			INSERT INTO directory.place_counts (key, country, place_id, practitioner_count)
			VALUES (${String(id)}, ${country}, ${id}, ${total})
		`;
	};

	const frame = async (path: string, now?: string) => {
		const [, segment = "", , , dept = "", commune] = path.split(/[/?]/);
		const locale = { cy: "el-CY", at: "de-AT" }[segment] ?? segment;
		const request = new Request(`https://apercura.example${path}`, {
			headers: now ? { "x-apercura-duty-now": now } : {},
		});
		const response = commune
			? await (await import("~/app/[locale]/widget/commune/[dept]/[commune]/route")).GET(request, {
					params: Promise.resolve({ locale, dept, commune }),
				})
			: await (await import("~/app/[locale]/widget/commune/[dept]/route")).GET(request, {
					params: Promise.resolve({ locale, dept }),
				});
		return {
			status: response.status,
			location: response.headers.get("location"),
			html: await response.text(),
		};
	};

	beforeAll(async () => {
		vi.stubEnv("APP_URL", "https://apercura.example");
		vi.stubEnv("DUTY_TEST_NOW", "2026-12-14T16:00:00Z");
		const database = await isolated.create();
		vi.stubEnv("DATABASE_URL", database);
		sql = postgres(database, { max: 1, onnotice: () => {} });
		await place("75-paris", { kind: "department", code: "75", name: "Paris", department: "75" });
		await place("paris", { code: "75056", name: "Paris", department: "75" });
		await place("69-rhone", { kind: "department", code: "69", name: "Rhône", department: "69" });
		await place("exempleville", { code: "69901", name: "Exempleville", department: "69" });
		await place("videville", { code: "69902", name: "Videville", department: "69" });
		await sql`
			INSERT INTO directory.place_slug_aliases (place_id, department_code, slug)
			VALUES (${ids.exempleville ?? 0}, '69', 'exempleville-ancienne')
		`;
		await listed("75-paris", "FR", { "medecin-generaliste": 12 });
		await listed("69-rhone", "FR", { "medecin-generaliste": 5 });
		await listed("exempleville", "FR", { "medecin-generaliste": 2, dentiste: 1 });

		await place("wien", {
			country: "AT",
			kind: "department",
			code: "9",
			name: "Wien",
			department: "9",
		});
		const cy = { country: "CY", department: "1" };
		await place("eparchia-paradeigma", { ...cy, kind: "department", code: "1", name: "Δοκιμή" });
		await place("poli", { ...cy, code: "1901", name: "Πόλη" });
		const [run] = await sql<{ id: number }[]>`
			INSERT INTO directory.etl_runs (source, status, scope)
			VALUES ('cy-diimereyonta', 'success', '{}'::jsonb) RETURNING id
		`;
		await sql`
			INSERT INTO directory.pharmacy_duty (country, source, source_key, place_id, name, address,
				phone_public, starts_at, ends_at, kind, fetched_at, run_id)
			VALUES ('CY', 'cy-diimereyonta', '1', ${ids.poli ?? 0}, 'Φαρμακείο Παράδειγμα',
				'Οδός Παραδείγματος 1, Πόλη', '+35722000101', '2026-12-14T11:30:00Z',
				'2026-12-14T20:00:00Z', 'night', '2026-12-14T09:00:00Z', ${run?.id ?? 0})
		`;
	}, 120_000);

	afterAll(async () => {
		await sql?.end();
		const { getSql } = await import("~/server/db");
		await getSql().end();
		await isolated.drop();
		vi.unstubAllEnvs();
	}, 60_000);

	it("counts a town's lists as its page does, each linked to its own", async () => {
		const { status, html } = await frame("/fr/widget/commune/69-rhone/exempleville?theme=light");
		expect(status).toBe(200);
		expect(html).toContain("<h1>Professionnels de santé à Exempleville (69)</h1>");
		expect(html).toContain(
			'href="https://apercura.example/fr/medecin-generaliste/69-rhone/exempleville" target="_blank"',
		);
		expect(html).toContain('href="https://apercura.example/fr/annuaire/69-rhone/exempleville"');
		expect(html).toContain("Annuaire Santé (ANS)");
		expect(html).not.toMatch(/<script|<form|<input|cookie/i);
	});

	it("says who to ask, never who is on duty, where no rota is read", async () => {
		const { html } = await frame("/fr/widget/commune/69-rhone/exempleville");
		expect(html).toContain("Apercura ne reçoit pas le tableau de garde");
		expect(html).toContain('href="tel:15"');
		expect(html).toContain('href="tel:112"');
		// Austria has no page of a place: its frame says what the market's says.
		const vienna = await frame("/at/widget/commune/wien");
		expect(vienna.html).toContain(
			'href="https://apercura.example/at/apotheken-notdienst" target="_blank"',
		);
	});

	it("gives the pharmacies on duty at the time of the request where a rota is read", async () => {
		const path = "/cy/widget/commune/eparchia-paradeigma/poli";
		const { html } = await frame(path);
		expect(html).toContain("Φαρμακείο Παράδειγμα");
		expect(html).toContain('href="tel:+35722000101"');
		expect(html).toContain("Οδός Παραδείγματος 1, Πόλη");
		expect(html).toContain("22:00");
		const before = await frame(path, "2026-12-14T08:00:00Z");
		expect(before.html).not.toContain("Φαρμακείο Παράδειγμα");
		expect(before.html).toContain("13:30");
	});

	it("says that a town has no practitioner, and leads to the department", async () => {
		const { status, html } = await frame("/fr/widget/commune/69-rhone/videville");
		expect(status).toBe(200);
		expect(html).toContain("ne recense ici aucun professionnel");
		expect(html).toContain('class="link" href="https://apercura.example/fr/annuaire/69-rhone"');
		// Its own page is a 404.
		expect(html).not.toContain("/fr/annuaire/69-rhone/videville");
		// Nor has its department one, where nobody is listed there either.
		const alone = await frame("/cy/widget/commune/eparchia-paradeigma/poli");
		expect(alone.html).toContain('class="link" href="https://apercura.example/cy/');
	});

	it("moves with the town's page, its theme kept", async () => {
		const city = await frame("/fr/widget/commune/75-paris/paris?theme=dark");
		expect(city.status).toBe(308);
		expect(city.location).toBe("/fr/widget/commune/75-paris?theme=dark");
		const renamed = await frame("/fr/widget/commune/69-rhone/exempleville-ancienne");
		expect(renamed.location).toBe("/fr/widget/commune/69-rhone/exempleville");
	});

	it("answers a neutral 404 for a place it does not know", async () => {
		for (const path of [
			"/fr/widget/commune/69-rhone/inconnue",
			"/fr/widget/commune/69-inconnu",
			"/fr/widget/commune/rhone",
			"/fr/widget/commune/69-rhone/12",
			"/at/widget/commune/69-rhone",
		]) {
			const { status, html } = await frame(path);
			expect(status, path).toBe(404);
			expect(html, path).not.toMatch(/<a |Rh[oô]ne/);
		}
	});

	it("gives the snippets of a place, in a language of its market", async () => {
		const { readTownEmbed } = await import("./town-widget");
		const embed = await readTownEmbed("en", ids.exempleville ?? 0);
		expect(embed?.frames.dark).toContain(
			'src="https://apercura.example/fr-en/widget/commune/69-rhone/exempleville?theme=dark"',
		);
		expect(embed?.link).toBe(
			`<a href="https://apercura.example/fr-en/directory/69-rhone/exempleville">${embed?.title}</a>`,
		);
		// Paris's page is its department's.
		expect((await readTownEmbed("fr", ids.paris ?? 0))?.frames.light).toContain(
			'src="https://apercura.example/fr/widget/commune/75-paris?theme=light"',
		);
		// A town without a page: the link opens the frame.
		expect((await readTownEmbed("fr", ids.videville ?? 0))?.link).toContain(
			'href="https://apercura.example/fr/widget/commune/69-rhone/videville"',
		);
		expect(await readTownEmbed("fr", ids.poli ?? 0)).toBeNull();
		expect(await readTownEmbed("fr", 2_000_000_000)).toBeNull();
	});
});
