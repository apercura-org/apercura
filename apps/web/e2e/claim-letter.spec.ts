import { mkdirSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { type Browser, type BrowserContext, expect, type Page, test } from "@playwright/test";
import { pdfText } from "../src/test/pdf-text";
import { axeViolations } from "./axe";
import { ownClientAddress } from "./booking-helpers";
import { waitForEmail } from "./mailpit";
import { NOTIFICATIONS_URL } from "./notifications-env";
import { createProAccount, resetPractitioner, testDb } from "./pro";

/*
 * A page claimed with a code sent by post: the claimant asks for the letter, an administrator
 * prints it and says it left, the claimant follows the address printed on it and types the code. A
 * fictitious practitioner no other spec uses. The feature is on on the second server only; the
 * first one has none of it.
 */

const DOCTOR = { rpps: "19999991201", name: "Anne Essaiau" };
const CLAIMANT = "Exemple Titulaire";

test.describe.configure({ mode: "serial" });

type Person = { context: BrowserContext; page: Page; email: string };
let claimant: Person;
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
	const { email } = await createProAccount(page, request, {
		name,
		baseURL: NOTIFICATIONS_URL,
		platformAdmin,
	});
	return { context, page, email };
}

/**
 * axe on a phone, where nothing may scroll sideways, then on a desktop, with the design review
 * captures in both themes (E2E_SCREENSHOTS_DIR).
 */
async function check(target: Page, name: string) {
	const dir = process.env.E2E_SCREENSHOTS_DIR;
	if (dir) mkdirSync(dir, { recursive: true });
	for (const [label, width, height] of [
		["mobile", 390, 844],
		["desktop", 1280, 900],
	] as const) {
		await target.setViewportSize({ width, height });
		// React Aria's live region of a pending button names nothing for a moment.
		await expect(target.locator('[aria-live] [role="img"]')).toHaveCount(0, { timeout: 10_000 });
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

/** A text of the page shown: the router keeps the former one in the document, hidden. */
const shown = (page: Page, text: string | RegExp) => page.getByRole("main").getByText(text);

test.use({ baseURL: NOTIFICATIONS_URL });

test.beforeAll(async ({ browser, request }) => {
	test.setTimeout(240_000);
	await resetPractitioner(DOCTOR.rpps);
	claimant = await person(browser, request, CLAIMANT);
	admin = await person(browser, request, "Exemple Administrateur", true);
});

test.afterAll(async () => {
	for (const someone of [claimant, admin]) await someone?.context.close();
	await resetPractitioner(DOCTOR.rpps);
});

let code = "";

test("the claimant asks for a letter to the register's address", async () => {
	test.setTimeout(120_000);
	const { page } = claimant;
	await page.goto(`/fr/pro/revendiquer?rpps=${DOCTOR.rpps}`);
	await expect(shown(page, "Un code envoyé par courrier")).toBeVisible();
	await page.getByRole("button", { name: /revendiquer la page/ }).click();
	await expect(page).toHaveURL(/\/pro\/revendiquer\/[0-9a-f-]{36}$/);

	const address = page.getByRole("main").locator("address");
	await expect(address).toContainText(DOCTOR.name);
	await expect(address).toContainText("75001");
	// An address to read, never to change.
	await expect(page.getByRole("textbox", { name: /adresse/i })).toHaveCount(0);
	await check(page, "letter-ask");
	await page.getByRole("button", { name: "Demander le courrier" }).click();
	await expect(shown(page, /Il va être imprimé et posté/)).toBeVisible();
	await expect(page.getByRole("textbox", { name: /Code du courrier/ })).toHaveCount(0);
	await check(page, "letter-asked");
});

test("an administrator prints it and says it left", async () => {
	test.setTimeout(120_000);
	const { page } = admin;
	await page.goto("/fr/pro/admin/courriers");
	const row = page.getByRole("row").filter({ hasText: DOCTOR.name });
	await expect(row).toContainText("À imprimer");
	await expect(row).toContainText(CLAIMANT);
	await check(page, "letters-queue");

	const downloading = page.waitForEvent("download", { timeout: 45_000 });
	await page
		.getByRole("link", { name: /^Télécharger le/ })
		.last()
		.click();
	const file = await downloading;
	expect(file.suggestedFilename()).toMatch(/^courriers-\d{4}-\d{2}-\d{2}\.pdf$/);
	const text = pdfText(await readFile(await file.path())).replace(/\s+/g, " ");
	// Other letters may wait on the same day: this one starts at its addressee.
	const letter = text.slice(text.indexOf(DOCTOR.name));
	expect(letter).toContain(CLAIMANT);
	expect(letter).toContain("/fr/pro/courrier");
	code = /[A-Z0-9]{4}-[A-Z0-9]{4}/.exec(letter)?.[0] ?? "";
	expect(code).not.toBe("");

	await row.getByRole("button", { name: /^Marquer comme envoyé/ }).click({ timeout: 20_000 });
	await expect(row.getByRole("button", { name: /^Marquer comme retourné/ })).toBeVisible();
	await check(page, "letters-sent");
	const { text: mail } = await waitForEmail(
		page.request,
		claimant.email,
		/^Votre courrier est parti/,
	);
	expect(mail).toContain("/fr/pro/revendiquer/");
	expect(mail).not.toContain(code);

	// In clear nowhere, and no longer readable now that the letter has left.
	const sql = testDb();
	try {
		const [stored] = await sql<{ letter: string; code_enc: string | null }[]>`
			SELECT row_to_json(l)::text AS letter, l.code_enc FROM directory.claim_letters l
			JOIN directory.practitioners p ON p.id = l.practitioner_id
			WHERE p.national_id = ${DOCTOR.rpps}
		`;
		expect(stored?.code_enc).toBeNull();
		expect(stored?.letter).not.toContain(code.replace("-", ""));
	} finally {
		await sql.end();
	}
});

test("the address on the letter leads to the claim, and the code verifies it", async () => {
	test.setTimeout(120_000);
	const { page } = claimant;
	await page.goto("/fr/pro/courrier");
	await expect(page).toHaveURL(/\/fr\/pro\/revendiquer\/[0-9a-f-]{36}$/);
	const field = page.getByRole("textbox", { name: /Code du courrier/ });
	const submit = page.getByRole("button", { name: "Valider le code" });

	// Not a code: told at once, without losing an attempt.
	await field.fill("ABC");
	await submit.click();
	await expect(shown(page, /Le code compte 8 caractères/)).toBeVisible();
	await expect(shown(page, /5 tentatives restantes/)).toBeVisible();
	await field.fill((code.startsWith("A") ? "C" : "A") + code.slice(1));
	await submit.click();
	await expect(shown(page, /Ce n’est pas le code du courrier/)).toBeVisible();
	await expect(shown(page, /4 tentatives restantes/)).toBeVisible();
	await check(page, "letter-wrong-code");

	await field.fill(code.toLowerCase());
	await submit.click();
	await expect(shown(page, "Votre page est vérifiée").first()).toBeVisible();
	await check(page, "letter-verified");
	await waitForEmail(page.request, claimant.email, /^Votre page est vérifiée/);

	await admin.page.goto("/fr/pro/admin/courriers");
	await expect(admin.page.getByRole("heading", { level: 1, name: "Courriers" })).toBeVisible();
	await expect(admin.page.getByRole("row").filter({ hasText: DOCTOR.name })).toHaveCount(0);
});

test("the queue and its file are the administrators' alone", async () => {
	const { page } = claimant;
	await page.goto("/fr/pro/admin/courriers");
	await expect(page).toHaveURL(/\/pro\/tableau-de-bord$/);
	const refused = await page.request.get("/api/admin/claim-letters/2026-11-05");
	expect(refused.status()).toBe(403);
});

test.describe("switched off", () => {
	test.use({ baseURL: `http://localhost:${process.env.E2E_PORT ?? 3100}` });

	test("nothing of it exists", async ({ page }) => {
		for (const path of [
			"/fr/pro/courrier",
			"/fr/pro/admin/courriers",
			"/api/admin/claim-letters/2026-11-05",
		]) {
			expect((await page.request.get(path)).status(), path).toBe(404);
		}
	});
});
