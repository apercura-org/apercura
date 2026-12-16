import { randomUUID } from "node:crypto";
import { type APIRequestContext, type Browser, expect, type Page, test } from "@playwright/test";
import {
	addDays,
	bookThroughPanel,
	capture,
	manageLink,
	ownClientAddress,
	panel,
	patient,
	practiceDay,
} from "./booking-helpers";
import { expectFieldError } from "./field-error";
import { waitForEmail } from "./mailpit";
import { NOTIFICATIONS_URL } from "./notifications-env";
import {
	createProAccount,
	expectNoAxeViolations,
	pageAgendaUntil,
	resetPractitioner,
	testDb,
} from "./pro";
import { revalidate } from "./revalidate";

/*
 * A practice and the patient of an appointment write to each other, on the second server where the
 * messages are on (e2e/notifications-env.ts): the owner lets patients write, a patient books, asks
 * a question from the link of the email, the practice reads it in its agenda and answers, the
 * patient is told by email and reads, then the practice closes the conversation. Then their
 * absence on the server every other spec uses. Synthetic data only.
 */

const PRACTITIONER = {
	rpps: "19999991243",
	slug: "elsa-essaiay-19999991243",
	name: "Elsa Essaiay",
};
const DAY = addDays(practiceDay(new Date()), 3);
const QUESTION = "Dois-je venir à jeun pour ce rendez-vous synthétique ?";
const ANSWER = "Non, ce n’est pas nécessaire pour cet exemple.";

test.describe.configure({ mode: "serial" });

/** The page claimed by the account, with an agenda open for one hour where patients cannot write. */
async function seedAgenda(request: APIRequestContext, ownerEmail: string) {
	await resetPractitioner(PRACTITIONER.rpps);
	const sql = testDb();
	const organizationId = `e2e-messages-${randomUUID().slice(0, 8)}`;
	try {
		const id = await sql.begin(async (tx) => {
			const [practitioner] = await tx<{ id: number; siteId: number }[]>`
				SELECT p.id, a.site_id AS "siteId" FROM directory.practitioners p
				JOIN directory.activities a ON a.practitioner_id = p.id AND a.is_primary
				WHERE p.national_id = ${PRACTITIONER.rpps}
			`;
			if (!practitioner) throw new Error("Seed: practitioner missing");
			await tx`
				INSERT INTO directory.organization (id, name, slug, metadata)
				VALUES (${organizationId}, ${PRACTITIONER.name}, ${organizationId},
					${JSON.stringify({ practitionerId: practitioner.id })})
			`;
			await tx`
				INSERT INTO directory.member (id, organization_id, user_id, role)
				SELECT ${randomUUID()}, ${organizationId}, id, 'owner' FROM directory."user"
				WHERE email = ${ownerEmail}
			`;
			await tx`
				INSERT INTO directory.claims (id, practitioner_id, user_id, status, verified_at, decided_at)
				SELECT ${randomUUID()}, ${practitioner.id}, id, 'verified', now(), now()
				FROM directory."user" WHERE email = ${ownerEmail}
			`;
			await tx`
				UPDATE directory.practitioners SET claim_status = 'claimed', owner_org_id = ${organizationId}
				WHERE id = ${practitioner.id}
			`;
			await tx`
				INSERT INTO directory.practitioner_profiles (practitioner_id, fees, payment_methods, published_at)
				VALUES (${practitioner.id}, ${tx.json({ items: [{ label: "Consultation", amount: 30 }] })},
					${["card", "cash"]}, now())
			`;
			const [calendar] = await tx<{ id: string }[]>`
				INSERT INTO care.calendars (organization_id, practitioner_id, site_id, time_zone, status,
					opened_at, min_notice_min, horizon_days, step_min)
				VALUES (${organizationId}, ${practitioner.id}, ${practitioner.siteId}, 'Europe/Paris',
					'open', now(), 60, 60, 15)
				RETURNING id
			`;
			const calendarId = calendar?.id ?? "";
			await tx`
				INSERT INTO care.appointment_types (organization_id, calendar_id, name, duration_min)
				VALUES (${organizationId}, ${calendarId}, 'Consultation', 15)
			`;
			await tx`
				INSERT INTO care.availability_exceptions (organization_id, calendar_id, kind, span,
					from_local, until_local)
				VALUES (${organizationId}, ${calendarId}, 'open', 'time', ${`${DAY}T10:00`}, ${`${DAY}T11:00`})
			`;
			await tx`SELECT directory.refresh_practitioner(${[practitioner.id]}::integer[])`;
			return practitioner.id;
		});
		// Another spec may have read the page already: it is served once more while it is rendered.
		await revalidate(request, [`practitioner:${id}`]);
		await expect(async () => {
			const page = await request.get(`/praticien/${PRACTITIONER.slug}`);
			expect(await page.text()).toContain("rdv=1");
		}).toPass({ timeout: 20_000 });
	} finally {
		await sql.end();
	}
}

/** Both widths, both themes, no sideways scroll, with `name` in the screenshots. */
async function expectAccessible(page: Page, name: string) {
	for (const width of [1280, 390]) {
		await page.setViewportSize({ width, height: 900 });
		await expectNoAxeViolations(page);
		expect(
			await page.evaluate(
				() => document.documentElement.scrollWidth - document.documentElement.clientWidth,
			),
			`${name} at ${width} px`,
		).toBeLessThanOrEqual(0);
		for (const colorScheme of ["light", "dark"] as const) {
			await page.emulateMedia({ colorScheme });
			await capture(page, `messages-${name}-${width}-${colorScheme}`);
		}
		await page.emulateMedia({ colorScheme: null });
	}
	await page.setViewportSize({ width: 1280, height: 900 });
}

async function visitorPage(browser: Browser) {
	const context = await browser.newContext({ baseURL: NOTIFICATIONS_URL });
	const page = await context.newPage();
	await ownClientAddress(page);
	return { context, page };
}

test.describe("with the feature on", () => {
	test.use({ baseURL: NOTIFICATIONS_URL });

	test("a patient asks, the practice answers from its agenda, then closes the conversation", async ({
		page: owner,
		browser,
		request,
		baseURL,
	}) => {
		test.setTimeout(300_000);
		const account = await createProAccount(owner, request, {
			name: PRACTITIONER.name,
			baseURL: baseURL as string,
		});
		await seedAgenda(request, account.email);

		const { context, page } = await visitorPage(browser);
		const who = patient("messages");
		await bookThroughPanel(page, { slug: PRACTITIONER.slug, who });
		await expect(panel(page).getByRole("heading", { name: /confirmé/i })).toBeVisible();
		const link = await manageLink(request, who.email);

		// Off until the practice says otherwise: the patient's page has no trace of it.
		await page.goto(link.path);
		await expect(page.getByRole("heading", { name: "Votre rendez-vous" }).first()).toBeVisible();
		const conversation = page.getByRole("region", { name: "Messages avec le cabinet" });
		await expect(page.getByRole("button", { name: "Annuler le rendez-vous" })).toBeVisible();
		await expect(conversation).toHaveCount(0);

		await owner.goto("/fr/pro/agenda/reglages");
		const offered = owner.getByRole("switch", { name: "Les patients peuvent écrire au cabinet" });
		await expect(offered).not.toBeChecked();
		await offered.click({ force: true });
		await owner.getByRole("button", { name: "Enregistrer les règles" }).click();
		await expect(owner.getByText("Règles de réservation enregistrées.")).toBeVisible();

		// What to do in an emergency comes before the field.
		await page.reload();
		await expect(conversation.getByText("Ceci n’est pas fait pour une urgence")).toBeVisible();
		await expect(conversation.getByText(/15 ou 112/)).toBeVisible();
		const field = conversation.getByRole("textbox", { name: "Votre message au cabinet" });
		await conversation.getByRole("button", { name: "Envoyer le message" }).click();
		await expect(field).toBeFocused();
		await expectFieldError(field, "Écrivez un message de 1000 caractères au plus.");
		await expectAccessible(page, "patient-error");
		await field.fill(QUESTION);
		await conversation.getByRole("button", { name: "Envoyer le message" }).click();
		await expect(conversation.getByText(/Message envoyé\./)).toBeVisible();
		await expect(conversation.getByRole("list").getByText(QUESTION)).toBeVisible();
		await expect(field).toHaveValue("");
		await expectAccessible(page, "patient-sent");

		// The practice: a notification that says when, and nothing else; a mark in the agenda.
		await owner.goto("/fr/pro/notifications");
		await expect(owner.getByText("Nouveau message d’un patient")).toBeVisible();
		expect(await owner.content()).not.toContain(who.lastName);
		await owner.goto("/fr/pro/agenda");
		await expect(
			owner.getByRole("link", { name: "1 conversation avec un message non lu" }),
		).toBeVisible();
		const entry = owner.getByRole("gridcell", { name: /Alexis Fictif.*message non lu/ });
		await pageAgendaUntil(owner, entry, { next: "Semaine suivante", max: 2 });
		await entry.first().click();
		const dialog = owner.getByRole("dialog");
		await dialog.getByRole("button", { name: "Messages (1 non lu)" }).click();
		await expect(dialog.getByText(QUESTION)).toBeVisible();
		await expectNoAxeViolations(owner);
		await dialog.getByRole("textbox", { name: "Votre message au patient" }).fill(ANSWER);
		await dialog.getByRole("button", { name: "Envoyer le message" }).click();
		await expect(dialog.getByText("Message envoyé.")).toBeVisible();
		await expect(dialog.getByRole("list").getByText(ANSWER)).toBeVisible();

		// Read: nothing left to announce.
		await owner.goto("/fr/pro/agenda");
		await pageAgendaUntil(owner, owner.getByRole("gridcell", { name: /Alexis Fictif/ }), {
			next: "Semaine suivante",
			max: 2,
		});
		await expect(owner.getByRole("gridcell", { name: /message non lu/ })).toHaveCount(0);
		await expect(owner.getByRole("link", { name: /message non lu/ })).toHaveCount(0);

		// The patient is told that the practice wrote, and reads it behind the link.
		const told = await waitForEmail(request, who.email, /Le cabinet vous a écrit/);
		expect(told.text).toContain(link.path);
		for (const secret of [ANSWER, who.firstName, who.lastName, "Essaiay"]) {
			expect(told.text).not.toContain(secret);
		}
		await page.reload();
		await expect(conversation.getByText(ANSWER)).toBeVisible();

		// The list of the practice, and the conversation on its own page, where it is closed.
		await owner.goto("/fr/pro/messages-patients");
		await expect(
			owner.getByRole("heading", { level: 1, name: "Messages des patients" }),
		).toBeVisible();
		const thread = owner.getByRole("link", { name: /^Alexis Fictif, rendez-vous du/ });
		await expect(thread).toBeVisible();
		await expectAccessible(owner, "list");
		await thread.click();
		await expect(
			owner.getByRole("heading", { level: 1, name: "Messages au sujet d’un rendez-vous" }),
		).toBeVisible();
		await expect(owner.getByText(QUESTION)).toBeVisible();
		await expectAccessible(owner, "thread");
		await owner.getByRole("button", { name: "Fermer la conversation" }).click();
		await expect(owner.getByText(/^Conversation fermée/)).toBeVisible();

		await page.reload();
		await expect(conversation.getByText(/Le cabinet a fermé cette conversation/)).toBeVisible();
		await expect(conversation.getByRole("textbox")).toHaveCount(0);
		await expect(conversation.getByText(ANSWER)).toBeVisible();
		await expectAccessible(page, "patient-closed");
		await context.close();
		await resetPractitioner(PRACTITIONER.rpps);
	});
});

test("their pages do not exist where the feature is off", async ({ page }) => {
	for (const path of ["/fr/pro/messages-patients", `/fr/pro/messages-patients/${randomUUID()}`]) {
		expect((await page.goto(path))?.status(), path).toBe(404);
	}
});
