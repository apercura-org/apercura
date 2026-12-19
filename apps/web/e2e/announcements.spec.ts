import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { type BrowserContext, expect, type Page, test } from "@playwright/test";
import { axeViolations } from "./axe";
import { E2E_BOOKING_ENV } from "./booking-env";
import { createProAccount, expectNoAxeViolations, resetPractitioner, testDb } from "./pro";

/*
 * Announcements, from the owner's editor at `/pro/horaires` to the public page: one written from
 * a template shows in "Informations du cabinet", an urgent one as a banner on top, with the way
 * to report them; once over, the scheduled job takes them off the page. A fictitious practitioner
 * of the fixtures that no other spec uses; the server runs with FEATURE_ANNOUNCEMENTS.
 */

const PRACTITIONER = { rpps: "19999991409", slug: "anne-essaibo-19999991409" };
const PUBLIC = `/fr/praticien/${PRACTITIONER.slug}`;

test.describe.configure({ mode: "serial" });

const sql = testDb();
let context: BrowserContext;
let page: Page;
let practitionerId = 0;

/** A civil day in Paris, `offset` days from today, as the database takes it. */
function day(offset: number) {
	return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris" }).format(
		Date.now() + offset * 86_400_000,
	);
}

/** The page claimed and published by the account. */
async function seedOwnedPage(ownerEmail: string) {
	const [row] = await sql<{ id: number }[]>`
		SELECT id FROM directory.practitioners WHERE national_id = ${PRACTITIONER.rpps}
	`;
	if (!row) throw new Error("Import packages/etl/fixtures/fr first.");
	practitionerId = row.id;
	const organizationId = randomUUID();
	await sql.begin(async (tx) => {
		await tx`
			INSERT INTO directory.organization (id, name, slug)
			VALUES (${organizationId}, 'Anne Essaibo', ${`announcements-${organizationId}`})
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

/** The page as a new visitor is served it. */
async function publicHtml() {
	const response = await page.request.get(PUBLIC);
	expect(response.status()).toBe(200);
	return response.text();
}

test.beforeAll(async ({ browser, request, baseURL }) => {
	test.setTimeout(180_000);
	await resetPractitioner(PRACTITIONER.rpps);
	context = await browser.newContext({ locale: "fr-FR" });
	page = await context.newPage();
	const account = await createProAccount(page, request, {
		name: "Anne Essaibo",
		baseURL: baseURL as string,
	});
	await seedOwnedPage(account.email);
	// The claim was written behind the server's back: the job expires the page it cached.
	runJob("next-free");
});

test.afterAll(async () => {
	await context?.close();
	await resetPractitioner(PRACTITIONER.rpps);
	await sql.end();
});

test("an announcement written from a template shows on the page, the urgent one on top", async () => {
	test.setTimeout(120_000);
	await page.goto("/fr/pro/horaires");
	const section = page.getByRole("region", { name: "Informations aux patients" });
	await expect(section).toBeVisible();
	await expect(section.getByText("Aucune information affichée ou prévue.")).toBeVisible();
	await expect(section.getByText(/ni publicité, ni conseil médical/)).toBeVisible();

	// From a template: the form is filled, and the preview shows it as patients will see it.
	await section.getByRole("button", { name: "Ajouter une information" }).click();
	const dialog = page.getByRole("dialog", { name: "Ajouter une information" });
	await dialog.getByRole("combobox", { name: "Partir d’un modèle" }).click();
	await page.getByRole("option", { name: "Laisser un message", exact: true }).click();
	await expect(dialog.getByLabel("Titre")).toHaveValue("Pour laisser un message");
	const preview = dialog.getByRole("region", { name: "Aperçu" });
	await expect(preview.getByRole("heading", { name: "Pour laisser un message" })).toBeVisible();
	await expect(preview.locator("strong", { hasText: "date de naissance" })).toBeVisible();
	expect(await axeViolations(page)).toEqual([]);

	// A link anywhere else than an https address or a page of the site is refused, on its field.
	const body = dialog.getByLabel("Texte");
	await body.fill("Voir [ce site](http://example.org).");
	await dialog.getByRole("button", { name: "Enregistrer l’information" }).click();
	await expect(body).toBeFocused();
	await expect(body).toHaveAccessibleDescription(/Un lien doit commencer par https:\/\//);
	await body.fill(
		"Laissez votre **nom**, votre **date de naissance** et un numéro où vous rappeler.\n\n<script>alert(1)</script>",
	);
	await dialog.getByRole("button", { name: "Enregistrer l’information" }).click();
	await expect(body).toHaveAccessibleDescription(/Pas de HTML/);
	await body.fill(
		"Laissez votre **nom**, votre **date de naissance** et un numéro où vous rappeler.",
	);
	await dialog.getByRole("button", { name: "Enregistrer l’information" }).click();
	await expect(dialog).toBeHidden();
	await expect(
		page.getByText("Information enregistrée. Votre page publique est à jour."),
	).toBeVisible();
	await expect(section.getByText("Affichée sur votre page")).toBeVisible();

	// An urgent one, typed with the keyboard.
	await section.getByRole("button", { name: "Ajouter une information" }).press("Enter");
	await dialog.getByRole("radio", { name: /^Urgent/ }).check();
	await dialog.getByLabel("Titre").fill("Canicule");
	await dialog.getByLabel("Texte").fill("Buvez de l’eau régulièrement.");
	await dialog.getByRole("button", { name: "Enregistrer l’information" }).press("Enter");
	await expect(dialog).toBeHidden();
	await expectNoAxeViolations(page);

	await page.goto(PUBLIC);
	const main = page.getByRole("main");
	const block = main.getByRole("region", { name: "Informations du cabinet" });
	await expect(block.getByRole("heading", { name: "Pour laisser un message" })).toBeVisible();
	await expect(block.locator("strong", { hasText: "date de naissance" })).toBeVisible();
	await expect(block.getByRole("link", { name: "Signaler ces informations" })).toHaveAttribute(
		"href",
		`${PUBLIC}/signaler`,
	);
	const urgent = main.getByRole("list", { name: "Informations urgentes du cabinet" });
	await expect(urgent.getByText("Canicule")).toBeVisible();
	// Above the rest of the page.
	const [bannerTop, blockTop] = await Promise.all([
		urgent.evaluate((node) => node.getBoundingClientRect().top),
		block.evaluate((node) => node.getBoundingClientRect().top),
	]);
	expect(bannerTop).toBeLessThan(blockTop);
	await expect(block.getByText("Canicule")).toHaveCount(0);
	await expectNoAxeViolations(page);
});

test("an announcement leaves the page after its last day, by the scheduled job alone", async () => {
	test.setTimeout(120_000);
	expect(await publicHtml()).toContain("Pour laisser un message");
	// Days pass: moving its dates back is moving the clock on. The page is still the cached one.
	await sql`
		UPDATE directory.practitioner_announcements SET starts_on = ${day(-5)}, ends_on = ${day(-1)}
		WHERE practitioner_id = ${practitionerId}
	`;
	expect(await publicHtml()).toContain("Pour laisser un message");
	runJob("announcements");
	const html = await publicHtml();
	expect(html).not.toContain("Pour laisser un message");
	expect(html).not.toContain("Canicule");
	expect(html).not.toContain("Informations du cabinet");

	// Over, it leaves the editor too.
	await page.goto("/fr/pro/horaires");
	await expect(page.getByText("Aucune information affichée ou prévue.")).toBeVisible();
});
