import { type ChildProcess, spawn } from "node:child_process";
import { expect, type Page, test } from "@playwright/test";
import { expectFieldError } from "./field-error";
import {
	claimPage,
	expectAccessible,
	main,
	openAccount,
	type Person,
	pageOf,
} from "./locum-helpers";
import { expectNoAxeViolations, resetPractitioner, testDb } from "./pro";

/*
 * Openings between two fictitious general practitioners of the synthetic fixtures. Fabien looks
 * for a successor without giving his name; Hugo finds the opening, reads no name in it and
 * answers; everyone reads the same on the public page; Fabien accepts and each sees the other's address; Hugo takes his answer back. Fabien
 * then confirms an opening about to expire and fills it. Last, the same addresses on a server
 * where the feature is off. axe on every page, light and dark, at desktop and phone width.
 */

const PRACTICE = { rpps: "19999991250", name: "Fabien Essaiaz" };
const READER = { rpps: "19999991276", name: "Hugo Essaibb" };
const HUB = "/fr/pro/collaborations";
const PUBLIC_PAGE = "/fr/remplacement/cabinets-a-reprendre";
const TITLE = /^Cabinet à reprendre\s: Médecin généraliste, Paris/;
/** Anything that leads to the practice: its name, its own place. */
const NAMES = /essaiaz|fabien|cabinet fictif az|rue du jeu d/i;

let practice: Person | undefined;
let reader: Person | undefined;
let openingPath = "";

test.describe.configure({ mode: "serial" });

test.afterAll(async () => {
	await practice?.context.close();
	await reader?.context.close();
	practice = undefined;
	reader = undefined;
	await resetPractitioner(PRACTICE.rpps);
	await resetPractitioner(READER.rpps);
});

async function choose(page: Page, label: string, option: string) {
	await main(page).getByRole("combobox", { name: label, exact: true }).click();
	await page.getByRole("option", { name: option, exact: true }).click();
}

test("a practice publishes a succession without its name", async ({
	browser,
	request,
	baseURL,
}) => {
	test.setTimeout(180_000);
	await resetPractitioner(PRACTICE.rpps);
	practice = await openAccount(browser, request, { name: PRACTICE.name, baseURL });
	const { page, account } = practice;
	await claimPage(PRACTICE, account.email);

	await page.goto("/fr/pro/tableau-de-bord");
	await page
		.getByRole("navigation", { name: "Espace praticien" })
		.getByRole("link", { name: "Collaborations et successions" })
		.click();
	await expect(
		page.getByRole("heading", { level: 1, name: "Collaborations et successions" }),
	).toBeVisible();
	await page.getByRole("tab", { name: "Annonces de votre cabinet" }).click();
	await expect(main(page).getByText("Votre cabinet n’a encore rien publié.")).toBeVisible();
	await expectAccessible(page, "opening-hub-empty");

	await page.getByRole("link", { name: "Publier une annonce" }).click();
	await expect(page.getByRole("heading", { level: 1, name: "Publier une annonce" })).toBeVisible();
	// What the practice asks for is said for a collaboration, and one way only.
	await main(page).getByLabel("Montant par mois (€)").fill("800");
	await main(page).getByLabel("Part des honoraires versée au cabinet (%)").fill("25");
	await main(page).getByLabel("Jours par semaine").fill("9");
	await choose(page, "Début", "À partir d’un mois");
	await page.getByRole("button", { name: "Publier l’annonce" }).click();
	await expectFieldError(
		main(page).getByLabel("Part des honoraires versée au cabinet (%)"),
		"Indiquez un montant ou une part, pas les deux.",
	);
	await expectFieldError(
		main(page).getByLabel("Jours par semaine"),
		"Entrez un nombre de 0,5 à 7, par demi-journée.",
	);
	await expect(main(page).getByText("Choisissez un mois.")).toBeVisible();
	await expectAccessible(page, "opening-new-errors");

	// Never for a succession: an amount there would read as the price of a list of patients.
	await choose(page, "Type d’annonce", "Cabinet à reprendre");
	await expect(main(page).getByLabel("Montant par mois (€)")).toHaveCount(0);
	const showName = main(page).getByRole("checkbox", {
		name: "Afficher mon nom, ma page et mon adresse",
	});
	const isPublic = main(page).getByRole("checkbox", {
		name: "Visible aussi par les personnes sans compte",
	});
	await expect(showName).not.toBeChecked();
	await expect(isPublic).not.toBeChecked();
	await expect(main(page).getByText(/Vos patients peuvent la lire/)).toBeVisible();
	await choose(page, "Début", "Dès que possible");
	await main(page).getByLabel("Jours par semaine").fill("4,5");

	// The name is to be left out: the text may not hold it, and the refusal is under the text.
	const description = main(page).getByLabel("Description", { exact: true });
	await description.fill("Le docteur Essaiaz part en retraite.");
	await page.getByRole("button", { name: "Publier l’annonce" }).click();
	await expectFieldError(description, "Votre nom, ou une partie, figure dans la description");
	await expectAccessible(page, "opening-new-named");
	await description.fill("Deux salles de consultation, départ en retraite.");
	await isPublic.check();
	await expectAccessible(page, "opening-new");
	await page.getByRole("button", { name: "Publier l’annonce" }).click();

	await expect(page).toHaveURL(/\/pro\/collaborations\/[0-9a-f-]{36}$/);
	openingPath = new URL(page.url()).pathname;
	await expect(page.getByRole("heading", { level: 1, name: TITLE })).toBeVisible();
	await expect(main(page).getByText(/^Affichée jusqu’au /)).toBeVisible();
	await expect(
		main(page).getByText(/Votre nom, votre page et votre adresse ne sont pas affichés\./),
	).toBeVisible();
	await expect(main(page).getByText("Aucune réponse pour le moment.")).toBeVisible();
	// No official page confirmed a rule for a succession: nothing is printed.
	await expect(page.getByRole("heading", { level: 2, name: "Le contrat qui suit" })).toHaveCount(0);
	await expectAccessible(page, "opening-practice-published");
});

test("everyone reads it on the public page, without a name", async ({ browser, request }) => {
	test.setTimeout(120_000);
	const practicePage = pageOf(practice);
	const context = await browser.newContext();
	try {
		const page = await context.newPage();
		const answer = await page.goto(PUBLIC_PAGE);
		expect(answer?.status()).toBe(200);
		expect(answer?.headers()["cache-control"]).toBe("public, max-age=0, s-maxage=60");
		await expect(
			page.getByRole("heading", { level: 1, name: "Cabinets à reprendre et collaborations" }),
		).toBeVisible();
		const taken = main(page).getByRole("region", { name: "Cabinets à reprendre" });
		await expect(taken.getByRole("heading", { level: 3, name: "Paris (75)" })).toBeVisible();
		await expect(
			taken.getByRole("heading", { level: 4, name: /^Médecin généraliste, Paris/ }),
		).toBeVisible();
		await expect(taken.getByText("4,5 jours par semaine")).toBeVisible();
		await expect(taken.getByText(/^Deux salles de consultation/)).toBeVisible();
		expect(await page.content()).not.toMatch(NAMES);
		await expectAccessible(page, "opening-public");
		// Reading needs no script.
		expect(await (await request.get(PUBLIC_PAGE)).text()).toContain("Deux salles de consultation");
		await main(page).getByRole("link", { name: "Trouver et revendiquer votre page" }).click();
		await expect(page).toHaveURL(/\/fr\/pro$/);

		await page.goto("/fr-en/locum/practices-to-take-over");
		await expect(
			page.getByRole("heading", { level: 2, name: "Practices to take over" }),
		).toBeVisible();
	} finally {
		await context.close();
	}
	expect(await (await request.get("/sitemaps/fr/pages-0.xml")).text()).toContain(
		`${PUBLIC_PAGE}</loc>`,
	);
	// France's professions: no other market has the page.
	expect((await request.get("/gb/locum/practices-to-take-over")).status()).toBe(404);
	await practicePage.getByRole("link", { name: "Voir la page publique" }).click();
	await expect(practicePage).toHaveURL(new RegExp(`${PUBLIC_PAGE}$`));
});

test("another practitioner finds it, reads no name in it, and answers", async ({
	browser,
	request,
	baseURL,
}) => {
	test.setTimeout(180_000);
	await resetPractitioner(READER.rpps);
	reader = await openAccount(browser, request, { name: READER.name, baseURL });
	const { page, account } = reader;
	await claimPage(READER, account.email);

	await page.goto(HUB);
	const found = page.getByRole("link", { name: TITLE });
	await expect(found).toBeVisible();
	await expect(main(page).getByText(/^Dans l’ordre de publication/)).toBeVisible();

	// A distance is one from a town.
	await choose(page, "Ordre", "Les plus proches d’abord");
	await page.getByRole("button", { name: "Rechercher" }).click();
	await expectFieldError(
		main(page).getByRole("combobox", { name: "Autour de" }),
		"Choisissez la ville depuis laquelle mesurer la distance.",
	);
	await main(page).getByRole("combobox", { name: "Autour de" }).fill("Paris 6");
	await page.getByRole("option", { name: /^Paris 6e/ }).click();
	await choose(page, "Type d’annonce", "Collaboration libérale");
	await page.getByRole("button", { name: "Rechercher" }).click();
	await expect(
		main(page).getByText("Aucune annonce publiée ne correspond à cette recherche."),
	).toBeVisible();
	await choose(page, "Type d’annonce", "Cabinet à reprendre");
	await page.getByRole("button", { name: "Rechercher" }).click();
	await expect(found).toBeVisible();
	await expect(main(page).getByText(/^Par distance à vol d’oiseau/)).toBeVisible();
	await expectAccessible(page, "opening-search");
	expect(await page.content()).not.toMatch(NAMES);

	await found.click();
	await expect(page).toHaveURL(new RegExp(`${openingPath}$`));
	await expect(
		main(page).getByText(/Ce cabinet a choisi de ne pas indiquer son nom/),
	).toBeVisible();
	// Neither in what is printed nor in the data the page carries, also when it is loaded anew.
	await page.reload();
	await expect(main(page).getByText(/Ce cabinet a choisi/)).toBeVisible();
	expect(await page.content()).not.toMatch(NAMES);
	await expectAccessible(page, "opening-reader");

	await page.getByRole("button", { name: "Envoyer la réponse" }).click();
	await expectFieldError(main(page).getByLabel("Message"), "Écrivez un message, en texte simple.");
	await main(page).getByLabel("Message").fill("Je cherche à m’installer à Paris.");
	await page.getByRole("button", { name: "Envoyer la réponse" }).click();
	await expect(main(page).getByText("Votre réponse est envoyée.")).toBeVisible();
	await expect(main(page).getByText("En attente de réponse")).toBeVisible();
	await expectAccessible(page, "opening-reader-answered");

	await page.goto(HUB);
	await page.getByRole("tab", { name: "Vos réponses" }).click();
	await expect(
		page.getByRole("tabpanel", { name: "Vos réponses" }).getByText("En attente de réponse"),
	).toBeVisible();
	await expectAccessible(page, "opening-answers");
});

test("the practice accepts the contact; the person takes their answer back", async () => {
	test.setTimeout(150_000);
	const page = pageOf(practice);
	const theirs = pageOf(reader);
	const readerEmail = reader?.account.email ?? "";
	const practiceEmail = practice?.account.email ?? "";
	await page.goto(openingPath);
	await expect(page.getByRole("heading", { level: 3, name: READER.name })).toBeVisible();
	await expect(main(page).getByText("Je cherche à m’installer à Paris.")).toBeVisible();
	expect(await page.content()).not.toContain(readerEmail);
	await expectAccessible(page, "opening-practice-answer");
	await page.getByRole("button", { name: `Accepter le contact avec ${READER.name}` }).click();
	await expectNoAxeViolations(page);
	await page.getByRole("alertdialog").getByRole("button", { name: "Accepter le contact" }).click();
	await expect(page.getByRole("link", { name: readerEmail })).toBeVisible();
	await expectAccessible(page, "opening-practice-accepted");

	await theirs.goto(openingPath);
	await expect(theirs.getByRole("link", { name: practiceEmail })).toBeVisible();
	await expectAccessible(theirs, "opening-reader-accepted");
	await theirs.getByRole("button", { name: "Retirer votre réponse" }).click();
	await expectNoAxeViolations(theirs);
	await theirs.getByRole("alertdialog").getByRole("button", { name: "Retirer la réponse" }).click();
	await expect(
		main(theirs).getByText("Votre réponse est retirée, et son texte est effacé."),
	).toBeVisible();
	await expect(theirs.getByRole("link", { name: practiceEmail })).toHaveCount(0);
	await page.reload();
	await expect(main(page).getByText("Aucune réponse pour le moment.")).toBeVisible();
	expect(await page.content()).not.toContain(readerEmail);
});

test("an expired opening is confirmed in one press, then filled", async () => {
	test.setTimeout(150_000);
	const page = pageOf(practice);
	const theirs = pageOf(reader);
	const id = openingPath.split("/").at(-1) ?? "";
	const sql = testDb();
	try {
		await sql`
			UPDATE locum.openings SET confirmed_at = now() - interval '91 days' WHERE id = ${id}
		`;
	} finally {
		await sql.end();
	}
	await theirs.goto(HUB);
	// Another spec may publish an opening of its own meanwhile: this one alone is looked for.
	await expect(main(theirs).getByRole("button", { name: "Rechercher" })).toBeVisible();
	await expect(theirs.getByRole("link", { name: TITLE })).toHaveCount(0);
	await page.goto(openingPath);
	await expect(main(page).getByText(/^Elle n’est plus affichée\s: personne/)).toBeVisible();
	await expectAccessible(page, "opening-practice-expired");
	await page.getByRole("button", { name: "Toujours d’actualité" }).click();
	await expect(main(page).getByText(/l’annonce est affichée 90 jours de plus/)).toBeVisible();
	await theirs.goto(HUB);
	await expect(theirs.getByRole("link", { name: TITLE })).toBeVisible();

	// An edit keeps the kind of what is published.
	await page.getByRole("button", { name: "Modifier" }).click();
	await expect(main(page).getByText("Une annonce publiée garde son type.")).toBeVisible();
	await main(page).getByLabel("Logiciel utilisé").fill("Logiciel Exemple");
	await page.getByRole("button", { name: "Enregistrer les modifications" }).click();
	await expect(main(page).getByText("Les modifications sont enregistrées.")).toBeVisible();
	await expect(main(page).getByText("Logiciel Exemple")).toBeVisible();

	await page.getByRole("button", { name: "Marquer comme pourvue" }).click();
	await expectNoAxeViolations(page);
	await page
		.getByRole("alertdialog")
		.getByRole("button", { name: "Marquer comme pourvue" })
		.click();
	await expect(main(page).getByText("L’annonce est marquée comme pourvue.")).toBeVisible();
	await page.goto(HUB);
	await page.getByRole("tab", { name: "Annonces de votre cabinet" }).click();
	await expect(page.getByRole("cell", { name: "Pourvue" })).toBeVisible();
	await theirs.goto(PUBLIC_PAGE);
	await expect(
		main(theirs).getByRole("heading", { level: 1, name: "Cabinets à reprendre et collaborations" }),
	).toBeVisible();
	await expect(main(theirs).getByText(/^Deux salles de consultation/)).toHaveCount(0);
	await expectAccessible(page, "opening-hub-practice");
});

test.describe("with the feature off", () => {
	// Beyond the ports the other specs' own servers take.
	const port = Number(process.env.E2E_PORT ?? 3100) + 9;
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
				FEATURE_OPENINGS: "false",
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

	test("its pages answer 404, its API says so and nothing leads there", async () => {
		const page = pageOf(practice);
		for (const path of [HUB, `${HUB}/nouvelle`, openingPath, PUBLIC_PAGE]) {
			const answer = await page.goto(`${origin}${path}`);
			expect(answer?.status(), path).toBe(404);
		}
		await expect(page.getByRole("heading", { level: 1 })).toHaveText("Cette page n’existe pas");

		expect(await (await fetch(`${origin}/sitemaps/fr/pages-0.xml`)).text()).not.toContain(
			PUBLIC_PAGE,
		);

		const input = encodeURIComponent(JSON.stringify({ json: {} }));
		const api = await page.request.get(`${origin}/api/trpc/openings.list?input=${input}`);
		expect(api.status()).toBe(404);
		expect(await api.text()).toContain("OPENINGS_DISABLED");

		await page.goto(`${origin}/fr/pro/tableau-de-bord`);
		const menu = page.getByRole("navigation", { name: "Espace praticien" });
		await expect(menu.getByRole("link", { name: "Équipe" })).toBeVisible();
		await expect(menu.getByRole("link", { name: "Collaborations et successions" })).toHaveCount(0);
	});
});
