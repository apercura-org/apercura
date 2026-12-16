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
import { NOTIFICATIONS_URL } from "./notifications-env";
import { expectNoAxeViolations, resetPractitioner, testDb } from "./pro";

/*
 * Messages between two fictitious professionals of the synthetic fixtures, a doctor and a midwife,
 * on the server where the notifications are on. Denis finds Jules by name and asks; Jules answers,
 * which accepts; they write to each other, Jules blocks and unblocks, then turns first messages
 * off. They then meet again through an opening. Last, the same addresses on a server where the
 * feature is off. axe on every page, light and dark, at desktop and phone width.
 */

const DENIS = { rpps: "19999991532", name: "Denis Essaicb" };
const JULES = { rpps: "19999991490", name: "Jules Essaibx", slug: "jules-essaibx-19999991490" };
const INBOX = "/fr/pro/messagerie";
const FIND = `${INBOX}/nouveau`;
const FIRST = "Bonjour, je cherche une sage-femme fictive pour une réunion.";
const ANSWER = "Bonjour, avec plaisir. Quel jour ?";

let denis: Person | undefined;
let jules: Person | undefined;
let conversationPath = "";
let openingPath = "";

test.describe.configure({ mode: "serial" });
test.use({ baseURL: NOTIFICATIONS_URL });

test.afterAll(async () => {
	await denis?.context.close();
	await jules?.context.close();
	denis = undefined;
	jules = undefined;
	await resetPractitioner(DENIS.rpps);
	await resetPractitioner(JULES.rpps);
});

const field = (page: Page) => main(page).getByRole("textbox", { name: "Votre message" });
const thread = (page: Page) => page.getByRole("region", { name: "Messages" });

async function send(page: Page, text: string) {
	await field(page).fill(text);
	await page.getByRole("button", { name: "Envoyer", exact: true }).click();
}

async function search(page: Page, name: string) {
	await page.goto(FIND);
	await main(page).getByRole("textbox", { name: "Nom" }).fill(name);
	await page.getByRole("button", { name: "Rechercher" }).click();
}

/** A procedure called as the person's browser does, to prepare what another spec covers. */
async function call<Result>(page: Page, procedure: string, json: unknown): Promise<Result> {
	const response = await page.request.post(`/api/trpc/${procedure}`, {
		data: { json },
		headers: { origin: NOTIFICATIONS_URL, "x-trpc-source": "react" },
	});
	expect(response.ok(), await response.text()).toBe(true);
	return (await response.json()).result.data.json;
}

test("a practitioner finds a colleague by name and writes a first message", async ({
	browser,
	request,
	baseURL,
}) => {
	test.setTimeout(240_000);
	await resetPractitioner(DENIS.rpps);
	await resetPractitioner(JULES.rpps);
	denis = await openAccount(browser, request, { name: DENIS.name, baseURL });
	const { page } = denis;
	// Without a page of their own, the inbox says what it takes.
	await page.goto(INBOX);
	await expect(
		main(page).getByText("Écrire à vos confrères demande une page à votre nom"),
	).toBeVisible();
	await expectAccessible(page, "inbox-not-eligible");

	await claimPage(DENIS, denis.account.email);
	jules = await openAccount(browser, request, { name: JULES.name, baseURL });
	await claimPage(JULES, jules.account.email);

	await page.goto("/fr/pro/tableau-de-bord");
	await page
		.getByRole("navigation", { name: "Espace praticien" })
		.getByRole("link", { name: "Messages", exact: true })
		.click();
	await expect(page.getByRole("heading", { level: 1, name: "Messages" })).toBeVisible();
	await expect(main(page).getByText(/^Aucune conversation pour le moment/)).toBeVisible();
	await expect(
		main(page).getByRole("switch", { name: "Mes confrères peuvent m’écrire" }),
	).toBeChecked();
	await expectAccessible(page, "inbox-empty");

	await page.getByRole("link", { name: "Écrire à un confrère" }).click();
	await expect(page.getByRole("heading", { level: 1, name: "Écrire à un confrère" })).toBeVisible();
	const name = main(page).getByRole("textbox", { name: "Nom" });
	await name.fill("E");
	await page.getByRole("button", { name: "Rechercher" }).click();
	await expectFieldError(name, "Saisissez au moins deux lettres du nom.");
	await expectAccessible(page, "find-error");

	// A name of the directory nobody claimed: the same answer as a name that does not exist.
	await name.fill("Essaibn");
	await page.getByRole("button", { name: "Rechercher" }).click();
	await expect(main(page).getByText(/^Personne de ce nom à qui écrire ici/)).toBeVisible();
	await name.fill("jules essaib");
	await page.getByRole("button", { name: "Rechercher" }).click();
	await expect(main(page).getByText("1 personne trouvée.")).toBeVisible();
	await expect(main(page).getByText("Sage-femme, Paris 10e Arrondissement")).toBeVisible();
	await expectAccessible(page, "find-results");

	await main(page)
		.getByRole("link", { name: `Écrire à ${JULES.name}` })
		.click();
	await expect(
		page.getByRole("heading", { level: 1, name: `Écrire à ${JULES.name}` }),
	).toBeVisible();
	await expect(main(page).getByText("Aucune donnée de patient ici.")).toBeVisible();
	await expect(main(page).getByText(/MSSanté en France/)).toBeVisible();
	await page.getByRole("button", { name: "Envoyer", exact: true }).click();
	await expectFieldError(field(page), "Écrivez un message en texte simple");
	await expectAccessible(page, "first-message-error");

	await send(page, FIRST);
	await expect(page).toHaveURL(/\/fr\/pro\/messagerie\/[0-9a-f-]{36}$/);
	conversationPath = new URL(page.url()).pathname;
	await expect(main(page).getByText(/^Jules Essaibx n’a pas encore répondu\./)).toBeVisible();
	await expect(thread(page).getByText(FIRST)).toBeVisible();
	// Nothing more until the other side answers.
	await expect(field(page)).toHaveCount(0);
	await expectAccessible(page, "conversation-waiting");
});

test("the colleague is alerted without the text, reads the request and answers it", async () => {
	test.setTimeout(180_000);
	const theirs = pageOf(jules);
	await theirs.goto("/fr/pro/tableau-de-bord");
	await theirs.getByRole("link", { name: "Notifications, 1 non lue" }).click();
	await expect(
		main(theirs).getByText(/^Denis Essaicb vous écrit pour la première fois/),
	).toBeVisible();
	expect(await theirs.content()).not.toContain("réunion");

	await theirs.goto(INBOX);
	const row = main(theirs).getByRole("listitem").filter({ hasText: DENIS.name });
	await expect(row.getByText("À accepter ou refuser")).toBeVisible();
	await expect(row.getByText("1 non lu")).toBeVisible();
	expect(await theirs.content()).not.toContain("réunion");
	await expectAccessible(theirs, "inbox-request");

	await row.getByRole("link", { name: DENIS.name }).click();
	await expect(theirs).toHaveURL(new RegExp(`${conversationPath}$`));
	await expect(thread(theirs).getByText(FIRST)).toBeVisible();
	await expect(theirs.getByRole("button", { name: "Refuser" })).toBeVisible();
	await expectAccessible(theirs, "conversation-request");
	await send(theirs, ANSWER);
	await expect(thread(theirs).getByText(ANSWER)).toBeVisible();
	await expect(theirs.getByRole("button", { name: "Accepter" })).toHaveCount(0);
});

test("they write to each other, and each knows what is left to read", async () => {
	test.setTimeout(180_000);
	const page = pageOf(denis);
	const theirs = pageOf(jules);
	// Denis's page was left open: the answer comes to it, and the field with it.
	await expect(thread(page).getByText(ANSWER)).toBeVisible({ timeout: 30_000 });
	await expect(field(page)).toBeVisible();
	// Jules looks elsewhere: an open conversation would read what comes next.
	await theirs.goto("/fr/pro/tableau-de-bord");
	await send(page, "Jeudi, à midi.");
	await expect(thread(page).getByText("Jeudi, à midi.")).toBeVisible();
	await expect(field(page)).toHaveValue("");
	await expectAccessible(page, "conversation-open");

	await theirs.goto(INBOX);
	const row = main(theirs).getByRole("listitem").filter({ hasText: DENIS.name });
	await expect(row.getByText("1 non lu")).toBeVisible();
	await row.getByRole("link", { name: DENIS.name }).click();
	await expect(thread(theirs).getByText("Jeudi, à midi.")).toBeVisible();
	// Read: nothing waits in the list nor in the bell any more.
	await expect(async () => {
		await theirs.goto(INBOX);
		await expect(row.getByRole("link", { name: DENIS.name })).toBeVisible();
		await expect(row.getByText(/non lu/)).toHaveCount(0);
		await expect(theirs.getByRole("link", { name: "Notifications, aucune non lue" })).toBeVisible();
	}).toPass({ timeout: 20_000 });
});

test("one side blocks the other, who reads only that it is closed, then undoes it", async () => {
	test.setTimeout(180_000);
	const page = pageOf(denis);
	const theirs = pageOf(jules);
	await theirs.goto(conversationPath);
	await theirs.getByRole("button", { name: "Bloquer cette personne" }).click();
	await expectNoAxeViolations(theirs);
	await theirs
		.getByRole("alertdialog")
		.getByRole("button", { name: "Bloquer", exact: true })
		.click();
	await expect(main(theirs).getByText(`Vous avez bloqué ${DENIS.name}.`).first()).toBeVisible();
	await expect(field(theirs)).toHaveCount(0);
	await expectAccessible(theirs, "conversation-blocked");

	await page.goto(conversationPath);
	await expect(
		main(page).getByText("Cette conversation est close. Plus personne ne peut y écrire."),
	).toBeVisible();
	await expect(main(page).getByText(/bloqué/)).toHaveCount(0);
	await expect(page.getByRole("button", { name: "Débloquer" })).toHaveCount(0);
	await expectAccessible(page, "conversation-closed");
	await search(page, "Essaibx");
	await expect(main(page).getByText(/^Personne de ce nom à qui écrire ici/)).toBeVisible();

	await theirs.getByRole("button", { name: "Débloquer" }).click();
	await expect(main(theirs).getByText(`Vous avez débloqué ${DENIS.name}.`)).toBeVisible();
	await expect(field(theirs)).toBeVisible();
	await page.goto(conversationPath);
	await expect(field(page)).toBeVisible();
});

test("someone who turns first messages off is no longer found; open conversations go on", async () => {
	test.setTimeout(180_000);
	const page = pageOf(denis);
	const theirs = pageOf(jules);
	await theirs.goto(INBOX);
	const setting = main(theirs).getByRole("switch", { name: "Mes confrères peuvent m’écrire" });
	await setting.focus();
	await setting.press("Space");
	await expect(
		main(theirs).getByText("Vos confrères ne peuvent plus vous envoyer de premier message."),
	).toBeVisible();
	await theirs.reload();
	await expect(setting).not.toBeChecked();
	await expectAccessible(theirs, "inbox-opted-out");

	await search(page, "Essaibx");
	await expect(main(page).getByText(/^Personne de ce nom à qui écrire ici/)).toBeVisible();
	// The address of a page still leads to a conversation already open…
	await page.goto(`${FIND}?a=${JULES.slug}`);
	await expect(page).toHaveURL(new RegExp(`${conversationPath}$`));
	await send(page, "À jeudi.");
	await expect(thread(page).getByText("À jeudi.")).toBeVisible();
	// …and an unclaimed or unknown one gets one same answer.
	for (const slug of ["jules-essaibn-19999991391", "personne-ici"]) {
		await page.goto(`${FIND}?a=${slug}`);
		await expect(
			main(page).getByText("Vous ne pouvez pas écrire à cette personne ici"),
		).toBeVisible();
	}
	await expectAccessible(page, "first-message-unavailable");
});

test("an accepted contact about an opening leads to the conversation", async () => {
	test.setTimeout(180_000);
	const page = pageOf(denis);
	const theirs = pageOf(jules);
	const sql = testDb();
	const [practice] = await sql<{ organizationId: string; siteId: number }[]>`
		SELECT p.owner_org_id AS "organizationId", a.site_id AS "siteId"
		FROM directory.practitioners p JOIN directory.activities a ON a.practitioner_id = p.id
		WHERE p.national_id = ${DENIS.rpps} AND a.site_id IS NOT NULL LIMIT 1
	`;
	await sql.end();
	if (!practice) throw new Error("Seed: the synthetic practitioner has no place of practice");
	const { organizationId, siteId } = practice;
	const draft = await call<{ id: string; revision: number }>(page, "openings.ofPractice.create", {
		organizationId,
		data: {
			siteId: Number(siteId),
			kind: "premises",
			available: null,
			daysPerWeek: null,
			description: "Un bureau libre deux jours par semaine.",
			software: null,
			secretariat: false,
			homeVisits: false,
			monthlyFeeCents: null,
			feePercent: null,
			isPublic: false,
			showName: true,
		},
	});
	await call(page, "openings.ofPractice.show", {
		organizationId,
		openingId: draft.id,
		revision: draft.revision,
		event: "publish",
	});
	const { id: answerId } = await call<{ id: string }>(theirs, "openings.answers.send", {
		openingId: draft.id,
		message: "Je cherche un bureau fictif.",
	});
	openingPath = `/fr/pro/collaborations/${draft.id}`;
	await page.goto(openingPath);
	await expect(main(page).getByRole("link", { name: JULES.name })).toBeVisible();
	const write = (on: Page, to: string) =>
		main(on).getByRole("button", { name: `Écrire un message à ${to}` });
	// Not before the practice accepts the contact.
	await expect(write(page, JULES.name)).toHaveCount(0);
	await call(page, "openings.ofPractice.accept", { organizationId, answerId });

	await page.goto(openingPath);
	await expect(write(page, JULES.name)).toBeVisible();
	await expectAccessible(page, "opening-write-practice");
	await theirs.goto(openingPath);
	await expect(write(theirs, DENIS.name)).toBeVisible();
	await expectAccessible(theirs, "opening-write-reader");
	await write(theirs, DENIS.name).click();
	await expect(theirs).toHaveURL(new RegExp(`${conversationPath}$`));
});

test.describe("with the feature off", () => {
	// Beyond the ports the other specs' own servers take.
	const port = Number(process.env.E2E_PORT ?? 3100) + 8;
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
				FEATURE_OPENINGS: "true",
				FEATURE_MESSAGING: "false",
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
		const page = pageOf(denis);
		for (const path of [INBOX, FIND, conversationPath]) {
			const answer = await page.goto(`${origin}${path}`);
			expect(answer?.status(), path).toBe(404);
		}
		await expect(page.getByRole("heading", { level: 1 })).toHaveText("Cette page n’existe pas");

		const input = encodeURIComponent(JSON.stringify({ json: {} }));
		const api = await page.request.get(`${origin}/api/trpc/messaging.inbox?input=${input}`);
		expect(api.status()).toBe(404);
		expect(await api.text()).toContain("MESSAGING_DISABLED");

		await page.goto(`${origin}/fr/pro/tableau-de-bord`);
		const menu = page.getByRole("navigation", { name: "Espace praticien" });
		await expect(menu.getByRole("link", { name: "Équipe" })).toBeVisible();
		await expect(menu.getByRole("link", { name: "Messages", exact: true })).toHaveCount(0);

		await page.goto(`${origin}${openingPath}`);
		await expect(main(page).getByRole("link", { name: JULES.name })).toBeVisible();
		await expect(main(page).getByRole("button", { name: /^Écrire un message/ })).toHaveCount(0);
	});
});
