import { execFile } from "node:child_process";
import { createHmac, randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { type APIRequestContext, type Browser, expect, type Page, test } from "@playwright/test";
import { axeViolations } from "./axe";
import { E2E_BOOKING_ENV } from "./booking-env";
import {
	addDays,
	capture,
	fillDetails,
	manageLink,
	openPanel,
	ownClientAddress,
	panel,
	patient,
	pickFirstSlot,
	practiceDay,
	readCode,
} from "./booking-helpers";
import { E2E_SMS_ENV, NOTIFICATIONS_URL, SMS_GATEWAY_PORT } from "./notifications-env";
import { createProAccount, expectNoAxeViolations, resetPractitioner, testDb } from "./pro";
import { revalidate } from "./revalidate";

/*
 * Reminders by text message, on the second server where they are on (e2e/notifications-env.ts): a
 * practice turns them on, a patient ticks the box, the job hands one message to the gateway (this
 * file, listening on a local port) and its signed report shows in the settings; another patient
 * changes their mind from the appointment's page. Then their absence on the server every other spec
 * uses. Synthetic data only, and no message is ever sent.
 */

const PRACTITIONER = {
	rpps: "19999991227",
	slug: "claire-essaiaw-19999991227",
	name: "Claire Essaiaw",
};
const DAY = addDays(practiceDay(new Date()), 3);
const BOX = /^Me le rappeler par SMS 24/;

test.describe.configure({ mode: "serial" });

/** The page claimed by the account, with an open agenda of one hour. */
async function seedAgenda(request: APIRequestContext, ownerEmail: string | null, sms: boolean) {
	await resetPractitioner(PRACTITIONER.rpps);
	const sql = testDb();
	const organizationId = `e2e-sms-${randomUUID().slice(0, 8)}`;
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
			if (sms) {
				await tx`
					INSERT INTO care.sms_settings (organization_id, enabled, monthly_cap)
					VALUES (${organizationId}, true, 500)
				`;
			}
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

/** The practitioner's site is in Paris; any of these zones has daylight when the tests run. */
const ZONES = [
	"Europe/Paris",
	"America/Guadeloupe",
	"Indian/Reunion",
	"Pacific/Noumea",
	"Pacific/Tahiti",
];

const hourIn = (timeZone: string) =>
	Number(
		new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", hourCycle: "h23" }).format(
			new Date(),
		),
	);

/**
 * Brings every appointment of the practice to the moment its reminder is due: booked two days ago,
 * for tomorrow. Nothing leaves at night, so the practice moves where it is day now.
 */
async function bringNearer(organizationId: string) {
	const zone = ZONES.find((candidate) => hourIn(candidate) >= 8 && hourIn(candidate) < 19);
	if (!zone) throw new Error("No time zone in daylight");
	const sql = testDb();
	try {
		await sql.begin(async (tx) => {
			await tx`
				UPDATE care.calendars SET time_zone = ${zone} WHERE organization_id = ${organizationId}
			`;
			await tx`
				UPDATE care.appointments a SET
					booked_at = now() - interval '2 days',
					starts_at = a.starts_at + d.shift, ends_at = a.ends_at + d.shift,
					occupied_from = a.occupied_from + d.shift, occupied_until = a.occupied_until + d.shift
				FROM (
					SELECT date_trunc('minute', now()) + interval '22 hours' - min(starts_at) AS shift
					FROM care.appointments WHERE organization_id = ${organizationId}
				) d
				WHERE a.organization_id = ${organizationId}
			`;
		});
	} finally {
		await sql.end();
	}
}

/**
 * What `jobs:tick` does every five minutes, for the text messages. Not `execFileSync`: the gateway
 * the job calls is in this process, which must stay free to answer.
 */
async function runJob() {
	await promisify(execFile)("bun", ["run", "jobs:tick", "sms"], {
		cwd: fileURLToPath(new URL("..", import.meta.url)),
		env: {
			...process.env,
			...E2E_BOOKING_ENV,
			...E2E_SMS_ENV,
			APP_URL: NOTIFICATIONS_URL,
			SKIP_ENV_VALIDATION: "1",
		},
	});
}

const sign = (timestamp: string, body: string) =>
	createHmac("sha256", E2E_SMS_ENV.SMS_GATEWAY_SECRET).update(`${timestamp}.${body}`).digest("hex");

interface Received {
	to: string;
	text: string;
	reference: string;
}

/** A gateway that checks the signature, as docs/sms.md asks, and keeps what it took. */
async function startGateway(received: Received[]): Promise<Server> {
	const server = createServer((request, response) => {
		const chunks: Buffer[] = [];
		request.on("data", (chunk: Buffer) => chunks.push(chunk));
		request.on("end", () => {
			const body = Buffer.concat(chunks).toString("utf8");
			const timestamp = String(request.headers["x-apercura-timestamp"]);
			if (request.headers["x-apercura-signature"] !== sign(timestamp, body)) {
				response.writeHead(401).end();
				return;
			}
			received.push(JSON.parse(body) as Received);
			response.writeHead(200, { "Content-Type": "application/json" });
			response.end(JSON.stringify({ id: `e2e-${received.length}` }));
		});
	});
	await new Promise<void>((resolve, reject) => {
		server.once("error", reject);
		server.listen(SMS_GATEWAY_PORT, "127.0.0.1", resolve);
	});
	return server;
}

async function expectAccessible(page: Page, name: string) {
	for (const [label, width, height] of [
		["desktop", 1280, 900],
		["mobile", 390, 844],
	] as const) {
		await page.setViewportSize({ width, height });
		for (const colorScheme of ["light", "dark"] as const) {
			await page.emulateMedia({ colorScheme });
			expect(await axeViolations(page), `${name}, ${width} px, ${colorScheme}`).toEqual([]);
			await capture(page, `sms-${name}-${label}-${colorScheme}`);
		}
		await page.emulateMedia({ colorScheme: null });
		expect(
			await page.evaluate(
				() => document.documentElement.scrollWidth - document.documentElement.clientWidth,
			),
			`${name} at ${width} px`,
		).toBeLessThanOrEqual(0);
	}
}

/** Up to the details of the patient, with a time chosen. */
async function openDetails(page: Page) {
	await openPanel(page, PRACTITIONER.slug);
	await pickFirstSlot(page);
	await panel(page).getByRole("button", { name: "Continuer" }).click();
	await expect(panel(page).getByLabel("Prénom")).toBeVisible();
}

async function confirmBooking(page: Page, email: string) {
	const dialog = panel(page);
	await dialog.getByRole("button", { name: "Recevoir mon code" }).click();
	await expect(dialog.getByRole("heading", { name: "Saisissez votre code" })).toBeVisible({
		timeout: 20_000,
	});
	await dialog.getByLabel("Code à 6 chiffres").fill(await readCode(page.request, email));
	await dialog.getByRole("button", { name: "Confirmer le rendez-vous" }).click();
	await expect(dialog.getByRole("heading", { name: /confirmé/i })).toBeVisible();
}

async function visitorPage(browser: Browser) {
	const context = await browser.newContext({ baseURL: NOTIFICATIONS_URL });
	const page = await context.newPage();
	await ownClientAddress(page);
	return { context, page };
}

test.describe("with the feature on", () => {
	test.use({ baseURL: NOTIFICATIONS_URL });

	test("a patient who asked for it gets one text message, another changes their mind", async ({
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
		const organizationId = await seedAgenda(request, account.email, false);

		// Off until the owner turns it on; a cap out of bounds is refused on its field.
		await owner.goto("/fr/pro/agenda/reglages");
		const settings = owner.getByRole("region", { name: "Rappels par SMS" });
		const offered = settings.getByRole("switch", { name: "Proposer un rappel par SMS" });
		await expect(offered).not.toBeChecked();
		await expect(settings.getByText(/RDV/)).toContainText(PRACTITIONER.name);
		await offered.click({ force: true });
		const cap = settings.getByLabel("Nombre maximal de segments par mois");
		await cap.fill("0");
		await settings.getByRole("button", { name: "Enregistrer" }).click();
		await expect(cap).toBeFocused();
		await expect(cap).toHaveAttribute("aria-invalid", "true");
		await expect(cap).toHaveAccessibleDescription(/Indiquez un nombre entier entre 1 et 500/);
		await expectNoAxeViolations(owner);
		await cap.fill("200");
		await settings.getByRole("button", { name: "Enregistrer" }).click();
		await expect(settings.getByText("Vos modifications sont enregistrées.")).toBeVisible();
		for (const width of [390, 1280]) {
			await owner.setViewportSize({ width, height: 844 });
			await expectNoAxeViolations(owner);
			await capture(owner, `sms-settings-${width}`, settings);
		}

		// The box shows with a mobile number only, and is never ticked in advance.
		const first = await visitorPage(browser);
		const who = patient("sms");
		await openDetails(first.page);
		const box = panel(first.page).getByRole("checkbox", { name: BOX });
		await expect(box).toHaveCount(0);
		await fillDetails(first.page, { ...who, phone: "01 23 45 67 89" });
		await expect(box).toHaveCount(0);
		const phone = panel(first.page).getByLabel("Téléphone mobile ou fixe");
		await phone.fill(who.phone);
		await expect(box).not.toBeChecked();
		await expect(box).toHaveAccessibleDescription(/^Facultatif\. Un seul message/);
		await expectAccessible(first.page, "box");
		await box.click({ force: true });
		await expect(box).toBeChecked();
		// The tick holds while a digit is corrected, and the form asks for the whole number.
		await phone.press("End");
		await phone.press("Backspace");
		await expect(box).toBeChecked();
		await panel(first.page).getByRole("button", { name: "Recevoir mon code" }).click();
		await expect(phone).toBeFocused();
		await expect(phone).toHaveAccessibleDescription(/Indiquez un numéro de mobile français/);
		await expectAccessible(first.page, "box-error");
		await phone.press("End");
		await phone.press("8");
		await expect(box).toBeChecked();
		// A complete landline takes the box away, and with it what was ticked for another number.
		await phone.fill("01 23 45 67 89");
		await expect(box).toHaveCount(0);
		await phone.fill(who.phone);
		await expect(box).not.toBeChecked();
		await box.click({ force: true });
		await confirmBooking(first.page, who.email);
		await first.context.close();

		// Another patient ticks it, then stops it from the link of the confirmation email.
		const second = await visitorPage(browser);
		const other = patient("sms-declined");
		await openDetails(second.page);
		await fillDetails(second.page, other);
		await panel(second.page).getByRole("checkbox", { name: BOX }).click({ force: true });
		await confirmBooking(second.page, other.email);
		const link = await manageLink(request, other.email);
		await second.page.goto(link.path);
		const reminder = second.page.getByRole("region", { name: "Rappel par SMS" });
		await expect(reminder).toBeVisible();
		await expectAccessible(second.page, "manage");
		await reminder.getByRole("button", { name: "Ne plus recevoir le SMS" }).click();
		await expect(
			second.page.getByText("Vous ne recevrez pas de SMS pour ce rendez-vous."),
		).toBeVisible();
		await expect(reminder).toHaveCount(0);
		await expectAccessible(second.page, "declined");
		await second.context.close();

		// The job runs twice: one message, to the patient who still wants it.
		await bringNearer(organizationId);
		const received: Received[] = [];
		const gateway = await startGateway(received);
		try {
			await runJob();
			await runJob();
		} finally {
			await new Promise((resolve) => gateway.close(resolve));
		}
		expect(received).toHaveLength(1);
		const [message] = received;
		expect(message?.to).toBe("+33612345678");
		expect(message?.text).toContain(PRACTITIONER.name);
		expect(message?.text).toMatch(/\/rdv#t=[A-Za-z0-9_-]{43}$/);
		expect(message?.text).not.toContain(who.lastName);
		expect(message?.text).not.toContain("Consultation");

		// Its delivery report counts only with the right signature.
		const body = JSON.stringify({ reference: message?.reference, status: "undelivered" });
		const timestamp = String(Math.floor(Date.now() / 1000));
		const report = (signature: string) =>
			request.post("/api/sms/report", {
				data: Buffer.from(body),
				headers: {
					"content-type": "application/json",
					"x-apercura-timestamp": timestamp,
					"x-apercura-signature": signature,
				},
			});
		expect((await report("0".repeat(64))).status()).toBe(401);
		expect((await report(sign(timestamp, body))).status()).toBe(200);
		await owner.reload();
		const counted = (label: string) =>
			settings.locator("dl > div").filter({ hasText: label }).locator("dd");
		await expect(counted("Messages envoyés")).toHaveText("1");
		await expect(counted("Segments décomptés")).toHaveText("1 sur 200");
		await expect(counted("Messages non remis")).toHaveText("1");
	});
});

test("nothing of it shows where the feature is off", async ({ page, request }) => {
	// The practice's choice stays in the database: the flag alone decides.
	await seedAgenda(request, null, true);
	expect((await request.get("/api/sms/report")).status()).toBe(404);
	expect((await request.post("/api/sms/report")).status()).toBe(404);
	await ownClientAddress(page);
	await openDetails(page);
	await fillDetails(page, patient("sms-off"));
	await expect(panel(page).getByLabel("Téléphone mobile ou fixe")).toHaveValue("06 12 34 56 78");
	await expect(panel(page).getByRole("checkbox", { name: BOX })).toHaveCount(0);
	await resetPractitioner(PRACTITIONER.rpps);
});
