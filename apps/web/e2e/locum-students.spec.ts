import { expect, type Page, test } from "@playwright/test";
import { bookThroughPanel, ownClientAddress, panel, patient } from "./booking-helpers";
import { expectFieldError } from "./field-error";
import {
	claimPage,
	expectAccessible,
	fillDate,
	main,
	missionDays,
	openAccount,
	type Person,
	pageOf,
} from "./locum-helpers";
import { latestEmailText } from "./mailpit";
import { expectNoAxeViolations, resetPractitioner, testDb } from "./pro";

/*
 * A fictitious medical student who holds a replacement licence: they send it, an administrator
 * checks it and approves it, a doctor of the synthetic fixtures accepts them for two days; they
 * both sign the contract, the practice's page and the booking panel name the student without a
 * link; then the licence is revoked, both sides read it and the agenda closes. axe on every page,
 * light and dark.
 */

const PRACTICE = {
	rpps: "19999991524",
	name: "Claire Essaica",
	slug: "claire-essaica-19999991524",
};
const STUDENT = { firstName: "Noé", lastName: "Exemple" };
const NAME = `${STUDENT.firstName} ${STUDENT.lastName}`;
const HUB = "/fr/pro/remplacements";
const NOTE = /^Étudiant, licence de remplacement valable jusqu’au .+ \(Rhône\)\.$/;

let student: Person | undefined;
let admin: Person | undefined;
let practice: Person | undefined;
let engagementPath = "";

test.describe.configure({ mode: "serial" });

test.afterAll(async () => {
	for (const person of [student, admin, practice]) await person?.context.close();
	student = undefined;
	admin = undefined;
	practice = undefined;
	await resetPractitioner(PRACTICE.rpps);
});

/** The practice's page online, and its agenda open on the first replaced morning. */
async function openPracticeAgenda(day: string) {
	const sql = testDb();
	try {
		await sql.begin(async (tx) => {
			await tx`
				INSERT INTO directory.practitioner_profiles (practitioner_id, payment_methods, published_at)
				SELECT id, ARRAY['card'], now() FROM directory.practitioners
				WHERE national_id = ${PRACTICE.rpps}
			`;
			const [calendar] = await tx<{ id: string; orgId: string }[]>`
				INSERT INTO care.calendars (organization_id, practitioner_id, site_id, time_zone, status,
					opened_at, min_notice_min, horizon_days, step_min)
				SELECT p.owner_org_id, p.id, a.site_id, 'Europe/Paris', 'open', now(), 60, 60, 15
				FROM directory.practitioners p
				JOIN directory.activities a ON a.practitioner_id = p.id AND a.is_primary
				WHERE p.national_id = ${PRACTICE.rpps}
				RETURNING id, organization_id AS "orgId"
			`;
			if (!calendar) throw new Error("Seed: practice missing");
			await tx`
				INSERT INTO care.appointment_types (organization_id, calendar_id, name, duration_min)
				VALUES (${calendar.orgId}, ${calendar.id}, 'Consultation', 15)
			`;
			await tx`
				INSERT INTO care.availability_exceptions (organization_id, calendar_id, kind, span,
					from_local, until_local)
				VALUES (${calendar.orgId}, ${calendar.id}, 'open', 'time', ${`${day}T10:00`},
					${`${day}T11:00`})
			`;
			await tx`SELECT directory.refresh_practitioner(array_agg(id)) FROM directory.practitioners
				WHERE national_id = ${PRACTICE.rpps}`;
		});
	} finally {
		await sql.end();
	}
}

async function sign(page: Page, name: string) {
	await main(page)
		.getByRole("checkbox", { name: "J’ai lu ce document et j’accepte de le signer." })
		.check();
	await main(page).getByLabel("Saisissez vos prénom et nom").fill(name);
	await main(page).getByRole("button", { name: "Signer le contrat" }).click();
}

/** The last day printed on the licence: after the mission, and not near enough for a reminder. */
function licenceEnd(): string {
	const day = new Date();
	day.setUTCDate(day.getUTCDate() + 120);
	return day.toISOString().slice(0, 10);
}

async function choose(page: Page, label: string, option: string | RegExp) {
	await main(page).getByRole("combobox", { name: label }).click();
	await page.getByRole("option", { name: option }).click();
}

const chooseFile = (page: Page) =>
	main(page)
		.locator('input[type="file"]')
		.setInputFiles({
			name: "licence-de-remplacement.pdf",
			mimeType: "application/pdf",
			buffer: Buffer.from("%PDF-1.4\n% Licence de remplacement fictive\n%%EOF\n"),
		});

test("a student sends their replacement licence", async ({ browser, request, baseURL }) => {
	test.setTimeout(180_000);
	student = await openAccount(browser, request, { name: NAME, baseURL });
	const { page } = student;
	await page.goto("/fr/pro/tableau-de-bord");
	await page.getByRole("link", { name: "Envoyer ma licence" }).click();
	await expect(
		page.getByRole("heading", { level: 1, name: "Votre licence de remplacement" }),
	).toBeVisible();

	// Nurses are replaced by a registered colleague only: the article, and no form.
	await choose(page, "Profession", /^Infirmi/);
	await expect(main(page).getByText(/un étudiant infirmier ne peut pas remplacer/)).toBeVisible();
	await expect(main(page).getByText(/R\.4312-83, L\.4311-15/)).toBeVisible();
	await expect(page.getByRole("button", { name: "Envoyer pour contrôle" })).toHaveCount(0);
	await expectAccessible(page, "licence-registered-only");

	await choose(page, "Profession", "Médecin");
	await choose(page, "Spécialité", "Médecin généraliste");
	await page.getByRole("button", { name: "Envoyer pour contrôle" }).click();
	await expectFieldError(
		main(page).getByLabel("Prénom"),
		"Saisissez-le tel qu’il est imprimé sur la licence, en texte simple.",
	);
	await expect(main(page).getByText("Choisissez le fichier de la licence.")).toBeVisible();
	await expectAccessible(page, "licence-errors");

	await main(page).getByLabel("Prénom").fill(STUDENT.firstName);
	await main(page).getByLabel("Nom", { exact: true }).fill(STUDENT.lastName);
	await choose(page, "Conseil qui l’a délivrée", "Rhône (69)");
	await fillDate(page, "Dernier jour de la licence", licenceEnd());
	await chooseFile(page);
	await expect(main(page).getByText("licence-de-remplacement.pdf")).toBeVisible();
	await page.getByRole("button", { name: "Envoyer pour contrôle" }).click();
	await expect(main(page).getByText("Votre demande est bien reçue")).toBeVisible();
	await expect(page.getByRole("button", { name: "Retirer la demande" })).toBeVisible();
	await expectAccessible(page, "licence-pending");

	// Nothing is open before the review.
	await page.goto(HUB);
	await expect(main(page).getByText("Pas encore disponible pour votre compte")).toBeVisible();
	await expectAccessible(page, "hub-not-eligible");
	await page.goto("/fr/pro/admin/licences");
	await expect(page).toHaveURL(/\/pro\/tableau-de-bord$/);
});

test("an administrator compares it with the document, then approves it", async ({
	browser,
	request,
	baseURL,
}) => {
	test.setTimeout(180_000);
	admin = await openAccount(browser, request, { name: "Exemple Controle", baseURL });
	const { page, account } = admin;
	const sql = testDb();
	try {
		await sql`UPDATE directory."user" SET is_platform_admin = true WHERE email = ${account.email}`;
	} finally {
		await sql.end();
	}
	await page.goto("/fr/pro/tableau-de-bord");
	await page
		.getByRole("navigation", { name: "Espace praticien" })
		.getByRole("link", { name: "Licences d’étudiant" })
		.click();
	await expect(page.getByRole("heading", { level: 1, name: "Licences d’étudiant" })).toBeVisible();
	await expect(main(page).getByText(student?.account.email ?? "")).toBeVisible();
	await expectAccessible(page, "admin-licences");
	await main(page)
		.getByRole("row")
		.filter({ hasText: student?.account.email })
		.getByRole("link", { name: NAME })
		.click();
	await expect(page.getByRole("heading", { level: 1, name: `Licence de ${NAME}` })).toBeVisible();

	const href = await page.getByRole("link", { name: /^Ouvrir la licence/ }).getAttribute("href");
	const document = await page.request.get(href ?? "");
	expect(document.status()).toBe(200);
	expect(await document.text()).toContain("Licence de remplacement fictive");
	// The document is the administrators' only, its owner included.
	expect((await pageOf(student).request.get(href ?? "")).status()).toBe(403);

	// No approval without the two checks, the channel and the day.
	await page.getByRole("button", { name: "Approuver", exact: true }).click();
	await expect(main(page).getByText("Cochez une fois le contrôle fait.")).toHaveCount(2);
	await expectAccessible(page, "admin-licence-errors");
	await main(page)
		.getByRole("checkbox", { name: /^Le nom, la profession et les dates/ })
		.check({ force: true });
	await main(page)
		.getByRole("checkbox", { name: /^Le conseil qui l’a délivrée me l’a confirmée/ })
		.check({ force: true });
	await choose(page, "Comment il l’a confirmée", "Par téléphone");
	await fillDate(page, "Jour de la confirmation", new Date().toISOString().slice(0, 10));
	await expectAccessible(page, "admin-licence");
	await page.getByRole("button", { name: "Approuver", exact: true }).click();
	await expect(page).toHaveURL(/\/pro\/admin\/licences$/);

	expect(await latestEmailText(request, student?.account.email ?? "")).toContain(
		"Le conseil qui l’a délivrée a confirmé votre licence.",
	);
});

test("a practice accepts the student, and always reads that they are one", async ({
	browser,
	request,
	baseURL,
}) => {
	test.setTimeout(240_000);
	const theirs = pageOf(student);
	await theirs.goto(`${HUB}/licence`);
	await expect(theirs.getByRole("heading", { level: 2, name: "Licence approuvée" })).toBeVisible();
	await expect(
		theirs.getByRole("heading", { level: 2, name: "Renouveler votre licence" }),
	).toBeVisible();
	await expectAccessible(theirs, "licence-approved");
	await theirs.goto(`${HUB}/profil`);
	await expect(main(theirs).getByText(NAME)).toBeVisible();
	await expect(main(theirs).getByText(/viennent de votre licence d’étudiant/)).toBeVisible();
	await theirs.getByRole("combobox", { name: "Votre ville de base" }).fill("Paris 9");
	await theirs.getByRole("option", { name: /^Paris 9e/ }).click();
	await theirs.getByRole("button", { name: "Activer mon profil" }).click();
	await expect(main(theirs).getByText("Votre profil de remplaçant est enregistré.")).toBeVisible();

	await resetPractitioner(PRACTICE.rpps);
	practice = await openAccount(browser, request, { name: PRACTICE.name, baseURL });
	const { page } = practice;
	await claimPage(PRACTICE, practice.account.email);
	await page.goto(`${HUB}/missions/nouvelle`);
	const [monday, tuesday] = missionDays();
	await fillDate(page, "Du", monday);
	await fillDate(page, "Au", tuesday);
	await page.getByRole("button", { name: "Ajouter ces jours" }).click();
	await main(page).getByLabel("Part des honoraires versée au remplaçant (%)").fill("60");
	await expect(
		main(page).getByRole("checkbox", { name: /^Les étudiants titulaires d’une licence/ }),
	).toBeChecked();
	await expectAccessible(page, "mission-new-students");
	await page.getByRole("button", { name: "Publier la mission" }).click();
	await expect(page).toHaveURL(/\/pro\/remplacements\/missions\/[0-9a-f-]{36}$/);
	const missionPath = new URL(page.url()).pathname;
	await expect(
		main(page).getByText("Acceptés, avec une licence valable pour tous les jours"),
	).toBeVisible();

	await theirs.goto(missionPath);
	await expect(main(theirs).getByText(/Le remplaçant est étudiant/)).toBeVisible();
	await expect(main(theirs).getByText(/Il ne voit jamais la licence elle-même/)).toBeVisible();
	await expectAccessible(theirs, "mission-student");
	await theirs.getByRole("button", { name: "Envoyer ma candidature" }).click();
	await expect(main(theirs).getByText("Votre candidature est envoyée.")).toBeVisible();

	await page.goto(missionPath);
	await expect(page.getByRole("heading", { level: 3, name: NAME })).toBeVisible();
	await expect(main(page).getByText(NOTE)).toBeVisible();
	await expect(main(page).getByRole("link", { name: NAME })).toHaveCount(0);
	await expectAccessible(page, "mission-practice-student");
	await page.getByRole("button", { name: `Accepter ${NAME}` }).click();
	const dialog = page.getByRole("alertdialog");
	await expect(dialog.getByText(NOTE)).toBeVisible();
	await expectNoAxeViolations(page);
	await dialog.getByRole("button", { name: "Confirmer le remplacement" }).click();
	await expect(page).toHaveURL(/\/pro\/remplacements\/engagements\/[0-9a-f-]{36}$/);
	engagementPath = new URL(page.url()).pathname;
	await expect(main(page).getByText(NOTE)).toBeVisible();
	// The council's authorisation comes first among the steps, with its articles.
	await expect(main(page).getByText(/L\.4131-2, D\.4131-2/)).toBeVisible();
	await expectAccessible(page, "engagement-student");
});

test("both sign the contract, which names the licence", async () => {
	test.setTimeout(180_000);
	const page = pageOf(practice);
	const theirs = pageOf(student);
	await page.goto(`${engagementPath}/contrat`);
	await main(page)
		.getByLabel("Conseil de l’Ordre où vous êtes inscrit")
		.fill("Conseil départemental fictif de Paris");
	await main(page).getByLabel("Délai de paiement du solde").fill("15");
	await main(page)
		.getByLabel("Ce qui est mis à la disposition du remplaçant")
		.fill("un cabinet équipé");
	await main(page).getByRole("button", { name: "Proposer au remplaçant" }).click();
	await expect(
		main(page).getByText("L’étudiant doit d’abord ajouter son adresse.", { exact: false }),
	).toBeVisible();
	await expectAccessible(page, "contract-practice-student");

	// Their licence and its council are there already: only an address is asked.
	await theirs.goto(`${engagementPath}/contrat`);
	await expect(
		main(theirs).getByText("Votre licence et votre conseil y sont déjà.", { exact: false }),
	).toBeVisible();
	await expect(main(theirs).getByLabel("Conseil de l’Ordre où vous êtes inscrit")).toHaveCount(0);
	await expectAccessible(theirs, "contract-student");
	await main(theirs).getByLabel("Votre adresse").fill("2 rue de l’Exemple, 69001 Lyon");
	await main(theirs).getByRole("button", { name: "Les ajouter au contrat" }).click();
	await expect(main(theirs).getByRole("link", { name: "Lire la version 2 (PDF)" })).toBeVisible();
	await sign(theirs, NAME);
	await expect(main(theirs).getByText("Votre signature est enregistrée.")).toBeVisible();

	await page.reload();
	await sign(page, PRACTICE.name);
	await expect(
		main(page).getByText("Les deux parties ont signé. Il ne peut plus être modifié."),
	).toBeVisible();
	// The practice asks for the authorisation and sends the contract; the student has no council.
	await expect(
		main(page).getByText("ce remplacement suppose aussi l’autorisation du conseil", {
			exact: false,
		}),
	).toBeVisible();
	const mail = await main(page)
		.getByRole("link", { name: "Préparer le message dans ma messagerie" })
		.getAttribute("href");
	expect(decodeURIComponent(mail ?? "")).toContain(`${NAME}, étudiant en médecine`);
	await expectAccessible(page, "contract-council-practice");
	await theirs.reload();
	await expect(
		main(theirs).getByText("vous n’êtes inscrit à aucun conseil", { exact: false }),
	).toBeVisible();
	await expect(main(theirs).getByRole("button", { name: "Je l’ai envoyé" })).toHaveCount(0);
	await expectAccessible(theirs, "contract-council-student");
});

test("the practice's page and the booking panel name the student, without a link", async ({
	browser,
}) => {
	test.setTimeout(240_000);
	const page = pageOf(practice);
	const theirs = pageOf(student);
	await openPracticeAgenda(missionDays()[0]);
	await theirs.goto(`${engagementPath}/passation`);
	await expect(main(theirs).getByText("La page dit aussi que vous êtes étudiant.")).toBeVisible();
	await main(theirs).getByRole("switch", { name: "J’accepte que mon nom soit affiché" }).click();
	await expect(main(theirs).getByText("Vous acceptez que votre nom soit affiché.")).toBeVisible();
	await expectAccessible(theirs, "handover-student");

	await page.goto(`${engagementPath}/passation`);
	await main(page).getByRole("button", { name: "Afficher sur ma page" }).click();
	await expect(
		main(page).getByText("Votre page indique maintenant qui vous remplace."),
	).toBeVisible();
	await main(page).getByRole("button", { name: "Ouvrir l’accès" }).click();
	await page.getByRole("alertdialog").getByRole("button", { name: "Ouvrir l’accès" }).click();
	await expect(main(page).getByText("L’accès est enregistré, avec ses dates.")).toBeVisible();
	await expect(main(page).getByText("Prévu", { exact: true })).toBeVisible();

	const context = await browser.newContext();
	const visitor = await context.newPage();
	await ownClientAddress(visitor);
	await visitor.goto(`/fr/praticien/${PRACTICE.slug}`);
	const line = main(visitor).getByText(
		`Remplacement assuré par ${NAME}. ${NAME} fait des études de médecine.`,
	);
	await expect(line).toBeVisible();
	await expect(line.getByRole("link")).toHaveCount(0);
	await expectAccessible(visitor, "public-page-student");
	await bookThroughPanel(visitor, {
		slug: PRACTICE.slug,
		who: patient("student"),
		nextFortnight: true,
	});
	await expect(
		panel(visitor).getByRole("heading", { name: "Votre rendez-vous est confirmé" }),
	).toBeVisible();
	const told = panel(visitor).getByText(
		`${NAME} vous recevra. ${NAME} fait des études de médecine.`,
	);
	await expect(told).toBeVisible();
	await told.scrollIntoViewIfNeeded();
	await expectAccessible(visitor, "booking-confirmed-student");
	await context.close();
});

test("once revoked, both sides read it and nothing is cancelled for them", async () => {
	test.setTimeout(180_000);
	const page = pageOf(admin);
	await page.goto("/fr/pro/admin/licences");
	await main(page)
		.getByRole("row")
		.filter({ hasText: student?.account.email })
		.getByRole("link", { name: NAME })
		.click();
	await expect(main(page).getByText(/^Par téléphone, le /)).toBeVisible();
	await main(page)
		.getByLabel("Motif (envoyé à la personne)")
		.fill("Licence retirée par le conseil.");
	await expectAccessible(page, "admin-licence-approved");
	await page.getByRole("button", { name: "Révoquer la licence" }).click();
	await expect(main(page).getByText("Révoquée", { exact: true })).toBeVisible();

	for (const person of [practice, student]) {
		const side = pageOf(person);
		await side.goto(engagementPath);
		await expect(
			main(side).getByText("La licence de l’étudiant ne couvre plus ce remplacement"),
		).toBeVisible();
		await expect(main(side).getByText("Les deux parties sont d’accord.")).toBeVisible();
	}
	await expectAccessible(pageOf(practice), "engagement-licence-ended");

	const theirs = pageOf(student);
	// The agenda they were to open is closed, on both sides' pages.
	await pageOf(practice).goto(`${engagementPath}/passation`);
	await expect(main(pageOf(practice)).getByText("Fermé : licence")).toBeVisible();
	await expect(
		main(pageOf(practice)).getByText("La licence de l’étudiant n’est plus valable", {
			exact: false,
		}),
	).toBeVisible();
	await expect(
		main(pageOf(practice)).getByRole("button", { name: "Changer les dates" }),
	).toHaveCount(0);
	await expectAccessible(pageOf(practice), "handover-licence-ended");
	await theirs.goto(`${engagementPath}/passation`);
	await expect(main(theirs).getByText("l’agenda vous est fermé", { exact: false })).toBeVisible();
	await expectAccessible(theirs, "handover-student-ended");
	await theirs.goto(`${HUB}/licence`);
	await expect(
		main(theirs).getByText("Motif indiqué : Licence retirée par le conseil."),
	).toBeVisible();
	await expectAccessible(theirs, "licence-revoked");
	// What was agreed stays in reach, without anything new to apply to.
	await theirs.goto(HUB);
	await expect(theirs.getByRole("tab", { name: "Mes remplacements" })).toBeVisible();
	await expect(theirs.getByRole("tab", { name: "Toutes les missions" })).toHaveCount(0);
	await expectAccessible(theirs, "hub-student-ended");
});

test("the public generator takes a student's licence instead of an RPPS number", async ({
	page,
}) => {
	test.setTimeout(120_000);
	await ownClientAddress(page);
	await page.goto("/fr/remplacement/contrat");
	const replacing = page.getByRole("group", { name: "Remplaçant", exact: true });
	const quality = replacing.getByLabel("Le remplaçant est");
	await expect(quality).toHaveValue("registered");
	// Selecting before hydration changes nothing: wait until the fields follow.
	await expect(async () => {
		await quality.selectOption("registered");
		await quality.selectOption("student");
		await expect(replacing.getByLabel("Dernier jour de la licence")).toBeVisible({ timeout: 500 });
	}).toPass();
	await expect(replacing.getByLabel("Numéro RPPS (facultatif)")).toBeVisible();
	await replacing.getByLabel("Prénom et nom").fill(NAME);
	await replacing.getByLabel("Conseil qui a délivré la licence").fill("Conseil fictif du Rhône");
	await page.getByLabel("Lieu du remplacement").fill("Cabinet fictif, 1 rue de l’Exemple, Paris");
	await page.getByLabel("Du", { exact: true }).fill("2027-03-01");
	await page.getByLabel("Au", { exact: true }).fill("2027-03-02");
	await page.getByRole("button", { name: "Ajouter ces jours" }).click();
	await page.getByLabel("Part du remplaçant sur les honoraires (%)").fill("80");
	await page.getByLabel("Délai de paiement du solde").fill("15");
	await page.getByLabel("Ce qui est mis à la disposition du remplaçant").fill("un cabinet équipé");

	// A licence that ends before the last day is refused next to its field.
	const until = replacing.getByLabel("Dernier jour de la licence");
	await until.fill("2027-03-01");
	const submit = page.getByRole("button", { name: "Télécharger le contrat (PDF)" });
	await submit.click();
	await expectFieldError(until, "La licence doit couvrir le dernier jour du remplacement.");
	await expectAccessible(page, "generator-student");
	await until.fill("2027-03-02");
	const downloading = page.waitForEvent("download", { timeout: 45_000 });
	await submit.click();
	expect((await downloading).suggestedFilename()).toBe("contrat-de-remplacement.pdf");

	// Nurses are replaced by a registered colleague only: no such choice.
	await page.getByLabel("Votre profession").selectOption("60");
	await expect(quality).toHaveCount(0);
	await expect(replacing.getByLabel("Numéro RPPS", { exact: true })).toBeVisible();
});
