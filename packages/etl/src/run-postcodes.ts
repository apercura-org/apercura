/**
 * `etl:postcodes` (#366): the point of every postcode of the open markets, which a postcode
 * typed in "Où ?" is searched around (`directory.postcodes`, `./lib/postcodes.ts`).
 *
 * Every market's points are GeoNames' postal codes (CC BY 4.0, `./sources/geonames/postcodes.ts`),
 * except Great Britain's: Code-Point Open's postcode sectors and outward codes (OGL,
 * `./sources/gb/postcode-areas.ts`), finer than GeoNames' outward codes; Northern Ireland, which
 * Code-Point Open leaves out, keeps GeoNames' (`BT1`…). One market after another, each in its own
 * transaction and its own `etl_runs` row (`<cc>-postcodes`): a market whose file cannot be read
 * fails alone, after the others are written. Run after the markets' places, and again whenever
 * their places change; a first load is release task `366-postcodes`.
 */
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Sql } from "./lib/db";
import { downloadFile } from "./lib/files";
import { type PostcodesStats, writePostcodes } from "./lib/postcodes";
import { readCodePointAreas } from "./sources/gb/postcode-areas";
import { DEFAULT_GB_POSTCODES_URL } from "./sources/gb/postcodes";
import {
	fetchGeonamesPostcodesText,
	GEONAMES_POSTCODES_URL,
	type PostcodePoint,
	parseGeonamesPostcodes,
	readGeonamesPostcodesText,
} from "./sources/geonames/postcodes";

/** The markets whose postcodes are loaded, in the order they are written. */
export const POSTCODE_MARKETS = [
	"FR",
	"AT",
	"DE",
	"GB",
	"ES",
	"IT",
	"CZ",
	"CH",
	"EE",
	"PL",
	"NO",
	"IE",
	"FI",
	"LT",
	"SI",
	"CY",
	"LV",
	"SE",
	"MT",
	"HR",
	"NL",
	"BE",
	"DK",
	"SK",
	"IS",
] as const;

/** Code-Point Open in `--source-dir`: the archive as published, or one CSV of it (fixtures). */
export const GB_CODEPOINT_FILES = ["codepo_gb.zip", "GB-codepoint.csv"] as const;

export type PostcodesOptions = {
	countries: readonly string[];
	/** Read `<CC>.txt` (or `.zip`) and Code-Point Open from here instead of downloading them. */
	sourceDir: string | null;
	dryRun: boolean;
	geonamesUrl: string;
	gbCodePointUrl: string;
};

/** The options of `etl:postcodes`: `--country` (comma separated, every market by default). */
export function buildPostcodesOptions(
	flags: ReadonlyMap<string, string | true>,
	env: NodeJS.ProcessEnv,
): PostcodesOptions {
	const country = flags.get("country");
	const countries =
		typeof country === "string"
			? country
					.split(",")
					.map((code) => code.trim().toUpperCase())
					.filter(Boolean)
			: [...POSTCODE_MARKETS];
	const unknown = countries.filter(
		(code) => !(POSTCODE_MARKETS as readonly string[]).includes(code),
	);
	if (countries.length === 0 || unknown.length > 0) {
		throw new Error(
			`--country: one or more of ${POSTCODE_MARKETS.join(", ").toLowerCase()} (got ${unknown.join(", ").toLowerCase() || "none"})`,
		);
	}
	const sourceDir = flags.get("source-dir");
	return {
		countries,
		sourceDir: typeof sourceDir === "string" ? sourceDir : null,
		dryRun: flags.has("dry-run"),
		geonamesUrl: env.ETL_GEONAMES_POSTCODES_URL || GEONAMES_POSTCODES_URL,
		gbCodePointUrl: env.ETL_GB_POSTCODES_URL || DEFAULT_GB_POSTCODES_URL,
	};
}

/** Northern Ireland's outward codes: the only ones of the UK Code-Point Open does not cover. */
const isNorthernIreland = (code: string) => /^BT\d/.test(code);

/** The points of one market, read from `--source-dir` or downloaded to `dir`. */
async function pointsOf(
	country: string,
	options: PostcodesOptions,
	dir: string,
): Promise<PostcodePoint[]> {
	const geonames = options.sourceDir
		? await readGeonamesPostcodesText(options.sourceDir, country)
		: await fetchGeonamesPostcodesText(dir, country, options.geonamesUrl);
	if (country !== "GB") {
		const points = parseGeonamesPostcodes(country, geonames);
		if (points.length === 0) throw new Error(`GeoNames postal codes: none for ${country}`);
		return points;
	}
	const northernIreland = parseGeonamesPostcodes(country, geonames, isNorthernIreland);
	// GeoNames' outward codes name their town: the names of Great Britain's too.
	const towns = new Map(
		parseGeonamesPostcodes(country, geonames).map((point) => [point.code, point.name]),
	);
	let archive: Buffer | null = null;
	if (options.sourceDir) {
		for (const name of GB_CODEPOINT_FILES) {
			archive = await readFile(join(options.sourceDir, name)).catch(() => null);
			if (archive) break;
		}
		if (!archive) throw new Error("Code-Point Open is missing from --source-dir");
	} else {
		const file = await downloadFile({
			key: "gb-postcodes",
			url: options.gbCodePointUrl,
			path: join(dir, GB_CODEPOINT_FILES[0]),
			text: false,
		});
		archive = await readFile(file.path);
	}
	const greatBritain = readCodePointAreas(archive).map((point) => ({
		...point,
		name: towns.get(point.code.split(" ")[0] ?? "") ?? null,
	}));
	if (greatBritain.length === 0) throw new Error("Code-Point Open: no postcode");
	return [...greatBritain, ...northernIreland];
}

/**
 * Loads the points of `options.countries`, each market in its own transaction (a dry run rolls
 * each back). Returns each market's stats; throws once every market was tried when one failed.
 */
export async function importPostcodes(
	sql: Sql,
	options: PostcodesOptions,
	log: (message: string) => void,
): Promise<Record<string, PostcodesStats>> {
	const results: Record<string, PostcodesStats> = {};
	const failed: string[] = [];
	const dir = options.sourceDir ? null : await mkdtemp(join(tmpdir(), "apercura-etl-postcodes-"));
	try {
		for (const country of options.countries) {
			const [run] = await sql<{ id: number }[]>`
				INSERT INTO directory.etl_runs (source, status, scope, dry_run)
				VALUES (${`${country.toLowerCase()}-postcodes`}, 'running', '{}'::jsonb, ${options.dryRun})
				RETURNING id
			`;
			try {
				const points = await pointsOf(country, options, dir ?? "");
				const stats = await writePostcodes(sql, country, points, { dryRun: options.dryRun });
				results[country] = stats;
				await sql`
					UPDATE directory.etl_runs
					SET status = ${options.dryRun ? "dry_run" : "succeeded"},
						stats = ${JSON.stringify(stats)}::text::jsonb, finished_at = now()
					WHERE id = ${run?.id ?? 0}
				`;
				log(
					`Postcodes of ${country}${options.dryRun ? " (dry run)" : ""}: ${JSON.stringify(stats)}`,
				);
			} catch (error) {
				failed.push(country);
				await sql`
					UPDATE directory.etl_runs SET status = 'failed', finished_at = now(),
						error = ${String(error)}
					WHERE id = ${run?.id ?? 0}
				`;
				log(`Postcodes of ${country} failed: ${String(error)}`);
			}
		}
	} finally {
		if (dir) await rm(dir, { recursive: true, force: true });
	}
	if (failed.length > 0) throw new Error(`etl:postcodes failed for ${failed.join(", ")}`);
	return results;
}
