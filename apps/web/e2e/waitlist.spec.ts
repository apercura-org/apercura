import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { type APIRequestContext, type Browser, expect, type Page, test } from "@playwright/test";
import { axeViolations } from "./axe";
import { E2E_BOOKING_ENV } from "./booking-env";
import {
	addDays,
	bookThroughPanel,
	capture,
	fillDetails,
	openPanel,
	ownClientAddress,
	panel,
	patient,
	practiceDay,
	practiceTime,
	readCode,
} from "./booking-helpers";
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
 * The waiting list, on the second server where it is on (e2e/notifications-env.ts): an agenda with
 * one slot, taken; someone asks to be told, proves their address with the emailed code, the
 * practice cancels, the job writes to them, and they book from the email. Then its absence on the
 * server every other spec uses. Synthetic data only.
 */

const PRACTITIONER = {
	rpps: "19999991144",
	slug: "elsa-essaiao-19999991144",
	name: "Elsa Essaiao",
};
const OFFER = "Me prévenir si un créneau se libère plus tôt";
/** The only slot of the agenda: in three days, from 10:00 to 10:15. */
const DAY = addDays(practiceDay(new Date()), 3);
const WITHDRAWAL = "/fr/rdv/liste-attente";

test.describe.configure({ mode: "serial" });

/** The page claimed by the account, with an open agenda of one slot. */
async function seedAgenda(
	request: APIRequestContext,
	ownerEmail: string | null,
	waitlist: boolean,
) {
	await resetPractitioner(PRACTITIONER.rpps);
	const sql = testDb();
	const organizationId = `e2e-waitlist-${randomUUID().slice(0, 8)}`;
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
			if (ownerEmail) {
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
			}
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
					opened_at, min_notice_min, horizon_days, step_min, waitlist_enabled)
				VALUES (${organizationId}, ${practitioner.id}, ${practitioner.siteId}, 'Europe/Paris',
					'open', now(), 60, 60, 15, ${waitlist})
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
				VALUES (${organizationId}, ${calendarId}, 'open', 'time', ${`${DAY}T10:00`}, ${`${DAY}T10:15`})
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
	return organizationId;
}

/** What `jobs:tick` does every five minutes, for the waiting list and the emails it queues. */
function runJobs() {
	for (const job of ["waitlist", "outbox"]) {
		execFileSync("bun", ["run", "jobs:tick", job], {
			cwd: fileURLToPath(new URL("..", import.meta.url)),
			env: {
				...process.env,
				...E2E_BOOKING_ENV,
				APP_URL: NOTIFICATIONS_URL,
				FEATURE_WAITLIST: "true",
				SMTP_ALLOW_INSECURE: "true",
				SKIP_ENV_VALIDATION: "1",
			},
			stdio: "inherit",
		});
	}
}

/** Both widths, both themes, no sideways scroll, with the booking sheet open. */
async function expectAccessibleStep(page: Page, name: string) {
	for (const [label, width, height] of [
		["desktop", 1280, 900],
		["mobile", 390, 844],
	] as const) {
		await page.setViewportSize({ width, height });
		expect(await axeViolations(page), `${name} at ${width} px`).toEqual([]);
		expect(
			await page.evaluate(
				() => document.documentElement.scrollWidth - document.documentElement.clientWidth,
			),
			`${name} at ${width} px`,
		).toBeLessThanOrEqual(0);
		for (const colorScheme of ["light", "dark"] as const) {
			await page.emulateMedia({ colorScheme });
			await capture(page, `waitlist-${name}-${label}-${colorScheme}`);
		}
		await page.emulateMedia({ colorScheme: null });
	}
}

async function visitorPage(browser: Browser) {
	const context = await browser.newContext({ baseURL: NOTIFICATIONS_URL });
	const page = await context.newPage();
	await ownClientAddress(page);
	return { context, page };
}

/** The form and the emailed code, up to the last step. */
async function joinWaitingList(page: Page, email: string) {
	const dialog = panel(page);
	await dialog.getByLabel("Adresse e-mail").fill(email);
	const lastDate = dialog.getByRole("combobox", { name: "Dernière date utile" });
	await lastDate.fill(addDays(DAY, 30));
	await lastDate.press("Tab");
	await dialog.getByRole("button", { name: "Recevoir mon code" }).click();
	await expect(dialog.getByRole("heading", { name: "Saisissez votre code" })).toBeVisible({
		timeout: 20_000,
	});
	const code = await readCode(page.request, email);
	await dialog.getByLabel("Code à 6 chiffres").fill(code);
	return code;
}

const confirmAddress = (page: Page) =>
	panel(page).getByRole("button", { name: "Confirmer mon adresse" }).click();

async function waiting(organizationId: string) {
	const sql = testDb();
	try {
		const [row] = await sql<{ entries: number; ended: Record<string, number> }[]>`
			SELECT
				(SELECT count(*)::int FROM care.waitlist_entries
					WHERE organization_id = ${organizationId} AND status = 'active') AS entries,
				(SELECT coalesce(jsonb_object_agg(reason, people), '{}') FROM care.waitlist_ended_counts
					WHERE organization_id = ${organizationId}) AS ended
		`;
		return row;
	} finally {
		await sql.end();
	}
}

test.describe("with the feature on", () => {
	test.use({ baseURL: NOTIFICATIONS_URL });

	test("someone is told of the slot the practice cancelled, books it, and another leaves the list", async ({
		page: owner,
		browser,
		request,
		baseURL,
	}) => {
		test.setTimeout(300_000);
		const account = await createProAccount(owner, request, {
			name: "Elsa Essaiao",
			baseURL: baseURL as string,
		});
		const organizationId = await seedAgenda(request, account.email, false);

		// The practice offers the list: off until its owner turns it on.
		await owner.goto("/fr/pro/agenda/reglages");
		const offered = owner.getByRole("switch", { name: "Proposer la liste d’attente" });
		await expect(offered).not.toBeChecked();
		await offered.click({ force: true });
		await owner.getByRole("button", { name: "Enregistrer les règles" }).click();
		await expect(owner.getByText("Règles de réservation enregistrées.")).toBeVisible();
		for (const width of [390, 1280]) {
			await owner.setViewportSize({ width, height: 844 });
			await expectNoAxeViolations(owner);
			await capture(
				owner,
				`waitlist-settings-${width}`,
				owner.getByText("Proposer la liste d’attente"),
			);
		}

		// Somebody takes the only slot.
		const first = await visitorPage(browser);
		const booked = patient("waitlist-booked");
		await bookThroughPanel(first.page, { slug: PRACTITIONER.slug, who: booked });
		await expect(panel(first.page).getByRole("heading", { name: /confirmé/i })).toBeVisible();
		await first.context.close();

		// The agenda is full: the next person asks to be told.
		const { context, page } = await visitorPage(browser);
		const who = patient("waitlist");
		await openPanel(page, PRACTITIONER.slug);
		const dialog = panel(page);
		const offer = dialog.getByRole("button", { name: OFFER });
		await expect(offer).toBeVisible();
		await expect(dialog.locator('[role="gridcell"][aria-label]:not([aria-disabled])')).toHaveCount(
			0,
		);
		await expectAccessibleStep(page, "offer");
		await offer.click();
		await expect(
			dialog.getByRole("heading", { name: "Être prévenu si un créneau se libère plus tôt" }),
		).toBeVisible();
		await expectAccessibleStep(page, "form");

		// Nothing filled, nothing chosen: each error is on its field.
		for (const half of [/^Matin/, /^Après-midi/]) {
			await dialog.getByRole("checkbox", { name: half }).click({ force: true });
		}
		await dialog.getByRole("button", { name: "Recevoir mon code" }).click();
		const email = dialog.getByLabel("Adresse e-mail");
		await expect(email).toBeFocused();
		await expect(email).toHaveAttribute("aria-invalid", "true");
		await expect(
			dialog.getByRole("group", { name: "Moments de la journée qui vous conviennent" }),
		).toHaveAccessibleDescription("Cochez le matin, l’après-midi ou les deux.");
		await expectAccessibleStep(page, "errors");
		await dialog.getByRole("checkbox", { name: /^Matin/ }).click({ force: true });

		const joinedWith = await joinWaitingList(page, who.email);
		// The address is not proved yet: nobody waits.
		expect((await waiting(organizationId))?.entries).toBe(0);
		await expectAccessibleStep(page, "code");
		await confirmAddress(page);
		await expect(
			dialog.getByRole("heading", { name: "Vous êtes sur la liste d’attente" }),
		).toBeVisible();
		await expectAccessibleStep(page, "done");
		await context.close();

		// The practice sees one person, not who, and cancels the appointment.
		await owner.goto("/fr/pro/agenda");
		const list = owner.getByRole("region", { name: "Liste d’attente" });
		await expect(list.getByText("1 personne")).toBeVisible();
		expect(await owner.content()).not.toContain(who.email);
		for (const width of [390, 1280]) {
			await owner.setViewportSize({ width, height: 900 });
			await expect(list).toBeVisible();
			await expectNoAxeViolations(owner);
			await capture(owner, `waitlist-agenda-${width}`, list);
		}
		const entry = owner.getByRole("gridcell", { name: /Alexis Fictif.*Confirmé/ });
		await pageAgendaUntil(owner, entry, { next: "Semaine suivante", max: 2 });
		await entry.first().click();
		const appointment = owner.getByRole("dialog");
		await appointment.getByRole("button", { name: "Annuler le rendez-vous" }).click();
		await appointment.getByRole("button", { name: "Annuler le rendez-vous" }).click();
		await expect(appointment).toHaveCount(0);
		await waitForEmail(request, booked.email, /annulé par le cabinet/);

		runJobs();
		const alert = await waitForEmail(request, who.email, /Un horaire s’est libéré/);
		expect(alert.text).toContain("10:00");
		expect(alert.text).toContain("D’autres personnes de la liste d’attente");
		expect(alert.text).not.toContain(who.email);
		const link = alert.text.match(/https?:\/\/\S+agenda=\S+/)?.[0] ?? "";
		expect(new URL(link).searchParams.get("creneau")).toBe(practiceTime(DAY, 10).toISOString());

		// The email opens the panel on that slot, and booking goes through its usual steps.
		const back = await visitorPage(browser);
		await back.page.goto(link);
		const again = panel(back.page);
		await expect(again.locator('[role="gridcell"][aria-selected="true"]')).toHaveAccessibleName(
			/10:00/,
		);
		await again.getByRole("button", { name: "Continuer" }).click();
		await fillDetails(back.page, who);
		await again.getByRole("button", { name: "Recevoir mon code" }).click();
		await expect(again.getByRole("heading", { name: "Saisissez votre code" })).toBeVisible({
			timeout: 20_000,
		});
		// The code that joined the list is already in this inbox: wait for the one of the appointment.
		const confirmation = await waitForEmail(
			request,
			who.email,
			new RegExp(`^(?!.*${joinedWith}).*code`, "i"),
		);
		await again
			.getByLabel("Code à 6 chiffres")
			.fill(confirmation.subject.match(/\d{6}/)?.[0] ?? "");
		await again.getByRole("button", { name: "Confirmer le rendez-vous" }).click();
		await expect(again.getByRole("heading", { name: /confirmé/i })).toBeVisible();
		expect(await waiting(organizationId)).toEqual({ entries: 0, ended: { booked: 1 } });

		// Somebody else registers, then leaves from the link of the email: a page, then a button.
		const leaving = patient("waitlist-leaves");
		await openPanel(back.page, PRACTITIONER.slug);
		await again.getByRole("button", { name: OFFER }).click();
		await joinWaitingList(back.page, leaving.email);
		await confirmAddress(back.page);
		const joined = await waitForEmail(request, leaving.email, /Vous êtes sur la liste d’attente/);
		const leave = joined.text.match(/https?:\/\/\S+liste-attente\S+/)?.[0] ?? "";
		const opened = await back.page.goto(leave);
		expect(opened?.headers()["referrer-policy"]).toBe("no-referrer");
		expect(opened?.headers()["cache-control"]).toContain("no-store");
		await expect(
			back.page.getByRole("heading", { level: 1, name: "Quitter la liste d’attente ?" }),
		).toBeVisible();
		expect((await waiting(organizationId))?.entries).toBe(1);
		await expectAccessibleStep(back.page, "leave");
		await back.page.getByRole("button", { name: "Quitter la liste d’attente" }).click();
		await expect(
			back.page.getByRole("heading", { level: 1, name: "Vous n’êtes plus sur la liste d’attente" }),
		).toBeVisible();
		await expectAccessibleStep(back.page, "left");
		expect(await waiting(organizationId)).toEqual({
			entries: 0,
			ended: { booked: 1, withdrawn: 1 },
		});
		// An altered link says so, and does nothing.
		await back.page.goto(`${WITHDRAWAL}?token=incomplet`);
		await expect(
			back.page.getByRole("heading", { level: 1, name: "Ce lien ne fonctionne pas" }),
		).toBeVisible();
		await expectAccessibleStep(back.page, "invalid");
		await back.context.close();
	});
});

test("nothing of it shows where the feature is off", async ({ page, request }) => {
	// The switch of the agenda stays on in the database: the flag alone decides.
	await seedAgenda(request, null, true);
	for (const path of [WITHDRAWAL, "/fr-en/rdv/liste-attente"]) {
		expect((await page.goto(path))?.status(), path).toBe(404);
	}
	expect((await request.get("/api/waitlist/withdraw")).status()).toBe(404);
	expect((await request.post("/api/waitlist/withdraw")).status()).toBe(404);
	await ownClientAddress(page);
	await openPanel(page, PRACTITIONER.slug);
	await expect(
		panel(page).locator('[role="gridcell"][aria-label]:not([aria-disabled])').first(),
	).toBeVisible();
	await expect(panel(page).getByRole("button", { name: OFFER })).toHaveCount(0);
	await resetPractitioner(PRACTITIONER.rpps);
});
