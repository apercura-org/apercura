import { type ChildProcess, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { type BrowserContext, expect, type Page, test } from "@playwright/test";
import { pdfText } from "../src/test/pdf-text";
import { ownClientAddress } from "./booking-helpers";
import { expectFieldError } from "./field-error";
import { NOTIFICATIONS_URL } from "./notifications-env";
import {
	createProAccount,
	expectNoAxeViolations,
	type ProAccount,
	resetPractitioner,
	testDb,
} from "./pro";

/*
 * The fees of a finished replacement between two fictitious general practitioners of the
 * synthetic fixtures. Benoit replaced Anne and collected the fees: he writes the statement, she
 * contests it, he reworks it, she accepts and issues her fee note. Both read their year, then he
 * starts a correction. Then the same addresses where the feature is off. axe on every page, light
 * and dark, at desktop and phone width. On the server where the notifications are on: each is told
 * of what the other did.
 */

const PRACTICE = { rpps: "19999992902", name: "Anne Essaihi" };
const LOCUM = { rpps: "19999992910", name: "Benoit Essaihj" };
const HUB = "/fr/pro/remplacements";

type Person = { context: BrowserContext; page: Page; account: ProAccount };
let practice: Person | undefined;
let locum: Person | undefined;
let practiceOrganization = "";
let engagementPath = "";
let statementPath = "";

test.describe.configure({ mode: "serial" });
test.use({ baseURL: NOTIFICATIONS_URL });

function pageOf(person: Person | undefined) {
	if (!person) throw new Error("The accounts are set up by the first test");
	return person.page;
}

/** The page on screen: the router keeps the ones just left, hidden, with their text. */
const main = (page: Page) => page.getByRole("main");

/** `YYYY-MM-DD`, `days` ago in Paris: where the replacement takes place. */
const daysAgo = (days: number) =>
	new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Paris" }).format(
		new Date(Date.now() - days * 86_400_000),
	);
const DAYS = [daysAgo(3), daysAgo(2), daysAgo(1)];

/** The label of a day's field: "lundi 2 novembre (€)". */
const dayField = (page: Page, date: string | undefined) =>
	main(page).getByLabel(
		`${new Intl.DateTimeFormat("fr-FR", {
			timeZone: "UTC",
			weekday: "long",
			day: "numeric",
			month: "long",
		}).format(new Date(`${date}T12:00:00Z`))} (€)`,
		{ exact: true },
	);

/** The practitioner's page claimed and verified by the account, with a locum profile. */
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
				VALUES (${organizationId}, ${person.name}, ${`statements-${organizationId}`})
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
			await tx`
				INSERT INTO locum.profiles (user_id, practitioner_id, travel_radius_km)
				VALUES (${account.id}, ${practitioner.id}, 50)
			`;
		});
		return organizationId;
	} finally {
		await sql.end();
	}
}

/** The replacement both agreed on: three full days that are over, 70 % of the fees to Benoit. */
async function finishedEngagement() {
	const sql = testDb();
	try {
		const [engagement] = await sql<{ id: string }[]>`
			INSERT INTO locum.engagements (organization_id, profile_id, locum_name, replaced_name,
				organization_name, address_line, postcode, town, profession_code, listing_slug,
				retrocession_percent, starts_on, ends_on, time_zone)
			SELECT ${practiceOrganization}, f.id, ${LOCUM.name}, ${PRACTICE.name}, ${PRACTICE.name},
				'1 rue de l’Exemple', '75011', 'Paris', '10', 'medecin-generaliste', 70,
				${DAYS[0] as string}, ${DAYS[2] as string}, 'Europe/Paris'
			FROM locum.profiles f JOIN directory.practitioners p ON p.id = f.practitioner_id
			WHERE p.national_id = ${LOCUM.rpps}
			RETURNING id
		`;
		if (!engagement) throw new Error("Seed: no engagement");
		for (const date of DAYS) {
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
		await page.screenshot({ path: join(dir, `statement-${name}-${label}.png`), fullPage: true });
	}
	await page.emulateMedia({ colorScheme: null });
	await page.setViewportSize({ width: 1280, height: 720 });
}

/** axe in both themes at desktop and phone width, and nothing that scrolls the page sideways. */
async function expectAccessible(page: Page, name: string) {
	for (const colorScheme of ["light", "dark"] as const) {
		await page.emulateMedia({ colorScheme });
		await expectNoAxeViolations(page);
		await page.setViewportSize({ width: 390, height: 844 });
		await expectNoAxeViolations(page);
		await page.setViewportSize({ width: 1280, height: 720 });
	}
	await page.emulateMedia({ colorScheme: "light" });
	await page.setViewportSize({ width: 390, height: 844 });
	expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
	await page.setViewportSize({ width: 1280, height: 720 });
	await shoot(page, name);
}

/** The text of a PDF behind a link of the page, read with the person's session. */
async function download(page: Page, link: string) {
	const href = await main(page).getByRole("link", { name: link }).getAttribute("href");
	const answer = await page.request.get(href ?? "");
	expect(answer.status()).toBe(200);
	expect(answer.headers()["content-type"]).toBe("application/pdf");
	expect(answer.headers()["cache-control"]).toBe("no-store, private");
	return pdfText(await answer.body()).replace(/\s/g, " ");
}

test.afterAll(async () => {
	await practice?.context.close();
	await locum?.context.close();
	practice = undefined;
	locum = undefined;
	await resetPractitioner(PRACTICE.rpps);
	await resetPractitioner(LOCUM.rpps);
});

test("the locum who collected the fees writes the statement", async ({
	browser,
	request,
	baseURL,
}) => {
	test.setTimeout(240_000);
	for (const [person, keep] of [
		[PRACTICE, (value: Person) => (practice = value)],
		[LOCUM, (value: Person) => (locum = value)],
	] as const) {
		await resetPractitioner(person.rpps);
		const context = await browser.newContext();
		const page = await context.newPage();
		await ownClientAddress(page);
		const account = await createProAccount(page, request, {
			name: person.name,
			baseURL: baseURL as string,
		});
		keep({ context, page, account });
		const organizationId = await claimPage(person, account.email);
		if (person === PRACTICE) practiceOrganization = organizationId;
	}
	engagementPath = await finishedEngagement();

	const page = pageOf(locum);
	await page.goto(engagementPath);
	await expect(main(page).getByRole("heading", { name: "Relevés de rétrocession" })).toBeVisible();
	// Who collects is asked first, never assumed.
	await page.getByRole("button", { name: "Enregistrer" }).click();
	await expect(main(page).getByText("Choisissez l’une des deux réponses.")).toBeVisible();
	await expectAccessible(page, "engagement-collector");
	await page.getByRole("radio", { name: `${LOCUM.name}, qui remplace` }).check();
	await page.getByRole("button", { name: "Enregistrer" }).click();
	await expect(main(page).getByText("C’est enregistré.")).toBeVisible();
	await page.getByRole("button", { name: "Tout le remplacement" }).click();

	await expect(page).toHaveURL(/\/pro\/remplacements\/releves\/[0-9a-f-]{36}$/);
	statementPath = new URL(page.url()).pathname;
	await expect(main(page).getByText("Vous seul voyez ce brouillon.")).toBeVisible();
	await page.getByRole("button", { name: "Envoyer le relevé" }).click();
	await expect(
		main(page).getByText("Remplissez au moins un jour travaillé avant d’envoyer."),
	).toBeVisible();
	await dayField(page, DAYS[0]).fill("beaucoup");
	await page.getByRole("button", { name: "Enregistrer le brouillon" }).click();
	await expectFieldError(dayField(page, DAYS[0]), "Saisissez un montant en euros");
	await expectAccessible(page, "draft-errors");

	await dayField(page, DAYS[0]).fill("3 050,55");
	await dayField(page, DAYS[1]).fill("2900");
	// EUR 5,950.55: 30 % of it, rounded once, is what Anne is owed.
	await expect(
		main(page).getByText(/Benoit Essaihj doit 1\s785,16\s€ à Anne Essaihi\./),
	).toBeVisible();
	await main(page)
		.getByLabel("Note comptable (facultatif)")
		.fill("Remise de chèques en fin de semaine.");
	await page.getByRole("button", { name: "Enregistrer le brouillon" }).click();
	await expect(main(page).getByText("Le brouillon est enregistré.")).toBeVisible();
	await page.reload();
	await expect(dayField(page, DAYS[0])).toHaveValue("3050,55");
	await expectAccessible(page, "draft");

	// Anne cannot read it before it is sent.
	const theirs = pageOf(practice);
	await theirs.goto(statementPath);
	await expect(theirs.getByRole("heading", { level: 1 })).toHaveText("Cette page n’existe pas");
	await page.getByRole("button", { name: "Envoyer le relevé" }).click();
	await expect(main(page).getByText(/Anne Essaihi peut maintenant l’accepter/)).toBeVisible();
	await expectAccessible(page, "sent");
});

test("the practice contests it, then accepts the reworked one", async () => {
	test.setTimeout(180_000);
	const page = pageOf(locum);
	const theirs = pageOf(practice);
	// Told of it, with the first day alone; opening the statement settles it.
	await theirs.goto("/fr/pro/tableau-de-bord");
	await theirs.getByRole("link", { name: "Notifications, 1 non lue" }).click();
	const notice = main(theirs).getByRole("listitem").filter({ hasText: "Un relevé à vérifier" });
	await expect(notice).toContainText(/du remplacement commencé le \d+ \S+ attend votre réponse\./);
	await expect(notice).not.toContainText("€");
	await expectAccessible(theirs, "notice-sent");
	await theirs.goto(`${HUB}/releves`);
	await theirs.getByRole("link", { name: "Votre cabinet" }).click();
	await expect(main(theirs).getByText("En attente de réponse")).toBeVisible();
	await theirs.goto(engagementPath);
	await expect(main(theirs).getByRole("cell", { name: "En attente de réponse" })).toBeVisible();
	await expectAccessible(theirs, "engagement-sent");
	await theirs.goto(statementPath);
	await expect(main(theirs).getByText("Non travaillé")).toBeVisible();
	await expect(theirs.getByRole("link", { name: "Notifications, aucune non lue" })).toBeVisible();
	await expectAccessible(theirs, "to-answer");

	await theirs.getByRole("button", { name: "Contester" }).click();
	const dialog = theirs.getByRole("dialog");
	await dialog.getByRole("button", { name: "Contester le relevé" }).click();
	await expectFieldError(dialog.getByLabel("Motif"), "Indiquez un motif, en texte simple.");
	await expectNoAxeViolations(theirs);
	await dialog.getByLabel("Motif").fill("Le troisième jour manque.");
	await dialog.getByRole("button", { name: "Contester le relevé" }).click();
	await expect(main(theirs).getByText("Le relevé est contesté.")).toBeVisible();

	await page.goto("/fr/pro/notifications");
	await main(page).getByRole("link", { name: "Votre relevé est contesté" }).click();
	await expect(page).toHaveURL(new RegExp(`${statementPath}$`));
	await expect(main(page).getByText("Le troisième jour manque.")).toBeVisible();
	await expectAccessible(page, "contested");
	await page.getByRole("button", { name: "Reprendre le relevé" }).click();
	await dayField(page, DAYS[2]).fill("3000");
	await page.getByRole("button", { name: "Envoyer le relevé" }).click();
	await expect(main(page).getByText(/Anne Essaihi peut maintenant l’accepter/)).toBeVisible();

	await theirs.reload();
	await expect(main(theirs).getByText(/doit 2\s685,16\s€ à Anne Essaihi\./)).toBeVisible();
	await theirs.getByRole("button", { name: "Accepter", exact: true }).click();
	await expectNoAxeViolations(theirs);
	await theirs.getByRole("alertdialog").getByRole("button", { name: "Accepter le relevé" }).click();
	await expect(main(theirs).getByText("Le relevé est accepté.")).toBeVisible();

	const printed = await download(theirs, "Télécharger le relevé (PDF)");
	expect(printed).toContain("Relevé de rétrocession");
	expect(printed).toContain("Benoit Essaihj doit 2 685,16 € à Anne Essaihi.");
	expect(printed).toContain("Remise de chèques en fin de semaine.");
});

test("the practice issues its fee note, and both read their year", async () => {
	test.setTimeout(180_000);
	const page = pageOf(locum);
	const theirs = pageOf(practice);
	await theirs.getByRole("button", { name: "Préparer la note d’honoraires" }).click();
	// The issuer's details first: typed once.
	await theirs.getByRole("button", { name: "Enregistrer mes coordonnées" }).click();
	await expectFieldError(
		main(theirs).getByLabel("Numéro SIREN"),
		"Ce numéro SIREN n’est pas valide.",
	);
	await expectAccessible(theirs, "fee-note-billing");
	await main(theirs).getByLabel("Nom ou raison sociale").fill(PRACTICE.name);
	await main(theirs).getByLabel("J’exerce en entrepreneur individuel").check();
	await main(theirs).getByLabel("Adresse", { exact: true }).fill("1 rue de l’Exemple");
	await main(theirs).getByLabel("Code postal").fill("75011");
	await main(theirs).getByLabel("Commune").fill("Paris");
	await main(theirs).getByLabel("Numéro SIREN").fill("732 829 320");
	await theirs.getByRole("button", { name: "Enregistrer mes coordonnées" }).click();

	await expect(main(theirs).getByLabel("Nom ou raison sociale")).toHaveValue(LOCUM.name);
	await main(theirs).getByLabel("Adresse", { exact: true }).fill("2 place du Modèle");
	await main(theirs).getByLabel("Code postal").fill("69001");
	await main(theirs).getByLabel("Commune").fill("Lyon");
	await theirs.getByRole("button", { name: "Établir la note d’honoraires" }).click();
	await expect(main(theirs).getByText("Choisissez le cas qui s’applique.")).toBeVisible();
	await expectAccessible(theirs, "fee-note-form");
	// Apercura writes nothing when the issuer is not sure.
	await theirs.getByRole("radio", { name: "Un autre cas, ou je ne sais pas" }).check();
	await expect(theirs.getByRole("button", { name: "Établir la note d’honoraires" })).toHaveCount(0);
	await theirs.getByRole("radio", { name: /ce remplacement est occasionnel/ }).check();
	await theirs.getByRole("button", { name: "Établir la note d’honoraires" }).click();
	await expect(main(theirs).getByText(/Note RET-0001, établie le/)).toBeVisible();
	await expectAccessible(theirs, "accepted");

	await page.goto(statementPath);
	const note = await download(page, "Télécharger la note d’honoraires (PDF)");
	expect(note).toContain("Note d’honoraires RET-0001");
	expect(note).toContain("Anne Essaihi, EI");
	expect(note).toContain("732 829 320");
	expect(note).toContain("Part revenant à l’émetteur : 30 %");
	expect(note).toContain("2 685,16 €");

	// Benoit paid above the threshold of the yearly declaration; Anne did not.
	await page.goto(HUB);
	await page.getByRole("link", { name: "Relevés et notes d’honoraires" }).click();
	await expect(main(page).getByText("Pensez à la DAS2")).toBeVisible();
	await expectAccessible(page, "year-locum");
	const href = await main(page)
		.getByRole("link", { name: /pour mon comptable/ })
		.getAttribute("href");
	const csv = await page.request.get(href ?? "");
	expect(csv.headers()["content-type"]).toBe("text/csv; charset=utf-8");
	const bytes = await csv.body();
	expect([...bytes.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
	expect(bytes.toString("utf8")).toContain(";8950,55;0,00;6265,39;2685,16;2685,16;");

	await theirs.goto(`${HUB}/releves?cote=cabinet`);
	await expect(main(theirs).getByRole("cell", { name: "RET-0001", exact: true })).toBeVisible();
	await expect(main(theirs).getByText("Pensez à la DAS2")).toHaveCount(0);
	await expectAccessible(theirs, "year-practice");
	await theirs.getByRole("link", { name: "Mes coordonnées de facturation" }).click();
	await expect(main(theirs).getByLabel("Numéro SIREN")).toHaveValue("732829320");
	await expectAccessible(theirs, "billing");

	await page.goto(statementPath);
	await page.getByRole("button", { name: "Corriger par un nouveau relevé" }).click();
	await expect(main(page).getByText(/Remplacera le relevé accepté le/)).toBeVisible();
	await expect(dayField(page, DAYS[2])).toHaveValue("3000");
	await page.getByRole("button", { name: "Supprimer le brouillon" }).click();
	await page
		.getByRole("alertdialog")
		.getByRole("button", { name: "Supprimer le brouillon" })
		.click();
	await expect(page).toHaveURL(new RegExp(`${engagementPath}$`));
});

test("a stranger, a visitor and the other practice's id open nothing", async ({ request }) => {
	const id = statementPath.split("/").at(-1);
	for (const path of [
		`/api/pro/locum/statements/${id}`,
		`/api/pro/locum/fee-notes/${id}`,
		"/api/pro/locum/statements-export?year=2026",
	]) {
		expect((await request.get(path)).status(), path).toBe(401);
		// Benoit is no member of Anne's practice.
		const query = `${path.includes("?") ? "&" : "?"}organizationId=${practiceOrganization}`;
		const asLocum = await pageOf(locum).request.get(`${path}${query}`);
		expect(asLocum.status(), path).toBe(403);
	}
	const unknown = await pageOf(locum).request.get(`/api/pro/locum/statements/${randomUUID()}`);
	expect(unknown.status()).toBe(404);
});

test.describe("with the feature off", () => {
	// After the three servers of playwright.config.ts and the one of locum.spec.ts.
	const port = Number(process.env.E2E_PORT ?? 3100) + 4;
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

	test("the pages, the documents and the procedures answer 404", async () => {
		const page = pageOf(practice);
		for (const path of [statementPath, `${HUB}/releves`, `${HUB}/facturation`]) {
			const answer = await page.goto(`${origin}${path}`);
			expect(answer?.status(), path).toBe(404);
		}
		const id = statementPath.split("/").at(-1);
		for (const path of [`statements/${id}`, `fee-notes/${id}`, "statements-export?year=2026"]) {
			const answer = await page.request.get(`${origin}/api/pro/locum/${path}`);
			expect(answer.status(), path).toBe(404);
		}
		const input = encodeURIComponent(JSON.stringify({ json: {} }));
		const api = await page.request.get(
			`${origin}/api/trpc/locum.statements.mine.year?input=${input}`,
		);
		expect(api.status()).toBe(404);
		expect(await api.text()).toContain("LOCUM_DISABLED");
	});
});
