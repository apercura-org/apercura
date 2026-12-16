import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { E2E_BOOKING_ENV } from "./booking-env";
import { expectAccessible, main } from "./locum-helpers";
import { testDb } from "./pro";

/*
 * The directory's files as open data, on the synthetic French fixtures: the scheduled job writes
 * the month's edition to the object storage, the page offers it, and each file is the one the
 * page describes. Then the same addresses on a server where the feature is off.
 */

const PAGE = "/fr/donnees-ouvertes";
const ENGLISH_PAGE = "/fr-en/open-data";
/** A pharmacy of the fixtures, without any practitioner. */
const PHARMACY = "759999101";

test.describe.configure({ mode: "serial" });

let csvPath = "";

async function forgetEditions() {
	const sql = testDb();
	try {
		await sql`DELETE FROM directory.open_data_editions WHERE country = 'FR'`;
	} finally {
		await sql.end();
	}
}

/** The scheduled job, as the scheduler runs it. */
function runJob() {
	execFileSync("bun", ["run", "jobs:tick", "open-data"], {
		cwd: fileURLToPath(new URL("..", import.meta.url)),
		env: {
			...process.env,
			...E2E_BOOKING_ENV,
			FEATURE_OPEN_DATA: "true",
			APP_URL: `http://localhost:${process.env.E2E_PORT ?? 3100}`,
			SKIP_ENV_VALIDATION: "1",
		},
		stdio: "pipe",
	});
}

/** An establishment that is in no fixture: the other specs lose nothing to its objection. */
const OBJECTED = "759999989";

async function objection(recorded: boolean) {
	const sql = testDb();
	try {
		if (recorded) {
			await sql`
				INSERT INTO directory.suppressions (country, id_scheme, national_id, reason)
				VALUES ('FR', 'FR-FINESS', ${OBJECTED}, 'objection')
			`;
		} else {
			await sql`DELETE FROM directory.suppressions WHERE national_id = ${OBJECTED}`;
		}
	} finally {
		await sql.end();
	}
}

async function cleanUp() {
	await objection(false);
	await forgetEditions();
}

test.beforeAll(cleanUp);
test.afterAll(cleanUp);

test("the page says so while there is no edition", async ({ page }) => {
	const answer = await page.goto(PAGE);
	expect(answer?.status()).toBe(200);
	await expect(page.getByRole("heading", { level: 1, name: "Données ouvertes" })).toBeVisible();
	await expect(
		main(page).getByRole("heading", { name: "Pas d’édition pour le moment" }),
	).toBeVisible();
	await expect(main(page).getByRole("link", { name: /CSV/ })).toHaveCount(0);
	await expectAccessible(page, "open-data-empty");
});

test("the scheduled job publishes an edition, and the page offers it", async ({ page }) => {
	test.setTimeout(120_000);
	runJob();
	await page.goto(PAGE);
	await expect(main(page).getByRole("heading", { level: 2, name: /^Édition de / })).toBeVisible();
	const link = main(page).getByRole("link", { name: "Établissements, CSV" });
	csvPath = (await link.getAttribute("href")) ?? "";
	expect(csvPath).toMatch(/^\/exports\/open-data\/fr\/\d{4}-\d{2}\/establishments\.csv$/);
	await expect(
		main(page).getByRole("link", { name: "S’opposer à la publication d’une page" }),
	).toHaveAttribute("href", "/fr/donnees#retrait");

	// What the portals of open data harvest.
	const documents = await page.locator('script[type="application/ld+json"]').allTextContents();
	const dataset = documents
		.flatMap((text) => JSON.parse(text)["@graph"] as Record<string, unknown>[])
		.find((node) => node["@type"] === "dcat:Dataset");
	expect(dataset?.["dcat:distribution"]).toHaveLength(2);
	expect(dataset?.["dct:license"]).toEqual({
		"@id": "https://www.etalab.gouv.fr/licence-ouverte-open-licence/",
	});
	await expectAccessible(page, "open-data");

	await page.goto(ENGLISH_PAGE);
	await expect(page.getByRole("heading", { level: 1, name: "Open data" })).toBeVisible();
	await expectAccessible(page, "open-data-en");
});

test("each file is the one the page describes, and a download resumes", async ({
	page,
	request,
}) => {
	const whole = await request.get(csvPath);
	expect(whole.status()).toBe(200);
	expect(whole.headers()["content-type"]).toBe("text/csv; charset=utf-8");
	expect(whole.headers()["content-disposition"]).toContain("attachment");
	const body = await whole.body();
	const lines = body.toString("utf8").trimEnd().split("\r\n");
	expect(lines[0]).toMatch(/^finess,name,kind,/);
	expect(lines.some((line) => line.startsWith(`${PHARMACY},`))).toBe(true);
	// No RPPS number: no practitioner.
	expect(body.toString("utf8")).not.toMatch(/\b1999999\d{4}\b/);

	await page.goto(PAGE);
	await expect(main(page).getByText(createHash("sha256").update(body).digest("hex"))).toBeVisible();

	const rest = await request.get(csvPath, { headers: { range: "bytes=10-" } });
	expect(rest.status()).toBe(206);
	expect(rest.headers()["content-range"]).toBe(`bytes 10-${body.length - 1}/${body.length}`);
	expect((await rest.body()).equals(body.subarray(10))).toBe(true);
	const past = await request.get(csvPath, { headers: { range: `bytes=${body.length}-` } });
	expect(past.status()).toBe(416);
	const known = await request.get(csvPath, {
		headers: { "if-none-match": whole.headers().etag ?? "" },
	});
	expect(known.status()).toBe(304);

	const description = await (
		await request.get(csvPath.replace("establishments.csv", "datapackage.json"))
	).json();
	expect(description.resources[0].bytes).toBe(body.length);
	const geojson = await (
		await request.get(csvPath.replace("establishments.csv", "establishments.geojson"))
	).json();
	expect(geojson.features).toHaveLength(lines.length - 1);

	expect((await request.get(csvPath.replace("establishments.csv", "other.csv"))).status()).toBe(
		404,
	);
	expect((await request.get(csvPath.replace(/\d{4}-\d{2}/, "2020-01"))).status()).toBe(404);
	expect(await (await request.get("/sitemaps/fr/pages-0.xml")).text()).toContain(PAGE);
	// France's files: another market has no such page.
	expect((await request.get("/be-fr/donnees-ouvertes")).status()).toBe(404);
});

test("an objection withdraws the files until they are written again", async ({ page, request }) => {
	test.setTimeout(120_000);
	expect((await request.get(csvPath)).headers()["cache-control"]).toContain("no-cache");
	await objection(true);
	for (const file of ["establishments.csv", "establishments.geojson", "datapackage.json"]) {
		const path = csvPath.replace("establishments.csv", file);
		expect((await request.get(path)).status(), file).toBe(404);
	}
	await page.goto(PAGE);
	await expect(main(page).getByRole("link", { name: /CSV/ })).toHaveCount(0);

	runJob();
	expect((await request.get(csvPath)).status()).toBe(200);
	await page.reload();
	await expect(main(page).getByRole("link", { name: "Établissements, CSV" })).toBeVisible();
});

test.describe("with the feature off", () => {
	// Beyond the ports the other specs' own servers take.
	const port = Number(process.env.E2E_PORT ?? 3100) + 21;
	const origin = `http://localhost:${port}`;
	let server: ChildProcess | undefined;

	test.beforeAll(async ({ baseURL }) => {
		// In a group of its own, stopped as one: `bun run` starts the server as its child.
		server = spawn("bun", ["run", "start", "--port", String(port)], {
			env: {
				...process.env,
				SKIP_ENV_VALIDATION: "1",
				APP_URL: baseURL,
				BETTER_AUTH_URL: baseURL,
				FEATURE_OPEN_DATA: "false",
			},
			stdio: "ignore",
			detached: true,
		});
		await expect(async () => {
			expect((await fetch(`${origin}/fr/donnees`)).status).toBe(200);
		}).toPass({ timeout: 45_000 });
	});

	test.afterAll(() => {
		if (server?.pid) process.kill(-server.pid, "SIGTERM");
	});

	test("the page and the files answer 404, and the sitemap names neither", async () => {
		for (const path of [PAGE, ENGLISH_PAGE, csvPath]) {
			expect((await fetch(`${origin}${path}`)).status, path).toBe(404);
		}
		expect(await (await fetch(`${origin}/sitemaps/fr/pages-0.xml`)).text()).not.toContain(PAGE);
	});
});
