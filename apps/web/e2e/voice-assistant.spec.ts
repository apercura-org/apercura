import { type ChildProcess, spawn } from "node:child_process";
import { createServer, type Server } from "node:http";
import { expect, test } from "@playwright/test";
import { E2E_BOOKING_ENV } from "./booking-env";
import { expectFieldError } from "./field-error";
import {
	claimPage,
	expectAccessible,
	main,
	openAccount,
	type Person,
	pageOf,
} from "./locum-helpers";
import { resetPractitioner } from "./pro";

/*
 * The phone assistant of a fictitious practitioner. It is off on the specs' server, as by
 * default; a second server of the same build has it on, with a language model that is a small
 * server of this test and always answers the same sentence. No phone is involved: the practice
 * prepares the settings and tries the assistant in writing. axe on every tab, light and dark, at
 * desktop and phone width.
 */

const PRACTICE = { rpps: "19999991342", name: "Elsa Essaibi" };
const PAGE = "/fr/pro/assistant";
const ANSWER = "Bonjour, je vous écoute.";
// Beyond the ports the other specs' own servers take.
const port = Number(process.env.E2E_PORT ?? 3100) + 34;
const modelPort = port + 1;
const origin = `http://localhost:${port}`;

let practice: Person | undefined;
let server: ChildProcess | undefined;
let model: Server | undefined;

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
	model = createServer((request, response) => {
		request.resume();
		response.setHeader("content-type", "application/json");
		response.end(
			JSON.stringify({
				choices: [{ finish_reason: "stop", message: { role: "assistant", content: ANSWER } }],
				usage: { total_tokens: 10 },
			}),
		);
	}).listen(modelPort);
	// In a group of its own, stopped as one: `bun run` starts the server as its child.
	server = spawn("bun", ["run", "start", "--port", String(port)], {
		env: {
			...process.env,
			...E2E_BOOKING_ENV,
			SKIP_ENV_VALIDATION: "1",
			APP_URL: origin,
			BETTER_AUTH_URL: origin,
			FEATURE_VOICE_ASSISTANT: "true",
			VOICE_AI_PROVIDER: "openai-compatible",
			VOICE_AI_BASE_URL: `http://localhost:${modelPort}/v1`,
			VOICE_AI_MODEL: "scripted",
			VOICE_AI_API_KEY: "",
			VOICE_WORKER_SECRET: "",
		},
		stdio: "ignore",
		detached: true,
	});
	await expect(async () => {
		expect((await fetch(`${origin}/fr/pro/connexion`)).status).toBe(200);
	}).toPass({ timeout: 45_000 });
});

test.afterAll(async () => {
	if (server?.pid) process.kill(-server.pid, "SIGTERM");
	model?.close();
	await practice?.context.close();
	practice = undefined;
	await resetPractitioner(PRACTICE.rpps);
});

test("by default its page does not exist, and nothing leads there", async ({
	browser,
	request,
	baseURL,
}) => {
	test.setTimeout(120_000);
	await resetPractitioner(PRACTICE.rpps);
	practice = await openAccount(browser, request, { name: PRACTICE.name, baseURL });
	const { page, account } = practice;
	await claimPage(PRACTICE, account.email);
	expect((await page.goto(PAGE))?.status()).toBe(404);
	await page.goto("/fr/pro/tableau-de-bord");
	const menu = page.getByRole("navigation", { name: "Espace praticien" });
	await expect(menu.getByRole("link", { name: "Agenda" })).toBeVisible();
	await expect(menu.getByRole("link", { name: "Assistant téléphonique" })).toHaveCount(0);
	const worker = await request.post("/api/internal/voice/start", { data: {} });
	expect(worker.status()).toBe(404);
});

test("the practice prepares its assistant", async () => {
	const page = pageOf(practice);
	// The same site, the same secret and the same database: the session opens both servers.
	await page.goto(`${origin}/fr/pro/tableau-de-bord`);
	await page
		.getByRole("navigation", { name: "Espace praticien" })
		.getByRole("link", { name: "Assistant téléphonique" })
		.click();
	await expect(
		page.getByRole("heading", { level: 1, name: "Assistant téléphonique" }),
	).toBeVisible();
	await expect(main(page).getByText("Aucun message à traiter.")).toBeVisible();
	await expectAccessible(page, "assistant-messages");

	await page.getByRole("tab", { name: "Appels" }).click();
	await expect(main(page).getByText("Aucun appel pour l’instant.")).toBeVisible();

	await page.getByRole("tab", { name: "Réglages" }).click();
	await expect(
		main(page).getByText(/^Aucune ligne téléphonique n’est encore reliée/),
	).toBeVisible();
	await main(page).getByLabel("Nom du cabinet, tel qu’il doit être dit").fill("Cabinet Exemple");
	const transfer = main(page).getByLabel("Numéro vers lequel transférer les appels");
	await transfer.fill("12");
	await page.getByRole("button", { name: "Enregistrer" }).click();
	await expectFieldError(
		transfer,
		"Indiquez un numéro de téléphone valide, par exemple 01 23 45 67 89.",
	);
	await transfer.fill("01 99 00 12 34");
	await main(page).getByRole("checkbox", { name: "Garder une transcription des appels" }).click();
	await main(page).getByLabel("Jours de conservation").fill("7");
	await page.getByRole("button", { name: "Enregistrer" }).click();
	await expect(main(page).getByText("Les réglages sont enregistrés.")).toBeVisible();
	await expect(
		main(page).getByText(
			/^Bonjour, un assistant automatique.* pour Cabinet Exemple\. .*gardé 7 jours\./,
		),
	).toBeVisible();
	await expectAccessible(page, "assistant-settings");
});

test("it tries the assistant in writing, until an emergency stops it", async () => {
	const page = pageOf(practice);
	await page.getByRole("tab", { name: "Essayer" }).click();
	await expect(main(page).getByText(/rien n’est réservé, annulé ni transmis/)).toBeVisible();
	await page.getByRole("button", { name: "Commencer un essai" }).click();
	const log = page.getByRole("log", { name: "Conversation d’essai" });
	await expect(log).toContainText("un assistant automatique");
	const field = main(page).getByLabel("Ce que dit l’appelant");
	await expect(field).toBeFocused();
	await field.fill("Bonjour, c’est pour un renseignement");
	await field.press("Enter");
	await expect(log).toContainText(ANSWER);
	await expectAccessible(page, "assistant-trial");
	await field.fill("Mon mari a une douleur dans la poitrine");
	await page.getByRole("button", { name: "Envoyer" }).click();
	await expect(log).toContainText("appelez tout de suite le 15 ou le 112");
	await expect(log).toContainText("Ici, un appel réel prendrait fin.");
	await expect(field).toHaveCount(0);
	await page.getByRole("button", { name: "Terminer l’essai" }).click();
	await expect(page.getByRole("button", { name: "Commencer un essai" })).toBeVisible();
	// A trial is no call.
	await page.getByRole("tab", { name: "Appels" }).click();
	await expect(main(page).getByText("Aucun appel pour l’instant.")).toBeVisible();
});
