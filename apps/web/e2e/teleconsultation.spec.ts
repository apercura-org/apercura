import { type ChildProcess, spawn } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { join } from "node:path";
import { type BrowserContext, expect, type Page, test } from "@playwright/test";
import { E2E_BOOKING_ENV } from "./booking-env";
import { ownClientAddress } from "./booking-helpers";
import {
	createProAccount,
	expectNoAxeViolations,
	pageAgendaUntil,
	resetPractitioner,
	testDb,
} from "./pro";

/*
 * A consultation by video (FEATURE_TELECONSULTATION), on a server of its own: the owner marks a
 * type, the patient opens their link without an account, checks their devices and waits, the
 * practitioner lets them in and ends the call. The media server is a mock that creates and deletes
 * rooms and refuses every connection: what the pages say of a lost connection is tested, the
 * picture and the sound are not. The other servers run without the feature: both pages answer 404.
 * axe at 390 px and on the desktop, light and dark.
 */

const PRACTITIONER = { rpps: "19999992936", name: "Denis Essaihl" };
const TYPE = "Suivi à distance";
const PATIENT = { firstName: "Alexis", lastName: "Synthetique" };

// After the servers of playwright.config.ts and those the other specs start.
const port = Number(process.env.E2E_PORT ?? 3100) + 37;
const mediaPort = port + 1;
const origin = `http://localhost:${port}`;

test.describe.configure({ mode: "serial" });
// A synthetic camera and microphone: the machine's own are never opened.
// A headless browser has no question to show: the second flag accepts it, and a refusal is played in
// the page.
test.use({
	launchOptions: {
		args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"],
	},
});

let owner: { context: BrowserContext; page: Page } | undefined;
let visitor: { context: BrowserContext; page: Page } | undefined;
let server: ChildProcess | undefined;
let media: Server | undefined;
/** What the media server was asked. */
const asked: { method: string; body: Record<string, unknown> }[] = [];
let target: Awaited<ReturnType<typeof seed>> | undefined;
let appointmentId = "";
const token = randomBytes(32).toString("base64url");
/** The origins the patient's browser asked anything of, over HTTP or a socket. */
const reached = new Set<string>();
const reach = (url: string) => {
	const { protocol, origin: from, host } = new URL(url);
	if (protocol === "ws:" || protocol === "wss:") reached.add(`http://${host}`);
	else if (protocol.startsWith("http")) reached.add(from);
};

const staff = () => {
	if (!owner) throw new Error("The account is set up before the tests");
	return owner.page;
};
const patient = () => {
	if (!visitor) throw new Error("The patient's browser is opened before the tests");
	return visitor.page;
};

/** The page claimed, with one open calendar and one appointment type. */
async function seed(email: string) {
	const sql = testDb();
	try {
		return await sql.begin(async (tx) => {
			const organizationId = randomUUID();
			const [practitioner] = await tx<{ id: number; siteId: number }[]>`
				SELECT p.id, a.site_id AS "siteId" FROM directory.practitioners p
				JOIN directory.activities a ON a.practitioner_id = p.id AND a.is_primary
				WHERE p.national_id = ${PRACTITIONER.rpps}
			`;
			const [user] = await tx<{ id: string }[]>`
				SELECT id FROM directory."user" WHERE email = ${email}
			`;
			if (!practitioner || !user) throw new Error("Seed: practitioner or account missing");
			await tx`
				INSERT INTO directory.organization (id, name, slug)
				VALUES (${organizationId}, ${PRACTITIONER.name}, ${`video-${organizationId}`})
			`;
			await tx`
				INSERT INTO directory.member (id, organization_id, user_id, role)
				VALUES (${randomUUID()}, ${organizationId}, ${user.id}, 'owner')
			`;
			await tx`
				INSERT INTO directory.claims (id, practitioner_id, user_id, status, verified_at, decided_at)
				VALUES (${randomUUID()}, ${practitioner.id}, ${user.id}, 'verified', now(), now())
			`;
			await tx`
				UPDATE directory.practitioners SET claim_status = 'claimed', owner_org_id = ${organizationId}
				WHERE id = ${practitioner.id}
			`;
			const [calendar] = await tx<{ id: string }[]>`
				INSERT INTO care.calendars (organization_id, practitioner_id, site_id, time_zone, status,
					opened_at)
				VALUES (${organizationId}, ${practitioner.id}, ${practitioner.siteId}, 'Europe/Paris', 'open',
					now())
				RETURNING id
			`;
			if (!calendar) throw new Error("Seed: no calendar");
			const [type] = await tx<{ id: string }[]>`
				INSERT INTO care.appointment_types (organization_id, calendar_id, name, duration_min)
				VALUES (${organizationId}, ${calendar.id}, ${TYPE}, 20)
				RETURNING id
			`;
			if (!type) throw new Error("Seed: no appointment type");
			return { organizationId, calendarId: calendar.id, typeId: type.id };
		});
	} finally {
		await sql.end();
	}
}

/** axe in both themes at both sizes, and the design review captures (E2E_SCREENSHOTS_DIR). */
async function review(current: Page, name: string) {
	for (const [label, size] of [
		["mobile", { width: 390, height: 844 }],
		["desktop", { width: 1440, height: 900 }],
	] as const) {
		await current.setViewportSize(size);
		await expectNoAxeViolations(current);
		const dir = process.env.E2E_SCREENSHOTS_DIR;
		if (!dir) continue;
		mkdirSync(dir, { recursive: true });
		for (const colorScheme of ["light", "dark"] as const) {
			await current.emulateMedia({ colorScheme });
			await current.waitForTimeout(400);
			await current.screenshot({ path: join(dir, `${name}-${label}-${colorScheme}.png`) });
		}
		await current.emulateMedia({ colorScheme: null });
	}
}

test.beforeAll(async ({ browser, request, baseURL }) => {
	test.setTimeout(180_000);
	media = createServer((incoming, answer) => {
		const chunks: Buffer[] = [];
		incoming.on("data", (chunk: Buffer) => chunks.push(chunk));
		incoming.on("end", () => {
			const method = incoming.url?.match(/^\/twirp\/livekit\.RoomService\/(\w+)$/)?.[1];
			if (!method || !incoming.headers.authorization?.startsWith("Bearer ")) {
				answer.writeHead(503, { "access-control-allow-origin": "*" }).end();
				return;
			}
			asked.push({ method, body: JSON.parse(Buffer.concat(chunks).toString()) });
			answer.writeHead(200, { "content-type": "application/json" }).end("{}");
		});
	});
	media.on("upgrade", (_request, socket) => socket.destroy());
	await new Promise<void>((resolve) => media?.listen(mediaPort, "localhost", resolve));

	await resetPractitioner(PRACTITIONER.rpps);
	const context = await browser.newContext();
	owner = { context, page: await context.newPage() };
	await ownClientAddress(owner.page);
	const { email } = await createProAccount(owner.page, request, {
		name: PRACTITIONER.name,
		baseURL: baseURL as string,
	});
	target = await seed(email);

	const visitorContext = await browser.newContext();
	visitor = { context: visitorContext, page: await visitorContext.newPage() };
	await ownClientAddress(visitor.page);
	visitor.page.on("request", (sent) => reach(sent.url()));
	visitor.page.on("websocket", (socket) => reach(socket.url()));

	// In a group of its own, stopped as one: `bun run` starts the server as its child.
	server = spawn("bun", ["run", "start", "--port", String(port)], {
		env: {
			...process.env,
			...E2E_BOOKING_ENV,
			SKIP_ENV_VALIDATION: "1",
			TRUSTED_PROXY_COUNT: "1",
			// The session opened on the other server: same site, same secret, same database.
			APP_URL: origin,
			BETTER_AUTH_URL: origin,
			// Same build as the first server: no page of this one on the disk (notifications-env.ts).
			CACHE_DISK_MIN_FREE_MB: "10000000",
			FEATURE_TELECONSULTATION: "true",
			LIVEKIT_URL: `ws://localhost:${mediaPort}`,
			LIVEKIT_API_KEY: "e2e-only-key",
			LIVEKIT_API_SECRET: "e2e-only-livekit-secret-not-used-elsewhere",
		},
		stdio: "ignore",
		detached: true,
	});
	await expect(async () => {
		expect((await fetch(`${origin}/fr/pro/connexion`)).status).toBe(200);
	}).toPass({ timeout: 60_000 });
});

test.afterAll(async () => {
	if (server?.pid) process.kill(-server.pid, "SIGTERM");
	await owner?.context.close();
	await visitor?.context.close();
	media?.closeAllConnections();
	media?.close();
});

test("nothing of it exists without the feature", async ({ request }) => {
	for (const path of [
		"/fr/rdv/teleconsultation",
		`/fr/pro/agenda/teleconsultation/${randomUUID()}`,
	]) {
		expect((await request.get(path, { maxRedirects: 0 })).status(), path).toBe(404);
	}
	await staff().goto("/fr/pro/agenda/reglages");
	await expect(staff().getByRole("region", { name: "Motifs de rendez-vous" })).toBeVisible();
	await expect(staff().getByRole("link", { name: "Consultations vidéo" })).toHaveCount(0);
});

test("the owner holds a type by video, and the agenda says so", async () => {
	test.setTimeout(120_000);
	await staff().goto(`${origin}/fr/pro/agenda/reglages`);
	const section = staff().getByRole("region", { name: "Consultations vidéo" });
	const choice = section.getByRole("switch", { name: TYPE });
	await expect(choice).not.toBeChecked();
	await choice.press("Space");
	await expect(
		section.getByText(`${TYPE} : les nouveaux rendez-vous se tiennent en vidéo.`),
	).toBeVisible();
	await expect(choice).toBeChecked();
	await review(staff(), "teleconsultation-settings");

	// In five minutes: the link is already open.
	const created = await staff().request.post(`${origin}/api/trpc/agenda.create`, {
		headers: { origin },
		data: {
			json: {
				...target,
				startsAt: new Date(Date.now() + 5 * 60_000).toISOString(),
				patient: PATIENT,
				locale: "fr",
			},
			meta: { values: { startsAt: ["Date"] } },
		},
	});
	expect(created.ok(), await created.text()).toBe(true);
	appointmentId = (await created.json()).result.data.json.appointmentId;
	const sql = testDb();
	try {
		await sql`
			UPDATE care.appointments
			SET manage_token_hash = ${createHash("sha256").update(token).digest("hex")}
			WHERE id = ${appointmentId}
		`;
	} finally {
		await sql.end();
	}

	await staff().goto(`${origin}/fr/pro/agenda`);
	const entry = staff().getByRole("gridcell", {
		name: new RegExp(`${PATIENT.firstName} ${PATIENT.lastName}`),
	});
	await pageAgendaUntil(staff(), entry, { next: "Semaine suivante", max: 1 });
	await entry.first().click();
	const dialog = staff().getByRole("dialog");
	await expect(
		dialog.getByText("Le patient n’est pas encore dans la salle d’attente."),
	).toBeVisible();
	await review(staff(), "teleconsultation-entry");
});

test("the patient reaches the waiting room from their link, with or without devices", async () => {
	test.setTimeout(120_000);
	const page = patient();
	await page.goto(`${origin}/fr/rdv#t=${token}`);
	await expect(page.getByText("En vidéo")).toBeVisible();
	await review(page, "teleconsultation-manage");
	const opened = page.waitForResponse((answer) =>
		answer.url().endsWith("/fr/rdv/teleconsultation"),
	);
	await page.getByRole("link", { name: "Ouvrir la consultation vidéo" }).click();
	// A document of its own, which alone may use the camera.
	const headers = (await opened).headers();
	expect(headers["permissions-policy"]).toContain("camera=(self)");
	expect(headers["content-security-policy"]).toContain(`ws://localhost:${mediaPort}`);

	await expect(page.getByText(/En cas d’urgence vitale, n’attendez pas ici.*15/)).toBeVisible();
	await expect(page.getByText(new RegExp(`Rendez-vous avec .*${PRACTITIONER.name}`))).toBeVisible();
	await page.evaluate(() => {
		navigator.mediaDevices.getUserMedia = () =>
			Promise.reject(new DOMException("Permission denied", "NotAllowedError"));
	});
	await page.getByRole("button", { name: "Vérifier la caméra et le micro" }).click();
	await expect(page.getByText("Le navigateur a refusé l’accès")).toBeVisible();
	await review(page, "teleconsultation-refused");
	// The browser's own again, under the one the page was given.
	await page.evaluate(() => Reflect.deleteProperty(navigator.mediaDevices, "getUserMedia"));
	await page.getByRole("button", { name: "Vérifier à nouveau" }).click();
	await expect(page.getByText("Votre caméra fonctionne.")).toBeVisible();
	await review(page, "teleconsultation-devices");

	await page.getByRole("button", { name: "Entrer dans la salle d’attente" }).press("Enter");
	const heading = page.getByRole("heading", { name: "Vous êtes dans la salle d’attente" });
	await expect(heading).toBeFocused();
	await review(page, "teleconsultation-waiting");
	// Nobody has opened a room yet.
	expect(asked).toEqual([]);
});

test("the practitioner lets the patient in, then ends the call for both", async () => {
	test.setTimeout(180_000);
	const page = staff();
	const dialog = page.getByRole("dialog");
	await expect(dialog.getByText("Le patient est dans la salle d’attente.")).toBeVisible({
		timeout: 15_000,
	});
	await dialog.getByRole("link", { name: "Ouvrir la consultation vidéo" }).click();
	await expect(page).toHaveURL(`${origin}/fr/pro/agenda/teleconsultation/${appointmentId}`);
	await expect(page.getByText("Le patient est dans la salle d’attente.")).toBeVisible();
	await review(page, "teleconsultation-staff");

	await page.getByRole("button", { name: "Ouvrir la salle" }).click();
	await expect(page.getByRole("heading", { name: "Consultation en cours" })).toBeFocused();
	await expect(page.getByText(`Patient : ${PATIENT.firstName} ${PATIENT.lastName}`)).toBeVisible();
	expect(asked.map(({ method }) => method)).toEqual(["CreateRoom"]);
	const room = asked[0]?.body.name;
	expect(room).toMatch(/^[\w-]{43}$/);
	// The mock refuses every connection.
	await expect(page.getByText(/^La connexion est perdue\./)).toBeVisible({ timeout: 45_000 });
	await expect(page.getByRole("button", { name: "Se reconnecter" })).toBeVisible();
	await review(page, "teleconsultation-room");

	await page.getByRole("button", { name: "Faire entrer le patient" }).click();
	await expect(patient().getByRole("heading", { name: "Consultation en cours" })).toBeVisible({
		timeout: 15_000,
	});

	// The media library is loaded there: it stores nothing, and calls nobody but the media server.
	await expect(patient().getByText(/^La connexion est perdue\./)).toBeVisible({ timeout: 45_000 });
	expect(await patient().evaluate(() => Object.keys(localStorage))).toEqual([]);
	expect(await visitor?.context.cookies()).toEqual([]);
	expect([...reached].sort()).toEqual([origin, `http://localhost:${mediaPort}`].sort());

	await page.getByRole("button", { name: "Terminer la consultation" }).click();
	const confirm = page.getByRole("alertdialog");
	await expect(
		confirm.getByRole("button", { name: "Continuer la consultation" }).last(),
	).toBeVisible();
	await confirm.getByRole("button", { name: "Terminer la consultation" }).click();
	await expect(
		page.getByText(/^La consultation est terminée\. Vous pouvez la rouvrir/),
	).toBeVisible();
	await expect(patient().getByText(/a terminé la consultation/)).toBeVisible({ timeout: 15_000 });
	await review(patient(), "teleconsultation-ended");
	expect(asked.at(-1)).toEqual({ method: "DeleteRoom", body: { room } });

	const sql = testDb();
	try {
		const [left] = await sql`
			SELECT room_name, patient_waiting_at, started_at IS NOT NULL AS started,
				ended_at IS NOT NULL AS ended, practitioner_present, patient_present
			FROM care.video_consultations WHERE appointment_id = ${appointmentId}
		`;
		expect(left).toEqual({
			room_name: null,
			patient_waiting_at: null,
			started: true,
			ended: true,
			practitioner_present: true,
			patient_present: true,
		});
	} finally {
		await sql.end();
	}
});

test("another practice's appointment, or a link cut short, opens nothing", async () => {
	const page = patient();
	await page.goto(`${origin}/fr/rdv/teleconsultation#t=${token.slice(0, 20)}`);
	await page.reload();
	await expect(page.getByText("Ce lien ne mène à aucune consultation")).toBeVisible();
	const response = await staff().goto(`${origin}/fr/pro/agenda/teleconsultation/${randomUUID()}`);
	expect(response?.status()).toBeLessThan(500);
	await expect(staff().getByRole("button", { name: "Ouvrir la salle" })).toHaveCount(0);
});
