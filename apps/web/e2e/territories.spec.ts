import { type ChildProcess, spawn } from "node:child_process";
import { type Browser, type BrowserContext, expect, type Page, test } from "@playwright/test";
import { ownClientAddress } from "./booking-helpers";
import { expectFieldError } from "./field-error";
import { expectAccessible, main, openAccount, type Person, pageOf } from "./locum-helpers";
import { createProAccount, testDb } from "./pro";

/*
 * The page of a fictitious territory, made of the Rhône of the synthetic fixtures. An administrator
 * creates it and links an account; that account writes the text and sends it; nothing is public
 * until the administrator approves the text and publishes the page. Then everyone reads the page
 * and its frame, until the page is suspended. Last, the same addresses on a server where the
 * feature is off. axe on every page, light and dark, at desktop and phone width.
 */

const NAME = "Pays d’Exemple";
const SLUG = "pays-d-exemple-e2e";
const PUBLIC_PAGE = `/fr/remplacement/territoires/${SLUG}`;
const FRAME = `/fr/widget/territoire/${SLUG}`;
const EDITOR_PAGE = "/fr/pro/territoire";
const ADMIN_PAGE = "/fr/pro/admin/territoires";
const TEXT =
	"## Nos aides\n\nUn logement **gratuit** pour les remplaçants.\n\n- une voiture\n- un bureau";

let admin: { context: BrowserContext; page: Page } | undefined;
let editor: Person | undefined;

test.describe.configure({ mode: "serial" });

/** Deletes the territory, and the organization that came with it. */
async function removeTerritory() {
	const sql = testDb();
	try {
		const removed = await sql<{ organization_id: string | null }[]>`
			DELETE FROM directory.territories WHERE slug = ${SLUG} RETURNING organization_id
		`;
		for (const { organization_id: id } of removed) {
			if (id) await sql`DELETE FROM directory.organization WHERE id = ${id}`;
		}
	} finally {
		await sql.end();
	}
}

test.beforeAll(removeTerritory);
test.afterAll(async () => {
	await admin?.context.close();
	await editor?.context.close();
	await removeTerritory();
});

function adminPage() {
	if (!admin) throw new Error("The accounts are set up by the first tests");
	return admin.page;
}

/** What someone without an account is answered. */
async function visit(browser: Browser, path: string) {
	const context = await browser.newContext();
	const page = await context.newPage();
	const answer = await page.goto(path);
	return { context, page, status: answer?.status() };
}

test("an administrator creates a territory and links an account", async ({
	browser,
	request,
	baseURL,
}) => {
	test.setTimeout(240_000);
	if (!baseURL) throw new Error("The specs run against a server of the configuration");
	editor = await openAccount(browser, request, { name: "Elise Territoire", baseURL });
	const context = await browser.newContext();
	const page = await context.newPage();
	await ownClientAddress(page);
	admin = { context, page };
	await createProAccount(page, request, {
		name: "Adam Territoire",
		baseURL,
		platformAdmin: true,
	});

	await page.goto("/fr/pro/tableau-de-bord");
	await page
		.getByRole("navigation", { name: "Espace praticien" })
		.getByRole("link", { name: "Territoires" })
		.click();
	await expect(page.getByRole("heading", { level: 1, name: "Territoires" })).toBeVisible();
	await main(page).getByRole("button", { name: "Créer le territoire" }).click();
	await expectFieldError(main(page).getByRole("textbox", { name: /^Nom/ }), "Remplissez ce champ.");
	await expectAccessible(page, "territories-admin");

	await main(page).getByRole("textbox", { name: /^Nom/ }).fill(NAME);
	await main(page)
		.getByRole("textbox", { name: /^Fin de l’adresse/ })
		.fill(SLUG);
	await main(page)
		.getByRole("textbox", { name: /^Codes officiels des lieux/ })
		.fill("69 99999");
	await main(page).getByRole("button", { name: "Créer le territoire" }).click();
	await expect(
		main(page).getByText(/Aucun lieu de France ne porte ces codes\s: 99999/),
	).toBeVisible();
	await main(page)
		.getByRole("textbox", { name: /^Codes officiels des lieux/ })
		.fill("69");
	await main(page).getByRole("button", { name: "Créer le territoire" }).click();

	await expect(page.getByRole("heading", { level: 1, name: NAME })).toBeVisible();
	const email = main(page).getByRole("textbox", { name: /^Adresse e-mail du compte/ });
	await email.fill("personne@example.test");
	await main(page).getByRole("button", { name: "Ajouter", exact: true }).click();
	await expect(main(page).getByText(/Aucun compte n’a confirmé cette adresse/)).toBeVisible();
	await email.fill(editor.account.email);
	await main(page).getByRole("button", { name: "Ajouter", exact: true }).click();
	await expect(main(page).getByText("Compte relié au territoire.")).toBeVisible();
	await expect(main(page).getByText(editor.account.email, { exact: true })).toBeVisible();
	await expectAccessible(page, "territory-admin");
});

test("its editor writes the page and sends it; nothing is public yet", async ({ browser }) => {
	test.setTimeout(120_000);
	const page = pageOf(editor);
	await page.goto("/fr/pro/tableau-de-bord");
	await page
		.getByRole("navigation", { name: "Espace praticien" })
		.getByRole("link", { name: "Page du territoire" })
		.click();
	await expect(page.getByRole("heading", { level: 1, name: NAME })).toBeVisible();
	await expect(main(page).getByText(/La page n’est pas encore en ligne/)).toBeVisible();

	await main(page)
		.getByRole("textbox", { name: /^Présentation/ })
		.fill(TEXT);
	const phone = main(page).getByRole("textbox", { name: /^Téléphone public/ });
	await phone.fill("12");
	await main(page).getByRole("button", { name: "Enregistrer le brouillon" }).click();
	await expectFieldError(phone, "Saisissez un numéro de téléphone français");
	await expectAccessible(page, "territory-editor-errors");
	await phone.fill("01 99 00 00 01");
	await main(page).getByRole("button", { name: "Enregistrer et envoyer en validation" }).click();
	await expect(main(page).getByText("Envoyé. Un administrateur va le lire.")).toBeVisible();
	await expect(main(page).getByText("En attente d’un administrateur")).toBeVisible();
	await expect(main(page).getByRole("heading", { level: 3, name: "Nos aides" })).toBeVisible();
	await expectAccessible(page, "territory-editor");

	// An editor is no administrator.
	await page.goto(ADMIN_PAGE);
	await expect(page).toHaveURL(/\/pro\/tableau-de-bord$/);

	for (const path of [PUBLIC_PAGE, FRAME]) {
		const { context, status } = await visit(browser, path);
		expect(status, path).toBe(404);
		await context.close();
	}
});

test("the administrator approves the text and publishes the page", async ({ browser, request }) => {
	test.setTimeout(120_000);
	const page = adminPage();
	await page.goto(ADMIN_PAGE);
	await main(page).getByRole("link", { name: NAME }).click();
	await expect(main(page).getByRole("heading", { name: "Texte à valider" })).toBeVisible();
	await expectAccessible(page, "territory-review");
	await main(page).getByRole("button", { name: "Valider", exact: true }).click();
	await expect(main(page).getByText(/Texte du territoire\s: Validé/)).toBeVisible();
	await main(page).getByRole("button", { name: "Publier la page" }).click();
	await expect(main(page).getByRole("button", { name: "Suspendre la page" })).toBeVisible();

	const seen = await visit(browser, PUBLIC_PAGE);
	expect(seen.status).toBe(200);
	const shown = main(seen.page);
	await expect(
		shown.getByRole("heading", { level: 1, name: /^Pays d’Exemple\s: remplacer/ }),
	).toBeVisible();
	await expect(shown.getByText(/Cela ne change aucun classement/)).toBeVisible();
	await expect(shown.getByRole("heading", { name: "Nos aides" })).toBeVisible();
	await expect(shown.getByText("gratuit", { exact: true })).toBeVisible();
	await expect(shown.getByRole("link", { name: "01 99 00 00 01" })).toHaveAttribute(
		"href",
		"tel:+33199000001",
	);
	await expect(shown.getByRole("link", { name: /Rhône \(69\)/ }).first()).toHaveAttribute(
		"href",
		"/fr/annuaire/69-rhone",
	);
	await expect(seen.page.locator('meta[name="robots"]')).not.toHaveAttribute("content", /noindex/);
	await expectAccessible(seen.page, "territory-public");
	await seen.page.goto(FRAME);
	await expect(seen.page.getByRole("heading", { level: 1 })).toContainText(NAME);
	await expectAccessible(seen.page, "territory-frame");
	await seen.context.close();

	const sitemap = await request.get("/sitemaps/fr/pages-0.xml");
	expect(await sitemap.text()).toContain(PUBLIC_PAGE);
	const frame = await request.get(FRAME);
	expect(frame.headers()["content-security-policy"]).toContain("frame-ancestors *");

	await pageOf(editor).goto(EDITOR_PAGE);
	await expect(
		main(pageOf(editor)).getByRole("heading", { name: "Chiffres du territoire" }),
	).toBeVisible();
	await expect(main(pageOf(editor)).getByRole("textbox", { name: /^Code du cadre/ })).toHaveValue(
		/<iframe /,
	);
	await expectAccessible(pageOf(editor), "territory-editor-online");
});

test.describe("with the feature off", () => {
	// Beyond the ports the other specs' own servers take.
	const port = Number(process.env.E2E_PORT ?? 3100) + 14;
	const origin = `http://localhost:${port}`;
	let server: ChildProcess | undefined;

	test.beforeAll(async ({ baseURL }) => {
		// In a group of its own, stopped as one: `bun run` starts the server as its child.
		server = spawn("bun", ["run", "start", "--port", String(port)], {
			env: {
				...process.env,
				SKIP_ENV_VALIDATION: "1",
				// The sessions opened on the other server: same site, same secret, same database.
				APP_URL: baseURL,
				BETTER_AUTH_URL: baseURL,
				FEATURE_TERRITORIES: "false",
			},
			stdio: "ignore",
			detached: true,
		});
		await expect(async () => {
			expect((await fetch(`${origin}/fr/pro/connexion`)).status).toBe(200);
		}).toPass({ timeout: 45_000 });
	});

	test.afterAll(() => {
		if (server?.pid) process.kill(-server.pid, "SIGTERM");
	});

	test("a published page answers 404, and nothing leads to it", async () => {
		const page = adminPage();
		for (const path of [PUBLIC_PAGE, FRAME, EDITOR_PAGE, ADMIN_PAGE]) {
			const answer = await page.goto(`${origin}${path}`);
			expect(answer?.status(), path).toBe(404);
		}
		expect(await (await fetch(`${origin}/sitemaps/fr/pages-0.xml`)).text()).not.toContain(
			PUBLIC_PAGE,
		);
		await page.goto(`${origin}/fr/pro/tableau-de-bord`);
		const menu = page.getByRole("navigation", { name: "Espace praticien" });
		await expect(menu.getByRole("link", { name: "Revendications" })).toBeVisible();
		await expect(menu.getByRole("link", { name: "Territoires" })).toHaveCount(0);
	});
});

test("a suspended page is gone, for everyone", async ({ browser, request }) => {
	const page = adminPage();
	await page.goto(ADMIN_PAGE);
	await main(page).getByRole("link", { name: NAME }).click();
	await main(page).getByRole("button", { name: "Suspendre la page" }).click();
	await expect(main(page).getByRole("button", { name: "Publier la page" })).toBeVisible();
	for (const path of [PUBLIC_PAGE, FRAME]) {
		const { context, status } = await visit(browser, path);
		expect(status, path).toBe(404);
		await context.close();
	}
	const sitemap = await request.get("/sitemaps/fr/pages-0.xml");
	expect(await sitemap.text()).not.toContain(PUBLIC_PAGE);
});
