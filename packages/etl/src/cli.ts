#!/usr/bin/env bun
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	captureError,
	captureFailure,
	flushMonitoring,
	initMonitoring,
} from "@apercura/monitoring/node";
import {
	bePlacesUrls,
	buildAtOptions,
	buildBeOptions,
	buildChOptions,
	buildCyOptions,
	buildCzOptions,
	buildDeOptions,
	buildDkOptions,
	buildDutyOptions,
	buildEeOptions,
	buildEsOptions,
	buildFiOptions,
	buildFrOptions,
	buildGbOptions,
	buildHrOptions,
	buildIeOptions,
	buildIsOptions,
	buildItOptions,
	buildLtOptions,
	buildLvOptions,
	buildMtOptions,
	buildNlOptions,
	buildNoOptions,
	buildPlOptions,
	buildSeOptions,
	buildSiOptions,
	buildSkOptions,
	czPlacesUrls,
	dkPlacesUrls,
	esPlacesBase,
	fiPlacesUrls,
	gbPlacesUrls,
	hrPlacesUrls,
	iePlacesUrls,
	isPlacesUrls,
	itPlacesUrl,
	mtPlacesUrl,
	nlPlacesUrls,
	parseArgs,
	plPlacesUrls,
	resolveDatabaseUrl,
	sePlacesUrls,
	skPlacesUrls,
	todayInBratislava,
	todayInBrussels,
	todayInCopenhagen,
	todayInLjubljana,
	todayInReykjavik,
	todayInZagreb,
	todayInZurich,
} from "./config";
import { dutyExitCode, runDuty } from "./duty/run-duty";
import { COMMANDS, type Command, USAGE } from "./index";
import { connect } from "./lib/db";
import { drainOutbox, enqueueMarketTags } from "./outbox";
import { cliSpawner, listReleaseTasks, runReleaseTasks } from "./release-runner";
import { RELEASE_TASKS } from "./release-tasks";
import { runAt } from "./run-at";
import { runBe } from "./run-be";
import { runCh } from "./run-ch";
import { runCy } from "./run-cy";
import { runCz } from "./run-cz";
import { runDe } from "./run-de";
import { runDk } from "./run-dk";
import { runEe } from "./run-ee";
import { runEs } from "./run-es";
import { runFi } from "./run-fi";
import { runFr } from "./run-fr";
import { runGb } from "./run-gb";
import { runHr } from "./run-hr";
import { runIe } from "./run-ie";
import { runIs } from "./run-is";
import { runIt } from "./run-it";
import { runLt } from "./run-lt";
import { runLv } from "./run-lv";
import { runMt } from "./run-mt";
import { runNl } from "./run-nl";
import { runNo } from "./run-no";
import { runPl } from "./run-pl";
import { buildPostcodesOptions, importPostcodes } from "./run-postcodes";
import { runSe } from "./run-se";
import { runSi } from "./run-si";
import { runSk } from "./run-sk";
import {
	DEFAULT_AT_PLACES_URL,
	DEFAULT_AT_POSTCODES_URL,
	fetchGemeinden,
	importAtPlaces,
	readGemeinden,
} from "./sources/at/places";
import { fetchBePlaceSources, importBePlaces, readBePlaceSources } from "./sources/be/places";
import { fetchChPlaceSources, importChPlaces, readChPlaceSources } from "./sources/ch/places";
import { fetchCyPlaceSources, importCyPlaces, readCyPlaceSources } from "./sources/cy/places";
import { fetchCzPlaceSources, importCzPlaces, readCzPlaceSources } from "./sources/cz/places";
import {
	DEFAULT_DE_PLACES_URL,
	fetchDePlaceSources,
	importDePlaces,
	readDePlaceSources,
} from "./sources/de/places";
import { fetchDkPlaceSources, importDkPlaces, readDkPlaceSources } from "./sources/dk/places";
import {
	DEFAULT_EE_PLACES_URL,
	fetchEePlaceSources,
	importEePlaces,
	readEePlaceSources,
} from "./sources/ee/places";
import { fetchEsPlaceSources, importEsPlaces, readEsPlaceSources } from "./sources/es/places";
import { fetchFiPlaceSources, importFiPlaces, readFiPlaceSources } from "./sources/fi/places";
import {
	fetchFormerCommunes,
	fetchPlaceSources,
	importFrFormerCommuneNames,
	importPlaces,
	readFormerCommunes,
	readPlaceSources,
} from "./sources/fr/places";
import { fetchGbPlaceSources, importGbPlaces, readGbPlaceSources } from "./sources/gb/places";
import {
	fetchGeonames,
	GEONAMES_MARKETS,
	importGeonamesPlaceNames,
	readGeonames,
} from "./sources/geonames/place-names";
import { fetchHrPlaceSources, importHrPlaces, readHrPlaceSources } from "./sources/hr/places";
import { fetchIePlaceSources, importIePlaces, readIePlaceSources } from "./sources/ie/places";
import { fetchIsPlaceSources, importIsPlaces, readIsPlaceSources } from "./sources/is/places";
import { fetchItPlaceSources, importItPlaces, readItPlaceSources } from "./sources/it/places";
import { PoliteClient } from "./sources/lt/download";
import { fetchLtPlaceSources, importLtPlaces, readLtPlaceSources } from "./sources/lt/places";
import { fetchLvPlaceSources, importLvPlaces, readLvPlaceSources } from "./sources/lv/places";
import { DEFAULT_LV_PORTAL_URL } from "./sources/lv/portal";
import { fetchMtPlaceSources, importMtPlaces, readMtPlaceSources } from "./sources/mt/places";
import { fetchNlPlaceSources, importNlPlaces, readNlPlaceSources } from "./sources/nl/places";
import {
	DEFAULT_NO_PLACES_URL,
	fetchNoPlaceSources,
	importNoPlaces,
	readNoPlaceSources,
} from "./sources/no/places";
import { fetchPlPlaceSources, importPlPlaces, readPlPlaceSources } from "./sources/pl/places";
import { fetchSePlaceSources, importSePlaces, readSePlaceSources } from "./sources/se/places";
import { fetchSiPlaceSources, importSiPlaces, readSiPlaceSources } from "./sources/si/places";
import { fetchSkPlaceSources, importSkPlaces, readSkPlaceSources } from "./sources/sk/places";

const isCommand = (value: string | undefined): value is Command =>
	COMMANDS.includes(value as Command);

/** Downloads the UK's place sources to a temporary directory, removed once they are read. */
async function fetchGbPlacesOnce() {
	const dir = await mkdtemp(join(tmpdir(), "apercura-etl-gb-places-"));
	try {
		return await fetchGbPlaceSources(gbPlacesUrls(process.env), dir);
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
}

/** Downloads RÚIAN's state file to a temporary directory, removed once it is read. */
async function fetchCzPlacesOnce() {
	const dir = await mkdtemp(join(tmpdir(), "apercura-etl-cz-places-"));
	try {
		return await fetchCzPlaceSources(czPlacesUrls(process.env), dir);
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
}

/** Downloads ISTAT's boundaries to a temporary directory, removed once they are read. */
async function fetchItPlacesOnce() {
	const dir = await mkdtemp(join(tmpdir(), "apercura-etl-it-places-"));
	try {
		return await fetchItPlaceSources(itPlacesUrl(process.env), dir);
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
}

/** Downloads the BFS commune register and swisstopo's postcodes, removed once they are read. */
async function fetchChPlacesOnce() {
	const dir = await mkdtemp(join(tmpdir(), "apercura-etl-ch-places-"));
	try {
		return await fetchChPlaceSources(dir, todayInZurich(), {
			communes: process.env.ETL_CH_COMMUNES_URL || undefined,
			postcodes: process.env.ETL_CH_POSTCODES_URL || undefined,
		});
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
}

/** Downloads the address register's territories to a temporary directory, removed once read. */
async function fetchLvPlacesOnce() {
	const dir = await mkdtemp(join(tmpdir(), "apercura-etl-lv-places-"));
	try {
		return await fetchLvPlaceSources(process.env.ETL_LV_PORTAL_URL || DEFAULT_LV_PORTAL_URL, dir);
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
}

/** Downloads Tailte Éireann's counties and gazetteer and the CSO's towns, removed once they are read. */
async function fetchIePlacesOnce() {
	const dir = await mkdtemp(join(tmpdir(), "apercura-etl-ie-places-"));
	try {
		return await fetchIePlaceSources(dir, iePlacesUrls(process.env));
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
}

/** Downloads SCB's digital boundaries to a temporary directory, removed once they are read. */
async function fetchSePlacesOnce() {
	const dir = await mkdtemp(join(tmpdir(), "apercura-etl-se-places-"));
	try {
		return await fetchSePlaceSources(dir, sePlacesUrls(process.env));
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
}

/** Downloads GV-ISys's municipalities' directory to a temporary directory, removed once it is read. */
async function fetchDePlacesOnce() {
	const dir = await mkdtemp(join(tmpdir(), "apercura-etl-de-places-"));
	try {
		return await fetchDePlaceSources(process.env.ETL_DE_PLACES_URL || DEFAULT_DE_PLACES_URL, dir);
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
}

/** Downloads CYSTAT's census table and Cyprus Post's postcodes to a temporary directory, removed once read. */
async function fetchCyPlacesOnce() {
	const dir = await mkdtemp(join(tmpdir(), "apercura-etl-cy-places-"));
	try {
		return await fetchCyPlaceSources(buildCyOptions(new Map(), process.env).placesUrls, dir);
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
}

/** Downloads Kartverket's counties and municipalities to a temporary directory, removed once read. */
async function fetchNoPlacesOnce() {
	const dir = await mkdtemp(join(tmpdir(), "apercura-etl-no-places-"));
	try {
		return await fetchNoPlaceSources(process.env.ETL_NO_PLACES_URL || DEFAULT_NO_PLACES_URL, dir);
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
}

/** Downloads the Land Board's settlements' shapefile to a temporary directory, removed once it is read. */
async function fetchEePlacesOnce() {
	const dir = await mkdtemp(join(tmpdir(), "apercura-etl-ee-places-"));
	try {
		return await fetchEePlaceSources(process.env.ETL_EE_PLACES_URL || DEFAULT_EE_PLACES_URL, dir);
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
}

/** Downloads TERC and PRG's administrative units to a temporary directory, removed once they are read. */
async function fetchPlPlacesOnce() {
	const dir = await mkdtemp(join(tmpdir(), "apercura-etl-pl-places-"));
	try {
		return await fetchPlPlaceSources(plPlacesUrls(process.env), dir);
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
}

/** Downloads Statistics Finland's municipalities and correspondence tables to a temporary directory, removed once they are read. */
async function fetchFiPlacesOnce() {
	const dir = await mkdtemp(join(tmpdir(), "apercura-etl-fi-places-"));
	try {
		return await fetchFiPlaceSources(fiPlacesUrls(process.env), dir);
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
}

/**
 * Downloads the Address Register's tables (one polite request after another) to a temporary
 * directory, removed once they are read.
 */
async function fetchLtPlacesOnce() {
	const dir = await mkdtemp(join(tmpdir(), "apercura-etl-lt-places-"));
	try {
		const options = buildLtOptions(new Map(), process.env);
		const client = new PoliteClient({
			intervalMs: options.requestIntervalMs,
			attempts: options.requestAttempts,
			log,
		});
		return await fetchLtPlaceSources(client, options.addressBase, dir);
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
}

/** Downloads the register's spatial units (GURS) to a temporary directory, removed once read. */
async function fetchSiPlacesOnce() {
	const dir = await mkdtemp(join(tmpdir(), "apercura-etl-si-places-"));
	try {
		return await fetchSiPlaceSources(
			dir,
			todayInLjubljana(),
			process.env.ETL_SI_PLACES_URL || undefined,
		);
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
}

/**
 * Downloads the Croatian places' files (GeoNames', the register's addresses, Zagreb's districts)
 * to a temporary directory, removed once they are read.
 */
async function fetchHrPlacesOnce() {
	const dir = await mkdtemp(join(tmpdir(), "apercura-etl-hr-places-"));
	try {
		return await fetchHrPlaceSources(dir, todayInZagreb(), hrPlacesUrls(process.env));
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
}

/** Downloads the Planning Authority's local councils to a temporary directory, removed once they are read. */
async function fetchMtPlacesOnce() {
	const dir = await mkdtemp(join(tmpdir(), "apercura-etl-mt-places-"));
	try {
		return await fetchMtPlaceSources(mtPlacesUrl(process.env), dir);
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
}

/** Downloads CBS's table and PDOK's municipal centres to a temporary directory, removed once read. */
async function fetchNlPlacesOnce() {
	const dir = await mkdtemp(join(tmpdir(), "apercura-etl-nl-places-"));
	try {
		return await fetchNlPlaceSources(nlPlacesUrls(process.env), dir);
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
}

/** Downloads GeoNames' Belgian extract and postal codes to a temporary directory, removed once read. */
async function fetchBePlacesOnce() {
	const dir = await mkdtemp(join(tmpdir(), "apercura-etl-be-places-"));
	try {
		return await fetchBePlaceSources(dir, todayInBrussels(), bePlacesUrls(process.env));
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
}

/** Downloads GeoNames' Danish extract and postal codes to a temporary directory, removed once read. */
async function fetchDkPlacesOnce() {
	const dir = await mkdtemp(join(tmpdir(), "apercura-etl-dk-places-"));
	try {
		return await fetchDkPlaceSources(dir, todayInCopenhagen(), dkPlacesUrls(process.env));
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
}

/** Downloads GeoNames' Slovak extract and postal codes to a temporary directory, removed once read. */
async function fetchSkPlacesOnce() {
	const dir = await mkdtemp(join(tmpdir(), "apercura-etl-sk-places-"));
	try {
		return await fetchSkPlaceSources(dir, todayInBratislava(), skPlacesUrls(process.env));
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
}

/** Downloads GeoNames' Icelandic extract and postal codes to a temporary directory, removed once read. */
async function fetchIsPlacesOnce() {
	const dir = await mkdtemp(join(tmpdir(), "apercura-etl-is-places-"));
	try {
		return await fetchIsPlaceSources(dir, todayInReykjavik(), isPlacesUrls(process.env));
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
}

import {
	downloadPublisherArchive,
	inspectPublisherArchive,
	isPublisherSource,
	PUBLISHER_SOURCES,
} from "./lib/publisher-source";

const log = (message: string) => console.log(`[${new Date().toISOString()}] ${message}`);

async function main(): Promise<number> {
	const { command, flags } = parseArgs(process.argv.slice(2));
	if (!isCommand(command) || flags.has("help")) {
		console.log(USAGE);
		return command === undefined || flags.has("help") ? 0 : 1;
	}

	if (command === "etl:source-preflight") {
		const source = flags.get("source");
		if (!isPublisherSource(source))
			throw new Error("Choose --source refdata, refdata-archive or stockholm");
		const local = flags.get("source-dir");
		if (local === true) throw new Error("--source-dir needs a directory");
		if (typeof local === "string") {
			console.log(
				JSON.stringify(
					await inspectPublisherArchive(source, join(local, PUBLISHER_SOURCES[source].file)),
				),
			);
			return 0;
		}
		const dir = await mkdtemp(join(tmpdir(), "apercura-publisher-"));
		try {
			console.log(JSON.stringify(await downloadPublisherArchive(source, dir, process.env)));
			return 0;
		} finally {
			await rm(dir, { recursive: true, force: true });
		}
	}

	if (command === "etl:release-tasks") {
		const sql = connect(resolveDatabaseUrl(process.env));
		try {
			if (flags.has("list")) {
				console.log(JSON.stringify(await listReleaseTasks(sql, RELEASE_TASKS), null, 2));
				return 0;
			}
			// Each task runs as this same entry point (`bun /app/cli/etl.js` in the image).
			const summary = await runReleaseTasks({
				sql,
				tasks: RELEASE_TASKS,
				spawn: cliSpawner(process.argv[1] ?? "packages/etl/src/cli.ts"),
				log,
			});
			console.log(JSON.stringify(summary));
			return summary.exitCode;
		} finally {
			await sql.end();
		}
	}

	if (command === "etl:fr") {
		const outcome = await runFr(buildFrOptions(flags, process.env), log);
		log(`Run ${outcome.runId} ${outcome.status}`);
		console.log(
			JSON.stringify(
				{
					runId: outcome.runId,
					status: outcome.status,
					changes: outcome.stats.changes,
					totals: outcome.stats.totals,
				},
				null,
				2,
			),
		);
		if (outcome.status === "failed") return 1;
		if (outcome.status === "blocked") return 2;
		return 0;
	}

	if (command === "etl:duty") {
		// The scheduler's hourly refresh, off where no real rota may be downloaded (the Docker
		// smoke test's stack of synthetic fixtures).
		if (process.env.ETL_DUTY === "false") {
			log("Pharmacies on duty: turned off (ETL_DUTY=false)");
			console.log(JSON.stringify({ status: "off" }));
			return 0;
		}
		const outcomes = await runDuty(buildDutyOptions(flags, process.env), log);
		for (const outcome of outcomes)
			log(`Run ${outcome.runId} (${outcome.source}) ${outcome.status}`);
		console.log(
			JSON.stringify(
				outcomes.map((outcome) => ({
					runId: outcome.runId,
					source: outcome.source,
					status: outcome.status,
					sourceErrors: outcome.sourceErrors,
					slots: outcome.stats.slots,
					replaced: outcome.stats.replaced,
				})),
				null,
				2,
			),
		);
		// 1 a rota failed (a file could not be fetched or read), 2 one was blocked by its guards:
		// either way its stored slots were kept.
		return dutyExitCode(outcomes);
	}

	if (command === "etl:sk") {
		const outcome = await runSk(buildSkOptions(flags, process.env), log);
		log(`Run ${outcome.runId} ${outcome.status}`);
		console.log(
			JSON.stringify(
				{
					runId: outcome.runId,
					status: outcome.status,
					sourceErrors: outcome.sourceErrors,
					totals: outcome.stats.totals,
				},
				null,
				2,
			),
		);
		if (outcome.status === "failed") return 1;
		if (outcome.status === "blocked") return 2;
		// Imported, but a layer was left out: the scheduler's alert should fire.
		if (Object.keys(outcome.sourceErrors).length > 0) return 3;
		return 0;
	}

	if (
		command === "etl:at" ||
		command === "etl:gb" ||
		command === "etl:cz" ||
		command === "etl:es" ||
		command === "etl:it" ||
		command === "etl:de" ||
		command === "etl:ch" ||
		command === "etl:ee" ||
		command === "etl:pl" ||
		command === "etl:no" ||
		command === "etl:ie" ||
		command === "etl:fi" ||
		command === "etl:lt" ||
		command === "etl:si" ||
		command === "etl:cy" ||
		command === "etl:lv" ||
		command === "etl:se" ||
		command === "etl:mt" ||
		command === "etl:hr" ||
		command === "etl:nl" ||
		command === "etl:be" ||
		command === "etl:dk" ||
		command === "etl:is"
	) {
		const outcome =
			command === "etl:at"
				? await runAt(buildAtOptions(flags, process.env), log)
				: command === "etl:gb"
					? await runGb(buildGbOptions(flags, process.env), log)
					: command === "etl:cz"
						? await runCz(buildCzOptions(flags, process.env), log)
						: command === "etl:es"
							? await runEs(buildEsOptions(flags, process.env), log)
							: command === "etl:it"
								? await runIt(buildItOptions(flags, process.env), log)
								: command === "etl:de"
									? await runDe(buildDeOptions(flags, process.env), log)
									: command === "etl:ch"
										? await runCh(buildChOptions(flags, process.env), log)
										: command === "etl:ee"
											? await runEe(buildEeOptions(flags, process.env), log)
											: command === "etl:pl"
												? await runPl(buildPlOptions(flags, process.env), log)
												: command === "etl:no"
													? await runNo(buildNoOptions(flags, process.env), log)
													: command === "etl:ie"
														? await runIe(buildIeOptions(flags, process.env), log)
														: command === "etl:fi"
															? await runFi(buildFiOptions(flags, process.env), log)
															: command === "etl:lt"
																? await runLt(buildLtOptions(flags, process.env), log)
																: command === "etl:si"
																	? await runSi(buildSiOptions(flags, process.env), log)
																	: command === "etl:cy"
																		? await runCy(buildCyOptions(flags, process.env), log)
																		: command === "etl:lv"
																			? await runLv(buildLvOptions(flags, process.env), log)
																			: command === "etl:se"
																				? await runSe(buildSeOptions(flags, process.env), log)
																				: command === "etl:mt"
																					? await runMt(buildMtOptions(flags, process.env), log)
																					: command === "etl:hr"
																						? await runHr(buildHrOptions(flags, process.env), log)
																						: command === "etl:nl"
																							? await runNl(buildNlOptions(flags, process.env), log)
																							: command === "etl:be"
																								? await runBe(
																										buildBeOptions(flags, process.env),
																										log,
																									)
																								: command === "etl:dk"
																									? await runDk(
																											buildDkOptions(flags, process.env),
																											log,
																										)
																									: await runIs(
																											buildIsOptions(flags, process.env),
																											log,
																										);
		log(`Run ${outcome.runId} ${outcome.status}`);
		console.log(
			JSON.stringify(
				{
					runId: outcome.runId,
					status: outcome.status,
					sourceErrors: outcome.sourceErrors,
					totals: outcome.stats.totals,
				},
				null,
				2,
			),
		);
		if (outcome.status === "failed") return 1;
		if (outcome.status === "blocked") return 2;
		// Imported, but a list was left out: the scheduler's alert should fire.
		if (Object.keys(outcome.sourceErrors).length > 0) return 3;
		return 0;
	}

	const sql = connect(resolveDatabaseUrl(process.env));
	try {
		if (command === "etl:place-names") {
			const countries = String(flags.get("country") ?? "")
				.split(",")
				.map((code) => code.trim().toUpperCase())
				.filter(Boolean);
			// France's other names are its former communes', from geo.api (#347); the other
			// markets' are GeoNames'.
			const known = [...Object.keys(GEONAMES_MARKETS), "FR"];
			const unknown = countries.filter((code) => !known.includes(code));
			if (countries.length === 0 || unknown.length > 0) {
				throw new Error(
					`--country: one or more of ${known.join(", ").toLowerCase()} (got ${unknown.join(", ") || "none"})`,
				);
			}
			const sourceDir = flags.get("source-dir");
			for (const country of countries) {
				const [run] = await sql<{ id: number }[]>`
					INSERT INTO directory.etl_runs (source, status, scope)
					VALUES (${`${country.toLowerCase()}-place-names`}, 'running', '{}'::jsonb) RETURNING id
				`;
				const dir =
					typeof sourceDir === "string" || country === "FR"
						? null
						: await mkdtemp(join(tmpdir(), `apercura-etl-geonames-${country.toLowerCase()}-`));
				try {
					const stats =
						country === "FR"
							? await importFrFormerCommuneNames(
									sql,
									typeof sourceDir === "string"
										? await readFormerCommunes(sourceDir)
										: await fetchFormerCommunes(
												process.env.ETL_GEO_API_URL || "https://geo.api.gouv.fr",
											),
								)
							: await importGeonamesPlaceNames(
									sql,
									country,
									dir
										? await fetchGeonames(dir, country, process.env.ETL_GEONAMES_URL || undefined)
										: await readGeonames(String(sourceDir), country),
								);
					await sql`
						UPDATE directory.etl_runs
						SET status = 'succeeded', stats = ${JSON.stringify(stats)}::text::jsonb, finished_at = now()
						WHERE id = ${run?.id ?? 0}
					`;
					log(`Place names of ${country} imported: ${JSON.stringify(stats)}`);
				} catch (error) {
					await sql`
						UPDATE directory.etl_runs SET status = 'failed', finished_at = now(),
							stats = ${JSON.stringify({ error: String(error) })}::text::jsonb
						WHERE id = ${run?.id ?? 0}
					`;
					throw error;
				} finally {
					if (dir) await rm(dir, { recursive: true, force: true });
				}
			}
			return 0;
		}
		if (command === "etl:postcodes") {
			const results = await importPostcodes(sql, buildPostcodesOptions(flags, process.env), log);
			console.log(JSON.stringify(results, null, 2));
			return 0;
		}
		if (command === "etl:places") {
			const country = String(flags.get("country") ?? "fr").toLowerCase();
			if (
				![
					"fr",
					"at",
					"gb",
					"cz",
					"es",
					"it",
					"de",
					"ch",
					"ee",
					"pl",
					"no",
					"ie",
					"fi",
					"lt",
					"si",
					"cy",
					"lv",
					"se",
					"mt",
					"hr",
					"nl",
					"be",
					"dk",
					"sk",
					"is",
				].includes(country)
			)
				throw new Error(`Unknown --country ${country}`);
			const sourceDir = flags.get("source-dir");
			const [run] = await sql<{ id: number }[]>`
				INSERT INTO directory.etl_runs (source, status, scope)
				VALUES (${`${country}-places`}, 'running', '{}'::jsonb) RETURNING id
			`;
			const runId = run?.id ?? 0;
			const stats =
				country === "sk"
					? await importSkPlaces(
							sql,
							typeof sourceDir === "string"
								? await readSkPlaceSources(sourceDir)
								: await fetchSkPlacesOnce(),
							runId,
						)
					: country === "dk"
						? await importDkPlaces(
								sql,
								typeof sourceDir === "string"
									? await readDkPlaceSources(sourceDir)
									: await fetchDkPlacesOnce(),
								runId,
							)
						: country === "be"
							? await importBePlaces(
									sql,
									typeof sourceDir === "string"
										? await readBePlaceSources(sourceDir)
										: await fetchBePlacesOnce(),
									runId,
								)
							: country === "hr"
								? await importHrPlaces(
										sql,
										typeof sourceDir === "string"
											? await readHrPlaceSources(sourceDir)
											: await fetchHrPlacesOnce(),
										runId,
									)
								: country === "nl"
									? await importNlPlaces(
											sql,
											typeof sourceDir === "string"
												? await readNlPlaceSources(sourceDir)
												: await fetchNlPlacesOnce(),
											runId,
										)
									: country === "mt"
										? await importMtPlaces(
												sql,
												typeof sourceDir === "string"
													? await readMtPlaceSources(sourceDir)
													: await fetchMtPlacesOnce(),
												runId,
											)
										: country === "se"
											? await importSePlaces(
													sql,
													typeof sourceDir === "string"
														? await readSePlaceSources(sourceDir)
														: await fetchSePlacesOnce(),
													runId,
												)
											: country === "lv"
												? await importLvPlaces(
														sql,
														typeof sourceDir === "string"
															? await readLvPlaceSources(sourceDir)
															: await fetchLvPlacesOnce(),
														runId,
													)
												: country === "cy"
													? await importCyPlaces(
															sql,
															typeof sourceDir === "string"
																? await readCyPlaceSources(sourceDir)
																: await fetchCyPlacesOnce(),
															runId,
														)
													: country === "si"
														? await importSiPlaces(
																sql,
																typeof sourceDir === "string"
																	? await readSiPlaceSources(sourceDir)
																	: await fetchSiPlacesOnce(),
																runId,
															)
														: country === "lt"
															? await importLtPlaces(
																	sql,
																	typeof sourceDir === "string"
																		? await readLtPlaceSources(sourceDir)
																		: await fetchLtPlacesOnce(),
																	runId,
																)
															: country === "fi"
																? await importFiPlaces(
																		sql,
																		typeof sourceDir === "string"
																			? await readFiPlaceSources(sourceDir)
																			: await fetchFiPlacesOnce(),
																		runId,
																		log,
																	)
																: country === "no"
																	? await importNoPlaces(
																			sql,
																			typeof sourceDir === "string"
																				? await readNoPlaceSources(sourceDir)
																				: await fetchNoPlacesOnce(),
																			runId,
																		)
																	: country === "pl"
																		? await importPlPlaces(
																				sql,
																				typeof sourceDir === "string"
																					? await readPlPlaceSources(sourceDir)
																					: await fetchPlPlacesOnce(),
																				runId,
																			)
																		: country === "ee"
																			? await importEePlaces(
																					sql,
																					typeof sourceDir === "string"
																						? await readEePlaceSources(sourceDir)
																						: await fetchEePlacesOnce(),
																					runId,
																					log,
																				)
																			: country === "ie"
																				? await importIePlaces(
																						sql,
																						typeof sourceDir === "string"
																							? await readIePlaceSources(sourceDir)
																							: await fetchIePlacesOnce(),
																						runId,
																					)
																				: country === "ch"
																					? await importChPlaces(
																							sql,
																							typeof sourceDir === "string"
																								? await readChPlaceSources(sourceDir)
																								: await fetchChPlacesOnce(),
																							runId,
																						)
																					: country === "de"
																						? await importDePlaces(
																								sql,
																								typeof sourceDir === "string"
																									? await readDePlaceSources(sourceDir)
																									: await fetchDePlacesOnce(),
																								runId,
																							)
																						: country === "it"
																							? await importItPlaces(
																									sql,
																									typeof sourceDir === "string"
																										? await readItPlaceSources(sourceDir)
																										: await fetchItPlacesOnce(),
																									runId,
																								)
																							: country === "es"
																								? await importEsPlaces(
																										sql,
																										typeof sourceDir === "string"
																											? await readEsPlaceSources(sourceDir)
																											: await fetchEsPlaceSources(
																													esPlacesBase(process.env),
																												),
																										runId,
																									)
																								: country === "cz"
																									? await importCzPlaces(
																											sql,
																											typeof sourceDir === "string"
																												? await readCzPlaceSources(sourceDir)
																												: await fetchCzPlacesOnce(),
																											runId,
																										)
																									: country === "gb"
																										? await importGbPlaces(
																												sql,
																												typeof sourceDir === "string"
																													? await readGbPlaceSources(sourceDir)
																													: await fetchGbPlacesOnce(),
																												runId,
																											)
																										: country === "at"
																											? await importAtPlaces(
																													sql,
																													typeof sourceDir === "string"
																														? await readGemeinden(sourceDir)
																														: await fetchGemeinden(
																																process.env.ETL_AT_PLACES_URL ||
																																	DEFAULT_AT_PLACES_URL,
																																process.env.ETL_AT_POSTCODES_URL ||
																																	DEFAULT_AT_POSTCODES_URL,
																															),
																													runId,
																												)
																											: country === "is"
																												? await importIsPlaces(
																														sql,
																														typeof sourceDir === "string"
																															? await readIsPlaceSources(sourceDir)
																															: await fetchIsPlacesOnce(),
																														runId,
																													)
																												: await importPlaces(
																														sql,
																														typeof sourceDir === "string"
																															? await readPlaceSources(sourceDir)
																															: await fetchPlaceSources(
																																	process.env.ETL_GEO_API_URL ||
																																		"https://geo.api.gouv.fr",
																																),
																														runId,
																													);
			await sql`
				UPDATE directory.etl_runs
				SET status = 'succeeded', stats = ${JSON.stringify(stats)}::text::jsonb, finished_at = now()
				WHERE id = ${runId}
			`;
			log(`Places imported: ${JSON.stringify(stats)}`);
			const outbox = await drainOutbox(sql, {
				appUrl: process.env.APP_URL || null,
				secret: process.env.REVALIDATE_SECRET || null,
				log,
			});
			log(`Revalidation: ${JSON.stringify(outbox)}`);
			return 0;
		}
		// `--markets nl,be`: expire the views that sum up these markets (home figures, directory
		// index) even with nothing else pending, as a release task does once a fix ships (#275).
		const markets = String(flags.get("markets") ?? "")
			.split(",")
			.map((code) => code.trim().toLowerCase())
			.filter(Boolean);
		const invalid = markets.filter((code) => !/^[a-z]{2}$/.test(code));
		if (invalid.length > 0)
			throw new Error(`--markets: two-letter codes (got ${invalid.join(", ")})`);
		if (markets.length > 0) {
			log(`Market tags enqueued: ${await enqueueMarketTags(sql, markets)}`);
		}
		const outbox = await drainOutbox(sql, {
			appUrl: process.env.APP_URL || null,
			secret: process.env.REVALIDATE_SECRET || null,
			log,
		});
		log(`Revalidation: ${JSON.stringify(outbox)}`);
		return outbox.status === "done" || outbox.status === "skipped" ? 0 : 1;
	} finally {
		await sql.end();
	}
}

// With SENTRY_DSN set, an import that throws or fails (exit code 1) is reported to the error
// tracker (docs/monitoring.md); a blocked import (2) or a missing list (3) is an operator's
// decision, not an error. A no-op without it.
const command = process.argv[2];
initMonitoring({ service: "etl" });
main()
	.then(
		(code) => {
			process.exitCode = code;
			if (code === 1) captureFailure("ETL_FAILED", { command });
		},
		(error: unknown) => {
			console.error(error instanceof Error ? (error.stack ?? error.message) : error);
			process.exitCode = 1;
			captureError(error, { command });
		},
	)
	.finally(() => flushMonitoring());
