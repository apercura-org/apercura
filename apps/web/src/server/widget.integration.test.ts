/**
 * The embedded card against a real, migrated database of its own (DATABASE_URL_TEST): what it
 * prints of a published page, and that a page nobody claimed, not published, withheld or removed
 * answers the same neutral 404 as an unknown one. Synthetic rows only; skipped when the variable
 * is unset.
 */
import { randomUUID } from "node:crypto";
import { createTranslator } from "next-intl";
import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { messagesFor } from "~/i18n/catalogs";
import type { Locale } from "~/i18n/locales";
import { isolatedDatabase } from "~/test/isolated-database";

vi.mock("next/cache", () => ({ cacheLife: () => {}, cacheTag: () => {} }));
vi.mock("next-intl/server", () => ({
	getTranslations: async ({ locale, namespace }: { locale: Locale; namespace: string }) =>
		createTranslator({ locale, messages: messagesFor(locale), namespace: namespace as never }),
}));

const url = process.env.DATABASE_URL_TEST;

const RPPS = "19960000016";
const SLUG = `exemple-martin-${RPPS}`;
/** A Wednesday, 23:30 in UTC: Thursday 00:30 in Paris. */
const LATE_WEDNESDAY = Date.parse("2026-12-16T23:30:00Z");

describe.skipIf(!url)("the embedded card (database)", () => {
	const isolated = isolatedDatabase("widget");
	const organizationId = randomUUID();
	let sql: ReturnType<typeof postgres>;
	let id = 0;
	let siteIds: number[] = [];

	const refresh = () => sql`SELECT directory.refresh_practitioner(${[id]}::integer[])`;

	const card = async (slug = SLUG, { locale = "fr", query = "" } = {}) => {
		const { GET } = await import("~/app/[locale]/widget/praticien/[slug]/route");
		const response = await GET(
			new Request(`https://apercura.example/fr/widget/praticien/${slug}${query}`),
			{ params: Promise.resolve({ locale, slug }) },
		);
		return { status: response.status, headers: response.headers, html: await response.text() };
	};

	beforeAll(async () => {
		vi.stubEnv("APP_URL", "https://apercura.example");
		vi.stubEnv("FEATURE_BOOKING", "true");
		const database = await isolated.create();
		vi.stubEnv("DATABASE_URL", database);
		sql = postgres(database, { max: 1, onnotice: () => {} });
		const [place] = await sql<{ id: number }[]>`
			INSERT INTO directory.places (kind, code, name, slug, department_code)
			VALUES ('commune', 'T1', 'Exempleville', 'exempleville', '75') RETURNING id
		`;
		await sql`
			INSERT INTO directory.organization (id, name, slug)
			VALUES (${organizationId}, 'Cabinet Exemple', 'cabinet-exemple')
		`;
		const [person] = await sql<{ id: number }[]>`
			INSERT INTO directory.practitioners (national_id, first_name, last_name, first_name_source,
				last_name_source, profession_code, listing_slug, slug, primary_place_id)
			VALUES (${RPPS}, 'Exemple', 'Martin', 'EXEMPLE', 'MARTIN', '10', 'medecin-generaliste',
				${SLUG}, ${place?.id ?? 0})
			RETURNING id
		`;
		id = person?.id ?? 0;
		for (const index of [1, 2]) {
			const [site] = await sql<{ id: number }[]>`
				INSERT INTO directory.sites (source, source_key, kind, name, address_line, postcode, place_id)
				VALUES ('ans', ${`widget-${index}`}, 'office', ${`Cabinet ${index}`},
					${`${index} rue de l’Exemple`}, '99999', ${place?.id ?? 0})
				RETURNING id
			`;
			siteIds = [...siteIds, site?.id ?? 0];
			await sql`
				INSERT INTO directory.activities (practitioner_id, site_id, source, source_key,
					practice_kind, is_primary)
				VALUES (${id}, ${site?.id ?? 0}, 'ans', ${`widget-${index}`}, 'office', ${index === 1})
			`;
		}
	}, 120_000);

	/** The page as its owner published it: no agenda, hours or absence. */
	const reset = async () => {
		await sql`DELETE FROM care.calendars WHERE practitioner_id = ${id}`;
		await sql`DELETE FROM directory.practitioner_absences WHERE practitioner_id = ${id}`;
		await sql`DELETE FROM directory.practitioner_opening_hours WHERE practitioner_id = ${id}`;
		await sql`
			UPDATE directory.practitioners SET claim_status = 'claimed', owner_org_id = ${organizationId},
				withheld_at = NULL, status = 'active', next_free_at = NULL
			WHERE id = ${id}
		`;
		await sql`
			INSERT INTO directory.practitioner_profiles (practitioner_id, published_at) VALUES (${id}, now())
			ON CONFLICT (practitioner_id) DO UPDATE SET published_at = now()
		`;
		await refresh();
	};

	beforeEach(async () => {
		vi.setSystemTime(LATE_WEDNESDAY);
		await reset();
	});

	afterAll(async () => {
		vi.useRealTimers();
		await sql?.end();
		const { getSql } = await import("~/server/db");
		await getSql().end();
		await isolated.drop();
		vi.unstubAllEnvs();
	}, 60_000);

	const openAgenda = async (nextFreeAt: string | null) => {
		await sql`
			INSERT INTO care.calendars (organization_id, practitioner_id, site_id, time_zone, status,
				opened_at, min_notice_min, horizon_days, step_min, manual_validation,
				cancellation_cutoff_min, require_phone, ask_first_visit)
			VALUES (${organizationId}, ${id}, ${siteIds[0] ?? 0}, 'Europe/Paris', 'open', now(), 60, 60,
				15, false, 1440, true, true)
		`;
		await sql`UPDATE directory.practitioners SET next_free_at = ${nextFreeAt} WHERE id = ${id}`;
	};
	const stateHours = () => sql`
		INSERT INTO directory.practitioner_opening_hours (practitioner_id, site_id, hours)
		VALUES (${id}, ${siteIds[0] ?? 0}, ${sql.json({
			"3": [{ start: "08:00", end: "11:00" }],
			"4": [
				{ start: "09:00", end: "12:00" },
				{ start: "14:00", end: "18:30" },
			],
		})})
	`;
	const beAway = (siteId: number | null) => sql`
		INSERT INTO directory.practitioner_absences (practitioner_id, site_id, starts_on, ends_on)
		VALUES (${id}, ${siteId}, '2026-12-14', '2026-12-20')
	`;

	it("prints the page's facts, and the hours of the day it is at the place", async () => {
		await stateHours();
		const { status, headers, html } = await card();
		expect(status).toBe(200);
		expect(headers.get("content-type")).toBe("text/html; charset=utf-8");
		expect(headers.has("set-cookie")).toBe(false);
		expect(html).toContain("Exemple Martin</h1>");
		expect(html).toContain("Médecin généraliste");
		expect(html).toContain("1 rue de l’Exemple, 99999 Exempleville");
		expect(html).toContain("Jeudi · 09:00–12:00, 14:00–18:30");
		expect(html).not.toContain("08:00");
		expect(html).toContain(`href="https://apercura.example/fr/praticien/${SLUG}"`);
		expect(html).toContain("Voir la page sur Apercura");
		expect(html).not.toContain("Prendre rendez-vous");
	});

	it("offers to book, with the next free time, while the agenda is open", async () => {
		await openAgenda("2026-12-18T08:30:00Z");
		const { html } = await card();
		expect(html).toContain("<dt>Prochain horaire libre</dt><dd>vendredi 18 décembre, 09:30</dd>");
		expect(html).toContain(`href="https://apercura.example/fr/praticien/${SLUG}?rdv=1"`);
		expect(html).toContain("Prendre rendez-vous");
	});

	it("says no time is free only when none is, and never offers one gone by", async () => {
		await openAgenda(null);
		expect((await card()).html).toContain("aucun horaire n’est libre");
		await sql`UPDATE directory.practitioners SET next_free_at = '2026-12-16T09:00:00Z' WHERE id = ${id}`;
		const { html } = await card();
		expect(html).not.toContain("Prochain horaire libre");
		expect(html).not.toContain("aucun horaire n’est libre");
		expect(html).toContain("Prendre rendez-vous");
	});

	it("says who is away instead of the day's hours, and names the one place that closes", async () => {
		await stateHours();
		await beAway(null);
		const away = (await card()).html;
		expect(away).toContain("Absence du 14 décembre au 20 décembre 2026");
		expect(away).not.toContain("09:00");

		await sql`DELETE FROM directory.practitioner_absences WHERE practitioner_id = ${id}`;
		await beAway(siteIds[1] ?? 0);
		const elsewhere = (await card()).html;
		expect(elsewhere).toContain("Fermeture du 14 décembre au 20 décembre 2026 (Cabinet 2)");
		expect(elsewhere).toContain("09:00–12:00");
	});

	it("speaks the language of its prefix", async () => {
		const { html } = await card(SLUG, { locale: "en" });
		expect(html).toContain('<html lang="en');
		expect(html).toContain("See the page on Apercura");
		expect(html).toContain(`/fr-en/practitioner/${SLUG}"`);
	});

	it("follows a page to its current address, with the theme asked", async () => {
		const { status, headers } = await card(`ancien-nom-${RPPS}`, { query: "?theme=dark" });
		expect(status).toBe(308);
		expect(headers.get("location")).toBe(`/fr/widget/praticien/${SLUG}?theme=dark`);
	});

	it("answers one neutral 404 for every page that is not its owner's to show", async () => {
		const unknown = await card("personne-10000000009");
		expect(unknown.status).toBe(404);
		expect(unknown.html).toContain("Cette page n’est pas disponible.");
		expect(await card("not-a-page")).toMatchObject({ status: 404, html: unknown.html });

		const states = {
			unpublished: sql`UPDATE directory.practitioner_profiles SET published_at = NULL
				WHERE practitioner_id = ${id}`,
			unclaimed: sql`UPDATE directory.practitioners SET claim_status = 'unclaimed',
				owner_org_id = NULL WHERE id = ${id}`,
			withheld: sql`UPDATE directory.practitioners SET withheld_at = now() WHERE id = ${id}`,
			removed: sql`UPDATE directory.practitioners SET status = 'suppressed' WHERE id = ${id}`,
		};
		for (const [state, change] of Object.entries(states)) {
			await reset();
			expect((await card()).status, state).toBe(200);
			await change;
			await refresh();
			expect(await card(), state).toMatchObject({ status: 404, html: unknown.html });
		}
	});

	it("gives the share kit the text and the address its visitors read, or nothing", async () => {
		const { readSiteEmbed } = await import("./widget");
		const { buttonSnippet, cardSnippet } = await import("~/lib/widget");
		const page = { country: "FR", slug: SLUG };
		// The owner reads English; the patients of a French page, French.
		const embed = await readSiteEmbed(page, "en");
		expect(embed?.locale).toBe("fr");
		expect(embed?.button).toBe(
			buttonSnippet({
				url: `https://apercura.example/fr/praticien/${SLUG}`,
				label: "Voir la page de mon cabinet",
			}),
		);
		for (const theme of ["light", "dark", "auto"] as const) {
			expect(embed?.cards[theme]).toBe(
				cardSnippet({
					url: `https://apercura.example/fr/widget/praticien/${SLUG}`,
					title: "Exemple Martin sur Apercura",
					theme,
				}),
			);
		}
		await openAgenda("2026-12-18T08:30:00Z");
		expect((await readSiteEmbed(page, "fr"))?.button).toBe(
			buttonSnippet({
				url: `https://apercura.example/fr/praticien/${SLUG}?rdv=1`,
				label: "Prendre rendez-vous",
			}),
		);
		await sql`UPDATE directory.practitioner_profiles SET published_at = NULL
			WHERE practitioner_id = ${id}`;
		await refresh();
		expect(await readSiteEmbed(page, "fr")).toBeNull();
	});
});
