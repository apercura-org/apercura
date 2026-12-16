import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { ownClientAddress } from "./booking-helpers";
import { createProAccount, resetPractitioner, testDb } from "./pro";

/*
 * No console errors on the practitioner space and the admin pages, signed in (#242): no
 * hydration mismatch, no failed resource, no uncaught exception. The browser runs in a time zone
 * no server runs in, so a date formatted in the server's zone on one side and in the browser's on
 * the other shows up as a mismatch. Fictitious practitioner only.
 */

/**
 * A French page, claimed here by a practice the accounts below belong to (the editor, the
 * statistics and the share kit show it, and the other markets' pages a page of another market),
 * with one removal request, one error report and one contact request (the queues list dates).
 */
const QUEUED = { rpps: "19999991128" };

/** UTC+14: never the zone of the server, whatever the machine running the suite. */
const BROWSER_TIME_ZONE = "Pacific/Kiritimati";

/**
 * The routes, a few per account: each page prefetches the practitioner space's links, rendered on
 * the server, and one account's API calls are limited to 300 a minute.
 */
const ROUTE_GROUPS = [
	[
		"/fr/pro/tableau-de-bord",
		"/fr/pro/page",
		"/fr/pro/horaires",
		"/fr/pro/revendiquer",
		"/fr/pro/statistiques",
		"/fr/pro/partager",
		"/fr/pro/aujourdhui",
	],
	[
		"/fr/pro/agenda",
		"/fr/pro/equipe",
		"/fr/pro/securite",
		"/fr/pro/admin/revendications",
		"/fr/pro/admin/signalements",
		"/fr/pro/admin/contacts",
		"/fr/pro/admin/chiffres",
		"/fr/pro/admin/demandes-api",
		"/fr/pro/admin/opposition-demarchage",
	],
	[
		"/ie/pro/tableau-de-bord",
		"/ie/pro/page",
		"/ie/pro/horaires",
		"/ie/pro/admin/signalements",
		"/ie/pro/admin/contacts",
		"/gb/pro/page",
		"/at/pro/page",
	],
];

// In order, on one worker: the tests share the claimed page and its queued requests.
test.describe.configure({ mode: "default" });

const organization = randomUUID();

test.beforeAll(async () => {
	// As the import left it: no owner, no request (an earlier run may have stopped half-way).
	await resetPractitioner(QUEUED.rpps);
	const sql = testDb();
	try {
		await sql.begin(async (tx) => {
			await tx`
				INSERT INTO directory.organization (id, name, slug)
				VALUES (${organization}, 'Console check practice', ${`console-check-${organization}`})
			`;
			// As a verified claim leaves it.
			const [row] = await tx<{ id: number }[]>`
				UPDATE directory.practitioners SET claim_status = 'claimed', owner_org_id = ${organization}
				WHERE national_id = ${QUEUED.rpps} RETURNING id
			`;
			if (!row)
				throw new Error(`No synthetic practitioner ${QUEUED.rpps}: import the fixtures first`);
			await tx`SELECT directory.refresh_practitioner(${[row.id]}::integer[])`;
			// The queues list only the metadata: the encrypted fields are never read here.
			await tx`
				INSERT INTO directory.removal_requests (id, practitioner_id, contact_enc, locale)
				VALUES (${randomUUID()}, ${row.id}, 'enc:v1:e2e', 'fr')
			`;
			await tx`
				INSERT INTO directory.reports (id, practitioner_id, kind, content_enc)
				VALUES (${randomUUID()}, ${row.id}, 'wrong_info', 'enc:v1:e2e')
			`;
			await tx`
				INSERT INTO directory.practitioner_contact_requests (id, practitioner_id, content_enc, locale)
				VALUES (${randomUUID()}, ${row.id}, 'enc:v1:e2e', 'fr')
			`;
		});
	} finally {
		await sql.end();
	}
});

test.afterAll(async () => {
	// The practice, its members and the queued requests go.
	await resetPractitioner(QUEUED.rpps);
});

/** Makes the account an owner of the practice that claimed the page. */
async function joinPractice(email: string) {
	const sql = testDb();
	try {
		await sql`
			INSERT INTO directory.member (id, organization_id, user_id, role)
			SELECT ${randomUUID()}, ${organization}, id, 'owner' FROM directory."user" WHERE email = ${email}
		`;
	} finally {
		await sql.end();
	}
}

for (const [index, routes] of ROUTE_GROUPS.entries()) {
	test(`no console error on the practitioner space and the admin pages (${index + 1}/${ROUTE_GROUPS.length})`, async ({
		browser,
		request,
		baseURL,
	}) => {
		test.setTimeout(60_000 + routes.length * 15_000);
		const context = await browser.newContext({ timezoneId: BROWSER_TIME_ZONE });
		const page = await context.newPage();
		// Its own client address: these sign-ins never spend the other specs' sign-in limit.
		await ownClientAddress(page);
		const account = await createProAccount(page, request, {
			name: "Console Check",
			baseURL: baseURL as string,
			platformAdmin: true,
		});
		await joinPractice(account.email);
		let errors: string[] = [];
		page.on("console", (message) => {
			if (message.type() !== "error") return;
			const where = message.location().url;
			errors.push(where ? `${message.text()} (${where})` : message.text());
		});
		page.on("pageerror", (error) => errors.push(`pageerror: ${error.message}`));
		page.on("response", (response) => {
			if (response.status() >= 400) errors.push(`${response.status()} ${response.url()}`);
		});
		// Every route is visited, and each one's errors are reported apart (soft assertions).
		for (const path of routes) {
			await test.step(path, async () => {
				errors = [];
				const response = await page.goto(path);
				expect.soft(response?.ok(), `${path} answered ${response?.status()}`).toBe(true);
				// Signed in and allowed: the page itself, not a redirect to the sign-in or the dashboard.
				expect.soft(new URL(page.url()).pathname, path).toBe(path);
				await expect.soft(page.locator("main h1:visible")).toBeVisible();
				// Hydration, the queries and the prefetches of the links in view are done.
				await page.waitForLoadState("networkidle");
				expect.soft(errors, `console errors on ${path}`).toEqual([]);
			});
		}
		await context.close();
	});
}
