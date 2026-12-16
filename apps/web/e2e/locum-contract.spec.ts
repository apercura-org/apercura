import { type ChildProcess, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { type BrowserContext, expect, type Page, test } from "@playwright/test";
import { axeViolations } from "./axe";
import { ownClientAddress } from "./booking-helpers";
import { expectFieldError } from "./field-error";
import {
	createProAccount,
	expectNoAxeViolations,
	freshCode,
	type ProAccount,
	resetPractitioner,
	testDb,
} from "./pro";

/*
 * The contract of a replacement between two fictitious general practitioners: prepared, completed,
 * changed, signed by both (one after checking their second factor again), then sent to the council;
 * the page of a dentist; the public generator; and the same addresses with the flag off. axe on
 * every state, light and dark, on a phone and on a desktop.
 */

const PRACTICE = { rpps: "19999991151", name: "Fabien Essaiap" };
const LOCUM = { rpps: "19999991169", name: "Gaelle Essaiaq" };
const GENERATOR = "/fr/remplacement/contrat";

type Person = { context: BrowserContext; page: Page; account: ProAccount };
let practice: Person | undefined;
let locum: Person | undefined;
let contractPath = "";
let dentistPath = "";

test.describe.configure({ mode: "serial" });

function pageOf(person: Person | undefined) {
	if (!person) throw new Error("The accounts are set up by the first test");
	return person.page;
}

const main = (page: Page) => page.getByRole("main");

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
		await page.screenshot({ path: join(dir, `contract-${name}-${label}.png`), fullPage: true });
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

const day = (ahead: number) => new Date(Date.now() + ahead * 86_400_000).toISOString().slice(0, 10);

/**
 * The two pages claimed and verified by their accounts, and a confirmed replacement between them;
 * a second one as if they were dentists.
 */
async function engage(practiceEmail: string, locumEmail: string) {
	const sql = testDb();
	try {
		return await sql.begin(async (tx) => {
			const claimed = async (person: typeof PRACTICE, email: string) => {
				const organizationId = randomUUID();
				const [practitioner] = await tx<{ id: number }[]>`
					SELECT id FROM directory.practitioners WHERE national_id = ${person.rpps}
				`;
				const [account] = await tx<{ id: string }[]>`
					SELECT id FROM directory."user" WHERE email = ${email}
				`;
				if (!practitioner || !account) throw new Error("Seed: practitioner or account missing");
				await tx`
					INSERT INTO directory.organization (id, name, slug)
					VALUES (${organizationId}, ${person.name}, ${`contract-${organizationId}`})
				`;
				await tx`
					INSERT INTO directory.member (id, organization_id, user_id, role)
					VALUES (${randomUUID()}, ${organizationId}, ${account.id}, 'owner')
				`;
				await tx`
					INSERT INTO directory.claims
						(id, practitioner_id, user_id, status, verified_at, decided_at)
					VALUES (${randomUUID()}, ${practitioner.id}, ${account.id}, 'verified', now(), now())
				`;
				await tx`
					UPDATE directory.practitioners
					SET claim_status = 'claimed', owner_org_id = ${organizationId}
					WHERE id = ${practitioner.id}
				`;
				return { organizationId, practitionerId: practitioner.id, userId: account.id };
			};
			const replaced = await claimed(PRACTICE, practiceEmail);
			const replacing = await claimed(LOCUM, locumEmail);
			const [profile] = await tx<{ id: string }[]>`
				INSERT INTO locum.profiles (user_id, practitioner_id)
				VALUES (${replacing.userId}, ${replacing.practitionerId}) RETURNING id
			`;
			const engagement = async (professionCode: string, startsIn: number) => {
				const [row] = await tx<{ id: string }[]>`
					INSERT INTO locum.engagements (organization_id, profile_id, locum_name, replaced_name,
						organization_name, address_line, postcode, town, profession_code, listing_slug,
						retrocession_percent, starts_on, ends_on, time_zone)
					VALUES (${replaced.organizationId}, ${profile?.id ?? null}, ${LOCUM.name},
						${PRACTICE.name}, 'Cabinet fictif', '1 rue de l’Exemple', '75011', 'Paris',
						${professionCode}, 'medecin-generaliste', 80, ${day(startsIn)}, ${day(startsIn + 1)},
						'Europe/Paris')
					RETURNING id
				`;
				const id = row?.id ?? "";
				for (const [date, part] of [
					[day(startsIn), "full"],
					[day(startsIn + 1), "morning"],
				] as const) {
					await tx`
						INSERT INTO locum.engagement_days (engagement_id, profile_id, date, part)
						VALUES (${id}, ${profile?.id ?? null}, ${date}, ${part})
					`;
				}
				return `/fr/pro/remplacements/engagements/${id}`;
			};
			return { doctors: await engagement("10", 20), dentists: await engagement("40", 30) };
		});
	} finally {
		await sql.end();
	}
}

/** As if the second factor had been checked twenty minutes ago. */
async function ageSecondFactor(email: string) {
	const sql = testDb();
	try {
		await sql`
			UPDATE directory.session SET mfa_verified_at = now() - interval '20 minutes'
			WHERE user_id = (SELECT id FROM directory."user" WHERE email = ${email})
		`;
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

/** The PDF a link of the page leads to, read with the session of that page. */
async function pdfBehind(page: Page, name: string | RegExp) {
	const href = await main(page).getByRole("link", { name }).getAttribute("href");
	const answer = await page.request.get(href ?? "");
	expect(answer.status()).toBe(200);
	expect(answer.headers()["content-type"]).toBe("application/pdf");
	const body = await answer.body();
	expect(body.subarray(0, 5).toString()).toBe("%PDF-");
	const dir = process.env.E2E_SCREENSHOTS_DIR;
	if (dir) await writeFile(join(dir, `contract-${href?.length}-${body.length}.pdf`), body);
	return href ?? "";
}

test.afterAll(async () => {
	await practice?.context.close();
	await locum?.context.close();
	practice = undefined;
	locum = undefined;
	await resetPractitioner(PRACTICE.rpps);
	await resetPractitioner(LOCUM.rpps);
});

test("the practice prepares the contract and proposes it", async ({
	browser,
	request,
	baseURL,
}) => {
	test.setTimeout(240_000);
	await resetPractitioner(PRACTICE.rpps);
	await resetPractitioner(LOCUM.rpps);
	const open = async (name: string): Promise<Person> => {
		const context = await browser.newContext();
		const page = await context.newPage();
		await ownClientAddress(page);
		const account = await createProAccount(page, request, { name, baseURL: baseURL as string });
		return { context, page, account };
	};
	practice = await open(PRACTICE.name);
	locum = await open(LOCUM.name);
	const { doctors, dentists } = await engage(practice.account.email, locum.account.email);
	contractPath = `${doctors}/contrat`;
	dentistPath = `${dentists}/contrat`;

	const page = practice.page;
	await page.goto(doctors);
	await page.getByRole("link", { name: "Ouvrir le contrat" }).click();
	await expect(page).toHaveURL(new RegExp(`${contractPath}$`));
	await expect(
		page.getByRole("heading", { level: 1, name: `Contrat avec ${LOCUM.name}` }),
	).toBeVisible();
	await expect(
		main(page).getByText("Un modèle à vérifier, pas un conseil juridique"),
	).toBeVisible();

	// The locum sees nothing of it yet.
	const theirs = pageOf(locum);
	await theirs.goto(contractPath);
	await expect(
		main(theirs).getByText("Le cabinet n’a pas encore proposé de contrat.", { exact: false }),
	).toBeVisible();

	// What was agreed on is there already; the rest is asked, next to each field.
	await expect(main(page).getByLabel("Part du remplaçant sur les honoraires (%)")).toHaveValue(
		"80",
	);
	await main(page).getByRole("button", { name: "Proposer au remplaçant" }).click();
	const council = main(page).getByLabel("Conseil de l’Ordre où vous êtes inscrit");
	await expect(council).toBeFocused();
	await expectFieldError(council, "Remplissez ce champ.");
	await expectAccessible(page, "draft-errors");
	await council.fill("Conseil départemental fictif de Paris");
	await main(page).getByLabel("Délai de paiement du solde").fill("15");
	await main(page)
		.getByLabel("Ce qui est mis à la disposition du remplaçant")
		.fill("un cabinet équipé et le secrétariat");
	await main(page)
		.getByRole("checkbox", { name: "Le remplaçant ne s’installe pas à proximité pendant un temps" })
		.check();
	await main(page).getByLabel("Durée, en mois").fill("12");
	await main(page).getByLabel("Zone concernée").fill("la commune de Paris");
	await main(page).getByRole("button", { name: "Proposer au remplaçant" }).click();
	await expect(
		main(page).getByText("Le contrat est proposé : le remplaçant en est notifié."),
	).toBeVisible();
	await pdfBehind(page, "Lire la version 1 (PDF)");
	await expect(
		main(page).getByText("Le remplaçant doit d’abord ajouter son adresse", { exact: false }),
	).toBeVisible();
	await expectAccessible(page, "proposed-practice");
});

test("the locum completes it, asks for a change, and a signature given is void", async () => {
	test.setTimeout(180_000);
	const page = pageOf(practice);
	const theirs = pageOf(locum);
	await theirs.reload();
	const first = await pdfBehind(theirs, "Lire la version 1 (PDF)");
	expect(first).not.toContain("organizationId");
	await main(theirs)
		.getByLabel("Conseil de l’Ordre où vous êtes inscrit")
		.fill("Conseil départemental fictif du Rhône");
	await main(theirs).getByRole("button", { name: "Les ajouter au contrat" }).click();
	await expect(main(theirs).getByRole("link", { name: "Lire la version 2 (PDF)" })).toBeVisible();

	// An empty signature says what is missing, then this one is signed.
	await main(theirs).getByRole("button", { name: "Signer le contrat" }).click();
	await expect(main(theirs).getByText("Cochez la case après avoir lu le document.")).toBeVisible();
	await expectFieldError(
		main(theirs).getByLabel("Saisissez vos prénom et nom"),
		"Saisissez votre nom pour signer.",
	);
	await expectAccessible(theirs, "sign-errors");
	await sign(theirs, "Quelqu’un d’autre");
	await expect(main(theirs).getByText("Le nom saisi n’est pas celui du contrat.")).toBeVisible();
	await sign(theirs, LOCUM.name);
	await expect(main(theirs).getByText("Votre signature est enregistrée.")).toBeVisible();
	await expect(
		main(theirs).getByText(`Remplaçant : signé par ${LOCUM.name}`, { exact: false }),
	).toBeVisible();

	await main(theirs).getByLabel("Ce qui doit changer").fill("La durée de la clause : six mois.");
	await main(theirs).getByRole("button", { name: "Demander cette modification" }).click();
	await expect(main(theirs).getByText("Votre demande est transmise au cabinet.")).toBeVisible();

	await page.reload();
	await expect(main(page).getByText("La durée de la clause : six mois.")).toBeVisible();
	await expectAccessible(page, "change-asked");
	await main(page).getByLabel("Durée, en mois").fill("6");
	await main(page).getByRole("button", { name: "Proposer au remplaçant" }).click();
	await expect(main(page).getByRole("link", { name: "Lire la version 3 (PDF)" })).toBeVisible();
	await expect(main(page).getByText("Remplaçant : pas encore signé")).toBeVisible();
});

test("both sign; a second factor checked too long ago is asked again in place", async () => {
	test.setTimeout(180_000);
	const page = pageOf(practice);
	const theirs = pageOf(locum);
	await theirs.reload();
	await sign(theirs, LOCUM.name.toUpperCase());
	await expect(main(theirs).getByText("Votre signature est enregistrée.")).toBeVisible();
	await expectAccessible(theirs, "signed-by-one");

	const account = practice?.account as ProAccount;
	await ageSecondFactor(account.email);
	await page.reload();
	await sign(page, PRACTICE.name);
	await expect(page.getByRole("heading", { name: "Confirmez que c’est vous" })).toBeVisible();
	await expectAccessible(page, "second-factor");
	await main(page)
		.getByLabel(/Code à 6 chiffres/)
		.fill(await freshCode(account));
	await main(page).getByRole("button", { name: "Vérifier et signer" }).click();
	await expect(
		main(page).getByText("Les deux parties ont signé. Il ne peut plus être modifié."),
	).toBeVisible();

	// Both read the signed document; somebody signed out reads nothing.
	const signed = await pdfBehind(page, "Ouvrir le contrat signé (PDF)");
	await theirs.reload();
	await pdfBehind(theirs, "Ouvrir le contrat signé (PDF)");
	await pdfBehind(theirs, /sans la page de signature/);
	expect((await theirs.request.get(signed)).status()).toBe(403);
	expect((await fetch(new URL(signed, page.url()))).status).toBe(401);
});

test("each side sends it to its council; a copy is kept; an amendment starts from it", async () => {
	test.setTimeout(120_000);
	const page = pageOf(practice);
	await main(page).getByLabel("Adresse e-mail de votre conseil").fill("conseil@example.test");
	const mail = await main(page)
		.getByRole("link", { name: "Préparer le message dans ma messagerie" })
		.getAttribute("href");
	expect(mail).toMatch(/^mailto:conseil%40example\.test\?subject=/);
	expect(decodeURIComponent(mail ?? "")).toMatch(new RegExp(`Remplaçant\\s: ${LOCUM.name}`));
	await expectAccessible(page, "council");
	await main(page).getByRole("button", { name: "Je l’ai envoyé" }).click();
	await expect(main(page).getByText("Vous l’avez envoyé le", { exact: false })).toBeVisible();

	await main(page)
		.getByRole("checkbox", { name: "Les garder jusqu’à ce que je dise le contraire" })
		.check();
	await expect(main(page).getByText("Ils seront gardés.")).toBeVisible();

	await main(page).getByRole("button", { name: "Préparer un avenant" }).click();
	await expect(page.getByRole("heading", { name: "Préparer un avenant" })).toBeVisible();
	await expect(main(page).getByLabel("Durée, en mois")).toHaveValue("6");
	await main(page).getByRole("button", { name: "Enregistrer le brouillon" }).click();
	await expect(main(page).getByText("Le brouillon est enregistré.")).toBeVisible();
	await expect(page.getByRole("heading", { level: 2, name: /^Avenant REM-/ })).toBeVisible();
	await expect(page.getByRole("heading", { level: 2, name: /^Contrat REM-/ })).toBeVisible();
	await expect(page.getByRole("heading", { name: "Préparer un avenant" })).toBeVisible();
	await expectAccessible(page, "amendment-draft");
});

test("dentists are sent to the model of their Ordre", async () => {
	const page = pageOf(practice);
	await page.goto(dentistPath);
	await expect(
		page.getByRole("link", { name: /Ouvrir le contrat type de l’Ordre/ }),
	).toHaveAttribute("href", "https://www.ordre-chirurgiens-dentistes.fr/download/53110/");
	await expect(page.getByRole("button", { name: "Proposer au remplaçant" })).toHaveCount(0);
	await expectAccessible(page, "dentist");
});

test("the public generator: errors, a PDF, nothing kept", async ({ page, context }) => {
	test.setTimeout(120_000);
	await ownClientAddress(page);
	const posts: string[] = [];
	page.on("request", (asked) => {
		if (asked.method() === "POST") posts.push(new URL(asked.url()).pathname);
	});
	expect((await page.goto(GENERATOR))?.status()).toBe(200);
	await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /^index/);
	const submit = page.getByRole("button", { name: "Télécharger le contrat (PDF)" });
	// A submit before hydration does nothing: wait until one answers.
	await expect(async () => {
		await submit.click();
		await expect(page.locator('[aria-invalid="true"]').first()).toBeFocused({ timeout: 500 });
	}).toPass();
	await expect(main(page).getByText("Ajoutez au moins un jour.")).toBeVisible();
	expect(await axeViolations(page)).toEqual([]);
	await shoot(page, "generator-errors");

	await page.getByLabel("Votre profession").selectOption("40");
	await expect(page.getByRole("link", { name: /Ouvrir le contrat type de l’Ordre/ })).toBeVisible();
	await page.getByLabel("Votre profession").selectOption("60");
	const replaced = page.getByRole("group", { name: "Praticien remplacé" });
	await replaced.getByLabel("Prénom et nom").fill("Camille Specimen");
	await replaced.getByLabel("Numéro RPPS").fill("19999990014");
	await page.getByLabel("Lieu du remplacement").fill("Cabinet fictif, 1 rue de l’Exemple, Paris");
	await page.getByLabel("Du", { exact: true }).fill("2027-03-01");
	await page.getByLabel("Au", { exact: true }).fill("2027-03-07");
	await page.getByRole("button", { name: "Ajouter ces jours" }).click();
	await expect(main(page).getByText("5 jours dans le contrat")).toBeVisible();
	await page.getByRole("button", { name: "Retirer mercredi 3 mars 2027" }).click();
	await page.getByLabel("Moment de la journée, mardi 2 mars 2027").selectOption("morning");
	await expect(main(page).getByText("4 jours dans le contrat")).toBeVisible();
	await page.getByLabel("Motif de l’absence de l’infirmier remplacé").selectOption("training");
	await page.getByLabel("Part du remplaçant sur les honoraires (%)").fill("72,5");
	await page.getByLabel("Délai de paiement du solde").fill("15");
	await page.getByLabel("Ce qui est mis à la disposition du remplaçant").fill("un cabinet équipé");
	for (const viewport of [
		{ width: 390, height: 844 },
		{ width: 1280, height: 900 },
	]) {
		await page.setViewportSize(viewport);
		expect(await axeViolations(page)).toEqual([]);
		expect(
			await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
		).toBeLessThanOrEqual(0);
	}

	// The RPPS number typed is not one: the focus goes to it, and nothing is sent.
	await submit.click();
	await expect(replaced.getByLabel("Numéro RPPS")).toBeFocused();
	expect(posts.filter((path) => path === "/api/locum/contract")).toEqual([]);
	await replaced.getByLabel("Numéro RPPS").fill("19999990013");
	const downloading = page.waitForEvent("download", { timeout: 45_000 });
	await submit.click();
	const file = await downloading;
	expect(file.suggestedFilename()).toBe("contrat-de-remplacement.pdf");
	expect((await readFile(await file.path())).subarray(0, 5).toString()).toBe("%PDF-");
	await expect(
		main(page).getByText("Le PDF est dans vos téléchargements.", { exact: false }),
	).toBeFocused();
	await shoot(page, "generator-done");
	expect(posts.filter((path) => path === "/api/locum/contract")).toHaveLength(1);
	expect(new URL(page.url()).search).toBe("");
	expect(await page.evaluate(() => [localStorage.length, sessionStorage.length])).toEqual([0, 0]);
	expect(await context.cookies()).toEqual([]);
});

test("the generator in France's market only, in its sitemap and languages", async ({
	page,
	request,
}) => {
	expect(await (await request.get("/sitemaps/fr/pages-0.xml")).text()).toContain(
		`${GENERATOR}</loc>`,
	);
	for (const path of [
		"/fr-en/locum/contract",
		"/fr-de/praxisvertretung/vertrag",
		"/fr-es/sustitucion/contrato",
		"/fr-it/sostituzione/contratto",
	]) {
		expect((await page.goto(path))?.status(), path).toBe(200);
		await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
		expect(await axeViolations(page), path).toEqual([]);
	}
	for (const path of ["/ch-fr/remplacement/contrat", "/gb/locum/contract"]) {
		expect((await request.get(path)).status(), path).toBe(404);
	}
});

test.describe("with the contracts off", () => {
	// After the servers of the other specs (see notifications-env.ts and calendar-sync.spec.ts).
	const port = Number(process.env.E2E_PORT ?? 3100) + 6;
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
				FEATURE_LOCUM: "true",
				FEATURE_LOCUM_CONTRACTS: "false",
				// The same build: what this one renders must not reach the other's cache on the disk.
				CACHE_DISK_MIN_FREE_MB: "10000000",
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

	test("the pages answer 404, the API says so and the replacement does not link to it", async () => {
		const page = pageOf(practice);
		for (const path of [contractPath, GENERATOR, "/fr-en/locum/contract"]) {
			expect((await page.goto(`${origin}${path}`))?.status(), path).toBe(404);
		}
		const input = encodeURIComponent(
			JSON.stringify({ json: { engagementId: contractPath.split("/").at(-2) } }),
		);
		const api = await page.request.get(
			`${origin}/api/trpc/locum.contracts.mine.ofEngagement?input=${input}`,
		);
		expect(api.status()).toBe(404);
		expect(await api.text()).toContain("LOCUM_CONTRACTS_DISABLED");
		const generated = await page.request.post(`${origin}/api/locum/contract`, { data: {} });
		expect(generated.status()).toBe(404);

		await page.goto(`${origin}${contractPath.replace(/\/contrat$/, "")}`);
		await expect(
			page.getByRole("heading", { level: 1, name: `Remplacement par ${LOCUM.name}` }),
		).toBeVisible();
		await expect(page.getByRole("link", { name: "Ouvrir le contrat" })).toHaveCount(0);
		expect(await (await fetch(`${origin}/sitemaps/fr/pages-0.xml`)).text()).not.toContain(
			GENERATOR,
		);
	});
});
