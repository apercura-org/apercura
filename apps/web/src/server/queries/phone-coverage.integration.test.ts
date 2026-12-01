/**
 * How many of a market's pages show a phone (#284), against a real, migrated database of its own
 * (DATABASE_URL_TEST): what the home's last step and a listing hub's description read. Synthetic
 * rows only; skipped when the variable is unset.
 */
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { phoneReach } from "~/lib/phone-reach";
import { isolatedDatabase } from "~/test/isolated-database";

vi.mock("next/cache", () => ({ cacheLife: () => {}, cacheTag: () => {} }));

vi.mock("~/server/db", async () => {
	const { default: connect } = await import("postgres");
	let pool: ReturnType<typeof connect> | undefined;
	return {
		getSql: () => {
			pool ??= connect(process.env.DATABASE_URL as string, { max: 2, onnotice: () => {} });
			return pool;
		},
		hasDatabaseUrl: () => true,
		closePool: () => pool?.end(),
	};
});

const url = process.env.DATABASE_URL_TEST;

describe.skipIf(!url)("getPhoneCoverage (database)", () => {
	const isolated = isolatedDatabase("phone_coverage");
	let sql: ReturnType<typeof postgres>;
	let next = 0;

	/** A page listed under `listing`, at a place with `phone` (null: none published). */
	const page = async (
		country: string,
		listing: string,
		phone: string | null,
		options: {
			indexable?: boolean;
			practiceKind?: string;
			hidden?: boolean;
			ameliPhone?: string;
			profile?: { showPhone: boolean; published: boolean };
		} = {},
	) => {
		const key = String(++next);
		const [site] = await sql<{ id: number }[]>`
			INSERT INTO directory.sites (source, source_key, kind, name, phone)
			VALUES ('test', ${key}, 'office', ${`Site ${key}`}, ${phone})
			RETURNING id
		`;
		const [person] = await sql<{ id: number }[]>`
			INSERT INTO directory.practitioners (
				country, id_scheme, national_id, first_name, last_name, first_name_source,
				last_name_source, profession_code, listing_slug, slug, indexable
			) VALUES (
				${country}, 'TEST', ${key}, 'Test', ${`Place ${key}`}, 'Test', ${`Place ${key}`}, '10',
				${listing}, ${`test-${key}`}, ${options.indexable ?? true}
			)
			RETURNING id
		`;
		await sql`
			INSERT INTO directory.activities (
				practitioner_id, site_id, source, source_key, practice_kind, hidden, ameli_phone
			) VALUES (${person?.id as number}, ${site?.id as number}, 'test', ${key},
				${options.practiceKind ?? "office"}, ${options.hidden ?? false}, ${options.ameliPhone ?? null})
		`;
		if (options.profile) {
			await sql`
				INSERT INTO directory.practitioner_profiles (practitioner_id, show_phone, published_at)
				VALUES (${person?.id as number}, ${options.profile.showPhone},
					${options.profile.published ? sql`now()` : null})
			`;
		}
	};

	beforeAll(async () => {
		const database = await isolated.create();
		sql = postgres(database, { max: 1, onnotice: () => {} });
		process.env.DATABASE_URL = database;

		// Lithuania: no source gives a phone.
		for (let index = 0; index < 4; index++) await page("LT", "ligonines", null);
		// Latvia: pharmacies with phones, hospitals without.
		for (let index = 0; index < 3; index++) await page("LV", "aptiekas", "+37167000000");
		await page("LV", "aptiekas", null);
		for (let index = 0; index < 4; index++) await page("LV", "slimnicas", null);
		// What a page does not show does not count: an owner's hidden phone, a hidden or
		// non-clinical place, a page that is not indexed.
		await page("LV", "slimnicas", "+37167000001", {
			profile: { showPhone: false, published: true },
		});
		await page("LV", "slimnicas", "+37167000002", { hidden: true });
		await page("LV", "slimnicas", "+37167000003", { practiceKind: "non_clinical" });
		await page("LV", "slimnicas", "+37167000004", { indexable: false });
		// An owner's choice counts only once the page is published.
		await page("LV", "slimnicas", "+37167000005", {
			profile: { showPhone: false, published: false },
		});
		// France: the Ameli phone the page shows where the register gives none (0045).
		await page("FR", "kinesitherapeute", "+33100000000");
		await page("FR", "kinesitherapeute", null, { ameliPhone: "+33100000001" });
		await page("FR", "kinesitherapeute", null);
	}, 120_000);

	afterAll(async () => {
		await sql?.end();
		const db = (await import("~/server/db")) as unknown as { closePool: () => Promise<void> };
		await db.closePool();
		await isolated.drop();
	}, 60_000);

	it("counts no phone where no page has one", async () => {
		const { getPhoneCoverage } = await import("./hubs");
		const coverage = await getPhoneCoverage("LT");
		expect(coverage).toMatchObject({ pages: 4, withPhone: 0 });
		expect(phoneReach(coverage)).toBe("none");
	});

	it("counts the pages that show a phone, in all and by listing", async () => {
		const { getPhoneCoverage } = await import("./hubs");
		const coverage = await getPhoneCoverage("LV");
		expect(coverage.listings.aptiekas).toEqual({ pages: 4, withPhone: 3 });
		expect(coverage.listings.slimnicas).toEqual({ pages: 8, withPhone: 1 });
		expect(coverage).toMatchObject({ pages: 12, withPhone: 4 });
		expect(phoneReach(coverage)).toBe("some");
		expect(phoneReach(coverage.listings.aptiekas ?? { pages: 0, withPhone: 0 })).toBe("most");
		expect(phoneReach(coverage.listings.slimnicas ?? { pages: 0, withPhone: 0 })).toBe("some");
	});

	it("counts France's Ameli phones, which the pages show where the register has none", async () => {
		const { getPhoneCoverage } = await import("./hubs");
		const coverage = await getPhoneCoverage("FR");
		expect(coverage.listings.kinesitherapeute).toEqual({ pages: 3, withPhone: 2 });
		expect(phoneReach(coverage)).toBe("most");
	});
});
