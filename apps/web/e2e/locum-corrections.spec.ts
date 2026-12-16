import { expect, type Page, test } from "@playwright/test";
import { pdfText } from "../src/test/pdf-text";
import {
	claimPage,
	expectAccessible,
	main,
	openAccount,
	type Person,
	pageOf,
} from "./locum-helpers";
import { NOTIFICATIONS_URL } from "./notifications-env";
import { expectNoAxeViolations, resetPractitioner, testDb } from "./pro";

/*
 * A replacement cancelled half way, between two fictitious general practitioners of the synthetic
 * fixtures that no other spec uses. Hugo replaced Denis and collected the fees: he lists the days he
 * worked, Denis confirms, and the statement covers those only. Denis issues his note; Hugo then
 * corrects the statement, and a credit note cancels the former note before a new one. axe on every
 * new screen, at desktop and phone width. The server of playwright.config.ts where the notifications
 * are on has the corrections on too; the first one, where they are off, is read at the end.
 */

const PRACTICE = { rpps: "19999991136", name: "Denis Essaian" };
const LOCUM = { rpps: "19999991177", name: "Hugo Essaiar" };
const HUB = "/fr/pro/remplacements";
const DEFAULT_URL = `http://localhost:${process.env.E2E_PORT ?? 3100}`;

let practice: Person | undefined;
let locum: Person | undefined;
let practiceOrganization = "";
let engagementPath = "";
let statementPath = "";
let correctionPath = "";

test.describe.configure({ mode: "serial" });
test.use({ baseURL: NOTIFICATIONS_URL });

/** `YYYY-MM-DD`, `days` from today in Paris: where the replacement takes place. */
const inDays = (days: number) =>
	new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Paris" }).format(
		new Date(Date.now() + days * 86_400_000),
	);
const [FIRST, SECOND, LATER] = [inDays(-3), inDays(-2), inDays(4)] as const;

/** "lundi 2 novembre". */
const dayName = (date: string) =>
	new Intl.DateTimeFormat("fr-FR", {
		timeZone: "UTC",
		weekday: "long",
		day: "numeric",
		month: "long",
	}).format(new Date(`${date}T12:00:00Z`));

const amountOf = (page: Page, label: string) =>
	main(page).getByLabel(`${label} (€)`, { exact: true });

/** Three planned days, the last one still to come, cancelled today by the practice. */
async function cancelledEngagement() {
	const sql = testDb();
	try {
		await sql`
			INSERT INTO locum.profiles (user_id, practitioner_id, travel_radius_km)
			SELECT c.user_id, p.id, 50 FROM directory.practitioners p
			JOIN directory.claims c ON c.practitioner_id = p.id
			WHERE p.national_id = ${LOCUM.rpps}
		`;
		// Typed once on the billing page, which locum-statements.spec.ts goes through.
		await sql`
			INSERT INTO locum.billing_details (organization_id, name, sole_trader, address_line,
				postcode, town, siren)
			VALUES (${practiceOrganization}, ${PRACTICE.name}, true, '1 rue de l’Exemple', '75011',
				'Paris', '732829320')
		`;
		const [engagement] = await sql<{ id: string }[]>`
			INSERT INTO locum.engagements (organization_id, profile_id, locum_name, replaced_name,
				organization_name, address_line, postcode, town, profession_code, listing_slug,
				retrocession_percent, starts_on, ends_on, time_zone, status, cancelled_at, cancelled_by,
				cancel_cause)
			SELECT ${practiceOrganization}, f.id, ${LOCUM.name}, ${PRACTICE.name}, ${PRACTICE.name},
				'1 rue de l’Exemple', '75011', 'Paris', '10', 'medecin-generaliste', 70,
				${FIRST}, ${LATER}, 'Europe/Paris', 'cancelled', now(), 'practice', 'requested'
			FROM locum.profiles f JOIN directory.practitioners p ON p.id = f.practitioner_id
			WHERE p.national_id = ${LOCUM.rpps}
			RETURNING id
		`;
		if (!engagement) throw new Error("Seed: no engagement");
		for (const date of [FIRST, SECOND, LATER]) {
			await sql`
				INSERT INTO locum.engagement_days (engagement_id, profile_id, date, part)
				SELECT e.id, e.profile_id, ${date}, 'full' FROM locum.engagements e
				WHERE e.id = ${engagement.id}
			`;
		}
		return `${HUB}/engagements/${engagement.id}`;
	} finally {
		await sql.end();
	}
}

/** The text of a PDF behind a link of the page, read with the person's session. */
async function download(page: Page, link: string | RegExp) {
	const href = await main(page).getByRole("link", { name: link }).getAttribute("href");
	const answer = await page.request.get(href ?? "");
	expect(answer.status()).toBe(200);
	expect(answer.headers()["content-type"]).toBe("application/pdf");
	expect(answer.headers()["cache-control"]).toBe("no-store, private");
	return pdfText(await answer.body()).replace(/\s/g, " ");
}

/** The practice accepts the statement on screen. */
async function accept(page: Page) {
	await page.getByRole("button", { name: "Accepter", exact: true }).click();
	await page.getByRole("alertdialog").getByRole("button", { name: "Accepter le relevé" }).click();
	await expect(main(page).getByText("Le relevé est accepté.")).toBeVisible();
}

/** The practice issues its note on the statement on screen. */
async function issueNote(page: Page) {
	await page.getByRole("button", { name: "Préparer la note d’honoraires" }).click();
	await main(page).getByLabel("Adresse", { exact: true }).fill("2 place du Modèle");
	await main(page).getByLabel("Code postal").fill("69001");
	await main(page).getByLabel("Commune").fill("Lyon");
	await page.getByRole("radio", { name: /ce remplacement est occasionnel/ }).check();
	await page.getByRole("button", { name: "Établir la note d’honoraires" }).click();
}

test.afterAll(async () => {
	await practice?.context.close();
	await locum?.context.close();
	practice = undefined;
	locum = undefined;
	await resetPractitioner(PRACTICE.rpps);
	await resetPractitioner(LOCUM.rpps);
});

test("the locum lists the days worked before the cancellation", async ({
	browser,
	request,
	baseURL,
}) => {
	test.setTimeout(240_000);
	await resetPractitioner(PRACTICE.rpps);
	await resetPractitioner(LOCUM.rpps);
	practice = await openAccount(browser, request, { name: PRACTICE.name, baseURL });
	locum = await openAccount(browser, request, { name: LOCUM.name, baseURL });
	await claimPage(PRACTICE, practice.account.email);
	await claimPage(LOCUM, locum.account.email);
	const sql = testDb();
	try {
		const [row] = await sql<{ owner_org_id: string }[]>`
			SELECT owner_org_id FROM directory.practitioners WHERE national_id = ${PRACTICE.rpps}
		`;
		practiceOrganization = row?.owner_org_id ?? "";
	} finally {
		await sql.end();
	}
	engagementPath = await cancelledEngagement();

	const { page } = locum;
	await page.goto(engagementPath);
	await expect(
		main(page).getByRole("heading", { name: "Jours travaillés avant l’annulation" }),
	).toBeVisible();
	// The day to come was never worked, and nothing can be settled yet.
	await expect(main(page).getByRole("combobox", { name: dayName(LATER) })).toHaveCount(0);
	await expect(main(page).getByRole("button", { name: "Tout le remplacement" })).toHaveCount(0);
	await main(page)
		.getByRole("combobox", { name: dayName(SECOND) })
		.click();
	await page.getByRole("option", { name: "Matin", exact: true }).click();
	await expectAccessible(page, "worked-days-form");
	await page.getByRole("button", { name: "Envoyer la liste" }).click();
	await expect(
		main(page).getByText(`Votre liste attend la réponse de ${PRACTICE.name}.`),
	).toBeVisible();
	await expectAccessible(page, "worked-days-sent");
});

test("the practice confirms them, and the statement covers those only", async () => {
	test.setTimeout(240_000);
	const page = pageOf(locum);
	const theirs = pageOf(practice);
	await theirs.goto("/fr/pro/notifications");
	const notice = main(theirs)
		.getByRole("listitem")
		.filter({ hasText: "Des jours travaillés à confirmer" });
	await expect(notice).not.toContainText("€");
	await notice.getByRole("link", { name: "Des jours travaillés à confirmer" }).click();
	await expect(theirs).toHaveURL(new RegExp(`${engagementPath}$`));
	await expect(
		main(theirs).getByText(`${dayName(SECOND)} ${SECOND.slice(0, 4)} : Matin`),
	).toBeVisible();
	await expectAccessible(theirs, "worked-days-to-confirm");
	await theirs.getByRole("button", { name: "Confirmer ces jours" }).click();
	await expect(
		main(theirs).getByText("Les deux parties sont d’accord sur ces jours."),
	).toBeVisible();

	await page.reload();
	await page.getByRole("radio", { name: `${LOCUM.name}, qui remplace` }).check();
	await page.getByRole("button", { name: "Enregistrer" }).click();
	await page.getByRole("button", { name: "Tout le remplacement" }).click();
	await expect(page).toHaveURL(/\/pro\/remplacements\/releves\/[0-9a-f-]{36}$/);
	statementPath = new URL(page.url()).pathname;
	await expect(amountOf(page, dayName(LATER))).toHaveCount(0);
	await amountOf(page, dayName(FIRST)).fill("1000");
	await amountOf(page, `${dayName(SECOND)}, Matin`).fill("500");
	await page.getByRole("button", { name: "Envoyer le relevé" }).click();
	await expect(main(page).getByText(/Denis Essaian peut maintenant l’accepter/)).toBeVisible();

	await theirs.goto(statementPath);
	// 30 % of EUR 1,500.
	await expect(main(theirs).getByText(/doit 450,00\s€ à Denis Essaian\./)).toBeVisible();
	await accept(theirs);
	await issueNote(theirs);
	await expect(main(theirs).getByText(/Note RET-0001, établie le/)).toBeVisible();
});

test("a correction is billed by a credit note, then a new note", async () => {
	test.setTimeout(240_000);
	const page = pageOf(locum);
	const theirs = pageOf(practice);
	await page.goto(statementPath);
	await page.getByRole("button", { name: "Corriger par un nouveau relevé" }).click();
	await expect(main(page).getByText(/Remplacera le relevé accepté le/)).toBeVisible();
	correctionPath = new URL(page.url()).pathname;
	await amountOf(page, dayName(FIRST)).fill("800");
	await page.getByRole("button", { name: "Envoyer le relevé" }).click();
	await expect(main(page).getByText(/Denis Essaian peut maintenant l’accepter/)).toBeVisible();

	await theirs.goto("/fr/pro/notifications");
	await main(theirs).getByRole("link", { name: "Un relevé corrigé à vérifier" }).click();
	await expect(theirs).toHaveURL(new RegExp(`${correctionPath}$`));
	await accept(theirs);
	await expect(main(theirs).getByText(/vérifiez avec votre comptable/)).toBeVisible();
	await expect(theirs.getByRole("button", { name: "Préparer la note d’honoraires" })).toHaveCount(
		0,
	);
	await expectAccessible(theirs, "credit-note-needed");
	await theirs.getByRole("button", { name: "Annuler la note RET-0001 par un avoir" }).click();
	await expectNoAxeViolations(theirs);
	await theirs.getByRole("alertdialog").getByRole("button", { name: "Établir l’avoir" }).click();
	await issueNote(theirs);
	await expect(main(theirs).getByText(/Note RET-0003, établie le/)).toBeVisible();
	await expect(
		main(theirs).getByRole("link", { name: /^Avoir RET-0002, .* annule la note RET-0001/ }),
	).toBeVisible();
	await expectAccessible(theirs, "credit-note-issued");

	// The other side reads all of it, from the statement that was replaced too.
	await page.goto(statementPath);
	await expect(main(page).getByText(/Annulée par l’avoir RET-0002, établi le/)).toBeVisible();
	await expectAccessible(page, "note-cancelled");
	const credit = await download(page, "Télécharger l’avoir (PDF)");
	expect(credit).toContain("Avoir RET-0002");
	expect(credit).toContain("Cet avoir annule en totalité la note d’honoraires RET-0001 du");
	expect(credit).toContain("450,00 €");
	const note = await download(page, /^Note d’honoraires RET-0003/);
	expect(note).toContain("390,00 €");
	expect(note).not.toContain("annule et remplace");
});

test("both read the year net of the credit note", async () => {
	test.setTimeout(180_000);
	const theirs = pageOf(practice);
	// The documents are dated today, in Paris.
	const year = inDays(0).slice(0, 4);
	await theirs.goto(`${HUB}/releves?cote=cabinet`);
	const issued = main(theirs).getByRole("region", {
		name: `Notes et avoirs établis en ${year}`,
	});
	await expect(issued.getByText(/^390,00\s€$/).first()).toBeVisible();
	await expect(issued.getByRole("link", { name: "Avoir RET-0002" })).toBeVisible();
	await expectAccessible(theirs, "year-corrections");
	const href = await issued.getByRole("link", { name: /\(CSV\)/ }).getAttribute("href");
	const csv = await theirs.request.get(href ?? "");
	expect(csv.headers()["content-type"]).toBe("text/csv; charset=utf-8");
	expect((await csv.body()).toString("utf8")).toContain(";RET-0001;-450,00;-450,00");
});

test("a visitor and a stranger to the practice open nothing", async ({ request }) => {
	const id = statementPath.split("/").at(-1);
	for (const path of [
		`/api/pro/locum/credit-notes/${id}`,
		`/api/pro/locum/billing-export?year=${inDays(0).slice(0, 4)}`,
	]) {
		expect((await request.get(path)).status(), path).toBe(401);
		const query = `${path.includes("?") ? "&" : "?"}organizationId=${practiceOrganization}`;
		expect((await pageOf(locum).request.get(`${path}${query}`)).status(), path).toBe(403);
	}
});

test("where the feature is off, nothing new is offered and the documents stay", async () => {
	// The sessions are the same there: same host, same secret, same database.
	const { request } = pageOf(locum);
	const id = statementPath.split("/").at(-1);
	const year = inDays(0).slice(0, 4);
	const csv = await request.get(`${DEFAULT_URL}/api/pro/locum/billing-export?year=${year}`);
	expect(csv.status()).toBe(404);
	const credit = await request.get(`${DEFAULT_URL}/api/pro/locum/credit-notes/${id}`);
	expect(credit.status()).toBe(200);
	const input = encodeURIComponent(
		JSON.stringify({ json: { engagementId: engagementPath.split("/").at(-1) } }),
	);
	const answer = await request.get(
		`${DEFAULT_URL}/api/trpc/locum.statements.mine.ofEngagement?input=${input}`,
	);
	expect(answer.status()).toBe(200);
	expect(await answer.text()).toContain('"workedDays":null');
});
