import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { type BrowserContext, expect, type Page, test } from "@playwright/test";
import { axeViolations } from "./axe";
import { E2E_BOOKING_ENV } from "./booking-env";
import { ownClientAddress } from "./booking-helpers";
import { waitForEmail } from "./mailpit";
import { createProAccount, expectNoAxeViolations, resetPractitioner, testDb } from "./pro";

/*
 * "Takes new patients", from the owner's editor to the public pages: stated at `/pro/horaires`,
 * it shows with its date on the page, the listing and the search, whose filter works without
 * JavaScript; the scheduled job writes to the owner two weeks before the 90 days are over, and
 * takes the statement off the pages when nobody confirmed it. A fictitious practitioner of the
 * fixtures that no other spec uses.
 */

const PRACTITIONER = { rpps: "19999991334", slug: "denis-essaibh-19999991334" };
const PUBLIC = `/fr/praticien/${PRACTITIONER.slug}`;
const LISTING = "/fr/medecin-generaliste/75-paris/paris-14e-arrondissement";
const NAMED = "/fr/recherche?quoi=Denis+Essaibh";
const DAY = 86_400_000;

test.describe.configure({ mode: "serial" });

const sql = testDb();
let context: BrowserContext;
let page: Page;
let practitionerId = 0;
let ownerEmail = "";

/** A civil day in Paris, `offset` days from today, as a French page writes it. */
const day = (offset: number) =>
	new Intl.DateTimeFormat("fr-FR", {
		timeZone: "Europe/Paris",
		day: "numeric",
		month: "long",
		year: "numeric",
	})
		.format(Date.now() + offset * DAY)
		.replace(/^1 /, "1er ");

/** The page claimed and published, with an agenda that takes new patients. */
async function seedOwnedPage() {
	const [row] = await sql<{ id: number; siteId: number }[]>`
		SELECT p.id, a.site_id AS "siteId" FROM directory.practitioners p
		JOIN directory.activities a ON a.practitioner_id = p.id AND a.is_primary
		WHERE p.national_id = ${PRACTITIONER.rpps}
	`;
	if (!row) throw new Error("Import packages/etl/fixtures/fr first.");
	practitionerId = row.id;
	const organizationId = randomUUID();
	await sql.begin(async (tx) => {
		await tx`
			INSERT INTO directory.organization (id, name, slug)
			VALUES (${organizationId}, 'Denis Essaibh', ${`new-patients-${organizationId}`})
		`;
		await tx`
			INSERT INTO directory.member (id, organization_id, user_id, role)
			SELECT ${randomUUID()}, ${organizationId}, id, 'owner' FROM directory."user"
			WHERE email = ${ownerEmail}
		`;
		await tx`
			UPDATE directory.practitioners SET claim_status = 'claimed', owner_org_id = ${organizationId}
			WHERE id = ${row.id}
		`;
		await tx`
			INSERT INTO directory.practitioner_profiles (practitioner_id, fees, payment_methods, published_at)
			VALUES (${row.id}, ${tx.json({ items: [{ label: "Consultation", amount: 30 }] })},
				'{card}', now())
		`;
		await tx`
			INSERT INTO care.calendars (organization_id, practitioner_id, site_id, time_zone, status,
				opened_at, accepts_new_patients)
			VALUES (${organizationId}, ${row.id}, ${row.siteId}, 'Europe/Paris', 'open', now(), true)
		`;
		await tx`SELECT directory.refresh_practitioner(${[row.id]}::integer[])`;
	});
}

/** The scheduled jobs, against this server, as the host's scheduler runs them. */
function runJob(name: string) {
	execFileSync("bun", ["run", "jobs:tick", name], {
		cwd: fileURLToPath(new URL("..", import.meta.url)),
		env: {
			...process.env,
			...E2E_BOOKING_ENV,
			APP_URL: `http://localhost:${process.env.E2E_PORT ?? 3100}`,
			SKIP_ENV_VALIDATION: "1",
		},
		stdio: "pipe",
	});
}

/** Design review captures (E2E_SCREENSHOTS_DIR), at both widths. Not an assertion. */
async function shoot(name: string, shot: Page = page) {
	const dir = process.env.E2E_SCREENSHOTS_DIR;
	if (!dir) return;
	mkdirSync(dir, { recursive: true });
	const size = shot.viewportSize();
	for (const [label, width, height] of [
		["desktop", 1440, 900],
		["mobile", 390, 844],
	] as const) {
		await shot.setViewportSize({ width, height });
		await shot.waitForTimeout(400);
		await shot.screenshot({ path: join(dir, `${name}-${label}.png`), fullPage: true });
	}
	if (size) await shot.setViewportSize(size);
}

/** axe in both themes on a phone, where nothing may scroll sideways, then on a desktop. */
async function checkBothWidths(checked: Page = page) {
	const size = checked.viewportSize();
	await checked.setViewportSize({ width: 390, height: 844 });
	expect(await checked.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
		390,
	);
	expect(await axeViolations(checked)).toEqual([]);
	if (size) await checked.setViewportSize(size);
	expect(await axeViolations(checked)).toEqual([]);
}

const OPEN = "Accepte de nouveaux patients, y compris comme médecin traitant";

test.beforeAll(async ({ browser, request, baseURL }) => {
	test.setTimeout(180_000);
	await resetPractitioner(PRACTITIONER.rpps);
	context = await browser.newContext({ locale: "fr-FR" });
	page = await context.newPage();
	await ownClientAddress(page);
	const account = await createProAccount(page, request, {
		name: "Denis Essaibh",
		baseURL: baseURL as string,
	});
	ownerEmail = account.email;
	await seedOwnedPage();
	// The claim was written behind the server's back: the job expires the page it cached.
	runJob("next-free");
});

test.afterAll(async () => {
	await context?.close();
	await resetPractitioner(PRACTITIONER.rpps);
	await sql.end();
});

test("a filter nobody can answer yet says so, and leads back to everyone", async () => {
	await page.goto(LISTING);
	const listed = page.getByRole("listitem").filter({ hasText: "Essaibh" });
	await expect(listed.first()).toBeVisible();
	// No page offers the filter where it could only empty the results: an address kept from
	// before, or written by hand, still does.
	await expect(
		page.getByRole("link", { name: "Seulement ceux qui acceptent de nouveaux patients" }),
	).toHaveCount(0);
	await page.goto(
		`/fr/recherche?${new URLSearchParams({
			quoi: "Médecin généraliste",
			ou: "Paris 14e Arrondissement",
			nouveaux: "1",
		})}`,
	);
	await expect(page).toHaveURL(/\/fr\/recherche\?.*nouveaux=1/);
	await expect(
		page.getByText("Personne ici n’a indiqué accepter de nouveaux patients"),
	).toBeVisible();
	await expect(page.getByText(/à ce jour\s: 0 parmi ces résultats\./)).toBeVisible();
	await checkBothWidths();
	await shoot("search-empty");
	// The search run again keeps the filter, which only its own link takes off.
	await expect(page.locator('form input[name="nouveaux"]')).toHaveValue("1");
	await page.getByRole("link", { name: "Afficher tous les résultats" }).click();
	await expect(page).toHaveURL(new RegExp(`${LISTING}$`));
});

test("the owner states it with the keyboard, and the public pages show it with its date", async () => {
	test.setTimeout(120_000);
	// Cached before the statement, as every visitor has seen them.
	for (const url of [PUBLIC, NAMED, LISTING]) {
		await page.goto(url);
		await expect(page.getByText(/Indiqué le /)).toHaveCount(0);
	}
	await page.goto("/fr/pro/horaires");
	const editor = page.getByRole("region", { name: "Nouveaux patients", exact: true });
	await expect(editor.getByRole("button", { name: "Confirmer aujourd’hui" })).toHaveCount(0);
	const silent = editor.getByRole("radio", { name: "Je ne l’indique pas" });
	await expect(silent).toBeChecked();
	// The opposite of the open agenda first: said, and neither is changed.
	await editor.getByRole("radio", { name: "N’accepte pas de nouveaux patients" }).check();
	const save = editor.getByRole("button", { name: "Enregistrer" });
	await save.press("Enter");
	await expect(editor.getByText("Enregistré. Votre page publique est à jour.")).toBeVisible();
	await expect(
		editor.getByText(
			"Votre réservation en ligne accepte encore les nouveaux patients dans ce lieu.",
		),
	).toBeVisible();
	await expect(editor.getByRole("link", { name: "Ouvrir les réglages de l’agenda" })).toBeVisible();
	await checkBothWidths();
	await shoot("editor-disagrees");

	await editor.getByRole("radio", { name: "N’accepte pas de nouveaux patients" }).focus();
	await page.keyboard.press("ArrowUp");
	await page.keyboard.press("ArrowUp");
	await page.keyboard.press("ArrowUp");
	await expect(editor.getByRole("radio", { name: OPEN })).toBeChecked();
	await save.press("Enter");
	await expect(editor.getByText(`Affiché jusqu’au ${day(90)}`)).toBeVisible();
	await expect(editor.getByText(/Votre réservation en ligne/)).toHaveCount(0);
	await expectNoAxeViolations(page);
	await shoot("editor");

	await page.goto(PUBLIC);
	const main = page.getByRole("main");
	await expect(main.getByText(OPEN)).toBeVisible();
	await expect(main.getByText(`Indiqué le ${day(0)}`)).toBeVisible();
	await checkBothWidths();
	await shoot("public");
	for (const [url, name] of [
		[NAMED, "search-name"],
		[LISTING, "listing"],
	] as const) {
		await page.goto(url);
		const card = page.getByRole("listitem").filter({ hasText: "Essaibh" }).first();
		await expect(card).toContainText(`${OPEN} · Indiqué le ${day(0)}`);
		expect(await axeViolations(page)).toEqual([]);
		await shoot(name);
	}
});

test("the filter works without JavaScript and combines with the place", async ({ browser }) => {
	const plain = await browser.newContext({ locale: "fr-FR", javaScriptEnabled: false });
	const visitor = await plain.newPage();
	// From the page that lists everyone, which only a search can narrow.
	await visitor.goto(LISTING);
	await visitor
		.getByRole("link", { name: "Seulement ceux qui acceptent de nouveaux patients" })
		.click();
	const results = visitor.getByRole("region", { name: /résultat/ }).getByRole("listitem");
	await expect(results).toHaveCount(1);
	await expect(results).toContainText("Denis Essaibh");
	await expect(visitor.getByText(/à ce jour\s: 1 parmi ces résultats\./)).toBeVisible();
	await expect(visitor.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
	await shoot("search-filtered", visitor);

	// By a name several bear, with the filter's own link, then back: nobody moves.
	await visitor.goto("/fr/recherche?quoi=Denis");
	const names = visitor.locator("ol li a.type-subtitle");
	const everyone = await names.allTextContents();
	expect(everyone.length).toBeGreaterThan(1);
	await visitor
		.getByRole("link", { name: "Seulement ceux qui acceptent de nouveaux patients" })
		.click();
	await expect(names).toHaveText(["Dr Denis Essaibh"]);
	await visitor.getByRole("link", { name: "Afficher tous les résultats" }).click();
	await expect(names).toHaveText(everyone);
	await plain.close();

	await page.goto("/fr/recherche?quoi=Denis&nouveaux=1");
	await expect(page.getByText(/Seulement ceux qui acceptent/)).toBeVisible();
	await checkBothWidths();
});

test("the job writes to the owner before it goes, one click confirms it, and it goes otherwise", async () => {
	test.setTimeout(120_000);
	// Days pass: moving the confirmation back is moving the clock on.
	const confirmedDaysAgo = (days: number) => sql`
		UPDATE directory.practitioner_new_patients
		SET confirmed_at = now() - ${`${days} days`}::interval
		WHERE practitioner_id = ${practitionerId}
	`;
	await confirmedDaysAgo(77);
	runJob("new-patients");
	const email = await waitForEmail(page.request, ownerEmail, /Acceptez-vous de nouveaux patients/);
	const link = email.text.match(/https?:\/\/\S+\/fr\/pro\/horaires#new-patients/)?.[0];
	expect(link).toBeTruthy();

	// Opening it confirms nothing; the button does.
	const statement = async () => {
		const [row] = await sql<{ days: number; reminded: boolean }[]>`
			SELECT floor(extract(epoch FROM now() - confirmed_at) / 86400)::integer AS days,
				reminded_at IS NOT NULL AS reminded
			FROM directory.practitioner_new_patients WHERE practitioner_id = ${practitionerId}
		`;
		return row;
	};
	await page.goto(new URL(link as string).pathname);
	const editor = page.getByRole("region", { name: "Nouveaux patients", exact: true });
	await expect(editor.getByText(`Affiché jusqu’au ${day(13)}`)).toBeVisible();
	expect(await statement()).toEqual({ days: 77, reminded: true });
	await editor.getByRole("button", { name: "Confirmer aujourd’hui" }).click();
	await expect(editor.getByText(`Affiché jusqu’au ${day(90)}`)).toBeVisible();
	expect(await statement()).toEqual({ days: 0, reminded: false });

	// Nobody confirmed it: the cached pages lose it by the job alone.
	const html = async (url: string) => (await page.request.get(url)).text();
	for (const url of [PUBLIC, LISTING]) expect(await html(url)).toContain("Indiqué le ");
	await confirmedDaysAgo(91);
	for (const url of [PUBLIC, LISTING]) expect(await html(url)).toContain("Indiqué le ");
	runJob("new-patients");
	for (const url of [PUBLIC, LISTING]) expect(await html(url)).not.toContain("Indiqué le ");
	await page.goto("/fr/pro/horaires");
	await expect(editor.getByText(/n’est plus affiché/)).toBeVisible();
	await checkBothWidths();
	await shoot("editor-lapsed");
});
