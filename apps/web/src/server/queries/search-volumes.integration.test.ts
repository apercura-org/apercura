/**
 * The search by name at production volumes (#288), against a real, migrated database of its own
 * (DATABASE_URL_TEST): a common first name ("Anna", "Thomas") matches tens of thousands of
 * search documents, and a small market's lookup shares the names' index with France's. Each
 * lookup reads its own market's candidates only (`search_docs_name_market_trgm_idx`, 0046), the
 * initials of a name among the establishments only (`search_docs_facility_name_trgm_idx`), and
 * answers within a bound in the plan PostgreSQL keeps for the statement after its first runs
 * (generic: before #288, that plan normalised the text again for every candidate row, 450 to
 * 660 ms for "Anna"). Synthetic rows only; skipped when the variable is unset.
 */
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { isolatedDatabase } from "~/test/isolated-database";

const url = process.env.DATABASE_URL_TEST;

/** The statements the app's pool sent, with their parameters, for their plans. */
const sent = vi.hoisted(() => [] as { query: string; parameters: unknown[]; types: number[] }[]);

// The app's pool, as `getSql()` makes it, recording each statement it sends. One connection:
// a statement's plan becomes generic after five runs on a connection, and the tests see that plan.
vi.mock("~/server/db", async () => {
	const { default: postgres } = await import("postgres");
	const { APP_SESSION_SETTINGS } =
		await vi.importActual<typeof import("~/server/db")>("~/server/db");
	let pool: ReturnType<typeof postgres> | undefined;
	const getSql = () => {
		pool ??= postgres(process.env.DATABASE_URL as string, {
			max: 1,
			onnotice: () => {},
			connection: APP_SESSION_SETTINGS,
			debug: (_connection, query, parameters, types) => {
				sent.push({ query, parameters: parameters as unknown[], types: types as number[] });
			},
		});
		return pool;
	};
	return { getSql, getDb: () => ({ $client: getSql() }) };
});

/** The first names the synthetic people share across the markets: each a common one. */
const FIRST_NAMES = [
	"Anna",
	"Thomas",
	"Marie",
	"Jean",
	"Maria",
	"Peter",
	"Laura",
	"Martin",
	"Eva",
	"Louis",
	"Sofia",
	"David",
];

/** Syllables of the synthetic surnames: 8,000 of them, sharing their letters as real ones do. */
const SYLLABLES = [
	"mar",
	"tin",
	"du",
	"pont",
	"ber",
	"nard",
	"le",
	"roux",
	"mo",
	"reau",
	"lau",
	"rent",
	"si",
	"mon",
	"mi",
	"chel",
	"gar",
	"nier",
	"fa",
	"vre",
];

describe.skipIf(!url)("search by name at production volumes (database)", () => {
	const isolated = isolatedDatabase("search_volumes");
	let sql: ReturnType<typeof postgres>;
	let search: typeof import("./search");

	/** `count` people of a market, with a page and a search document each. */
	const people = async (country: string, count: number) => {
		await sql`
			INSERT INTO directory.practitioners (
				country, id_scheme, national_id, first_name, last_name, first_name_source,
				last_name_source, profession_code, slug, status
			)
			SELECT ${country}, 'TEST', 'v' || g, f.name, s.name, f.name, s.name, '10',
				${`${country.toLowerCase()}-v-`} || g, 'active'
			FROM generate_series(1, ${count}) AS g
			CROSS JOIN LATERAL (
				SELECT (${FIRST_NAMES}::text[])[1 + g % ${FIRST_NAMES.length}] AS name
			) f
			CROSS JOIN LATERAL (
				SELECT initcap((${SYLLABLES}::text[])[1 + g % 20] || (${SYLLABLES}::text[])[1 + (g / 20) % 20]
					|| (${SYLLABLES}::text[])[1 + (g / 400) % 20]) AS name
			) s
		`;
		await sql`
			INSERT INTO directory.search_docs (practitioner_id, country, name_norm, listing_slug,
				place_ids, payload, indexable, content_hash)
			SELECT p.id, p.country, directory.name_norm(p.last_name, p.first_name), 'medecin-generaliste',
				'{}', jsonb_build_object('slug', p.slug, 'firstName', p.first_name,
					'lastName', p.last_name, 'site', NULL), true, p.slug
			FROM directory.practitioners p
			WHERE p.country = ${country} AND p.id_scheme = 'TEST'
		`;
	};

	beforeAll(async () => {
		const database = await isolated.create();
		sql = postgres(database, { max: 1, onnotice: () => {} });
		process.env.DATABASE_URL = database;
		search = await import("./search");
		// Production's volumes: France's people, a small market's, and a few establishments of a
		// facility market (no first name), whose initials a name may be ("A. Gemelli").
		await people("FR", 150_000);
		await people("EE", 8_000);
		await sql`
			INSERT INTO directory.practitioners (
				country, id_scheme, national_id, first_name, last_name, first_name_source,
				last_name_source, profession_code, slug, status
			)
			SELECT 'IT', 'TEST', 'f' || g, '', 'Policlinico A. Gemelli ' || g, '',
				'Policlinico A. Gemelli ' || g, '10', 'it-f-' || g, 'active'
			FROM generate_series(1, 20) AS g
		`;
		await sql`
			INSERT INTO directory.search_docs (practitioner_id, country, name_norm, listing_slug,
				place_ids, payload, indexable, content_hash)
			SELECT p.id, p.country, directory.name_norm(p.last_name, ''), 'ospedali', '{}',
				jsonb_build_object('slug', p.slug, 'firstName', '', 'lastName', p.last_name), true,
				p.slug
			FROM directory.practitioners p
			WHERE p.country = 'IT'
		`;
		await sql`ANALYZE directory.practitioners`;
		await sql`ANALYZE directory.search_docs`;
		// Writing production's volumes takes longer than a hook's default 10 s.
	}, 180_000);

	afterAll(async () => {
		await sql?.end();
		const { getDb } = await import("~/server/db");
		await getDb().$client.end();
		await isolated.drop();
	});

	/** The default `jit_above_cost`: a plan estimated above it is compiled first (#255). */
	const JIT_ABOVE_COST = 100_000;

	/**
	 * The plan of the last statement the app sent that `matches`, with its parameters: the
	 * generic one PostgreSQL keeps for it after five runs on a connection.
	 */
	const planOf = async (matches: (query: string) => boolean) => {
		const statement = sent.findLast(({ query }) => matches(query));
		if (!statement) throw new Error("No such statement was sent");
		const reserved = await sql.reserve();
		try {
			const types = await reserved<{ name: string }[]>`
				SELECT t.oid::regtype::text AS name
				FROM unnest(${statement.types}::oid[]) WITH ORDINALITY AS t(oid, n) ORDER BY t.n
			`;
			await reserved
				.unsafe(`PREPARE probe (${types.map(({ name }) => name).join(", ")}) AS ${statement.query}`)
				.simple();
			try {
				await reserved.unsafe("SET plan_cache_mode = force_generic_plan");
				const values = statement.parameters
					.map((value, index) =>
						value === null
							? `NULL::${types[index]?.name}`
							: `'${String(value).replaceAll("'", "''")}'::${types[index]?.name}`,
					)
					.join(", ");
				const [row] = await reserved
					.unsafe<{ "QUERY PLAN": { Plan: { "Total Cost": number } }[] }[]>(
						`EXPLAIN (FORMAT JSON) EXECUTE probe(${values})`,
					)
					.simple();
				const plan = row?.["QUERY PLAN"][0]?.Plan;
				return {
					text: JSON.stringify(plan),
					cost: plan?.["Total Cost"] ?? Number.POSITIVE_INFINITY,
					perRow: rowExpressions(plan),
				};
			} finally {
				await reserved.unsafe("RESET plan_cache_mode");
				await reserved.unsafe("DEALLOCATE probe");
			}
		} finally {
			reserved.release();
		}
	};

	it("lists a common name's people at once, in the plan kept for the statement", async () => {
		const cases = [
			["FR", "Anna"],
			["FR", "Thomas"],
			["FR", "Anna Martin"],
			["FR", "Thomas Dupontber"],
			["EE", "Maria"],
			["EE", "Anna Martin"],
		] as const;
		const timings = new Timings();
		// Eight rounds: from the sixth, each statement runs with its generic plan.
		for (let round = 0; round < 8; round++) {
			for (const [country, name] of cases) {
				const started = performance.now();
				const { results } = await search.searchPractitioners({ country, name, page: 1 });
				timings.add(`${name} in ${country}`, round, performance.now() - started);
				expect(results.length, `${name} in ${country}`).toBeGreaterThan(0);
				expect(
					results.every((row) =>
						normalized(`${row.firstName} ${row.lastName}`).includes(
							normalized(name.split(" ")[0] ?? ""),
						),
					),
					`${name} in ${country}`,
				).toBe(true);
			}
		}
		// Before #288, in the generic plan: 240 to 300 ms for "Anna" in France, 40 to 100 ms in
		// Estonia; now about 80 and 12 ms.
		for (const [country, name] of cases) {
			expect(timings.median(`${name} in ${country}`), `${name} in ${country}`).toBeLessThan(
				country === "FR" ? 200 : 35,
			);
		}
		const plan = await planOf((query) => query.includes("local_found"));
		expect(plan.text).toContain("search_docs_name_market_trgm_idx");
		expect(plan.text).toMatch(/ARRAY\[country\] @> ARRAY\[\$\d+\]/);
		// A person's name looks its initials up among the establishments only.
		expect(plan.text).toContain("search_docs_facility_name_trgm_idx");
		expect(plan.text).not.toContain('"Seq Scan"');
		expect(plan.cost).toBeLessThan(JIT_ABOVE_COST);
		// The text is normalised once per run (an InitPlan), never again for each candidate row.
		expect(plan.perRow.filter((expression) => expression.includes("f_unaccent"))).toEqual([]);
	});

	it("suggests a common name's people at once, a small market's from its own only", async () => {
		const cases = [
			["FR", "Anna"],
			["EE", "Anna"],
			["IT", "Agostino Gemelli"],
		] as const;
		const timings = new Timings();
		for (let round = 0; round < 8; round++) {
			for (const [country, name] of cases) {
				const started = performance.now();
				const rows = await search.suggestPractitioners(name, 6, country);
				timings.add(`${name} in ${country}`, round, performance.now() - started);
				expect(rows.length, `${name} in ${country}`).toBeGreaterThan(0);
			}
		}
		for (const [country, name] of cases) {
			expect(timings.median(`${name} in ${country}`), `${name} in ${country}`).toBeLessThan(
				country === "FR" ? 200 : 35,
			);
		}
		// Italy's establishments: "A. Gemelli" by the initials of the name typed.
		expect((await search.suggestPractitioners("Agostino Gemelli", 1, "IT"))[0]?.lastName).toMatch(
			/^Policlinico A\. Gemelli/,
		);
		const plan = await planOf(
			(query) => query.includes('AS "placeName"') && !query.includes("local_found"),
		);
		expect(plan.text).toContain("search_docs_name_market_trgm_idx");
		expect(plan.text).toMatch(/ARRAY\[country\] @> ARRAY\[\$\d+\]/);
	});
});

/**
 * The durations of each lookup over the rounds, but the first (which reads the tables from disk):
 * their median, which a busy machine's odd slow run does not move.
 */
class Timings {
	private readonly runs = new Map<string, number[]>();

	add(lookup: string, round: number, ms: number) {
		if (round === 0) return;
		this.runs.set(lookup, [...(this.runs.get(lookup) ?? []), ms]);
	}

	median(lookup: string): number {
		const sorted = [...(this.runs.get(lookup) ?? [])].sort((a, b) => a - b);
		if (sorted.length === 0) return Number.POSITIVE_INFINITY;
		const middle = Math.floor(sorted.length / 2);
		return sorted.length % 2 === 1
			? (sorted[middle] as number)
			: ((sorted[middle - 1] as number) + (sorted[middle] as number)) / 2;
	}
}

/** A plan node as EXPLAIN (FORMAT JSON) writes it: the fields read here. */
type PlanNode = {
	"Parent Relationship"?: string;
	Plans?: PlanNode[];
	[field: string]: unknown;
};

/**
 * The expressions a plan evaluates for each row (filters, index and recheck conditions, sort
 * keys), outside its InitPlans, which run once per execution.
 */
function rowExpressions(node: PlanNode | undefined): string[] {
	if (!node || node["Parent Relationship"] === "InitPlan") return [];
	const own = ["Filter", "Index Cond", "Recheck Cond", "Join Filter", "Sort Key"].flatMap(
		(field) => {
			const value = node[field];
			return Array.isArray(value) ? value.map(String) : value ? [String(value)] : [];
		},
	);
	return [...own, ...(node.Plans ?? []).flatMap((child) => rowExpressions(child))];
}

/** A name as the assertions compare it: lowercase, without accents. */
function normalized(text: string): string {
	return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}
