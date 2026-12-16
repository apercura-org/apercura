import { type ChildProcess, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { type BrowserContext, expect, type Page, test } from "@playwright/test";
import { ownClientAddress } from "./booking-helpers";
import { expectFieldError } from "./field-error";
import {
	createProAccount,
	expectNoAxeViolations,
	type ProAccount,
	resetPractitioner,
	testDb,
} from "./pro";

/*
 * Replacements between two fictitious general practitioners of the synthetic fixtures. Gaelle's
 * practice offers one; Hugo activates his locum profile, finds the mission and applies; she
 * accepts, each sees the other's contact details; he cancels, she reopens the mission. Then the
 * same addresses on a server where the feature is off. axe on every page, light and dark.
 */

const PRACTICE = { rpps: "19999991060", name: "Gaelle Essaiag" };
const LOCUM = { rpps: "19999991078", name: "Hugo Essaiah" };
const HUB = "/fr/pro/remplacements";

type Person = { context: BrowserContext; page: Page; account: ProAccount };
let practice: Person | undefined;
let locum: Person | undefined;
let missionPath = "";
let engagementPath = "";

test.describe.configure({ mode: "serial" });

function pageOf(person: Person | undefined) {
	if (!person) throw new Error("The accounts are set up by the first test");
	return person.page;
}

/** The page on screen: the router keeps the ones just left, hidden, with their text. */
const main = (page: Page) => page.getByRole("main");

/** The practitioner's page claimed and verified by the account, as with Pro Santé Connect. */
async function claimPage(person: { rpps: string; name: string }, email: string) {
	const sql = testDb();
	try {
		const organizationId = randomUUID();
		await sql.begin(async (tx) => {
			const [practitioner] = await tx<{ id: number }[]>`
				SELECT id FROM directory.practitioners WHERE national_id = ${person.rpps}
			`;
			const [account] = await tx<{ id: string }[]>`
				SELECT id FROM directory."user" WHERE email = ${email}
			`;
			if (!practitioner || !account) throw new Error("Seed: practitioner or account missing");
			await tx`
				INSERT INTO directory.organization (id, name, slug)
				VALUES (${organizationId}, ${person.name}, ${`locum-${organizationId}`})
			`;
			await tx`
				INSERT INTO directory.member (id, organization_id, user_id, role)
				VALUES (${randomUUID()}, ${organizationId}, ${account.id}, 'owner')
			`;
			await tx`
				INSERT INTO directory.claims (id, practitioner_id, user_id, status, verified_at, decided_at)
				VALUES (${randomUUID()}, ${practitioner.id}, ${account.id}, 'verified', now(), now())
			`;
			await tx`
				UPDATE directory.practitioners
				SET claim_status = 'claimed', owner_org_id = ${organizationId}
				WHERE id = ${practitioner.id}
			`;
		});
	} finally {
		await sql.end();
	}
}

/** Design review captures (E2E_SCREENSHOTS_DIR), at 390 and 1440 px. Not an assertion. */
async function shoot(page: Page, name: string) {
	const dir = process.env.E2E_SCREENSHOTS_DIR;
	if (!dir) return;
	mkdirSync(dir, { recursive: true });
	for (const [label, width, colorScheme] of [
		["mobile", 390, "light"],
		["desktop", 1440, "light"],
		["desktop-dark", 1440, "dark"],
	] as const) {
		await page.emulateMedia({ colorScheme });
		await page.setViewportSize({ width, height: 900 });
		await page.waitForTimeout(400);
		await page.screenshot({ path: join(dir, `locum-${name}-${label}.png`), fullPage: true });
	}
	await page.emulateMedia({ colorScheme: null });
	await page.setViewportSize({ width: 1280, height: 720 });
}

/** axe in both themes at desktop and phone width, and nothing that scrolls the page sideways. */
async function expectAccessible(page: Page, name: string) {
	await expectNoAxeViolations(page);
	await page.setViewportSize({ width: 390, height: 844 });
	await expectNoAxeViolations(page);
	expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
	await page.setViewportSize({ width: 1280, height: 720 });
	await shoot(page, name);
}

/** The Monday at least three weeks away, and the day after it (`YYYY-MM-DD`). */
function missionDays(): [string, string] {
	const monday = new Date();
	monday.setUTCDate(monday.getUTCDate() + 21 + ((8 - monday.getUTCDay()) % 7));
	const tuesday = new Date(monday);
	tuesday.setUTCDate(monday.getUTCDate() + 1);
	return [monday.toISOString().slice(0, 10), tuesday.toISOString().slice(0, 10)];
}

async function fillDate(page: Page, label: string, day: string) {
	const field = main(page).getByLabel(label, { exact: true });
	await field.fill(day);
	await field.press("Tab");
}

test.afterAll(async () => {
	await practice?.context.close();
	await locum?.context.close();
	practice = undefined;
	locum = undefined;
	await resetPractitioner(PRACTICE.rpps);
	await resetPractitioner(LOCUM.rpps);
});

test("a practice offers a replacement", async ({ browser, request, baseURL }) => {
	test.setTimeout(180_000);
	await resetPractitioner(PRACTICE.rpps);
	const context = await browser.newContext();
	const page = await context.newPage();
	await ownClientAddress(page);
	const account = await createProAccount(page, request, {
		name: PRACTICE.name,
		baseURL: baseURL as string,
	});
	practice = { context, page, account };
	await claimPage(PRACTICE, account.email);

	// The two roles are offered side by side; without a profile, the practice's comes first.
	await page.goto("/fr/pro/tableau-de-bord");
	await page
		.getByRole("navigation", { name: "Espace praticien" })
		.getByRole("link", { name: "Remplacements" })
		.click();
	await expect(page.getByRole("heading", { level: 1, name: "Remplacements" })).toBeVisible();
	const roles = page.getByRole("navigation", { name: "Vos deux rôles" });
	await expect(roles.getByRole("link")).toHaveCount(2);
	await expect(roles.getByRole("link", { name: /Votre cabinet cherche/ })).toHaveAttribute(
		"aria-current",
		"true",
	);
	await expect(
		main(page).getByText("Votre cabinet n’a pas encore proposé de remplacement."),
	).toBeVisible();
	await expectAccessible(page, "hub-practice-empty");

	await page.getByRole("link", { name: "Proposer un remplacement" }).click();
	await expect(
		page.getByRole("heading", { level: 1, name: "Proposer un remplacement" }),
	).toBeVisible();
	// An empty form says what is missing, next to what it is about.
	await page.getByRole("button", { name: "Publier la mission" }).click();
	await expect(main(page).getByText("Ajoutez au moins un jour.")).toBeVisible();
	await expectFieldError(
		main(page).getByLabel("Part des honoraires versée au remplaçant (%)"),
		"Entrez une rétrocession ou un minimum par jour.",
	);
	await expectAccessible(page, "mission-new-errors");

	const [monday, tuesday] = missionDays();
	await fillDate(page, "Du", monday);
	await fillDate(page, "Au", tuesday);
	await page.getByRole("button", { name: "Ajouter ces jours" }).click();
	await expect(main(page).getByText("2 jours choisis")).toBeVisible();
	await main(page).getByLabel("Part des honoraires versée au remplaçant (%)").fill("75");
	await main(page)
		.getByLabel("Description", { exact: true })
		.fill("Cabinet fictif, deux médecins.");
	await main(page).getByLabel("Logiciel utilisé").fill("Logiciel Exemple v2");
	await expectAccessible(page, "mission-new");
	await page.getByRole("button", { name: "Publier la mission" }).click();
	await expect(page).toHaveURL(/\/pro\/remplacements\/missions\/[0-9a-f-]{36}$/);
	missionPath = new URL(page.url()).pathname;
	await expect(
		main(page).getByText("Les praticiens de la même profession peuvent postuler."),
	).toBeVisible();
	await expect(main(page).getByText("Aucune candidature pour le moment.")).toBeVisible();
	// What the code of conduct asks for, with its articles.
	await expect(page.getByRole("heading", { level: 2, name: "Avant de commencer" })).toBeVisible();
	await expect(
		main(page).getByText("Code de la santé publique, R.4127-65", { exact: true }),
	).toBeVisible();
	await expectAccessible(page, "mission-practice-open");

	// A copy starts from the same days and terms.
	await page.getByRole("link", { name: "Dupliquer" }).click();
	await expect(main(page).getByText("2 jours choisis")).toBeVisible();
	await expect(main(page).getByLabel("Part des honoraires versée au remplaçant (%)")).toHaveValue(
		"75",
	);
});

test("a locum activates their profile, finds the mission and applies", async ({
	browser,
	request,
	baseURL,
}) => {
	test.setTimeout(180_000);
	await resetPractitioner(LOCUM.rpps);
	const context = await browser.newContext();
	const page = await context.newPage();
	await ownClientAddress(page);
	const account = await createProAccount(page, request, {
		name: LOCUM.name,
		baseURL: baseURL as string,
	});
	locum = { context, page, account };
	await claimPage(LOCUM, account.email);

	// Without a profile, a mission's address says what is missing and leads there.
	await page.goto(missionPath);
	await page.getByRole("link", { name: "Ouvrir mon profil de remplaçant" }).click();
	await expect(
		page.getByRole("heading", { level: 1, name: "Votre profil de remplaçant" }),
	).toBeVisible();
	await expect(main(page).getByText("Médecin généraliste")).toBeVisible();
	await page.getByRole("combobox", { name: "Votre ville de base" }).fill("Paris 15");
	await page.getByRole("option", { name: /^Paris 15e/ }).click();
	await main(page)
		.getByLabel("Logiciels que vous connaissez")
		.fill("Logiciel Exemple, Agenda Fictif");
	await main(page).getByLabel("À propos de vous").fill("Dix ans de remplacements fictifs.");
	await main(page).getByLabel("Téléphone", { exact: true }).fill("12");
	await page.getByRole("button", { name: "Activer mon profil" }).click();
	await expectFieldError(
		main(page).getByLabel("Téléphone", { exact: true }),
		"Entrez un numéro de téléphone français valide, ou laissez le champ vide.",
	);
	await expectAccessible(page, "profile");
	await main(page).getByLabel("Téléphone", { exact: true }).fill("01 99 00 00 01");
	await page.getByRole("button", { name: "Activer mon profil" }).click();
	await expect(main(page).getByText("Votre profil de remplaçant est enregistré.")).toBeVisible();

	// With one, the hub opens on the locum's side, on every open mission.
	await page.getByRole("link", { name: "Retour aux remplacements" }).click();
	for (const name of ["Toutes les missions", "Mes candidatures", "Mes remplacements"]) {
		await expect(page.getByRole("tab", { name, exact: true })).toBeVisible();
	}
	const mission = page.getByRole("link", { name: /^Médecin généraliste, Paris/ });
	await expect(mission).toBeVisible();
	await expect(main(page).getByText("75 % des honoraires au remplaçant")).toBeVisible();
	await expectAccessible(page, "hub-locum-missions");

	// A filter no mission meets, then none.
	await main(page).getByLabel("Rétrocession, au moins (%)").fill("90");
	await page.getByRole("button", { name: "Rechercher" }).click();
	await expect(
		main(page).getByText("Aucune mission ouverte ne correspond à cette recherche."),
	).toBeVisible();
	await main(page).getByLabel("Rétrocession, au moins (%)").fill("");
	await page.getByRole("button", { name: "Rechercher" }).click();
	await mission.click();

	await expect(page).toHaveURL(new RegExp(`${missionPath}$`));
	await expect(main(page).getByText(PRACTICE.name)).toBeVisible();
	await expectAccessible(page, "mission-locum");
	await main(page).getByLabel("Message au cabinet").fill("Disponible ces deux jours.");
	await page.getByRole("button", { name: "Envoyer ma candidature" }).click();
	await expect(main(page).getByText("Votre candidature est envoyée.")).toBeVisible();
	await expect(main(page).getByText("En attente de réponse")).toBeVisible();

	await page.goto(HUB);
	await page.getByRole("tab", { name: "Mes candidatures" }).click();
	await expect(
		page.getByRole("tabpanel", { name: "Mes candidatures" }).getByText("En attente de réponse"),
	).toBeVisible();
	await expectAccessible(page, "hub-locum-applications");
});

test("the practice accepts; each side sees the other's contact details", async () => {
	test.setTimeout(120_000);
	const page = pageOf(practice);
	const locumEmail = locum?.account.email ?? "";
	await page.goto(missionPath);
	await expect(page.getByRole("heading", { level: 3, name: LOCUM.name })).toBeVisible();
	await expect(main(page).getByText("Disponible ces deux jours.")).toBeVisible();
	await expect(
		main(page).getByText("Logiciel Exemple (aussi utilisé pour cette mission), Agenda Fictif"),
	).toBeVisible();
	await expect(main(page).getByText("Dix ans de remplacements fictifs.")).toBeVisible();
	// Nothing to reach the person with before the replacement is confirmed.
	expect(await page.content()).not.toContain(locumEmail);
	await expectAccessible(page, "mission-practice-application");

	await page.getByRole("button", { name: `Accepter ${LOCUM.name}` }).click();
	const dialog = page.getByRole("alertdialog");
	await expectNoAxeViolations(page);
	await dialog.getByRole("button", { name: "Confirmer le remplacement" }).click();
	await expect(page).toHaveURL(/\/pro\/remplacements\/engagements\/[0-9a-f-]{36}$/);
	engagementPath = new URL(page.url()).pathname;
	await expect(
		page.getByRole("heading", { level: 1, name: `Remplacement par ${LOCUM.name}` }),
	).toBeVisible();
	await expect(page.getByRole("link", { name: locumEmail })).toBeVisible();
	await expect(page.getByRole("link", { name: "+33199000001" })).toBeVisible();
	await expectAccessible(page, "engagement-practice");
});

test("the locum cancels with a reason, and the practice reopens the mission", async () => {
	test.setTimeout(120_000);
	const theirs = pageOf(locum);
	const practiceEmail = practice?.account.email ?? "";
	await theirs.goto(HUB);
	await theirs.getByRole("tab", { name: "Mes remplacements" }).click();
	await expect(
		theirs.getByRole("heading", { level: 3, name: "En cours et à venir" }),
	).toBeVisible();
	await expectAccessible(theirs, "hub-locum-engagements");
	await theirs.getByRole("tab", { name: "Mes remplacements" }).click();
	await theirs.getByRole("link", { name: /^Médecin généraliste, Paris/ }).click();
	await expect(theirs).toHaveURL(new RegExp(`${engagementPath}$`));
	await expect(
		theirs.getByRole("heading", { level: 1, name: `Vous remplacez ${PRACTICE.name}` }),
	).toBeVisible();
	await expect(theirs.getByRole("link", { name: practiceEmail })).toBeVisible();

	await theirs.getByRole("button", { name: "Annuler le remplacement" }).click();
	const dialog = theirs.getByRole("dialog");
	await dialog.getByRole("button", { name: "Annuler le remplacement" }).click();
	await expectFieldError(dialog.getByLabel("Motif"), "Indiquez un motif, en texte simple.");
	await expectNoAxeViolations(theirs);
	await dialog.getByLabel("Motif").fill("Empêchement personnel");
	await dialog.getByRole("button", { name: "Annuler le remplacement" }).click();
	await expect(
		main(theirs).getByText("Le remplacement est annulé.", { exact: true }),
	).toBeVisible();
	await expect(theirs.getByRole("link", { name: practiceEmail })).toHaveCount(0);
	await expectAccessible(theirs, "engagement-cancelled");

	const page = pageOf(practice);
	await page.goto(engagementPath);
	await expect(main(page).getByText("Motif indiqué : Empêchement personnel")).toBeVisible();
	await page.getByRole("link", { name: "Voir la mission, pour la rouvrir ou la retirer" }).click();
	await expect(main(page).getByText("À rouvrir")).toBeVisible();
	await page.getByRole("button", { name: "Rouvrir la mission" }).click();
	await expect(main(page).getByText("La mission est publiée.")).toBeVisible();
	await expect(
		main(page).getByText("Les praticiens de la même profession peuvent postuler."),
	).toBeVisible();

	await page.goto(`${HUB}?cote=cabinet`);
	await expect(page.getByRole("cell", { name: "Ouverte" })).toBeVisible();
	await expectAccessible(page, "hub-practice");
	// Offered again to the others, and to the person who cancelled.
	await theirs.goto(HUB);
	await expect(theirs.getByRole("link", { name: /^Médecin généraliste, Paris/ })).toBeVisible();

	await page.goto(missionPath);
	await page.getByRole("button", { name: "Retirer la mission" }).click();
	await page.getByRole("alertdialog").getByRole("button", { name: "Retirer la mission" }).click();
	await expect(main(page).getByText("La mission est retirée.")).toBeVisible();
	await theirs.goto(HUB);
	await expect(
		main(theirs).getByText("Aucune mission ouverte ne correspond à cette recherche."),
	).toBeVisible();
});

test.describe("with the feature off", () => {
	// After the three servers of playwright.config.ts.
	const port = Number(process.env.E2E_PORT ?? 3100) + 3;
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
				FEATURE_LOCUM: "false",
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
		for (const path of [
			HUB,
			`${HUB}/profil`,
			`${HUB}/missions/nouvelle`,
			missionPath,
			engagementPath,
		]) {
			const answer = await page.goto(`${origin}${path}`);
			expect(answer?.status(), path).toBe(404);
		}
		await expect(page.getByRole("heading", { level: 1 })).toHaveText("Cette page n’existe pas");

		const input = encodeURIComponent(JSON.stringify({ json: null }));
		const api = await page.request.get(`${origin}/api/trpc/locum.profile.get?input=${input}`);
		expect(api.status()).toBe(404);
		expect(await api.text()).toContain("LOCUM_DISABLED");

		await page.goto(`${origin}/fr/pro/tableau-de-bord`);
		const menu = page.getByRole("navigation", { name: "Espace praticien" });
		await expect(menu.getByRole("link", { name: "Équipe" })).toBeVisible();
		await expect(menu.getByRole("link", { name: "Remplacements" })).toHaveCount(0);
	});
});
