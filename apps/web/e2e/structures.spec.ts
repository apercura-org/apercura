import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { type Browser, type BrowserContext, expect, type Page, test } from "@playwright/test";
import { axeViolations } from "./axe";
import { ownClientAddress } from "./booking-helpers";
import { waitForEmail } from "./mailpit";
import { NOTIFICATIONS_URL } from "./notifications-env";
import { createProAccount, resetPractitioner, testDb } from "./pro";
import { revalidate } from "./revalidate";

/*
 * A health centre's page, from the claim of its person in charge to its visitors: the document and
 * the call, the administrator's decision, the facts and the hours it states, the practitioner it
 * invites and who leaves, the agenda it runs, the team, the hand-over and the end. The fictitious
 * centre of the fixtures and a practitioner no other spec uses; the feature is on on the second
 * server only, and absent from the first one, where directory.spec.ts reads the same centre.
 */

const CENTRE = {
	finess: "759999106",
	slug: "centre-de-sante-chrysalide-759999106",
	name: "Centre de Sante Chrysalide",
};
const DOCTOR = { rpps: "19999991300", slug: "anne-essaibe-19999991300", name: "Anne Essaibe" };
const PUBLIC = `/fr/etablissement/${CENTRE.slug}`;
const BIO = "Soins de premier recours, sur rendez-vous, pour les adultes et les enfants.";

test.describe.configure({ mode: "serial" });

const sql = testDb();
type Person = { context: BrowserContext; page: Page; email: string };
let owner: Person;
let doctor: Person;
let admin: Person;

async function person(
	browser: Browser,
	request: Parameters<typeof createProAccount>[1],
	name: string,
	platformAdmin = false,
): Promise<Person> {
	const context = await browser.newContext({ locale: "fr-FR", baseURL: NOTIFICATIONS_URL });
	const page = await context.newPage();
	await ownClientAddress(page);
	const account = await createProAccount(page, request, {
		name,
		baseURL: NOTIFICATIONS_URL,
		platformAdmin,
	});
	return { context, page, email: account.email };
}

/** The practitioner's page, claimed and published, with an agenda open to bookings. */
async function seedDoctor(email: string) {
	const organizationId = randomUUID();
	await sql.begin(async (tx) => {
		const [row] = await tx<{ id: number; siteId: number }[]>`
			SELECT p.id, a.site_id AS "siteId" FROM directory.practitioners p
			JOIN directory.activities a ON a.practitioner_id = p.id AND a.is_primary
			WHERE p.national_id = ${DOCTOR.rpps}
		`;
		if (!row) throw new Error("Import packages/etl/fixtures/fr first.");
		await tx`
			INSERT INTO directory.organization (id, name, slug)
			VALUES (${organizationId}, ${DOCTOR.name}, ${`structures-${organizationId}`})
		`;
		await tx`
			INSERT INTO directory.member (id, organization_id, user_id, role)
			SELECT ${randomUUID()}, ${organizationId}, id, 'owner' FROM directory."user"
			WHERE email = ${email}
		`;
		await tx`
			UPDATE directory.practitioners SET claim_status = 'claimed', owner_org_id = ${organizationId}
			WHERE id = ${row.id}
		`;
		await tx`
			INSERT INTO directory.practitioner_profiles (practitioner_id, headline, published_at)
			VALUES (${row.id}, 'Médecin de famille', now())
		`;
		await tx`
			INSERT INTO care.calendars (organization_id, practitioner_id, site_id, time_zone, status,
				opened_at, min_notice_min, horizon_days, step_min, manual_validation,
				cancellation_cutoff_min, require_phone, ask_first_visit)
			VALUES (${organizationId}, ${row.id}, ${row.siteId}, 'Europe/Paris', 'open', now(), 60, 60,
				15, false, 1440, true, true)
		`;
		await tx`SELECT directory.refresh_practitioner(${[row.id]}::integer[])`;
	});
}

/**
 * axe in both themes on a phone, where nothing may scroll sideways, then on a desktop, with the
 * design review captures (E2E_SCREENSHOTS_DIR).
 */
async function check(target: Page, name: string) {
	const dir = process.env.E2E_SCREENSHOTS_DIR;
	if (dir) mkdirSync(dir, { recursive: true });
	for (const [label, width, height] of [
		["mobile", 390, 844],
		["desktop", 1280, 900],
	] as const) {
		await target.setViewportSize({ width, height });
		await target.waitForTimeout(250);
		expect(
			await target.evaluate(() => document.documentElement.scrollWidth),
			name,
		).toBeLessThanOrEqual(width);
		expect(await axeViolations(target), name).toEqual([]);
		for (const colorScheme of dir ? (["light", "dark"] as const) : []) {
			await target.emulateMedia({ colorScheme });
			await target.waitForTimeout(300);
			await target.screenshot({
				path: join(dir as string, `${name}-${label}-${colorScheme}.png`),
				fullPage: true,
			});
		}
		await target.emulateMedia({ colorScheme: null });
	}
}

const nav = (page: Page) => page.getByRole("navigation", { name: "Espace praticien" });
/** A text of the page shown: the router keeps the former one in the document, hidden. */
const shown = (page: Page, text: string | RegExp) => page.getByRole("main").getByText(text);
const tabs = (page: Page) => page.getByRole("navigation", { name: `Pages de ${CENTRE.name}` });

async function openStructure(page: Page) {
	await page.goto("/fr/pro/structures");
	await page.getByRole("main").getByRole("link", { name: CENTRE.name, exact: true }).click();
	await expect(page.getByRole("heading", { level: 1, name: CENTRE.name })).toBeVisible();
}

const AGENDA_CALLS = /\/api\/trpc\/[^?]*agenda\.(calendars|list)/;

/** Answers the agenda's reads of one organization with an error, the others as the server does. */
async function failAgendasOf(page: Page, organizationId: string) {
	await page.route(AGENDA_CALLS, async (route) => {
		const asked = new URL(route.request().url());
		const inputs = JSON.parse(asked.searchParams.get("input") ?? "{}") as Record<
			string,
			{ json?: { organizationId?: string } }
		>;
		const response = await route.fetch();
		const answers = (await response.json()) as unknown[];
		await route.fulfill({
			response,
			json: answers.map((answer, index) =>
				inputs[index]?.json?.organizationId === organizationId
					? {
							error: {
								json: {
									message: "UNAVAILABLE",
									code: -32603,
									data: { code: "INTERNAL_SERVER_ERROR", httpStatus: 500 },
								},
							},
						}
					: answer,
			),
		});
	});
}

test.beforeAll(async ({ browser, request }) => {
	test.setTimeout(300_000);
	const pages = [await resetPractitioner(CENTRE.finess), await resetPractitioner(DOCTOR.rpps)];
	owner = await person(browser, request, "Exemple Responsable");
	doctor = await person(browser, request, DOCTOR.name);
	await seedDoctor(doctor.email);
	admin = await person(browser, request, "Exemple Administrateur", true);
	// The build rendered the centre's page, with the feature off: this server renders it again.
	await revalidate(
		request,
		pages.map((id) => `practitioner:${id}`),
	);
	await expect(async () => {
		expect(await (await request.get(PUBLIC)).text()).toContain("Gérez sa page");
	}).toPass();
});

test.afterAll(async () => {
	for (const someone of [owner, doctor, admin]) await someone?.context.close();
	await resetPractitioner(CENTRE.finess);
	await resetPractitioner(DOCTOR.rpps);
	await sql.end();
});

test.use({ baseURL: NOTIFICATIONS_URL });

test("the person in charge claims the centre, and an administrator decides", async () => {
	test.setTimeout(180_000);
	const { page } = owner;
	await page.goto(PUBLIC);
	await page.getByRole("link", { name: "Gérez sa page" }).click();
	await expect(page).toHaveURL(`/fr/pro/revendiquer?finess=${CENTRE.finess}`);
	await expect(page.getByRole("heading", { level: 2, name: CENTRE.name })).toBeVisible();
	await check(page, "claim-start");
	await page.getByRole("button", { name: /Je suis responsable de cette structure/ }).click();
	await expect(page).toHaveURL(/\/pro\/revendiquer\/[0-9a-f-]{36}$/);

	await expect(page.getByRole("heading", { name: "Pro Santé Connect", level: 2 })).toHaveCount(0);
	await page
		.locator('input[type="file"]')
		.first()
		.setInputFiles({
			name: "mandat.pdf",
			mimeType: "application/pdf",
			buffer: Buffer.from("%PDF-1.4\n% synthetic mandate\n%%EOF\n"),
		});
	await expect(
		page.getByRole("listitem").filter({ hasText: "Document désignant la personne responsable" }),
	).toBeVisible();
	await page.getByRole("button", { name: "Afficher mon code" }).click();
	const code = (await page.getByTestId("callback-code").textContent())?.trim() ?? "";
	await check(page, "claim-proofs");
	await page.getByRole("button", { name: "Envoyer pour examen" }).click();
	await expect(shown(page, "Votre revendication est en cours d’examen").first()).toBeVisible();

	const review = admin.page;
	await review.goto("/fr/pro/admin/revendications");
	await review.getByRole("link", { name: new RegExp(CENTRE.name) }).click();
	await check(review, "claim-review");
	await review.getByLabel(/Code lu par le cabinet/).fill(code);
	await review.getByRole("button", { name: "Vérifier le code" }).click();
	await expect(shown(review, "Le rappel téléphonique a réussi.")).toBeVisible();
	await review.getByRole("button", { name: "Approuver", exact: true }).click();
	await expect(review).toHaveURL(/\/pro\/admin\/revendications$/);

	await page.reload();
	await page.getByRole("link", { name: "Ouvrir la structure" }).click();
	await expect(page.getByRole("heading", { level: 1, name: CENTRE.name })).toBeVisible();
	const { text } = await waitForEmail(page.request, owner.email, /^La page de votre structure/);
	expect(text).toContain("/fr/pro/structures");
});

test("the centre states its facts and its hours, and its public page says who states them", async () => {
	test.setTimeout(150_000);
	const { page } = owner;
	await openStructure(page);
	await check(page, "structure-page");
	await page.getByRole("textbox", { name: "Présentation" }).fill("<b>Le meilleur centre</b>");
	await page.getByRole("textbox", { name: "Téléphone" }).fill("12");
	const save = page.getByRole("button", { name: "Enregistrer la page" });
	await save.click();
	const phone = page.getByRole("textbox", { name: "Téléphone" });
	await expect(phone).toHaveAttribute("aria-invalid", "true");
	await expect(shown(page, /Texte simple uniquement/)).toBeVisible();
	await check(page, "structure-page-errors");
	await page.getByRole("textbox", { name: "Présentation" }).fill(BIO);
	await phone.fill("01 99 00 04 56");
	await page.locator("label").filter({ hasText: "Anglais" }).first().click();
	await save.click();
	await expect(shown(page, "Enregistré. Votre page publique est à jour.")).toBeVisible();

	await tabs(page).getByRole("link", { name: "Horaires et fermetures" }).click();
	await page.getByRole("button", { name: "Ajouter des horaires, Lundi" }).press("Enter");
	await expect(page.getByLabel("Lundi, ouverture")).toHaveValue("09:00");
	await check(page, "structure-hours");
	await page.getByRole("button", { name: "Enregistrer les horaires" }).click();
	await expect(shown(page, "Enregistré. Votre page publique est à jour.")).toBeVisible();

	await page.goto(PUBLIC);
	const main = page.getByRole("main");
	await expect(main.getByText(BIO)).toBeVisible();
	await expect(main.getByRole("link", { name: "01 99 00 04 56", exact: true })).toBeVisible();
	await expect(main.getByText("Anglais", { exact: true })).toBeVisible();
	await expect(main.getByText("09:00–12:00").first()).toBeVisible();
	await expect(
		main.getByText(/^Déclaré par la structure, modifié pour la dernière fois le/),
	).toBeVisible();
	await expect(main.getByText(/^Cette page est gérée par la structure/)).toBeVisible();
	const structured = (
		await page.locator('script[type="application/ld+json"]').allTextContents()
	).join("\n");
	expect(structured).toContain('"openingHoursSpecification"');
	expect(structured).toContain("https://schema.org/Monday");
});

test("a practitioner it invites shows on both pages once they accept, and no more once they leave", async () => {
	test.setTimeout(180_000);
	const { page } = owner;
	await openStructure(page);
	await tabs(page).getByRole("link", { name: "Professionnels" }).click();
	const reference = page.getByRole("textbox", { name: "Numéro RPPS ou adresse de la page" });
	await reference.fill("19999990153");
	await page.getByRole("button", { name: "Envoyer l’invitation" }).click();
	await expect(reference).toHaveAccessibleDescription(/Personne ne gère encore la page/);
	await reference.fill(`${NOTIFICATIONS_URL}/fr/praticien/${DOCTOR.slug}`);
	await page.getByRole("button", { name: "Envoyer l’invitation" }).click();
	await expect(shown(page, "Invitation envoyée.")).toBeVisible();
	await expect(shown(page, /^.*Invitation du .*, sans réponse$/)).toBeVisible();
	await check(page, "structure-professionals");

	// Nothing shows until they agree.
	const visitor = doctor.page;
	await visitor.goto(PUBLIC);
	await expect(visitor.getByRole("main").getByText(/Essaibe/)).toHaveCount(0);

	await visitor.goto("/fr/pro/tableau-de-bord");
	await nav(visitor).getByRole("link", { name: "Structures" }).click();
	await check(visitor, "structures-invited");
	await visitor.getByRole("button", { name: `Accepter l’invitation de ${CENTRE.name}` }).click();
	await expect(shown(visitor, /affiche désormais votre nom/)).toBeVisible();

	await visitor.goto(PUBLIC);
	const main = visitor.getByRole("main");
	await check(visitor, "public-establishment");
	await expect(
		main.getByRole("link", { name: /^Prendre rendez-vous \(.*Anne Essaibe\)$/ }),
	).toHaveAttribute("href", `/fr/praticien/${DOCTOR.slug}?rdv=1`);
	await main.getByRole("link", { name: /^(Dr )?Anne Essaibe$/ }).click();
	await expect(visitor).toHaveURL(`/fr/praticien/${DOCTOR.slug}`);
	await expect(shown(visitor, /^Présenté par/)).toBeVisible();
	await check(visitor, "public-practitioner");
	await visitor.getByRole("main").getByRole("link", { name: CENTRE.name }).click();
	await expect(visitor).toHaveURL(PUBLIC);

	await visitor.goto("/fr/pro/structures");
	await visitor.getByRole("button", { name: `Se retirer de ${CENTRE.name}` }).click();
	await expect(shown(visitor, `${CENTRE.name} n’affiche plus votre nom.`)).toBeVisible();
	await visitor.goto(PUBLIC);
	await expect(main.getByText(/Essaibe/)).toHaveCount(0);
	await page.reload();
	await expect(shown(page, /Refus ou retrait le/)).toBeVisible();
	await reference.fill(DOCTOR.rpps);
	await page.getByRole("button", { name: "Envoyer l’invitation" }).click();
	await expect(reference).toHaveAccessibleDescription(/a refusé ou s’est retiré récemment/);
});

test("the centre runs the agenda of a practitioner who agrees, until they leave", async () => {
	test.setTimeout(240_000);
	const { page } = owner;
	await openStructure(page);
	await tabs(page).getByRole("link", { name: "Agenda du jour" }).click();
	await expect(shown(page, "Aucun agenda pour l’instant")).toBeVisible();
	await check(page, "structure-agenda-empty");
	await page.getByRole("link", { name: "Proposer de tenir un agenda" }).click();
	const reference = page.getByRole("textbox", { name: "Numéro RPPS ou adresse de la page" });
	await reference.fill("19999990153");
	await page.getByRole("button", { name: "Envoyer la proposition" }).click();
	await expect(reference).toHaveAccessibleDescription(/Personne ne gère la page/);
	await reference.fill(DOCTOR.rpps);
	await page.getByRole("button", { name: "Envoyer la proposition" }).click();
	await expect(shown(page, "Proposition envoyée.")).toBeVisible();
	await expect(shown(page, /Proposition du .*, sans réponse$/)).toBeVisible();
	await check(page, "structure-agendas-asked");

	// The practitioner says yes from their own space: they read what it means first.
	const visitor = doctor.page;
	await visitor.goto("/fr/pro/structures");
	await check(visitor, "practitioner-agendas-asked");
	await visitor.getByRole("button", { name: `Accepter la proposition de ${CENTRE.name}` }).click();
	const accept = visitor.getByRole("alertdialog");
	await expect(accept.getByText(/les rendez-vous pris sur place appartiennent/)).toBeVisible();
	await check(visitor, "practitioner-agendas-accept");
	await accept.getByRole("button", { name: "Accepter", exact: true }).click();
	await expect(shown(visitor, /tient désormais votre agenda sur place/)).toBeVisible();

	// The structure sets it up. Opening it is the settings page's own affair (agenda.spec.ts).
	await page.reload();
	await page.getByRole("link", { name: /^Configurer/ }).click();
	await expect(page.getByRole("heading", { level: 1, name: CENTRE.name })).toBeVisible();
	await expect(page.getByRole("link", { name: "Revenir aux agendas" })).toBeVisible();
	await check(page, "structure-agenda-settings");
	const [hosted] = await sql<{ id: string }[]>`
		UPDATE care.calendars c SET status = 'open', opened_at = now()
		FROM care.structure_agendas h
		JOIN directory.practitioners p ON p.id = h.practitioner_id
		WHERE h.calendar_id = c.id AND p.national_id = ${DOCTOR.rpps}
		RETURNING c.id
	`;
	expect(hosted).toBeDefined();

	// The day of every professional, for the team; with their own agenda, for the practitioner.
	await tabs(page).getByRole("link", { name: "Agenda du jour" }).click();
	await expect(shown(page, "Rien ce jour-là.")).toBeVisible();
	await page.getByRole("button", { name: "Ajouter un rendez-vous" }).click();
	await expect(page.getByRole("dialog", { name: "Ajouter à l’agenda" })).toBeVisible();
	await page.keyboard.press("Escape");
	await check(page, "structure-agenda-day");
	await visitor.goto("/fr/pro/aujourdhui");
	await expect(visitor.getByRole("heading", { name: "Prochain patient" })).toBeVisible();
	await check(visitor, "today-with-structure");

	// The structure's agenda cannot be read: theirs stays on the page, which says what is missing.
	const unread = shown(visitor, `L’agenda tenu par ${CENTRE.name} n’a pas pu être lu.`);
	await expect(unread).toHaveCount(0);
	const centreId = /structures\/([^/]+)\//.exec(page.url())?.[1] ?? "";
	expect(centreId).not.toBe("");
	await failAgendasOf(visitor, centreId);
	await visitor.reload();
	await expect(unread).toBeVisible();
	await expect(visitor.getByRole("heading", { name: "Prochain patient" })).toBeVisible();
	await check(visitor, "today-structure-unread");
	await visitor.unroute(AGENDA_CALLS);
	await visitor.getByRole("button", { name: "Réessayer" }).click();
	await expect(unread).toHaveCount(0);

	// They leave: nobody was expected, so it is over at once, on both sides.
	await visitor.goto("/fr/pro/structures");
	await visitor
		.getByRole("button", { name: `Ne plus confier votre agenda à ${CENTRE.name}` })
		.click();
	await visitor
		.getByRole("alertdialog")
		.getByRole("button", { name: "Se retirer", exact: true })
		.click();
	await expect(shown(visitor, `${CENTRE.name} ne tient plus votre agenda.`)).toBeVisible();
	await tabs(page).getByRole("link", { name: "Agendas tenus" }).click();
	await expect(page).toHaveURL(/\/agendas$/);
	await page.reload();
	await expect(shown(page, "La structure ne tient aucun agenda pour l’instant.")).toBeVisible();
});

test("the owner invites a manager, hands the page over, and the new owner gives it up", async () => {
	test.setTimeout(180_000);
	const { page } = owner;
	// The same two people went through many pages in the minute before: theirs is a fresh count.
	await sql`DELETE FROM directory.rate_limits WHERE key LIKE 'user:%'`;
	await openStructure(page);
	await tabs(page).getByRole("link", { name: "Équipe" }).click();
	await page.getByLabel("Adresse e-mail").fill(doctor.email);
	await page.getByRole("button", { name: "Envoyer l’invitation" }).click();
	await expect(shown(page, /^Invitation envoyée à/)).toBeVisible();
	await check(page, "structure-team");

	const { text } = await waitForEmail(page.request, doctor.email, /vous invite à gérer la page/);
	expect(text).not.toMatch(/patient/i);
	const link = /https?:\/\/\S+\/pro\/invitation\/[^\s)]+/.exec(text)?.[0] ?? "";
	const manager = doctor.page;
	await manager.goto(link);
	await expect(manager.getByRole("heading", { level: 1 })).toHaveText("Rejoindre une équipe");
	await check(manager, "invitation");
	await manager.getByRole("button", { name: "Rejoindre l’équipe" }).click();
	await expect(manager).toHaveURL(/\/fr\/pro\/structures$/);
	await openStructure(manager);
	// The page, the hours and the day of the agendas: the team, the professionals and the ownership
	// are the owner's.
	await expect(tabs(manager).getByRole("link")).toHaveText([
		"Page",
		"Horaires et fermetures",
		"Agenda du jour",
	]);
	await expect(manager.getByRole("heading", { name: "Qui est responsable" })).toHaveCount(0);
	const response = await manager.goto(`${manager.url()}/equipe`);
	expect(response?.status()).toBeLessThan(500);
	await expect(manager.getByRole("heading", { level: 1, name: CENTRE.name })).toHaveCount(0);

	await openStructure(page);
	await page
		.getByRole("radiogroup", { name: "Nouvelle personne responsable" })
		.getByText(doctor.email)
		.click();
	await page.getByRole("button", { name: "Transmettre la page" }).click();
	const confirm = page.getByRole("alertdialog");
	await check(page, "structure-transfer");
	await confirm.getByRole("button", { name: "Transmettre", exact: true }).click();
	await expect(page).toHaveURL(/\/fr\/pro\/structures$/);
	await openStructure(page);
	await expect(tabs(page).getByRole("link")).toHaveText([
		"Page",
		"Horaires et fermetures",
		"Agenda du jour",
	]);

	await openStructure(manager);
	await manager.getByRole("button", { name: "Ne plus gérer cette page" }).click();
	await manager
		.getByRole("alertdialog")
		.getByRole("button", { name: "Supprimer et arrêter" })
		.click();
	await expect(manager).toHaveURL(/\/fr\/pro\/structures$/);
	await manager.goto(PUBLIC);
	const main = manager.getByRole("main");
	await expect(main.getByRole("link", { name: "Gérez sa page" })).toBeVisible();
	await expect(main.getByText(BIO)).toHaveCount(0);
	await expect(main.getByText(/01 99 00 04 56/)).toHaveCount(0);
	await page.goto("/fr/pro/structures");
	await expect(page.getByRole("main").getByRole("link", { name: CENTRE.name })).toHaveCount(0);
	await check(page, "structures-empty");
});

test.describe("switched off", () => {
	test.use({ baseURL: `http://localhost:${process.env.E2E_PORT ?? 3100}` });

	test("nothing of it exists", async ({ page }) => {
		const structure = "/fr/pro/structures/00000000-0000-4000-8000-000000000000";
		for (const path of [
			"/fr/pro/structures",
			structure,
			`${structure}/horaires`,
			`${structure}/agenda`,
			`${structure}/agendas`,
		]) {
			expect((await page.request.get(path)).status(), path).toBe(404);
		}
		await page.goto(PUBLIC);
		await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
		await expect(page.getByRole("link", { name: "Gérez sa page" })).toHaveCount(0);
		const refused = await page.request.get(
			`/api/trpc/structures.preview?input=${encodeURIComponent(JSON.stringify({ json: { finess: CENTRE.finess } }))}`,
		);
		expect(refused.ok()).toBe(false);
	});
});
