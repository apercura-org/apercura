import { type ChildProcess, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { type BrowserContext, expect, type Page, test } from "@playwright/test";
import { E2E_BOOKING_ENV } from "./booking-env";
import { addDays, ownClientAddress, practiceDay, practiceTime } from "./booking-helpers";
import { createProAccount, expectNoAxeViolations, resetPractitioner, testDb } from "./pro";

/*
 * Rounds of home visits (FEATURE_HOME_ROUNDS), on a server of its own. The owner of a fictitious
 * practice in Paris 17e reads the round of a day, asks for a shorter order, confirms the one new
 * time, prints it, then counts travel from the distance, which refuses a visit too far to reach.
 * The other servers run without the feature: nothing of it shows there. axe at 390 px and on the
 * desktop, light and dark.
 *
 * Travel between the fixtures' commune centres, in town: 17e to 14e and 14e to 18e 25 minutes,
 * 18e to 17e 15, and the 5 minutes of the type inside one commune.
 */

const PRACTITIONER = { rpps: "19999992365", name: "Tournee Fictive" };
const ROUND = "/fr/pro/agenda/tournee";
const SETTINGS = "/fr/pro/agenda/reglages";
const PARIS_14 = "75114";
const PARIS_18 = "75118";
const STREET = "1 rue de l’Essai";

const today = practiceDay(new Date());
/** A round with a shorter order, one that does not fit, and an empty day. */
const [LONG_DAY, LATE_DAY, FREE_DAY] = [
	addDays(today, 1),
	addDays(today, 2),
	addDays(today, 3),
] as const;

// Beyond the ports the other specs' own servers take.
const port = Number(process.env.E2E_PORT ?? 3100) + 32;
const origin = `http://localhost:${port}`;

test.describe.configure({ mode: "serial" });

let owner: { context: BrowserContext; page: Page } | undefined;
let server: ChildProcess | undefined;
let target: Awaited<ReturnType<typeof seed>> | undefined;

const page = () => {
	if (!owner) throw new Error("The account is set up before the tests");
	return owner.page;
};
const practice = () => {
	if (!target) throw new Error("The practice is seeded before the tests");
	return target;
};
const main = () => page().getByRole("main");
const stop = (name: RegExp) => main().getByRole("listitem").filter({ hasText: name });

/** The page claimed, with one open calendar and a home visit of 20 minutes. */
async function seed(email: string) {
	const sql = testDb();
	try {
		return await sql.begin(async (tx) => {
			const organizationId = randomUUID();
			const [practitioner] = await tx<{ id: number; siteId: number }[]>`
				SELECT p.id, a.site_id AS "siteId" FROM directory.practitioners p
				JOIN directory.activities a ON a.practitioner_id = p.id AND a.is_primary
				WHERE p.national_id = ${PRACTITIONER.rpps}
			`;
			const [user] = await tx<{ id: string }[]>`
				SELECT id FROM directory."user" WHERE email = ${email}
			`;
			if (!practitioner || !user) throw new Error("Seed: practitioner or account missing");
			await tx`
				INSERT INTO directory.organization (id, name, slug)
				VALUES (${organizationId}, ${PRACTITIONER.name}, ${`rounds-${organizationId}`})
			`;
			await tx`
				INSERT INTO directory.member (id, organization_id, user_id, role)
				VALUES (${randomUUID()}, ${organizationId}, ${user.id}, 'owner')
			`;
			await tx`
				INSERT INTO directory.claims (id, practitioner_id, user_id, status, verified_at, decided_at)
				VALUES (${randomUUID()}, ${practitioner.id}, ${user.id}, 'verified', now(), now())
			`;
			await tx`
				UPDATE directory.practitioners SET claim_status = 'claimed', owner_org_id = ${organizationId}
				WHERE id = ${practitioner.id}
			`;
			const [calendar] = await tx<{ id: string }[]>`
				INSERT INTO care.calendars (organization_id, practitioner_id, site_id, time_zone, status,
					opened_at)
				VALUES (${organizationId}, ${practitioner.id}, ${practitioner.siteId}, 'Europe/Paris', 'open',
					now())
				RETURNING id
			`;
			if (!calendar) throw new Error("Seed: calendar insert failed");
			const [type] = await tx<{ id: string }[]>`
				INSERT INTO care.appointment_types (organization_id, calendar_id, name, duration_min,
					location, travel_min, service_area_codes)
				VALUES (${organizationId}, ${calendar.id}, 'Visite à domicile', 20, 'home', 5,
					${[PARIS_14, PARIS_18]}::text[])
				RETURNING id
			`;
			if (!type) throw new Error("Seed: appointment type insert failed");
			return { organizationId, calendarId: calendar.id, typeId: type.id };
		});
	} finally {
		await sql.end();
	}
}

/** A visit the practice enters itself, through its own API: the address is encrypted as usual. */
async function visit(
	firstName: string,
	communeCode: string,
	day: string,
	hour: number,
	minute = 0,
) {
	const answer = await page().request.post(`${origin}/api/trpc/agenda.create`, {
		data: {
			json: {
				...practice(),
				startsAt: practiceTime(day, hour, minute).toISOString(),
				patient: {
					firstName,
					lastName: "Fictif",
					homeAddress: { street: `${STREET}\nCode 1234`, communeCode },
				},
			},
			// superjson: the instant is a Date on the server.
			meta: { values: { startsAt: ["Date"] } },
		},
	});
	expect(answer.ok(), await answer.text()).toBe(true);
	const body = (await answer.json()) as { result: { data: { json: { status: string } } } };
	return body.result.data.json.status;
}

/** axe in both themes at both sizes, and the design review captures (E2E_SCREENSHOTS_DIR). */
async function review(name: string) {
	const current = page();
	for (const [label, size] of [
		["mobile", { width: 390, height: 844 }],
		["desktop", { width: 1440, height: 900 }],
	] as const) {
		await current.setViewportSize(size);
		await expectNoAxeViolations(current);
		// Nothing scrolls sideways at phone width.
		expect(
			await current.evaluate(
				() => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
			),
			`${name} ${label}`,
		).toBe(true);
		const dir = process.env.E2E_SCREENSHOTS_DIR;
		if (!dir) continue;
		mkdirSync(dir, { recursive: true });
		for (const colorScheme of ["light", "dark"] as const) {
			await current.emulateMedia({ colorScheme });
			await current.waitForTimeout(400);
			await current.screenshot({
				path: join(dir, `${name}-${label}-${colorScheme}.png`),
				fullPage: true,
			});
		}
		await current.emulateMedia({ colorScheme: null });
	}
}

test.beforeAll(async ({ browser, request, baseURL }) => {
	test.setTimeout(180_000);
	await resetPractitioner(PRACTITIONER.rpps);
	const context = await browser.newContext({ permissions: ["clipboard-read", "clipboard-write"] });
	const first = await context.newPage();
	owner = { context, page: first };
	await ownClientAddress(first);
	const { email } = await createProAccount(first, request, {
		name: PRACTITIONER.name,
		baseURL: baseURL as string,
	});
	target = await seed(email);

	// In a group of its own, stopped as one: `bun run` starts the server as its child.
	server = spawn("bun", ["run", "start", "--port", String(port)], {
		env: {
			...process.env,
			...E2E_BOOKING_ENV,
			SKIP_ENV_VALIDATION: "1",
			TRUSTED_PROXY_COUNT: "1",
			// The session opened on the other server: same site, same secret, same database.
			APP_URL: origin,
			BETTER_AUTH_URL: origin,
			// Same build as the first server: no page of this one on the disk (notifications-env.ts).
			CACHE_DISK_MIN_FREE_MB: "10000000",
			FEATURE_HOME_ROUNDS: "true",
		},
		stdio: "ignore",
		detached: true,
	});
	await expect(async () => {
		expect((await fetch(`${origin}/fr/pro/connexion`)).status).toBe(200);
	}).toPass({ timeout: 60_000 });

	expect(await visit("Alix", PARIS_14, LONG_DAY, 9)).toBe("created");
	expect(await visit("Basile", PARIS_18, LONG_DAY, 11)).toBe("created");
	expect(await visit("Camille", PARIS_14, LONG_DAY, 13)).toBe("created");
	// The fixed travel time of 5 minutes accepts what the distance does not.
	expect(await visit("Dany", PARIS_18, LATE_DAY, 11)).toBe("created");
	expect(await visit("Eden", PARIS_14, LATE_DAY, 11, 30)).toBe("created");
});

test.afterAll(async () => {
	if (server?.pid) process.kill(-server.pid, "SIGTERM");
	await owner?.context.close();
});

test("nothing of it shows without the feature", async ({ baseURL }) => {
	expect((await page().goto(`${baseURL}${ROUND}`))?.status()).toBe(404);
	await page().goto(`${baseURL}/fr/pro/agenda`);
	await expect(page().getByRole("heading", { level: 1 })).toBeVisible();
	await expect(page().getByRole("link", { name: "Tournée à domicile" })).toHaveCount(0);
	await page().goto(`${baseURL}${SETTINGS}`);
	await expect(page().getByRole("region", { name: "Flux d’agenda privé" })).toBeVisible();
	await expect(page().getByRole("region", { name: "Tournées à domicile" })).toHaveCount(0);
	const { organizationId, calendarId } = practice();
	const input = encodeURIComponent(
		JSON.stringify({ json: { organizationId, calendarId, date: LONG_DAY } }),
	);
	const answer = await page().request.get(`${baseURL}/api/trpc/homeRounds.day?input=${input}`);
	expect(answer.status()).toBe(404);
});

test("the round of a day lists its visits with the travel between them", async () => {
	await page().goto(`${origin}/fr/pro/agenda`);
	await page().getByRole("link", { name: "Tournée à domicile" }).click();
	await expect(main().getByRole("heading", { level: 1, name: "Tournée à domicile" })).toBeVisible();
	// Today is empty; the next day holds the round.
	await expect(main().getByText("Aucune visite à domicile ce jour-là.")).toBeVisible();
	await review("home-round-empty");
	await main().getByRole("button", { name: "Jour suivant" }).click();

	await expect(main().getByText(/^Trajets au total\s: 1 h 40 min$/)).toBeVisible();
	await expect(main().getByRole("listitem")).toHaveText([
		/Depuis le cabinet\s: 25 min.*Alix Fictif/s,
		/Trajet\s: 25 min.*Basile Fictif/s,
		/Trajet\s: 25 min.*Camille Fictif/s,
	]);
	await expect(main().getByText(/^Retour au cabinet\s: 25 min$/)).toBeVisible();
	await expect(stop(/Alix/).getByText("Code 1234")).toBeVisible();

	// The address goes to a map application only when asked, without the door code or the name.
	await expect(page().locator('a[href^="geo:"]')).toHaveCount(0);
	await stop(/Alix/).getByRole("button", { name: "Copier l’adresse" }).click();
	await expect(stop(/Alix/).getByText("Adresse copiée.")).toBeVisible();
	const copied = await page().evaluate(() => navigator.clipboard.readText());
	expect(copied).toMatch(/^1 rue de l’Essai, Paris 14e/);
	expect(copied).not.toMatch(/1234|Fictif/);
	await review("home-round-day");
});

test("a shorter order moves the visits marked, once the practice confirms", async () => {
	const ask = main().getByRole("button", { name: "Proposer un ordre" });
	await ask.click();
	await expect(
		main().getByText("Cochez au moins une visite dont l’horaire peut bouger."),
	).toBeVisible();

	const movable = main()
		.getByRole("group", { name: "Camille Fictif, 13:00" })
		.getByRole("checkbox", { name: "Cet horaire peut bouger" });
	await expect(movable).not.toBeChecked();
	await movable.click();
	await expect(movable).toBeChecked();
	await ask.click();
	await expect(
		main().getByText("Les trajets passeraient de 1 h 40 min à 1 h 10 min."),
	).toBeVisible();
	// A proposal alone changes nothing.
	await expect(stop(/Camille/).getByText(/13:00/)).toBeVisible();

	await main().getByRole("button", { name: "Déplacer les visites cochées" }).click();
	await expect(main().getByText("Cochez au moins un nouvel horaire.")).toBeVisible();
	await main()
		.getByRole("checkbox", { name: /^Camille Fictif\s: 13:00 → 10:15$/ })
		.click();
	await review("home-round-proposal");
	await main().getByRole("button", { name: "Déplacer les visites cochées" }).click();

	await expect(main().getByText(/^La visite a été déplacée\./)).toContainText(
		/à appeler\s: Camille Fictif/,
	);
	await expect(main().getByText(/^Trajets au total\s: 1 h 10 min$/)).toBeVisible();
	await expect(main().getByRole("listitem")).toHaveText([/Alix/, /10:15.*Camille/s, /Basile/]);
	// A time once given is fixed again.
	await expect(
		main().getByRole("group", { name: "Camille Fictif, 10:15" }).getByRole("checkbox"),
	).not.toBeChecked();
});

test("the printed round is the round alone", async () => {
	await page().emulateMedia({ media: "print" });
	await expect(stop(/Alix/).getByText("Code 1234")).toBeVisible();
	await expect(page().getByRole("banner")).toBeHidden();
	await expect(main().getByRole("button")).toHaveCount(0);
	await expect(main().getByRole("checkbox")).toHaveCount(0);
	const dir = process.env.E2E_SCREENSHOTS_DIR;
	if (dir) await page().pdf({ path: join(dir, "home-round-print.pdf"), format: "A4" });
	await page().emulateMedia({ media: null });
});

test("a visit that cannot be reached in time is said so", async () => {
	await page().goto(`${origin}${ROUND}?jour=${LATE_DAY}`);
	await expect(main().getByText("1 étape ne peut pas être atteinte à l’heure.")).toBeVisible();
	await expect(
		stop(/Eden/).getByText(/^Ne tient pas\s: vous arriveriez 15 min après le début\.$/),
	).toBeVisible();
	await review("home-round-late");
});

test("travel counted from the distance refuses a visit too far to reach", async () => {
	await page().goto(`${origin}${SETTINGS}`);
	const section = page().getByRole("region", { name: "Tournées à domicile" });
	const mode = section.getByRole("radiogroup", { name: "Temps de trajet" });
	await expect(mode.getByRole("radio", { name: /^Fixe/ })).toBeChecked();
	await mode.getByText("Selon la distance entre les communes").click();
	await section.getByRole("button", { name: "Enregistrer" }).click();
	await expect(section.getByText("Temps de trajet enregistrés.")).toBeVisible();
	await review("home-round-settings");

	expect(await visit("Farah", PARIS_18, FREE_DAY, 11)).toBe("created");
	expect(await visit("Gael", PARIS_14, FREE_DAY, 11, 30)).toBe("slot_taken");
	expect(await visit("Gael", PARIS_14, FREE_DAY, 11, 45)).toBe("created");
	// What was taken with the fixed travel time keeps its place.
	await page().goto(`${origin}${ROUND}?jour=${LATE_DAY}`);
	await expect(main().getByRole("listitem")).toHaveText([/Dany/, /11:30.*Eden/s]);
	await page().goto(`${origin}${ROUND}?jour=${FREE_DAY}`);
	await expect(main().getByRole("listitem")).toHaveText([/Farah/, /11:45.*Gael/s]);
	await expect(main().getByText(/^Ne tient pas/)).toHaveCount(0);
});
