import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { type APIRequestContext, expect, type Page, test } from "@playwright/test";
import { axeViolations } from "./axe";
import { E2E_BOOKING_ENV } from "./booking-env";
import { capture, ownClientAddress, patient } from "./booking-helpers";
import { waitForEmail } from "./mailpit";
import { NOTIFICATIONS_URL } from "./notifications-env";
import { resetPractitioner, testDb } from "./pro";
import { revalidate } from "./revalidate";

/*
 * The alerts about new patients, on the second server where they are on (e2e/notifications-env.ts):
 * a page that takes nobody leads to the form, the emailed link confirms, the job writes once the
 * practitioner says yes, and the same link changes and stops everything. Then their absence on the
 * server every other spec uses. Synthetic data only, of a practitioner no other spec uses.
 */

const PRACTITIONER = {
	rpps: "19999992993",
	slug: "jules-essaihr-19999992993",
	lastName: "Essaihr",
};
const PUBLIC = `/fr/praticien/${PRACTITIONER.slug}`;
const LINK = "Me prévenir quand un professionnel proche accepte de nouveaux patients";
const TITLE = "Être prévenu quand un professionnel proche accepte de nouveaux patients";
const FORM = "/fr/alerte-nouveaux-patients";
const MANAGE = `${FORM}/gerer`;
/** Nobody there has stated anything: the filter empties the results. */
const EMPTY_SEARCH = `/fr/recherche?${new URLSearchParams({
	quoi: "Sage-femme",
	ou: "Paris 20e Arrondissement",
	nouveaux: "1",
})}`;

test.describe.configure({ mode: "serial" });

/** The page claimed and published; its owner states that they take nobody. */
async function seedOwnedPage(request: APIRequestContext) {
	await resetPractitioner(PRACTITIONER.rpps);
	const sql = testDb();
	try {
		const [row] = await sql<{ id: number; siteId: number }[]>`
			SELECT p.id, a.site_id AS "siteId" FROM directory.practitioners p
			JOIN directory.activities a ON a.practitioner_id = p.id AND a.is_primary
			WHERE p.national_id = ${PRACTITIONER.rpps}
		`;
		if (!row) throw new Error("Import packages/etl/fixtures/fr first.");
		const organizationId = `e2e-alerts-${randomUUID().slice(0, 8)}`;
		await sql.begin(async (tx) => {
			await tx`
				INSERT INTO directory.organization (id, name, slug)
				VALUES (${organizationId}, 'Jules Essaihr', ${organizationId})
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
			// The offline import may leave an address without a position: its town's, then.
			await tx`
				UPDATE directory.sites s SET location = c.centroid FROM directory.places c
				WHERE s.id = ${row.siteId} AND s.location IS NULL AND c.id = s.place_id
			`;
			await tx`SELECT directory.refresh_practitioner(${[row.id]}::integer[])`;
		});
		await state(row, "closed");
		// Another spec may have read the page already: it is served once more while it is rendered.
		await revalidate(request, [`practitioner:${row.id}`]);
		return row;
	} finally {
		await sql.end();
	}
}

/** What the owner's form writes. */
async function state({ id, siteId }: { id: number; siteId: number }, status: "open" | "closed") {
	const sql = testDb();
	try {
		await sql`
			INSERT INTO directory.practitioner_new_patients (practitioner_id, site_id, status, confirmed_at)
			VALUES (${id}, ${siteId}, ${status}, now())
			ON CONFLICT (practitioner_id, site_id) DO UPDATE
				SET status = excluded.status, confirmed_at = excluded.confirmed_at
		`;
	} finally {
		await sql.end();
	}
}

/** What `jobs:tick` does every five minutes, for these alerts. */
function runJob() {
	execFileSync("bun", ["run", "jobs:tick", "new-patient-alerts"], {
		cwd: fileURLToPath(new URL("..", import.meta.url)),
		env: {
			...process.env,
			...E2E_BOOKING_ENV,
			APP_URL: NOTIFICATIONS_URL,
			FEATURE_NEW_PATIENT_ALERTS: "true",
			SMTP_ALLOW_INSECURE: "true",
			SKIP_ENV_VALIDATION: "1",
		},
		stdio: "inherit",
	});
}

/** Both widths, both themes, no sideways scroll. */
async function expectAccessibleStep(page: Page, name: string) {
	for (const [label, width, height] of [
		["desktop", 1280, 900],
		["mobile", 390, 844],
	] as const) {
		await page.setViewportSize({ width, height });
		expect(await axeViolations(page), `${name} at ${width} px`).toEqual([]);
		expect(
			await page.evaluate(
				() => document.documentElement.scrollWidth - document.documentElement.clientWidth,
			),
			`${name} at ${width} px`,
		).toBeLessThanOrEqual(0);
		for (const colorScheme of ["light", "dark"] as const) {
			await page.emulateMedia({ colorScheme });
			await capture(page, `new-patient-alerts-${name}-${label}-${colorScheme}`);
		}
		await page.emulateMedia({ colorScheme: null });
	}
}

const heading = (page: Page, name: string) => page.getByRole("heading", { level: 1, name });

test.describe("with the feature on", () => {
	test.use({ baseURL: NOTIFICATIONS_URL });

	test("someone asks, confirms, is told once the practitioner says yes, and stops", async ({
		page,
		request,
	}) => {
		test.setTimeout(240_000);
		const practice = await seedOwnedPage(request);
		// The job has read that they take nobody, whatever an earlier run of this spec left.
		runJob();
		const { email } = patient("new-patient-alerts");
		await ownClientAddress(page);

		// An empty search, then a page that takes nobody, both lead to the form.
		await page.goto(EMPTY_SEARCH);
		await expect(page.getByRole("link", { name: LINK })).toHaveAttribute(
			"href",
			/\/fr\/alerte-nouveaux-patients\?specialite=sage-femme&lieu=\d+$/,
		);
		await expect(async () => {
			await page.goto(PUBLIC);
			await expect(page.getByRole("link", { name: LINK })).toBeVisible({ timeout: 2_000 });
		}).toPass({ timeout: 30_000 });
		await expectAccessibleStep(page, "practitioner");
		await page.getByRole("link", { name: LINK }).click();
		await expect(heading(page, TITLE)).toBeVisible();
		await expect(page.getByText("Sage-femme · Paris 20e", { exact: false })).toBeVisible();
		await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
		await expectAccessibleStep(page, "form");

		// Nothing typed: the error is on its field.
		const field = page.getByLabel("Votre adresse e-mail");
		const submit = page.getByRole("button", { name: "Demander à être prévenu" });
		await submit.click();
		await expect(field).toBeFocused();
		await expect(field).toHaveAttribute("aria-invalid", "true");
		await expectAccessibleStep(page, "error");

		await field.fill(email);
		await expect(page.getByRole("radio", { name: /20\skm/ })).toBeChecked();
		await page.getByRole("radio", { name: /10\skm/ }).check({ force: true });
		await submit.click();
		await expect(page.getByText("Consultez vos e-mails")).toBeVisible({ timeout: 20_000 });
		await expectAccessibleStep(page, "asked");

		// Nothing starts before the button of the page the email leads to.
		const asked = await waitForEmail(request, email, /^Confirmez votre alerte/);
		const link = asked.text.match(/https?:\/\/\S+\/gerer\?\S+/)?.[0] ?? "";
		const opened = await page.goto(link);
		expect(opened?.headers()["referrer-policy"]).toBe("no-referrer");
		expect(opened?.headers()["cache-control"]).toContain("no-store");
		await expect(heading(page, "Vos alertes sur les nouveaux patients")).toBeVisible();
		await expect(page.getByText(/^Pas encore confirmée/)).toBeVisible();
		expect(await page.content()).not.toContain(email);
		await expectAccessibleStep(page, "unconfirmed");
		await page.getByRole("button", { name: "Confirmer cette alerte" }).click();
		await expect(page.getByText("Votre alerte est confirmée.")).toBeVisible();
		await expect(page.getByText(/^Active jusqu’au /)).toBeVisible();
		await expectAccessibleStep(page, "active");

		await page.getByRole("radio", { name: /50\skm/ }).check({ force: true });
		await page.getByRole("button", { name: "Changer la distance" }).click();
		await expect(page.getByText("La distance est modifiée.")).toBeVisible();
		await expect(page.getByRole("heading", { level: 2, name: /50\skm autour/ })).toBeVisible();

		await state(practice, "open");
		runJob();
		const told = await waitForEmail(request, email, /accepte de nouveaux patients$/);
		expect(told.text).toContain(PRACTITIONER.lastName);
		expect(told.text).toContain(PUBLIC);
		expect(told.text).toContain("ni une recommandation ni un palmarès");
		expect(told.text).not.toContain(email);

		// The link of that message is the same one: it stops, and nothing is left.
		const manage = told.text.match(/https?:\/\/\S+\/gerer\?\S+/)?.[0] ?? "";
		await page.goto(manage);
		await page.getByRole("button", { name: "Arrêter cette alerte" }).click();
		await expect(heading(page, "Vous n’avez aucune alerte")).toBeVisible();
		await expectAccessibleStep(page, "stopped");

		// An altered link says so, and an address without a search says where to start.
		await page.goto(`${MANAGE}?token=incomplet`);
		await expect(heading(page, "Ce lien ne fonctionne pas")).toBeVisible();
		await page.goto(FORM);
		await expect(page.getByRole("link", { name: "Chercher dans l’annuaire" })).toBeVisible();
		await expectAccessibleStep(page, "start");
		await resetPractitioner(PRACTITIONER.rpps);
	});
});

test("nothing of it shows where the feature is off", async ({ page, request }) => {
	await seedOwnedPage(request);
	for (const path of [FORM, MANAGE, "/fr-en/alerte-nouveaux-patients"]) {
		expect((await page.goto(path))?.status(), path).toBe(404);
	}
	expect((await request.get("/api/new-patient-alerts")).status()).toBe(404);
	expect((await request.post("/api/new-patient-alerts")).status()).toBe(404);
	await expect(async () => {
		await page.goto(PUBLIC);
		await expect(page.getByText("N’accepte pas de nouveaux patients")).toBeVisible({
			timeout: 2_000,
		});
	}).toPass({ timeout: 30_000 });
	await expect(page.getByRole("link", { name: LINK })).toHaveCount(0);
	await page.goto(EMPTY_SEARCH);
	await expect(page.getByRole("link", { name: LINK })).toHaveCount(0);
	await resetPractitioner(PRACTITIONER.rpps);
});
