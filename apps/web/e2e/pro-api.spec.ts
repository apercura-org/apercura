import { randomUUID } from "node:crypto";
import { type BrowserContext, expect, type Page, test } from "@playwright/test";
import { ownClientAddress } from "./booking-helpers";
import { expectFieldError } from "./field-error";
import { expectAccessible, main } from "./locum-helpers";
import { createProAccount, testDb } from "./pro";

/*
 * The API for professionals' software on the synthetic fixtures: its public page and the request
 * for access, the objection to commercial contact on its own page, what an administrator does with
 * both, and the API itself with the key they create. axe on every page, light and dark, at desktop
 * and phone width. Fictitious organisations and contacts only.
 */

const run = randomUUID().slice(0, 8);
const ORGANIZATION = `Éditeur Exemple ${run}`;
const REQUEST_EMAIL = `api-${run}@example.test`;
const OPTOUT_EMAIL = `stop-${run}@example.test`;

let staff: { context: BrowserContext; page: Page } | undefined;

test.describe.configure({ mode: "serial" });

test.afterAll(async () => {
	await staff?.context.close();
	staff = undefined;
	const sql = testDb();
	try {
		await sql`DELETE FROM directory.api_keys WHERE organization_name = ${ORGANIZATION}`;
	} finally {
		await sql.end();
	}
});

test("the page says what the API holds and takes a request, stored encrypted", async ({ page }) => {
	test.setTimeout(120_000);
	await ownClientAddress(page);
	await page.goto("/fr/api");
	await expect(
		page.getByRole("heading", { level: 1, name: "L’annuaire dans votre logiciel" }),
	).toBeVisible();
	await expect(main(page).getByText("Annuaire Santé (RPPS)", { exact: true })).toBeVisible();
	await expect(main(page).getByText(/Estonie|Irlande/)).toHaveCount(0);
	await expectAccessible(page, "pro-api-page");

	await page.getByRole("button", { name: "Envoyer la demande" }).click();
	await expect(main(page).getByLabel("Organisation")).toHaveAttribute("aria-invalid", "true");
	await expectAccessible(page, "pro-api-request-errors");

	await main(page).getByLabel("Organisation").fill(ORGANIZATION);
	await main(page).getByLabel("Votre fonction").fill("Responsable produit");
	await main(page).getByLabel("Votre e-mail professionnel").fill(REQUEST_EMAIL);
	await main(page)
		.getByLabel("Ce que vous voulez faire")
		.fill("Trouver un praticien depuis notre logiciel (exemple de test).");
	await main(page).getByLabel("Volume envisagé").fill("2 000 requêtes par jour");
	await page.getByRole("button", { name: "Envoyer la demande" }).click();
	await expect(page.getByText("Votre demande est bien reçue")).toBeVisible({ timeout: 60_000 });

	const sql = testDb();
	try {
		const [row] = await sql<{ status: string; content_enc: string }[]>`
			SELECT status, content_enc FROM directory.api_requests ORDER BY created_at DESC LIMIT 1
		`;
		expect(row?.status).toBe("new");
		expect(row?.content_enc).toMatch(/^enc:v1:/);
	} finally {
		await sql.end();
	}

	await page.getByRole("link", { name: "S’opposer au démarchage" }).click();
	await expect(page).toHaveURL(/\/fr\/opposition-demarchage$/);
});

test("anyone objects to commercial contact, without an account", async ({ page }) => {
	test.setTimeout(120_000);
	await ownClientAddress(page);
	await page.goto("/fr/opposition-demarchage");
	await expect(
		page.getByRole("heading", { level: 1, name: "S’opposer au démarchage" }),
	).toBeVisible();
	await expectAccessible(page, "contact-optout");

	const submit = page.getByRole("button", { name: "Enregistrer mon opposition" });
	await submit.click();
	await expect(page.getByText("Remplissez au moins un champ : une adresse")).toBeVisible({
		timeout: 60_000,
	});
	await main(page).getByLabel("Téléphone").fill("12");
	await submit.click();
	await expectFieldError(
		main(page).getByLabel("Téléphone"),
		"Ce numéro de téléphone est illisible.",
	);
	await expectAccessible(page, "contact-optout-errors");
	await main(page).getByLabel("Téléphone").fill("");
	await main(page).getByLabel("Adresse e-mail").fill(OPTOUT_EMAIL);
	await submit.click();
	await expect(page.getByText("Votre opposition est enregistrée")).toBeVisible({ timeout: 60_000 });
});

test("an administrator reads the request, checks a list, and creates a key that works", async ({
	browser,
	request,
	baseURL,
}) => {
	test.setTimeout(240_000);
	const context = await browser.newContext();
	const page = await context.newPage();
	staff = { context, page };
	await createProAccount(page, request, {
		name: "Camille Essaiapi",
		baseURL: baseURL as string,
		platformAdmin: true,
	});

	await page.goto("/fr/pro/admin/demandes-api");
	await expect(page.getByRole("heading", { level: 1, name: "Accès à l’API" })).toBeVisible();
	await expectAccessible(page, "pro-api-admin");
	// Every request is sealed until it is read: the last one is the one just sent.
	const row = page.getByRole("row").filter({ has: page.getByRole("button", { name: "Lire" }) });
	await row.last().getByRole("button", { name: "Lire" }).click();
	await expect(row.last().getByText(REQUEST_EMAIL)).toBeVisible();
	await row.last().getByRole("button", { name: "Marquer comme recontactée" }).click();
	await expect(page.getByRole("tab", { name: /Recontactées \([1-9]\d*\)/ })).toBeVisible();

	await main(page).getByLabel("Organisation").fill(ORGANIZATION);
	await main(page).getByRole("checkbox", { name: "Pharmacies de garde" }).uncheck();
	await page.getByRole("button", { name: "Créer la clé" }).click();
	await expect(page.getByText("Clé créée : copiez-la maintenant")).toBeVisible();
	const key = (await main(page).locator("code").textContent())?.trim() ?? "";
	expect(key).toMatch(/^apk_[A-Za-z0-9_-]{43}$/);
	await expectAccessible(page, "pro-api-admin-key");

	const ask = (path: string, bearer?: string) =>
		request.get(`/api/v1${path}`, {
			headers: bearer ? { authorization: `Bearer ${bearer}` } : {},
		});
	const anonymous = await ask("/practitioners");
	expect(anonymous.status()).toBe(401);
	expect(anonymous.headers()["content-type"]).toBe("application/problem+json");
	expect((await ask("/pharmacies-on-duty?country=CY", key)).status()).toBe(403);
	const list = await ask("/practitioners?limit=1", key);
	expect(list.status()).toBe(200);
	const body = await list.json();
	expect(body.data).toHaveLength(1);
	expect(body.sources.map((source: { id: string }) => source.id)).toContain("annuaire-sante");
	const one = await ask(`/practitioners/${body.data[0].id}`, key);
	expect((await one.json()).data.url).toBe(body.data[0].url);
	expect((await (await ask("/openapi.json")).json()).openapi).toBe("3.1.0");

	// A reload shows the key's first characters only, with its use.
	await page.reload();
	const keyRow = page.getByRole("row", { name: new RegExp(ORGANIZATION) });
	await expect(keyRow.getByText("Active", { exact: true })).toBeVisible();
	await expect(page.getByText(key)).toHaveCount(0);
	await keyRow.getByRole("button", { name: "Arrêter cette clé" }).click();
	await keyRow.getByRole("button", { name: `Arrêter la clé de ${ORGANIZATION}` }).click();
	await expect(keyRow.getByText("Arrêtée", { exact: true })).toBeVisible();
	expect((await ask("/practitioners?limit=1", key)).status()).toBe(401);

	await page.goto("/fr/pro/admin/opposition-demarchage");
	await expect(
		page.getByRole("heading", { level: 1, name: "Oppositions au démarchage" }),
	).toBeVisible();
	await expectAccessible(page, "contact-optout-admin");
	await main(page)
		.getByLabel("Liste à vérifier")
		.fill(`Exemple A;${OPTOUT_EMAIL.toUpperCase()}\nExemple B;autre-${run}@example.test`);
	await page.getByRole("button", { name: "Vérifier la liste" }).click();
	await expect(page.getByText("Lignes vérifiées : 2. Lignes à retirer : 1.")).toBeVisible();
	await expect(page.getByText("Adresse e-mail opposée")).toBeVisible();
	await expect(main(page).getByLabel("Liste sans ces lignes")).toHaveValue(
		`Exemple B;autre-${run}@example.test`,
	);
	await expectAccessible(page, "contact-optout-checked");
});
