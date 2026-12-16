import { type APIRequestContext, expect, type Page, test } from "@playwright/test";
import {
	addDays,
	bookThroughPanel,
	fillDetails,
	openPanel,
	ownClientAddress,
	panel,
	patient,
	pickFirstSlot,
	practiceDay,
} from "./booking-helpers";
import { expectFieldError } from "./field-error";
import {
	claimPage,
	expectAccessible,
	main,
	openAccount,
	type Person,
	pageOf,
} from "./locum-helpers";
import { expectAgendaLoaded, resetPractitioner, testDb } from "./pro";
import { revalidate } from "./revalidate";

/*
 * Handing a practice over, between two fictitious general practitioners of the synthetic
 * fixtures: Benoit replaces Anne from today. A patient had booked; Benoit agrees to his name being
 * printed, Anne publishes it, opens her agenda to him and writes the notes; he reads them and the
 * agenda; a patient who books is told; his consent withdrawn, then her cancellation, take it all
 * back at once. axe on every page, light and dark, at both widths.
 */

const PRACTICE = {
	rpps: "19999991508",
	name: "Anne Essaiby",
	slug: "anne-essaiby-19999991508",
};
const LOCUM = {
	rpps: "19999991516",
	name: "Benoit Essaibz",
	slug: "benoit-essaibz-19999991516",
};
const TODAY = practiceDay(new Date());
const BOOKED = addDays(TODAY, 2);
const LAST = addDays(TODAY, 4);
const earlier = patient("handover");

let practice: Person | undefined;
let locum: Person | undefined;
let engagementPath = "";
let handoverPath = "";

test.describe.configure({ mode: "serial" });

test.afterAll(async () => {
	await practice?.context.close();
	await locum?.context.close();
	practice = undefined;
	locum = undefined;
	await resetPractitioner(PRACTICE.rpps);
	await resetPractitioner(LOCUM.rpps);
});

/** Both pages online, the practice's agenda open on one morning, and the two of them engaged. */
async function seedReplacement() {
	const sql = testDb();
	try {
		return await sql.begin(async (tx) => {
			for (const { rpps } of [PRACTICE, LOCUM]) {
				await tx`
					INSERT INTO directory.practitioner_profiles (practitioner_id, payment_methods, published_at)
					SELECT id, ARRAY['card'], now() FROM directory.practitioners WHERE national_id = ${rpps}
				`;
			}
			const [owner] = await tx<{ id: number; orgId: string; siteId: number }[]>`
				SELECT p.id, p.owner_org_id AS "orgId", a.site_id AS "siteId"
				FROM directory.practitioners p
				JOIN directory.activities a ON a.practitioner_id = p.id AND a.is_primary
				WHERE p.national_id = ${PRACTICE.rpps}
			`;
			if (!owner) throw new Error("Seed: practice missing");
			const [calendar] = await tx<{ id: string }[]>`
				INSERT INTO care.calendars (organization_id, practitioner_id, site_id, time_zone, status,
					opened_at, min_notice_min, horizon_days, step_min)
				VALUES (${owner.orgId}, ${owner.id}, ${owner.siteId}, 'Europe/Paris', 'open', now(), 60,
					60, 15)
				RETURNING id
			`;
			const calendarId = calendar?.id ?? "";
			await tx`
				INSERT INTO care.appointment_types (organization_id, calendar_id, name, duration_min)
				VALUES (${owner.orgId}, ${calendarId}, 'Consultation', 15)
			`;
			await tx`
				INSERT INTO care.availability_exceptions (organization_id, calendar_id, kind, span,
					from_local, until_local)
				VALUES (${owner.orgId}, ${calendarId}, 'open', 'time', ${`${BOOKED}T10:00`},
					${`${BOOKED}T11:00`})
			`;
			const [engagement] = await tx<{ id: string }[]>`
				WITH profile AS (
					INSERT INTO locum.profiles (user_id, practitioner_id)
					SELECT m.user_id, p.id FROM directory.practitioners p
					JOIN directory.member m ON m.organization_id = p.owner_org_id
					WHERE p.national_id = ${LOCUM.rpps}
					RETURNING id
				)
				INSERT INTO locum.engagements (organization_id, profile_id, locum_name, replaced_name,
					organization_name, town, profession_code, listing_slug, retrocession_percent, starts_on,
					ends_on, time_zone)
				SELECT ${owner.orgId}, id, ${LOCUM.name}, ${PRACTICE.name}, ${PRACTICE.name}, 'Paris', '10',
					'medecin-generaliste', 75, ${TODAY}, ${LAST}, 'Europe/Paris'
				FROM profile RETURNING id
			`;
			const engagementId = engagement?.id ?? "";
			await tx`
				INSERT INTO locum.engagement_days (engagement_id, profile_id, date, part)
				SELECT e.id, e.profile_id, d::date, 'full' FROM locum.engagements e
				CROSS JOIN generate_series(e.starts_on, e.ends_on, interval '1 day') d
				WHERE e.id = ${engagementId}
			`;
			await tx`SELECT directory.refresh_practitioner(array_agg(id)) FROM directory.practitioners
				WHERE national_id IN (${PRACTICE.rpps}, ${LOCUM.rpps})`;
			return { engagementId, practiceId: owner.id };
		});
	} finally {
		await sql.end();
	}
}

/** Another spec may have had the page cached before its agenda opened: it is rendered again. */
async function expectBookablePage(request: APIRequestContext, practiceId: number) {
	await revalidate(request, [`practitioner:${practiceId}`]);
	await expect(async () => {
		const response = await request.get(`/praticien/${PRACTICE.slug}`);
		expect(await response.text()).toContain("rdv=1");
	}).toPass({ timeout: 20_000 });
}

const heading = (page: Page, name: string | RegExp) =>
	main(page).getByRole("heading", { level: 2, name });

test("a patient books before anything is handed over", async ({ browser, request, baseURL }) => {
	test.setTimeout(180_000);
	for (const { rpps } of [PRACTICE, LOCUM]) await resetPractitioner(rpps);
	practice = await openAccount(browser, request, { name: PRACTICE.name, baseURL });
	locum = await openAccount(browser, request, { name: LOCUM.name, baseURL });
	await claimPage(PRACTICE, practice.account.email);
	await claimPage(LOCUM, locum.account.email);
	const { engagementId, practiceId } = await seedReplacement();
	await expectBookablePage(request, practiceId);
	engagementPath = `/fr/pro/remplacements/engagements/${engagementId}`;
	handoverPath = `${engagementPath}/passation`;

	const context = await browser.newContext();
	const page = await context.newPage();
	await ownClientAddress(page);
	await bookThroughPanel(page, { slug: PRACTICE.slug, who: earlier });
	await expect(
		panel(page).getByRole("heading", { name: "Votre rendez-vous est confirmé" }),
	).toBeVisible();
	await expect(panel(page).getByText(/vous recevra/)).toHaveCount(0);
	await context.close();
});

test("the locum agrees to their name being printed", async () => {
	const page = pageOf(locum);
	await page.goto(engagementPath);
	await main(page)
		.getByRole("link", { name: /^Passation/ })
		.click();
	await expect(page).toHaveURL(new RegExp(`${handoverPath}$`));
	await expect(
		main(page).getByRole("heading", { level: 1, name: `Passation pour ${PRACTICE.name}` }),
	).toBeVisible();
	await expect(main(page).getByText("Le cabinet ne vous a pas ouvert son agenda.")).toBeVisible();
	await expect(main(page).getByText("Le cabinet n’a encore rien écrit.")).toBeVisible();
	const agree = main(page).getByRole("switch", { name: "J’accepte que mon nom soit affiché" });
	await expect(agree).not.toBeChecked();
	await expectAccessible(page, "handover-locum-empty");
	await agree.click();
	await expect(main(page).getByText("Vous acceptez que votre nom soit affiché.")).toBeVisible();
	await expect(agree).toBeChecked();
});

test("the practice publishes, opens its agenda and writes its notes", async () => {
	test.setTimeout(120_000);
	const page = pageOf(practice);
	// Cached once without the replacement: publishing must show at once.
	await page.goto(`/fr/praticien/${PRACTICE.slug}`);
	await expect(main(page).getByText(/Remplacement assuré/)).toHaveCount(0);

	await page.goto(handoverPath);
	await expect(
		main(page).getByRole("heading", { level: 1, name: `Passation à ${LOCUM.name}` }),
	).toBeVisible();
	await expect(
		main(page).getByText(`${LOCUM.name} accepte que son nom figure sur votre page.`),
	).toBeVisible();
	await expect(heading(page, "Rendez-vous déjà pris")).toBeVisible();
	await expect(main(page).getByText(/10:00/)).toBeVisible();
	await expect(main(page).getByText(new RegExp(earlier.lastName))).toHaveCount(0);
	await expectAccessible(page, "handover-practice");

	await main(page).getByRole("button", { name: "Afficher sur ma page" }).click();
	await expect(
		main(page).getByText("Votre page indique maintenant qui vous remplace."),
	).toBeVisible();

	// The window is said again before the agenda opens.
	await main(page).getByRole("combobox", { name: "Jours avant et après" }).click();
	await page.getByRole("option", { name: "1 jour", exact: true }).click();
	await main(page).getByRole("button", { name: "Ouvrir l’accès" }).click();
	const dialog = page.getByRole("alertdialog", { name: "Ouvrir votre agenda ?" });
	await expect(dialog.getByText(/L’accès se ferme de lui-même/)).toBeVisible();
	await expectAccessible(page, "handover-access-dialog");
	await dialog.getByRole("button", { name: "Ouvrir l’accès" }).click();
	await expect(main(page).getByText("L’accès est enregistré, avec ses dates.")).toBeVisible();

	const alarm = main(page).getByLabel("Alarme", { exact: true });
	await alarm.fill("Boîtier à droite de la porte, code 4512B.");
	await main(page).getByLabel("Logiciel", { exact: true }).fill("Logiciel Exemple, à l’accueil.");
	await main(page).getByRole("button", { name: "Ajouter un contact" }).click();
	await main(page).getByLabel("Fonction").fill("Plombier");
	await main(page).getByLabel("Téléphone").fill("12");
	await main(page).getByRole("button", { name: "Enregistrer les notes" }).click();
	await expectFieldError(
		alarm,
		"Ceci ressemble à un code ou à un mot de passe. Retirez-le : donnez-le de vive voix ou par téléphone, et indiquez seulement ici à qui le demander.",
	);
	await expect(alarm).toBeFocused();
	await expectFieldError(
		main(page).getByLabel("Téléphone"),
		"Saisissez un numéro de téléphone français.",
	);
	await expectAccessible(page, "handover-sheet-errors");
	await alarm.fill("Boîtier à droite de la porte. Le code se demande par téléphone.");
	await main(page).getByLabel("Téléphone").fill("01 99 00 00 02");
	await main(page).getByRole("button", { name: "Enregistrer les notes" }).click();
	await expect(main(page).getByText("Les notes sont enregistrées.")).toBeVisible();

	// The owner finds the access again beside the team, and in the access log.
	await page.goto("/fr/pro/equipe");
	await expect(heading(page, "Accès temporaires")).toBeVisible();
	await expect(main(page).getByText(LOCUM.name, { exact: true })).toBeVisible();
	await expectAccessible(page, "handover-team");
	await page.goto("/fr/pro/agenda/journal");
	await expect(main(page).getByText("Accès temporaire d’un remplaçant")).toBeVisible();
	await expectAccessible(page, "handover-access-log");
});

test("the public page and the booking panel say who receives the patients", async ({ page }) => {
	await ownClientAddress(page);
	await page.goto(`/fr/praticien/${PRACTICE.slug}`);
	const line = main(page).getByText(`Remplacement assuré par ${LOCUM.name}.`);
	await expect(line).toBeVisible();
	await expect(line.getByRole("link", { name: LOCUM.name })).toHaveAttribute(
		"href",
		new RegExp(`/praticien/${LOCUM.slug}$`),
	);
	await expectAccessible(page, "handover-public-page");

	await openPanel(page, PRACTICE.slug);
	await pickFirstSlot(page);
	await panel(page).getByRole("button", { name: "Continuer" }).click();
	await fillDetails(page, patient("told"));
	const told = panel(page).getByText(`${LOCUM.name} vous recevra.`);
	await expect(told).toBeVisible();
	await told.scrollIntoViewIfNeeded();
	await expectAccessible(page, "handover-booking");
});

test("the locum reads the notes and the agenda, and nothing else of the practice", async () => {
	test.setTimeout(120_000);
	const page = pageOf(locum);
	await page.goto(handoverPath);
	await expect(main(page).getByText("Logiciel Exemple, à l’accueil.")).toBeVisible();
	await expect(main(page).getByRole("link", { name: "01 99 00 00 02" })).toBeVisible();
	await expectAccessible(page, "handover-locum");
	await main(page).getByRole("link", { name: "Ouvrir l’agenda" }).click();
	await expect(
		main(page).getByRole("heading", { level: 1, name: `Agenda de ${PRACTICE.name}` }),
	).toBeVisible();
	await expectAgendaLoaded(page);
	await expectAccessible(page, "handover-agenda");

	// Their own agenda page leads there too, and stays theirs.
	await page.goto("/fr/pro/agenda");
	await expect(
		main(page).getByRole("link", { name: `Ouvrir l’agenda de ${PRACTICE.name}` }),
	).toBeVisible();
	await page.goto("/fr/pro/equipe");
	await expect(main(page).getByText(PRACTICE.name)).toHaveCount(0);
});

test("withdrawing, then cancelling, takes everything back at once", async ({ page: visitor }) => {
	test.setTimeout(120_000);
	const page = pageOf(locum);
	await page.goto(handoverPath);
	await main(page).getByRole("switch", { name: "J’accepte que mon nom soit affiché" }).click();
	await expect(main(page).getByText("Votre nom n’est plus affiché.")).toBeVisible();
	await visitor.goto(`/fr/praticien/${PRACTICE.slug}`);
	await expect(main(visitor).getByText(/^Absence du /)).toBeVisible();
	await expect(main(visitor).getByText(LOCUM.name)).toHaveCount(0);

	const owner = pageOf(practice);
	await owner.goto(engagementPath);
	await main(owner).getByRole("button", { name: "Annuler le remplacement" }).click();
	const dialog = owner.getByRole("dialog", { name: "Annuler ce remplacement ?" });
	await dialog.getByLabel("Motif").fill("Retour anticipé.");
	await dialog.getByRole("button", { name: "Annuler le remplacement" }).click();
	await expect(main(owner).getByText("Le remplacement est annulé.")).toBeVisible();
	await expect(main(owner).getByRole("link", { name: /^Passation/ })).toHaveCount(0);

	await page.goto(handoverPath);
	await expect(main(page).getByText(/^Ce remplacement est annulé\./)).toBeVisible();
	await expect(main(page).getByText("Logiciel Exemple, à l’accueil.")).toHaveCount(0);
	const id = engagementPath.split("/").at(-1);
	await page.goto(`/fr/pro/agenda?remplacement=${id}`);
	await expect(
		main(page).getByRole("heading", { name: "Cet agenda ne vous est pas ouvert" }),
	).toBeVisible();
	await expectAccessible(page, "handover-agenda-closed");
});
