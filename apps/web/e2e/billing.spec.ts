import { type ChildProcess, spawn } from "node:child_process";
import { expect, type Page, test } from "@playwright/test";
import {
	FAKE_KEY,
	FAKE_PLANS,
	FAKE_WEBHOOK_SECRET,
	type FakeSubscription,
	signature,
	stripeServer,
} from "../src/test/fake-stripe";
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
import { resetPractitioner, testDb } from "./pro";

/*
 * Paid services (docs/billing.md). They are off on the servers of playwright.config.ts, as by
 * default. A server of its own has them on, against a Stripe of this file's: it answers on this
 * machine, and the browser never leaves for its pages, answered here too. A fictitious doctor sees
 * the plans, subscribes, sets a cap that the usage reaches, misses a payment and opens the portal.
 * axe on every state, light and dark, at desktop and phone width.
 */

const DOCTOR = { rpps: "19999991607", name: "Anne Essaici" };
const BILLING = "/fr/pro/facturation";

test("paid services do not exist unless they are turned on", async ({ request }) => {
	for (const prefix of ["/fr", "/fr-en"]) {
		const page = await request.get(`${prefix}/pro/facturation`, { maxRedirects: 0 });
		expect(page.status(), prefix).toBe(404);
	}
	const webhook = await request.post("/api/billing/webhook", { data: { id: "evt_1" } });
	expect(webhook.status()).toBe(404);
});

test.describe("with the feature on", () => {
	// Beyond the ports the other specs' own servers take.
	const port = Number(process.env.E2E_PORT ?? 3100) + 30;
	const origin = `http://localhost:${port}`;
	let server: ChildProcess | undefined;
	let stripe: Awaited<ReturnType<typeof stripeServer>> | undefined;
	let doctor: Person | undefined;

	test.describe.configure({ mode: "serial" });
	test.use({ baseURL: origin });

	const ourStripe = () => {
		if (!stripe) throw new Error("The fake Stripe starts before the tests");
		return stripe;
	};
	const region = (page: Page, name: string) => main(page).getByRole("region", { name });

	/** The practice and what it paid for: a customer outlives its practice until the job runs. */
	async function reset() {
		await resetPractitioner(DOCTOR.rpps);
		const sql = testDb();
		try {
			await sql`DELETE FROM billing.customers WHERE organization_id IS NULL`;
		} finally {
			await sql.end();
		}
	}

	test.beforeAll(async () => {
		stripe = await stripeServer();
		// In a group of its own, stopped as one: `bun run` starts the server as its child.
		server = spawn("bun", ["run", "start", "--port", String(port)], {
			env: {
				...process.env,
				...E2E_BOOKING_ENV,
				SKIP_ENV_VALIDATION: "1",
				TRUSTED_PROXY_COUNT: "1",
				// The account is opened on this server: its emails go to Mailpit, without STARTTLS.
				SMTP_ALLOW_INSECURE: "true",
				APP_URL: origin,
				BETTER_AUTH_URL: origin,
				// Same build as the first server: no page of this one on the disk (notifications-env.ts).
				CACHE_DISK_MIN_FREE_MB: "10000000",
				FEATURE_BILLING: "true",
				STRIPE_SECRET_KEY: FAKE_KEY,
				STRIPE_WEBHOOK_SECRET: FAKE_WEBHOOK_SECRET,
				STRIPE_TEST_URL: stripe.url,
				BILLING_PLANS: FAKE_PLANS,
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
		await doctor?.context.close();
		doctor = undefined;
		await stripe?.close();
		await reset();
	});

	test("the owner sees what is sold, and what stays free, then subscribes", async ({
		browser,
		request,
	}) => {
		test.setTimeout(180_000);
		await reset();
		doctor = await openAccount(browser, request, { name: DOCTOR.name, baseURL: origin });
		const { page, account } = doctor;
		await claimPage(DOCTOR, account.email);
		// Stripe's hosted pages, answered here: the browser asks nothing of the network.
		await page.route(/^https:\/\/(checkout|billing)\.stripe\.test\//, (route) =>
			route.fulfill({ contentType: "text/html", body: "<h1>Stripe</h1>" }),
		);

		const fake = ourStripe();
		fake.interfere(() => 500);
		await page.goto("/fr/pro/tableau-de-bord");
		await page
			.getByRole("navigation", { name: "Espace praticien" })
			.getByRole("link", { name: "Services payants" })
			.click();
		await expect(page.getByRole("heading", { level: 1, name: "Services payants" })).toBeVisible();
		await expect(
			main(page).getByText(/^Les prix ne peuvent pas être lus chez Stripe/),
		).toBeVisible();
		await expect(main(page).getByRole("button", { name: "S’abonner sur Stripe" })).toHaveCount(0);
		await expectAccessible(page, "billing-unread");

		fake.interfere(() => null);
		await page.reload();
		const offers = region(page, "S’abonner");
		// Two plans are sold, the third is closed.
		await expect(offers.getByRole("heading", { level: 3 })).toHaveCount(2);
		await expect(offers.getByText(/^10,00\s€ par mois, hors taxes$/)).toBeVisible();
		await expect(offers.getByText(/^De 1 à 10\s: inclus$/).first()).toBeVisible();
		await expect(offers.getByText(/^Au-delà de 10\s: 0,10\s€ l’unité$/).first()).toBeVisible();
		await expect(
			main(page).getByText(/^Apercura ne vend ni place dans les résultats/),
		).toBeVisible();
		await expectAccessible(page, "billing-offers");

		await offers.getByRole("button", { name: "S’abonner sur Stripe" }).first().click();
		await expect(page).toHaveURL("https://checkout.stripe.test/cs_1");
		const checkout = fake.requests.find(
			({ method, path }) => method === "POST" && path === "/v1/checkout/sessions",
		);
		expect(checkout?.params.get("line_items[0][price]")).toBe("price_fixed");
		const back = checkout?.params.get("success_url") ?? "";
		expect(back).toBe(`${origin}${BILLING}?retour=abonnement`);

		// Back before Stripe knows of the payment, then after.
		await page.goto(back);
		await expect(main(page).getByText(/^Stripe n’a pas encore confirmé/)).toBeVisible();
		await expectAccessible(page, "billing-waiting");
		const now = Math.floor(Date.now() / 1000);
		const paid: FakeSubscription = {
			id: "sub_e2e",
			customer: checkout?.params.get("customer") ?? "",
			status: "active",
			prices: ["price_fixed", "price_sms"],
			start: now - 86_400,
			end: now + 29 * 86_400,
			cancelAt: null,
		};
		fake.subscriptions.push(paid);
		await page.reload();
		await expect(main(page).getByText("Votre abonnement est actif.")).toBeVisible();
		await expect(region(page, "S’abonner")).toHaveCount(0);
		await expect(
			region(page, "Consommation de la période").getByText("Aucun plafond"),
		).toBeVisible();
		await expectAccessible(page, "billing-subscribed");
	});

	test("the cap is set, and the page says when the usage reaches it", async () => {
		test.setTimeout(120_000);
		const page = pageOf(doctor);
		const sql = testDb();
		try {
			// Ten message parts are included, the next two cost ten cents each.
			await sql`
				INSERT INTO billing.usage (customer_id, kind, quantity, idempotency_key, occurred_at)
				SELECT customer_id, 'sms', 12, 'sms:e2e', now() FROM billing.subscriptions
				WHERE id = 'sub_e2e'
			`;
		} finally {
			await sql.end();
		}
		await page.goto(BILLING);
		const usage = region(page, "Consommation de la période");
		await expect(usage.getByText(/^12 segments, 0,20\s€$/)).toBeVisible();

		const cap = region(page, "Plafond de dépense");
		await cap.getByText("Arrêter à un montant").click();
		const amount = cap.getByRole("textbox", { name: "Montant maximal par période, en euros" });
		await amount.fill("20000");
		await cap.getByRole("button", { name: "Enregistrer le plafond" }).click();
		await expectFieldError(amount, "Saisissez un montant entre 0 et 10");
		await expect(amount).toBeFocused();
		await expectAccessible(page, "billing-cap-error");

		await amount.fill("0,20");
		await cap.getByRole("button", { name: "Enregistrer le plafond" }).click();
		await expect(cap.getByText("Le plafond est enregistré.")).toBeVisible();
		await expect(usage.getByText("Votre plafond de dépense est atteint")).toBeVisible();
		await expectAccessible(page, "billing-cap-reached");

		await cap.getByText("Aucune limite").click();
		await cap.getByRole("button", { name: "Enregistrer le plafond" }).click();
		await expect(usage.getByText("Votre plafond de dépense est atteint")).toHaveCount(0);
	});

	test("a failed payment is said, and the portal opens", async ({ request }) => {
		test.setTimeout(120_000);
		const page = pageOf(doctor);
		const fake = ourStripe();
		const [paid] = fake.subscriptions;
		if (!paid) throw new Error("The subscription is made by the first test");
		paid.status = "past_due";
		const event = JSON.stringify({
			id: `evt_${Date.now()}`,
			type: "customer.subscription.updated",
			data: { object: { id: paid.id, object: "subscription", customer: paid.customer } },
		});
		const send = (header: string) =>
			request.post("/api/billing/webhook", {
				data: Buffer.from(event),
				headers: { "content-type": "application/json", "stripe-signature": header },
			});
		expect((await send(signature(event, Date.now(), "whsec_forged"))).status()).toBe(400);
		expect((await send(signature(event, Date.now()))).status()).toBe(200);
		// The event is handled once its answer has left.
		await expect(async () => {
			await page.goto(BILLING);
			await expect(main(page).getByText("Le dernier paiement a échoué")).toBeVisible({
				timeout: 2_000,
			});
		}).toPass({ timeout: 30_000 });
		await expect(region(page, "Consommation de la période")).toBeVisible();
		await expectAccessible(page, "billing-past-due");

		await main(page).getByRole("button", { name: "Ouvrir mon espace sur Stripe" }).click();
		await expect(page).toHaveURL("https://billing.stripe.test/p");
	});

	test("nothing of it exists outside France", async ({ request }) => {
		for (const path of ["/de/pro/facturation", "/be-fr/pro/facturation"]) {
			expect((await request.get(path, { maxRedirects: 0 })).status(), path).toBe(404);
		}
	});
});
