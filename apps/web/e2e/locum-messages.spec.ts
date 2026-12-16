import { expect, test } from "@playwright/test";
import { expectFieldError } from "./field-error";
import {
	claimPage,
	expectAccessible,
	fillDate,
	main,
	missionDays,
	openAccount,
	type Person,
	pageOf,
} from "./locum-helpers";
import { NOTIFICATIONS_URL } from "./notifications-env";
import { expectNoAxeViolations, resetPractitioner } from "./pro";

/*
 * Messages between two fictitious dentists of the synthetic fixtures, a profession no other
 * replacement spec uses, on the server where the notifications are on. One offers a replacement,
 * the other applies; they write to each other, one deletes a message, the other closes the
 * conversation and reports it. axe on every state, light and dark.
 */

const PRACTICE = { rpps: "19999991185", name: "Ines Essaias" };
const LOCUM = { rpps: "19999991284", name: "Ines Essaibc" };
const HUB = "/fr/pro/remplacements";
const QUESTION = "Bonjour, le cabinet fictif ouvre à 8 h 30. Cela vous convient-il ?";
const ANSWER = "Oui, merci. Où se trouvent les clés ?";

let practice: Person | undefined;
let locum: Person | undefined;
let missionPath = "";
let conversationPath = "";

test.describe.configure({ mode: "serial" });
test.use({ baseURL: NOTIFICATIONS_URL });

test.afterAll(async () => {
	await practice?.context.close();
	await locum?.context.close();
	practice = undefined;
	locum = undefined;
	await resetPractitioner(PRACTICE.rpps);
	await resetPractitioner(LOCUM.rpps);
});

test("a practice offers a replacement, and a locum applies", async ({
	browser,
	request,
	baseURL,
}) => {
	test.setTimeout(240_000);
	await resetPractitioner(PRACTICE.rpps);
	await resetPractitioner(LOCUM.rpps);
	practice = await openAccount(browser, request, { name: PRACTICE.name, baseURL });
	await claimPage(PRACTICE, practice.account.email);
	const offer = practice.page;
	await offer.goto(`${HUB}/missions/nouvelle`);
	const [monday, tuesday] = missionDays();
	await fillDate(offer, "Du", monday);
	await fillDate(offer, "Au", tuesday);
	await offer.getByRole("button", { name: "Ajouter ces jours" }).click();
	await main(offer).getByLabel("Part des honoraires versée au remplaçant (%)").fill("60");
	await offer.getByRole("button", { name: "Publier la mission" }).click();
	await expect(offer).toHaveURL(/\/pro\/remplacements\/missions\/[0-9a-f-]{36}$/);
	missionPath = new URL(offer.url()).pathname;

	locum = await openAccount(browser, request, { name: LOCUM.name, baseURL });
	await claimPage(LOCUM, locum.account.email);
	const { page } = locum;
	await page.goto(`${HUB}/profil`);
	await page.getByRole("combobox", { name: "Votre ville de base" }).fill("Paris 15");
	await page.getByRole("option", { name: /^Paris 15e/ }).click();
	await page.getByRole("button", { name: "Activer mon profil" }).click();
	await expect(main(page).getByText("Votre profil de remplaçant est enregistré.")).toBeVisible();
	await page.goto(HUB);
	await page.getByRole("tab", { name: "Messages" }).click();
	await expect(
		page.getByRole("tabpanel", { name: "Messages" }).getByText(/^Aucun message pour le moment/),
	).toBeVisible();

	await page.goto(missionPath);
	// Nothing in common yet: no way to write.
	await expect(page.getByRole("button", { name: /^Écrire un message/ })).toHaveCount(0);
	await main(page).getByLabel("Message au cabinet").fill("Disponible ces deux jours.");
	await page.getByRole("button", { name: "Envoyer ma candidature" }).click();
	await expect(main(page).getByText("Votre candidature est envoyée.")).toBeVisible();
	await expect(
		page.getByRole("button", { name: `Écrire un message à ${PRACTICE.name}` }),
	).toBeVisible();
});

test("the practice writes from the application; the alert names it and says nothing else", async () => {
	test.setTimeout(180_000);
	const page = pageOf(practice);
	await page.goto(missionPath);
	await page.getByRole("button", { name: `Écrire un message à ${LOCUM.name}` }).click();
	await expect(page).toHaveURL(/\/pro\/remplacements\/messages\/[0-9a-f-]{36}$/);
	conversationPath = new URL(page.url()).pathname;
	await expect(
		page.getByRole("heading", { level: 1, name: `Messages avec ${LOCUM.name}` }),
	).toBeVisible();
	await expect(main(page).getByText("Aucune donnée de patient ici.")).toBeVisible();
	const field = main(page).getByRole("textbox", { name: "Votre message" });
	await page.getByRole("button", { name: "Envoyer", exact: true }).click();
	await expectFieldError(field, "Écrivez un message en texte simple");
	await expectAccessible(page, "messages-empty-error");

	await field.fill(
		`${QUESTION}\n${NOTIFICATIONS_URL}${missionPath}\nhttps://ailleurs.example/formulaire`,
	);
	await page.getByRole("button", { name: "Envoyer", exact: true }).click();
	await expect(main(page).getByText("Votre message est envoyé.")).toBeVisible();
	await expect(field).toHaveValue("");
	const messages = page.getByRole("region", { name: "Messages" });
	await expect(messages.getByText(QUESTION)).toBeVisible();
	// A page of this instance is a link; any other address is text.
	await expect(
		messages.getByRole("link", { name: `${NOTIFICATIONS_URL}${missionPath}` }),
	).toHaveCount(1);
	await expect(messages.getByText("https://ailleurs.example/formulaire")).toBeVisible();
	await expect(messages.getByRole("link", { name: /ailleurs/ })).toHaveCount(0);

	const theirs = pageOf(locum);
	await theirs.goto("/fr/pro/tableau-de-bord");
	await theirs.getByRole("link", { name: "Notifications, 1 non lue" }).click();
	await expect(main(theirs).getByText(`Nouveau message de ${PRACTICE.name}.`)).toBeVisible();
	expect(await theirs.content()).not.toContain("cabinet fictif ouvre");

	await theirs.goto(HUB);
	await theirs.getByRole("tab", { name: "Messages, 1 non lu" }).click();
	await expectAccessible(theirs, "hub-messages");
	await theirs.getByRole("tab", { name: /^Messages/ }).click();
	await theirs.getByRole("link", { name: PRACTICE.name }).click();
	await expect(theirs).toHaveURL(new RegExp(`${conversationPath}$`));
	await expect(main(theirs).getByText(QUESTION)).toBeVisible();
});

test("they write to each other, and one deletes a message", async () => {
	test.setTimeout(180_000);
	const page = pageOf(practice);
	const theirs = pageOf(locum);
	// Read: nothing waits in the bell nor in the list any more.
	await theirs.goto(HUB);
	await expect(theirs.getByRole("tab", { name: "Messages", exact: true })).toBeVisible();
	await expect(theirs.getByRole("link", { name: "Notifications, aucune non lue" })).toBeVisible();

	await theirs.goto(conversationPath);
	const field = main(theirs).getByRole("textbox", { name: "Votre message" });
	const sent = theirs.getByRole("region", { name: "Messages" });
	await field.fill("À effacer");
	await theirs.getByRole("button", { name: "Envoyer", exact: true }).click();
	// What is typed while a message leaves is not lost when it has left.
	await field.fill(ANSWER);
	await expect(sent.getByText("À effacer")).toBeVisible();
	await expect(field).toHaveValue(ANSWER);
	await theirs.getByRole("button", { name: "Envoyer", exact: true }).click();
	await expect(sent.getByText(ANSWER)).toBeVisible();
	await expect(field).toHaveValue("");
	// The practice's page was left open: the messages come to it.
	await expect(main(page).getByText(ANSWER)).toBeVisible({ timeout: 30_000 });

	// The second button is the older message's; none on what the practice wrote.
	const deletes = theirs.getByRole("button", { name: /^Supprimer votre message du/ });
	await expect(deletes).toHaveCount(2);
	await deletes.nth(1).click();
	await expectNoAxeViolations(theirs);
	await theirs
		.getByRole("alertdialog")
		.getByRole("button", { name: "Supprimer le message" })
		.click();
	await expect(main(theirs).getByText("Votre message est supprimé.")).toBeVisible();
	await expect(main(theirs).getByText("À effacer")).toHaveCount(0);
	await expect(main(theirs).getByText("Message supprimé", { exact: true })).toBeVisible();
	await expectAccessible(theirs, "messages-open");

	await page.goto(`${HUB}?cote=cabinet`);
	const shared = page.getByRole("region", { name: "Messages" });
	await expect(shared.getByRole("link", { name: LOCUM.name })).toBeVisible();
	await expectAccessible(page, "hub-practice-messages");
});

test("the locum closes the conversation and reports it", async () => {
	test.setTimeout(180_000);
	const page = pageOf(practice);
	const theirs = pageOf(locum);
	await page.goto(conversationPath);
	await expect(main(page).getByRole("textbox", { name: "Votre message" })).toBeVisible();

	await theirs.goto(conversationPath);
	await theirs.getByRole("button", { name: "Clore la conversation" }).click();
	await expectNoAxeViolations(theirs);
	await theirs
		.getByRole("alertdialog")
		.getByRole("button", { name: "Clore la conversation" })
		.click();
	await expect(main(theirs).getByText("La conversation est close.")).toBeVisible();
	await expect(main(theirs).getByRole("textbox", { name: "Votre message" })).toHaveCount(0);
	await expect(main(theirs).getByText(QUESTION)).toBeVisible();

	// The practice was writing: it is told why, and the form goes.
	await main(page).getByRole("textbox", { name: "Votre message" }).fill("Trop tard");
	await page.getByRole("button", { name: "Envoyer", exact: true }).click();
	await expect(
		main(page).getByText("Cette conversation est close : plus personne ne peut y écrire."),
	).toBeVisible();
	await expect(
		main(page).getByText("Cette conversation a été close par l’autre partie."),
	).toBeVisible();
	await expect(main(page).getByRole("textbox", { name: "Votre message" })).toHaveCount(0);
	await expectAccessible(page, "messages-closed");

	await theirs.getByRole("button", { name: "Signaler un problème" }).click();
	const dialog = theirs.getByRole("dialog");
	await dialog.getByRole("button", { name: "Envoyer le signalement" }).click();
	await expectFieldError(
		dialog.getByLabel("Ce qui s’est passé"),
		"Écrivez un message en texte simple",
	);
	await expectNoAxeViolations(theirs);
	await dialog.getByLabel("Ce qui s’est passé").fill("Un signalement fictif.");
	await dialog.getByRole("button", { name: "Envoyer le signalement" }).click();
	await expect(
		main(theirs).getByText("Votre signalement est transmis aux administrateurs."),
	).toBeVisible();
});
