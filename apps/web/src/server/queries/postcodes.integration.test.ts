/**
 * Postcodes as points (#366), against a real, migrated database of its own (DATABASE_URL_TEST):
 * a postcode typed in "Où ?" in each market's format stands for its own point, else its area's
 * (a UK sector, then its outward code), else the centre of the codes sharing its longest start
 * when they lie together (`postcodePoint`); the suggestions offer the postcode with the place it
 * is in (`suggestPostcodes`). Synthetic rows only; skipped when the variable is unset.
 */
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { isolatedDatabase } from "~/test/isolated-database";

const url = process.env.DATABASE_URL_TEST;

describe.skipIf(!url)("postcodes as points (database)", () => {
	const isolated = isolatedDatabase("search_postcodes");
	let sql: ReturnType<typeof postgres>;
	let postcodes: typeof import("./postcodes");

	const place = async (
		country: string,
		code: string,
		name: string,
		options: { kind?: string; department?: string; postcodes?: string[] } = {},
	) => {
		const [row] = await sql<{ id: number }[]>`
			INSERT INTO directory.places (country, kind, code, name, slug, department_code, postcodes)
			VALUES (${country}, ${options.kind ?? "commune"}, ${code}, ${name},
				${`${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${code}`},
				${options.department ?? null}, ${options.postcodes ?? []})
			RETURNING id
		`;
		return Number(row?.id);
	};

	const point = async (
		country: string,
		code: string,
		lat: number,
		lon: number,
		placeId: number | null,
		name: string | null = null,
	) => {
		await sql`
			INSERT INTO directory.postcodes (country, code, name, location, place_id, source)
			VALUES (${country}, ${code}, ${name},
				ST_SetSRID(ST_MakePoint(${lon}, ${lat}), 4326)::geography, ${placeId}, 'geonames')
		`;
	};

	beforeAll(async () => {
		const database = await isolated.create();
		sql = postgres(database, { max: 1, onnotice: () => {} });
		process.env.DATABASE_URL = database;
		postcodes = await import("./postcodes");

		const hamburg = await place("DE", "02000000", "Hamburg");
		await point("DE", "20095", 53.5511, 10.0006, hamburg);
		await point("DE", "20144", 53.5728, 9.9739, hamburg, "Hamburg");
		await point("DE", "20146", 53.5667, 9.9833, hamburg);
		// Saxony's 01…: Dresden and towns 70 km away, too far apart to stand for one point.
		const dresden = await place("DE", "14612000", "Dresden");
		await point("DE", "01067", 51.0504, 13.7373, dresden);
		await point("DE", "01917", 51.48, 14.55, null, "Kamenz");
		const warszawa = await place("PL", "1465011", "Warszawa");
		await point("PL", "00-002", 52.2358, 21.0101, warszawa);
		await point("PL", "00-003", 52.2359, 21.0105, warszawa);
		const london = await place("GB", "E09000033", "London");
		await point("GB", "SW1A 1", 51.5014, -0.1419, london);
		await point("GB", "SW1A", 51.5018, -0.1328, london, "London");
		await point("SK", "811 01", 48.1504, 17.09, null, "Bratislava-Staré Mesto");
		await point("IE", "D02", 53.34, -6.2543, null, "Dublin 2");

		// Cities split into districts (#378). Zagreb's are communes of the City of Zagreb, and all
		// of them list its main postcode, 10000, which Hrvatska pošta names "Zagreb".
		await place("HR", "21", "Grad Zagreb", { kind: "department" });
		const medvescak = await place("HR", "HR-GM", "Gornji grad - Medveščak", {
			department: "21",
			postcodes: ["10000"],
		});
		await place("HR", "HR-DG", "Donji grad", { department: "21", postcodes: ["10000"] });
		await point("HR", "10000", 45.8311, 15.9803, medvescak, "Zagreb");
		// Tallinn's districts are settlements of the municipality of Tallinn; no list of postcodes.
		await place("EE", "0784", "Tallinn", { kind: "department" });
		const kesklinn = await place("EE", "0298", "Kesklinna linnaosa", { department: "0784" });
		await point("EE", "10111", 59.4427, 24.7557, kesklinn, "Tallinn");
		// Lyon's 3rd arrondissement: 69003 is its own, which GeoNames names "Lyon".
		await place("FR", "69", "Rhône", { kind: "department" });
		await place("FR", "69123", "Lyon", { department: "69", postcodes: ["69001", "69003"] });
		const lyon3 = await place("FR", "69383", "Lyon 3e Arrondissement", {
			kind: "arrondissement",
			department: "69",
			postcodes: ["69003"],
		});
		await point("FR", "69003", 45.7485, 4.8467, lyon3, "Lyon");
	});

	afterAll(async () => {
		await sql?.end();
		await isolated.drop();
	});

	it("finds a whole postcode's own point, as typed in its market's format", async () => {
		const found = await postcodes.postcodePoint("DE", "20144");
		expect(found).toMatchObject({ code: "20144", town: "Hamburg" });
		expect(found?.place?.name).toBe("Hamburg");
		expect(found?.lat).toBeCloseTo(53.5728, 4);
		expect(await postcodes.postcodePoint("DE", "20144 Hamburg")).toMatchObject({ code: "20144" });
		expect(await postcodes.postcodePoint("SK", "81101")).toMatchObject({
			code: "811 01",
			place: null,
			town: "Bratislava-Staré Mesto",
		});
	});

	it("names a code after its town where its place is one of the town's districts (#378)", async () => {
		// The district stays the code's place (its department, its region); the town names it.
		const zagreb = await postcodes.postcodePoint("HR", "10000");
		expect(zagreb).toMatchObject({ code: "10000", town: "Zagreb", byTown: true });
		expect(zagreb?.place?.name).toBe("Gornji grad - Medveščak");
		expect(await postcodes.postcodePoint("EE", "10111")).toMatchObject({
			town: "Tallinn",
			byTown: true,
		});
		expect(await postcodes.suggestPostcodes("HR", "10000")).toEqual([
			expect.objectContaining({ code: "10000", town: "Zagreb", byTown: true }),
		]);
		// A district whose own the code is keeps its name.
		const lyon3 = await postcodes.postcodePoint("FR", "69003");
		expect(lyon3).toMatchObject({ town: "Lyon", byTown: false });
		expect(lyon3?.place?.name).toBe("Lyon 3e Arrondissement");
		expect(await postcodes.postcodePoint("DE", "20144")).toMatchObject({ byTown: false });
	});

	it("stands a UK postcode, an Eircode for their area's point", async () => {
		const unit = await postcodes.postcodePoint("GB", "sw1a1aa");
		expect(unit).toMatchObject({ code: "SW1A 1AA" });
		// The sector's point, not the outward code's.
		expect(unit?.lon).toBeCloseTo(-0.1419, 4);
		expect(await postcodes.postcodePoint("GB", "SW1A")).toMatchObject({ code: "SW1A" });
		expect(await postcodes.postcodePoint("IE", "D02 X285")).toMatchObject({
			code: "D02 X285",
			town: "Dublin 2",
		});
	});

	it("stands a code no list has, or a start typed, for the codes sharing its start", async () => {
		const box = await postcodes.postcodePoint("PL", "00-001");
		expect(box).toMatchObject({ code: "00-001" });
		expect(box?.place?.name).toBe("Warszawa");
		expect(box?.lat).toBeCloseTo(52.2358, 3);
		const start = await postcodes.postcodePoint("DE", "20");
		expect(start?.place?.name).toBe("Hamburg");
		// Codes too far apart stand for no point; nor does a name, nor another market's code.
		expect(await postcodes.postcodePoint("DE", "01")).toBeNull();
		expect(await postcodes.postcodePoint("DE", "Hamburg")).toBeNull();
		expect(await postcodes.postcodePoint("FR", "20144")).toBeNull();
		// Without the starts (the suggestions), only a code's own point.
		expect(await postcodes.postcodePoint("PL", "00-001", { prefixes: false })).toBeNull();
	});

	it("reads the codes of a start through the index, in a generic plan too", async () => {
		await sql`
			INSERT INTO directory.postcodes (country, code, location, source)
			SELECT 'FI', lpad(g::text, 5, '0'), ST_SetSRID(ST_MakePoint(25, 60), 4326)::geography,
				'geonames'
			FROM generate_series(1, 20000) AS g
		`;
		await sql`ANALYZE directory.postcodes`;
		// The range `postcodePoint` and `suggestPostcodes` read, with its bounds as parameters.
		const plan = await sql.begin(async (tx) => {
			await tx`SET LOCAL plan_cache_mode = force_generic_plan`;
			await tx.unsafe(
				"PREPARE starts (text, text, text) AS SELECT code FROM directory.postcodes WHERE country = $1 AND code ~>=~ $2 AND code ~<~ $3",
			);
			const rows = await tx.unsafe("EXPLAIN EXECUTE starts ('FI', '0010', '0011')");
			await tx.unsafe("DEALLOCATE starts");
			return rows.map((row) => String(row["QUERY PLAN"])).join("\n");
		});
		expect(plan).toMatch(/Index (Only )?Scan using postcodes_code_prefix_idx/);
		const suggested = await postcodes.suggestPostcodes("FI", "001");
		expect(suggested.map((row) => row.code)).toEqual(["00100", "00101", "00102", "00103", "00104"]);
	});

	it("suggests a whole postcode alone, and the codes a start begins", async () => {
		expect(await postcodes.suggestPostcodes("DE", "20144")).toEqual([
			{
				code: "20144",
				place: expect.objectContaining({ name: "Hamburg" }),
				town: "Hamburg",
				byTown: false,
			},
		]);
		expect((await postcodes.suggestPostcodes("DE", "201")).map((row) => row.code)).toEqual([
			"20144",
			"20146",
		]);
		expect(await postcodes.suggestPostcodes("DE", "Hamburg")).toEqual([]);
	});
});
