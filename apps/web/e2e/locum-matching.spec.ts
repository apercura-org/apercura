import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { expect, type Page, test } from "@playwright/test";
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
import { waitForEmail } from "./mailpit";
import { NOTIFICATIONS_URL } from "./notifications-env";
import { expectNoAxeViolations, resetPractitioner } from "./pro";

/*
 * The other way round from locum.spec.ts: the missions come to the locum. Two fictitious
 * midwives of the synthetic fixtures, so that no list is shared with that spec, on the server
 * where the notifications are on. One marks days and agrees to be found; the other publishes;
 * the job matches and tells; the practice asks directly, the locum accepts. axe on every page.
 */

const PRACTICE = { rpps: "19999991094", name: "Jules Essaiaj" };
const LOCUM = { rpps: "19999991193", name: "Jules Essaiat" };
const HUB = "/fr/pro/remplacements";
const DASHBOARD = "/fr/pro/tableau-de-bord";

let practice: Person | undefined;
let locum: Person | undefined;
let missionPath = "";

test.describe.configure({ mode: "serial" });
test.use({ baseURL: NOTIFICATIONS_URL });

/** What `jobs:tick` does every five minutes: the matches, then what they have to say. */
function runJobs() {
	for (const job of ["locum", "notifications"]) {
		execFileSync("bun", ["run", "jobs:tick", job], {
			cwd: fileURLToPath(new URL("..", import.meta.url)),
			env: {
				...process.env,
				APP_URL: NOTIFICATIONS_URL,
				FEATURE_LOCUM: "true",
				FEATURE_NOTIFICATIONS: "true",
				SMTP_ALLOW_INSECURE: "true",
				SKIP_ENV_VALIDATION: "1",
			},
			stdio: "inherit",
		});
	}
}

/** How the calendar names a day, whatever its state. */
const dayName = (iso: string) =>
	new Intl.DateTimeFormat("fr-FR", {
		timeZone: "UTC",
		weekday: "long",
		day: "numeric",
		month: "long",
		year: "numeric",
	}).format(new Date(`${iso}T12:00:00Z`));

const dayButton = (page: Page, iso: string) =>
	main(page).getByRole("button", { name: new RegExp(`^${dayName(iso)}`) });

/** Pages the calendar forward until it shows the day. */
async function showDay(page: Page, iso: string) {
	const month = new Intl.DateTimeFormat("fr-FR", {
		timeZone: "UTC",
		month: "long",
		year: "numeric",
	}).format(new Date(`${iso}T12:00:00Z`));
	const heading = main(page).getByRole("heading", { level: 3, name: month });
	for (let step = 0; step < 3 && (await heading.count()) === 0; step += 1) {
		await main(page).getByRole("button", { name: "Mois suivant" }).click();
	}
	await expect(heading).toBeVisible();
}

test.afterAll(async () => {
	await practice?.context.close();
	await locum?.context.close();
	practice = undefined;
	locum = undefined;
	await resetPractitioner(PRACTICE.rpps);
	await resetPractitioner(LOCUM.rpps);
});

test("a locum agrees to be found and marks the days they can work", async ({
	browser,
	request,
	baseURL,
}) => {
	test.setTimeout(240_000);
	await resetPractitioner(LOCUM.rpps);
	locum = await openAccount(browser, request, { name: LOCUM.name, baseURL });
	const { page, account } = locum;
	await claimPage(LOCUM, account.email);

	// No profile yet: the calendar's address says what comes first.
	await page.goto(`${HUB}/disponibilites`);
	await expect(main(page).getByText("Activez d’abord votre profil de remplaçant")).toBeVisible();
	await expectAccessible(page, "availability-no-profile");
	await page.getByRole("link", { name: "Activer votre profil de remplaçant" }).click();
	await page.getByRole("combobox", { name: "Votre ville de base" }).fill("Paris 20");
	await page.getByRole("option", { name: /^Paris 20e/ }).click();
	const findable = main(page).getByLabel("Les cabinets peuvent me trouver");
	await expect(findable).not.toBeChecked();
	await main(page).getByText("Les cabinets peuvent me trouver").click();
	await expect(findable).toBeChecked();
	await page.getByRole("button", { name: "Activer mon profil" }).click();
	await expect(main(page).getByText("Votre profil de remplaçant est enregistré.")).toBeVisible();

	await page.goto(HUB);
	await page.getByRole("link", { name: "Indiquer vos disponibilités" }).click();
	await expect(page.getByRole("heading", { level: 1, name: "Vos disponibilités" })).toBeVisible();

	// Both days of the mission to come, in one go.
	const [monday, tuesday] = missionDays();
	await page.getByRole("button", { name: "Indiquer ces jours" }).click();
	await expect(
		main(page).getByText("Choisissez un premier jour, et un dernier jour qui ne le précède pas."),
	).toBeVisible();
	await fillDate(page, "Du", monday);
	await fillDate(page, "Au", tuesday);
	await page.getByRole("button", { name: "Indiquer ces jours" }).click();
	await expect(main(page).getByText("2 jours enregistrés.")).toBeVisible();
	await showDay(page, monday);
	await expect(dayButton(page, monday)).toHaveAccessibleName(/disponible toute la journée$/);
	await showDay(page, tuesday);
	const second = dayButton(page, tuesday);
	await expect(second).toHaveAccessibleName(/disponible toute la journée$/);

	// Then one day at a time: a press marks, the same press again takes the mark away.
	await main(page)
		.getByRole("radiogroup", { name: "Les jours que vous touchez deviennent" })
		.getByText("Matin", { exact: true })
		.click();
	await second.click();
	await expect(second).toHaveAccessibleName(/disponible le matin$/);
	await second.click();
	await expect(second).toHaveAccessibleName(/non indiqué$/);

	// With the keyboard alone: the arrows move, the space bar marks, Page Up changes the month.
	await second.press("ArrowRight");
	const wednesday = new Date(`${tuesday}T12:00:00Z`);
	wednesday.setUTCDate(wednesday.getUTCDate() + 1);
	const third = dayButton(page, wednesday.toISOString().slice(0, 10));
	await expect(third).toBeFocused();
	await third.press("Space");
	await expect(third).toHaveAccessibleName(/disponible le matin$/);
	await expect(main(page).getByText("Vos jours sont enregistrés.")).toBeVisible();
	await page.reload();
	await showDay(page, wednesday.toISOString().slice(0, 10));
	await expect(third).toHaveAccessibleName(/disponible le matin$/);
	await expectAccessible(page, "availability");
});

test("a mission is published, the job matches it, and the locum is told", async ({
	browser,
	request,
	baseURL,
}) => {
	test.setTimeout(240_000);
	await resetPractitioner(PRACTICE.rpps);
	practice = await openAccount(browser, request, { name: PRACTICE.name, baseURL });
	await claimPage(PRACTICE, practice.account.email);
	const offer = practice.page;
	await offer.goto(`${HUB}/missions/nouvelle`);
	const [monday, tuesday] = missionDays();
	await fillDate(offer, "Du", monday);
	await fillDate(offer, "Au", tuesday);
	await offer.getByRole("button", { name: "Ajouter ces jours" }).click();
	await main(offer).getByLabel("Part des honoraires versée au remplaçant (%)").fill("80");
	await offer.getByRole("button", { name: "Publier la mission" }).click();
	await expect(offer).toHaveURL(/\/pro\/remplacements\/missions\/[0-9a-f-]{36}$/);
	missionPath = new URL(offer.url()).pathname;

	runJobs();

	const page = pageOf(locum);
	await page.goto(DASHBOARD);
	await page.getByRole("link", { name: "Notifications, 1 non lue" }).click();
	await expect(
		main(page).getByText("1 nouveau remplacement correspond à votre profil."),
	).toBeVisible();
	const { text } = await waitForEmail(
		request,
		locum?.account.email ?? "",
		/De nouveaux remplacements pour vous/,
	);
	// The email leads to the list: neither the practice nor the place is in it.
	expect(text).toContain(`${NOTIFICATIONS_URL}${HUB}`);
	expect(text).not.toContain(PRACTICE.name);
	expect(text).not.toContain("Paris");

	await page.getByRole("link", { name: "De nouveaux remplacements pour vous" }).click();
	const forYou = page.getByRole("tabpanel", { name: "Pour vous" });
	await expect(forYou.getByRole("link", { name: /^Sage-femme, Paris/ })).toBeVisible();
	// The reason in words: the distance, and the one day marked out of the two.
	await expect(
		forYou.getByRole("cell", { name: /^À \d+ km, 1 jour sur 2 convient$/ }),
	).toBeVisible();
	await expectAccessible(page, "hub-for-you");
});

test("the practice asks the locum directly, who accepts", async () => {
	test.setTimeout(240_000);
	const page = pageOf(practice);
	const locumEmail = locum?.account.email ?? "";
	await page.goto(missionPath);
	await expect(
		page.getByRole("heading", { level: 2, name: "S’adresser directement à un remplaçant" }),
	).toBeVisible();
	await expect(page.getByRole("heading", { level: 3, name: LOCUM.name })).toBeVisible();
	await expect(main(page).getByText("Disponible 1 jour sur 2")).toBeVisible();
	// Nothing to reach the person with, anywhere in the page.
	expect(await page.content()).not.toContain(locumEmail);

	await page.getByRole("button", { name: `Garder dans ma liste : ${LOCUM.name}` }).click();
	await expect(main(page).getByText(`${LOCUM.name} est dans votre liste.`)).toBeVisible();
	await page.getByRole("button", { name: "Proposer la mission" }).click();
	await expect(main(page).getByText("Choisissez au moins une personne.")).toBeVisible();
	await expectAccessible(page, "mission-practice-find");
	await main(page).getByText(`Choisir ${LOCUM.name}`).click();
	await page.getByRole("button", { name: "Proposer la mission" }).click();
	const dialog = page.getByRole("dialog", { name: "Proposer cette mission à 1 personne ?" });
	await expect(dialog.getByRole("combobox", { name: /Délai de réponse/ })).toContainText(
		"48 heures",
	);
	await expectNoAxeViolations(page);
	await dialog.getByRole("button", { name: "Envoyer la demande" }).click();
	await expect(main(page).getByText("1 demande envoyée.")).toBeVisible();
	await expect(page.getByRole("heading", { level: 2, name: "Demandes envoyées" })).toBeVisible();
	await expectAccessible(page, "mission-practice-asked");

	// In the bell at once; its email waits, a topic is written about once an hour at most.
	const theirs = pageOf(locum);
	await theirs.goto(HUB);
	await theirs.getByRole("tab", { name: "Demandes directes" }).click();
	const asked = theirs.getByRole("tabpanel", { name: "Demandes directes" });
	await expect(asked.getByText("En attente de réponse")).toBeVisible();
	await expectAccessible(theirs, "hub-proposals");
	await theirs.getByRole("link", { name: "Notifications, 1 non lue" }).click();
	await theirs.getByRole("link", { name: "Un cabinet s’adresse à vous" }).click();
	await expect(theirs).toHaveURL(new RegExp(`${missionPath}$`));
	await expect(
		theirs.getByRole("heading", { level: 2, name: "Une demande directe" }),
	).toBeVisible();
	// Asked directly, there is nothing to apply for.
	await expect(theirs.getByLabel("Message au cabinet")).toHaveCount(0);
	await expectAccessible(theirs, "mission-locum-asked");
	await theirs.getByRole("button", { name: `Garder dans ma liste : ${PRACTICE.name}` }).click();
	await expect(main(theirs).getByText(`${PRACTICE.name} est dans votre liste.`)).toBeVisible();

	await theirs.getByRole("button", { name: "Accepter le remplacement" }).click();
	await expectNoAxeViolations(theirs);
	await theirs
		.getByRole("alertdialog")
		.getByRole("button", { name: "Accepter et confirmer" })
		.click();
	await expect(theirs).toHaveURL(/\/pro\/remplacements\/engagements\/[0-9a-f-]{36}$/);
	await expect(
		theirs.getByRole("heading", { level: 1, name: `Vous remplacez ${PRACTICE.name}` }),
	).toBeVisible();
	await expectAccessible(theirs, "engagement-direct");
});

test("each side finds it again: the practice is told, the days are taken, the lists stay private", async () => {
	test.setTimeout(180_000);
	const page = pageOf(practice);
	await page.goto(DASHBOARD);
	await page.getByRole("link", { name: /^Notifications, \d+ non lue/ }).click();
	await expect(page.getByRole("link", { name: "Votre demande est acceptée" })).toBeVisible();
	await page.goto(`${HUB}?cote=cabinet`);
	const kept = page.getByRole("region", { name: "Les remplaçants que nous gardons en tête" });
	await expect(kept.getByRole("link", { name: LOCUM.name })).toBeVisible();
	await expect(kept.getByRole("link", { name: /^Dernier remplacement ensemble/ })).toBeVisible();
	await expectAccessible(page, "hub-practice-favourites");

	const theirs = pageOf(locum);
	await theirs.goto(HUB);
	await theirs.getByRole("tab", { name: "Mes remplacements" }).click();
	await expect(
		theirs
			.getByRole("region", { name: "Les cabinets que je garde en tête" })
			.getByRole("link", { name: PRACTICE.name }),
	).toBeVisible();
	await expectAccessible(theirs, "hub-locum-favourites");
	await theirs.goto(`${HUB}/disponibilites`);
	const [monday] = missionDays();
	await showDay(theirs, monday);
	await expect(dayButton(theirs, monday)).toHaveAccessibleName(/pris par un remplacement/);
	await expect(dayButton(theirs, monday)).toHaveAttribute("aria-disabled", "true");
	await expectAccessible(theirs, "availability-taken");
});
