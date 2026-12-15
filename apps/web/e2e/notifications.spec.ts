import { execFileSync } from "node:child_process";
import { createECDH, randomBytes, randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { capture } from "./booking-helpers";
import { waitForEmail } from "./mailpit";
import { NOTIFICATIONS_URL } from "./notifications-env";
import { createProAccount, expectNoAxeViolations, resetPractitioner, testDb } from "./pro";

/*
 * Notifications of the practitioner space, on the second server where they are on
 * (e2e/notifications-env.ts), and their absence on the one every other spec uses. No push service
 * is called: the browser's side of the subscription is replaced, and the job runs without the
 * VAPID keys (what it sends is covered by src/server/notifications). Synthetic data only.
 */

const PRACTITIONER = { rpps: "19999990146" };
const PAGE = "/fr/pro/notifications";
const UNSUBSCRIBE = `${PAGE}/desabonnement`;

test.describe.configure({ mode: "serial" });

/** Both widths, both themes, and no sideways scroll: what every new page must hold. */
async function expectAccessible(page: Page, name: string, section?: Locator) {
	for (const [label, width, height] of [
		["mobile", 390, 844],
		["desktop", 1280, 900],
	] as const) {
		await page.setViewportSize({ width, height });
		await expectNoAxeViolations(page);
		expect(
			await page.evaluate(
				() => document.documentElement.scrollWidth - document.documentElement.clientWidth,
			),
			`${name} at ${width} px`,
		).toBe(0);
		for (const colorScheme of ["light", "dark"] as const) {
			await page.emulateMedia({ colorScheme });
			await capture(page, `${name}-${label}-${colorScheme}`);
			if (section) await capture(page, `${name}-section-${label}-${colorScheme}`, section);
		}
		await page.emulateMedia({ colorScheme: null });
	}
}

/** The browser's push subscription, without the push service behind it. */
async function standInForPushService(page: Page) {
	const ecdh = createECDH("prime256v1");
	const subscription = {
		endpoint: `https://updates.push.services.mozilla.com/wpush/v2/${randomUUID()}`,
		keys: {
			p256dh: ecdh.generateKeys().toString("base64url"),
			auth: randomBytes(16).toString("base64url"),
		},
	};
	await page.addInitScript((keys) => {
		const KEY = "e2e-push-subscription";
		const stored = () =>
			sessionStorage.getItem(KEY) === null
				? null
				: {
						endpoint: keys.endpoint,
						options: { applicationServerKey: null },
						toJSON: () => keys,
						unsubscribe: async () => {
							sessionStorage.removeItem(KEY);
							return true;
						},
					};
		Object.defineProperty(Notification, "permission", { get: () => "granted" });
		Notification.requestPermission = async () => "granted";
		Object.assign(PushManager.prototype, {
			getSubscription: async () => stored(),
			subscribe: async () => {
				sessionStorage.setItem(KEY, "on");
				return stored();
			},
		});
	}, subscription);
}

/** What `jobs:tick` does every five minutes, for the notifications alone. */
function runJob() {
	execFileSync("bun", ["run", "jobs:tick", "notifications"], {
		cwd: fileURLToPath(new URL("..", import.meta.url)),
		env: {
			...process.env,
			APP_URL: NOTIFICATIONS_URL,
			FEATURE_NOTIFICATIONS: "true",
			SMTP_ALLOW_INSECURE: "true",
			SKIP_ENV_VALIDATION: "1",
		},
		stdio: "inherit",
	});
}

test("nothing of it exists where the feature is off", async ({ page, request }) => {
	for (const path of [PAGE, UNSUBSCRIBE, "/fr-en/pro/notifications"]) {
		expect((await page.goto(path))?.status(), path).toBe(404);
	}
	for (const path of ["/pro-sw.js", "/pro.webmanifest", "/api/notifications/unsubscribe"]) {
		expect((await request.get(path)).status(), path).toBe(404);
	}
	expect((await request.post("/api/notifications/unsubscribe")).status()).toBe(404);
});

test.describe("with the feature on", () => {
	test.use({ baseURL: NOTIFICATIONS_URL });

	test("a decision shows in the bell and on the page, choices hold, and the email's link needs a button", async ({
		page,
		browser,
		request,
		baseURL,
	}) => {
		test.setTimeout(240_000);
		const origin = baseURL as string;
		const practitionerId = await resetPractitioner(PRACTITIONER.rpps);
		const account = await createProAccount(page, request, { name: "Noa Exemple", baseURL: origin });

		// Signed in, the server where the feature is off shows no bell. (Cookies ignore the port.)
		const off = await page.context().newPage();
		await off.goto(`${test.info().project.use.baseURL}/fr/pro/tableau-de-bord`);
		await expect(off.getByRole("heading", { level: 1 })).toBeVisible();
		await expect(off.getByRole("link", { name: /^Notifications/ })).toHaveCount(0);
		await off.close();

		await standInForPushService(page);
		const violations: string[] = [];
		page.on("console", (message) => {
			if (/Content.Security.Policy/i.test(message.text())) violations.push(message.text());
		});
		await page.goto("/fr/pro/tableau-de-bord");
		await page.getByRole("link", { name: "Notifications, aucune non lue" }).click();
		await expect(page).toHaveURL(`${origin}${PAGE}`);
		await expect(page.getByText("Aucune notification pour l’instant")).toBeVisible();
		await expectAccessible(page, "notifications-empty");

		// The choices hold after a reload.
		const accountTopic = page.getByRole("group", { name: "Votre compte" });
		const byEmail = accountTopic.getByRole("switch", { name: /Par e-mail/ });
		const onDevices = accountTopic.getByRole("switch", { name: "Sur vos appareils" });
		await expect(byEmail).not.toBeChecked();
		await expect(onDevices).toBeChecked();
		await accountTopic.getByText(/Par e-mail/).click();
		await expect(page.getByText("Choix enregistré.")).toBeVisible();
		await accountTopic.getByText("Sur vos appareils").click();
		await expect(onDevices).not.toBeChecked();
		await expect
			.poll(async () => {
				await page.reload();
				return [await byEmail.isChecked(), await onDevices.isChecked()];
			})
			.toEqual([true, false]);

		// This device: on, listed, kept after a reload, then off.
		await page.getByRole("button", { name: "Activer les notifications sur cet appareil" }).click();
		await expect(page.getByText("Cet appareil affiche vos notifications.")).toBeVisible();
		expect(
			await page.evaluate(async () =>
				(await navigator.serviceWorker.getRegistrations()).map(({ scope }) => scope),
			),
		).toEqual([`${origin}/fr/pro/`]);
		await page.reload();
		const turnOff = page.getByRole("button", {
			name: "Désactiver les notifications sur cet appareil",
		});
		await expect(turnOff).toBeVisible();

		// An administrator refuses a claim; its own account is told nothing.
		const claimId = randomUUID();
		const sql = testDb();
		try {
			await sql`
				INSERT INTO directory.claims (id, practitioner_id, user_id, status)
				SELECT ${claimId}, ${practitionerId}, id, 'in_review'
				FROM directory."user" WHERE email = ${account.email}
			`;
		} finally {
			await sql.end();
		}
		const adminContext = await browser.newContext({ baseURL: origin });
		const admin = await adminContext.newPage();
		await createProAccount(admin, adminContext.request, {
			name: "Exemple Relectrice",
			baseURL: origin,
			platformAdmin: true,
		});
		await admin.goto(`/fr/pro/admin/revendications/${claimId}`);
		await admin.getByLabel(/Motif/).fill("Motif synthétique, jamais repris ailleurs");
		await admin.getByRole("button", { name: "Refuser", exact: true }).click();
		await expect(admin).toHaveURL(/\/pro\/admin\/revendications$/);
		await expect(admin.getByRole("link", { name: "Notifications, aucune non lue" })).toBeVisible();
		await adminContext.close();

		await page.goto("/fr/pro/tableau-de-bord");
		const bell = page.getByRole("link", { name: "Notifications, 1 non lue" });
		await expect(bell).toBeVisible();
		await bell.click();
		const entry = page.getByRole("link", { name: "Votre revendication n’a pas été acceptée" });
		await expect(entry).toHaveAttribute("href", `/fr/pro/revendiquer/${claimId}`);
		await expect(page.getByText("Motif synthétique")).toHaveCount(0);
		await expectAccessible(
			page,
			"notifications",
			page.getByRole("heading", { name: "Cet appareil", exact: true }),
		);

		// The email, sent while it is still unread; the link of its footer only shows a button.
		runJob();
		const { text } = await waitForEmail(request, account.email, /revendication n’a pas été/);
		const link = text.match(/http\S+\/desabonnement\?token=\S+/)?.[0] ?? "";
		expect(link.startsWith(`${origin}${UNSUBSCRIBE}`)).toBe(true);

		await page.getByRole("button", { name: /^Marquer comme lue/ }).click();
		await expect(page.getByRole("link", { name: "Notifications, aucune non lue" })).toBeVisible();

		const visitor = await browser.newContext({ baseURL: origin });
		const reader = await visitor.newPage();
		await reader.goto(link);
		await expect(reader.getByRole("heading", { name: "Arrêter ces e-mails ?" })).toBeVisible();
		await expectAccessible(reader, "unsubscribe");
		// Opening the link, or the mail client's address with a GET, changes nothing.
		const oneClick = `/api/notifications/unsubscribe${new URL(link).search}`;
		expect((await visitor.request.get(oneClick)).url()).toContain(UNSUBSCRIBE);
		await page.reload();
		await expect(byEmail).toBeChecked();
		await reader.getByRole("button", { name: "Arrêter ces e-mails" }).click();
		await expect(reader.getByRole("heading", { name: "Ces e-mails sont arrêtés" })).toBeVisible();
		await expectAccessible(reader, "unsubscribe-done");
		await page.reload();
		await expect(byEmail).not.toBeChecked();
		await expect(onDevices).not.toBeChecked();

		// One click from a mail client: no cookie, no page (RFC 8058).
		const posted = await visitor.request.post(oneClick, {
			form: { "List-Unsubscribe": "One-Click" },
		});
		expect(posted.status()).toBe(200);
		expect(await posted.text()).toBe("");
		await reader.goto(`${UNSUBSCRIBE}?token=altered`);
		await expect(reader.getByRole("heading", { name: "Ce lien ne fonctionne pas" })).toBeVisible();
		await expectAccessible(reader, "unsubscribe-invalid");
		expect(await visitor.cookies()).toEqual([]);
		await visitor.close();

		// Off, and on again in the same page: its worker only goes once the page has left.
		const turnOn = page.getByRole("button", {
			name: "Activer les notifications sur cet appareil",
		});
		await turnOff.click();
		await turnOn.click();
		await turnOff.click();
		await expect(turnOn).toBeVisible();
		await expect(page.getByRole("button", { name: /^Retirer/ })).toHaveCount(0);
		await page.goto("/fr");
		await expect
			.poll(() =>
				page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length),
			)
			.toBe(0);
		expect(violations).toEqual([]);
		await resetPractitioner(PRACTITIONER.rpps);
	});

	test("the service worker shows what it is sent and caches nothing", async ({ page, request }) => {
		const worker = await request.get("/pro-sw.js");
		expect(worker.headers()).toMatchObject({
			"content-type": "text/javascript; charset=utf-8",
			"cache-control": "no-cache",
		});
		const text = await worker.text();
		expect(text.match(/addEventListener\("([a-z]+)"/g)).toEqual([
			'addEventListener("push"',
			'addEventListener("notificationclick"',
		]);
		const manifest = await request.get("/pro.webmanifest?locale=fr");
		expect(await manifest.json()).toMatchObject({ display: "standalone" });
		// No public page registers it.
		await page.goto("/fr");
		expect(
			await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length),
		).toBe(0);
	});
});
