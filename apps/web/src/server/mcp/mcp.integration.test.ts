/**
 * The MCP server's `get_page` against a real, migrated database of its own (DATABASE_URL_TEST):
 * the read model the website's pages read decides what a tool gives out, so a phone its owner
 * hid, a page withheld while a removal request is checked, a suppressed or an unindexed page
 * never reach an assistant. Synthetic rows only; skipped when the variable is unset.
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
vi.mock("~/lib/legal/checked", () => ({ sourcesCheckedAt: async () => null }));
const url = process.env.DATABASE_URL_TEST;

/** A valid RPPS (Luhn) with a random body, so runs never collide. */
function syntheticRpps(): string {
	const body = `1996${String(Math.floor(Math.random() * 1e6)).padStart(6, "0")}`;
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

describe.skipIf(!url)("get_page (database)", () => {
	const isolated = isolatedDatabase("mcp_pages");
	let sql: ReturnType<typeof postgres>;
	let next = 0;

	/** A synthetic French practitioner with one office and its phone, refreshed into its page. */
	const practitioner = async () => {
		const rpps = syntheticRpps();
		next += 1;
		const [place] = await sql<{ id: number }[]>`
			INSERT INTO directory.places (kind, code, name, slug, department_code, postcodes, centroid)
			VALUES ('commune', ${`T${next}`}, 'Exempleville', ${`exempleville-${next}`}, '99', '{99999}',
				'SRID=4326;POINT(2.35 48.85)')
			RETURNING id
		`;
		const [person] = await sql<{ id: number }[]>`
			INSERT INTO directory.practitioners (national_id, first_name, last_name, first_name_source,
				last_name_source, profession_code, slug, primary_place_id, indexable)
			VALUES (${rpps}, 'Exemple', 'Martin', 'EXEMPLE', 'MARTIN', '10', ${`exemple-martin-${rpps}`}, ${place?.id ?? null}, true)
			RETURNING id
		`;
		const [site] = await sql<{ id: number }[]>`
			INSERT INTO directory.sites (source, source_key, kind, name, address_line, postcode, place_id,
				location, geo_precision, phone, phone_kind)
			VALUES ('ans', ${`mcp-${rpps}`}, 'office', 'Cabinet Exemple', '1 rue de l’Exemple', '99999',
				${place?.id ?? null}, 'SRID=4326;POINT(2.35 48.85)', 'address', '+33199000999', 'direct')
			RETURNING id
		`;
		const id = person?.id ?? 0;
		await sql`
			INSERT INTO directory.activities (practitioner_id, site_id, source, source_key, practice_kind, is_primary)
			VALUES (${id}, ${site?.id ?? 0}, 'ans', ${`mcp-${rpps}`}, 'office', true)
		`;
		await refresh(id);
		return { id, url: `https://apercura.org/fr/praticien/exemple-martin-${rpps}` };
	};

	const refresh = (id: number) => sql`SELECT directory.refresh_practitioner(${[id]}::integer[])`;

	const getPage = async (pageUrl: string) => {
		const { getPage: tool } = await import("./tools/get-page");
		const { runTool } = await import("./result");
		const result = await runTool(
			{
				now: Date.now,
				dutyNow: Date.now,
				rateLimit: async () => true,
				clientKey: (scope) => scope,
				booking: () => {
					throw new Error("not used");
				},
			},
			"get_page",
			() => tool({ url: pageUrl }),
		);
		return result.structuredContent as Record<string, unknown>;
	};

	beforeAll(async () => {
		const database = await isolated.create();
		sql = postgres(database, { max: 1, onnotice: () => {} });
		process.env.DATABASE_URL = database;
	}, 120_000);

	afterAll(async () => {
		await sql?.end();
		const { getSql } = await import("~/server/db");
		await getSql().end();
		await isolated.drop();
	}, 60_000);

	it("gives a published page's facts, its phone included", async () => {
		const page = await practitioner();
		const answer = await getPage(page.url);
		expect(answer).toMatchObject({ kind: "practitioner", market: "FR", name: "Exemple Martin" });
		expect(JSON.stringify(answer)).toContain("+33199000999");
	});

	it("leaves out the phone an owner hid on their published page", async () => {
		const page = await practitioner();
		await sql`
			INSERT INTO directory.practitioner_profiles (practitioner_id, show_phone, languages, published_at)
			VALUES (${page.id}, false, '{it}', now())
		`;
		await refresh(page.id);
		const answer = await getPage(page.url);
		expect(answer.languages).toEqual(["it"]);
		expect(JSON.stringify(answer)).not.toContain("+33199000999");
	});

	it("gives nothing of a page withheld while a removal request is checked", async () => {
		const page = await practitioner();
		await sql`UPDATE directory.practitioners SET withheld_at = now() WHERE id = ${page.id}`;
		await refresh(page.id);
		const answer = await getPage(page.url);
		expect(answer.error).toMatchObject({ code: "NOT_FOUND" });
		expect(JSON.stringify(answer)).not.toContain("Martin");
	});

	it("gives nothing of a page the website does not index", async () => {
		// A locum only: the page is served, with noindex.
		const page = await practitioner();
		await sql`UPDATE directory.activities SET practice_kind = 'locum' WHERE practitioner_id = ${page.id}`;
		await refresh(page.id);
		const answer = await getPage(page.url);
		expect(answer.error).toMatchObject({ code: "NOT_AVAILABLE" });
		expect(JSON.stringify(answer)).not.toContain("+33199000999");
	});
});
