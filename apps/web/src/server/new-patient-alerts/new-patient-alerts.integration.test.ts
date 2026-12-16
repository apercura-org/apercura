/**
 * The alerts about new patients against a real, migrated database (DATABASE_URL_TEST): an address
 * proved before anything is sent, which statements are news and how far away, one message a day,
 * no page told twice in 60 days, and what is left of an address once it stops or time runs out.
 * Synthetic data only. Skipped when the variable is unset; CI runs it in the `migrations` job.
 */
import { randomBytes, randomUUID } from "node:crypto";
import { createDb, type Database } from "@apercura/db";
import {
	newPatientAlertPages,
	newPatientAlertRecipients,
	newPatientAlerts,
	organization,
	practitionerProfiles,
} from "@apercura/db/schema";
import { solveChallenge } from "altcha-lib";
import { deriveKey as sha } from "altcha-lib/algorithms/sha";
import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { RenderedMail } from "~/server/booking/mail-content";
import { configureMailTransport, PermanentMailError } from "~/server/booking/outbox-worker";
import { createProofChallenge, encodeProof } from "~/server/booking/proof";
import { isolatedDatabase } from "~/test/isolated-database";
import { createCallerFactory, createTRPCRouter } from "~/trpc/init";
import { newPatientAlertsRouter } from "~/trpc/routers/new-patient-alerts";
import { alertToken, readAlertToken } from "./address";
import { peopleAskingNear } from "./counts";
import { runNewPatientAlerts } from "./job";
import { alertPlace } from "./places";
import { alertsOf } from "./service";

const url = process.env.DATABASE_URL_TEST;

process.env.ENCRYPTION_KEYS = `1:${randomBytes(32).toString("base64")}`;
process.env.ENCRYPTION_ACTIVE_KEY = "1";
process.env.BLIND_INDEX_KEY = randomBytes(32).toString("base64");
process.env.ALTCHA_HMAC_KEY = randomBytes(32).toString("base64");
process.env.APP_URL = "https://apercura.example";
process.env.MAIL_FROM = "Apercura <no-reply@apercura.example>";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const START = Date.parse("2027-03-01T10:00:00Z");

const shared = vi.hoisted(() => ({ db: null as unknown }));
// The route of the signed link opens the app's own pool: here, the database of this file.
vi.mock("~/server/db", () => ({ getDb: () => shared.db }));
vi.mock("next/server", () => ({ connection: async () => {} }));

const createCaller = createCallerFactory(
	createTRPCRouter({ newPatientAlerts: newPatientAlertsRouter }),
);

describe.skipIf(!url)("alerts about new patients (database)", { timeout: 30_000 }, () => {
	let db: Database;
	// A database of its own: the job reads every statement and every alert.
	const isolated = isolatedDatabase("new_patient_alerts");
	/** One clock for the services, the job and the route, which reads the real one. */
	const clock = {
		get now() {
			return Date.now();
		},
		set now(ms: number) {
			vi.setSystemTime(ms);
		},
	};
	const mails: RenderedMail[] = [];
	const deferred: Promise<unknown>[] = [];
	let failMail: Error | null = null;
	let counter = 0;

	const transport = async (mail: RenderedMail) => {
		if (failMail) throw failMail;
		mails.push(mail);
	};
	const to = (email: string) => mails.filter((mail) => mail.to[0] === email);
	const run = () => runNewPatientAlerts(db, clock.now, { transport });

	async function proof() {
		const challenge = await createProofChallenge(
			{ algorithm: "SHA-256", cost: 1, counterMin: 1, counterMax: 30, ttlSeconds: 600 },
			clock.now,
		);
		const solution = await solveChallenge({ challenge, deriveKey: sha });
		if (!solution) throw new Error("Proof of work not solved");
		return encodeProof(challenge, solution);
	}

	async function town(name: string, kind = "commune", code?: string) {
		counter += 1;
		const [place] = await db.$client<{ id: number }[]>`
			INSERT INTO directory.places (country, kind, code, name, slug, department_code, centroid)
			VALUES ('FR', ${kind}, ${code ?? `A${counter}`}, ${name}, ${`town-${counter}`}, '69',
				ST_SetSRID(ST_MakePoint(${4 + counter * 0.00001}, 45.75), 4326)::geography)
			RETURNING id
		`;
		return place?.id ?? 0;
	}

	/** A published, owned page whose practice is `meters` away from the centre of `placeId`. */
	async function practitioner(
		placeId: number,
		{ meters = 1_000, listingSlug = "sage-femme" }: { meters?: number; listingSlug?: string } = {},
	) {
		counter += 1;
		const label = `alert-${counter}`;
		const lastName = `Exemple${String(counter).padStart(4, "0")}`;
		const sql = db.$client;
		await db.insert(organization).values({ id: label, name: lastName, slug: label });
		const [person] = await sql<{ id: number }[]>`
			INSERT INTO directory.practitioners (country, national_id, first_name, last_name,
				first_name_source, last_name_source, profession_code, listing_slug, slug,
				primary_place_id, claim_status, owner_org_id, status)
			VALUES ('FR', ${`TEST${counter}`}, 'Alex', ${lastName}, 'ALEX', ${lastName}, '50',
				${listingSlug}, ${label}, ${placeId}, 'claimed', ${label}, 'active')
			RETURNING id
		`;
		const id = person?.id ?? 0;
		const [site] = await sql<{ id: number }[]>`
			INSERT INTO directory.sites (source, source_key, kind, name, address_line, postcode,
				place_id, country_code, location)
			SELECT 'owner', ${label}, 'office', 'Cabinet', '1 rue de l’Exemple', '99999', c.id, 'FR',
				ST_Project(c.centroid, ${meters}::double precision, radians(90))
			FROM directory.places c WHERE c.id = ${placeId}
			RETURNING id
		`;
		const siteId = site?.id ?? 0;
		await sql`
			INSERT INTO directory.activities (practitioner_id, site_id, source, source_key,
				practice_kind, is_primary)
			VALUES (${id}, ${siteId}, 'owner', ${label}, 'office', true)
		`;
		await db.insert(practitionerProfiles).values({
			practitionerId: id,
			fees: { items: [{ label: "Consultation", amount: 30 }] },
			paymentMethods: ["card"],
			publishedAt: new Date(clock.now),
		});
		return { id, siteId, lastName, slug: label };
	}
	type Practitioner = Awaited<ReturnType<typeof practitioner>>;

	/** What the owner states at that moment, as their form writes it. */
	const state = (of: Practitioner, status: string, asFamilyDoctor: boolean | null = null) =>
		db.$client`
			INSERT INTO directory.practitioner_new_patients (practitioner_id, site_id, status,
				as_family_doctor, confirmed_at)
			VALUES (${of.id}, ${of.siteId}, ${status}, ${asFamilyDoctor},
				${new Date(clock.now).toISOString()}::timestamptz)
			ON CONFLICT (practitioner_id, site_id) DO UPDATE SET status = excluded.status,
				as_family_doctor = excluded.as_family_doctor, confirmed_at = excluded.confirmed_at
		`;

	const newEmail = (label: string) => {
		counter += 1;
		return `${label}-${counter}@example.test`;
	};

	async function ask(
		email: string,
		placeId: number,
		values: { listingSlug?: string; radiusKm?: 10 | 20 | 50; altcha?: string } = {},
	) {
		const caller = createCaller({
			headers: new Headers(),
			db: () => db,
			getSession: async () => null,
			rateLimit: async () => true,
			resHeaders: new Headers(),
			defer: (task) => {
				deferred.push(task());
			},
			now: () => clock.now,
		});
		const answer = await caller.newPatientAlerts.ask({
			listingSlug: "sage-femme",
			placeId,
			radiusKm: 20,
			email,
			locale: "fr",
			altcha: values.altcha ?? (await proof()),
			...values,
		});
		await Promise.all(deferred.splice(0));
		return answer;
	}

	/** The token of the signed link of the last message to an address. */
	const tokenOf = (email: string) => {
		const link =
			to(email)
				.at(-1)
				?.text.match(/https:\/\/\S+\/gerer\?\S+/)?.[0] ?? "";
		return new URL(link).searchParams.get("token") ?? "";
	};
	const actionOf = (token: string) =>
		`https://apercura.example/api/new-patient-alerts?${new URLSearchParams({ locale: "fr", token })}`;
	/** Presses a button of the page the link opens, or a mail client's own. */
	async function press(token: string, fields: Record<string, string>) {
		const { POST } = await import("~/app/api/new-patient-alerts/route");
		return POST(
			new Request(actionOf(token), { method: "POST", body: new URLSearchParams(fields) }),
		);
	}
	const alertsFor = (token: string) =>
		alertsOf(db, readAlertToken(token) ?? randomUUID(), clock.now);

	/** An address with one confirmed alert. */
	async function follow(
		placeId: number,
		values: { listingSlug?: string; radiusKm?: 10 | 20 | 50; email?: string } = {},
	) {
		const { email = newEmail("follower"), ...asked } = values;
		await ask(email, placeId, asked);
		const token = tokenOf(email);
		const pending = (await alertsFor(token)).find((alert) => !alert.confirmed);
		const alertId = pending?.id ?? "";
		const answer = await press(token, { kind: "confirm", alertId });
		expect(answer.headers.get("location")).toContain("fait=confirm");
		mails.length = 0;
		return { email, token, alertId };
	}

	const recipients = () => db.select().from(newPatientAlertRecipients);

	beforeAll(async () => {
		const database = await isolated.create();
		db = createDb({ url: database, max: 10 });
		shared.db = db;
		configureMailTransport(transport);
	}, 60_000);

	beforeEach(async () => {
		vi.stubEnv("FEATURE_NEW_PATIENT_ALERTS", "true");
		vi.useFakeTimers({ toFake: ["Date"], now: START });
		failMail = null;
		mails.length = 0;
		await db.delete(newPatientAlertRecipients);
		await db.$client`DELETE FROM directory.practitioner_new_patients`;
		await db.$client`DELETE FROM care.new_patient_openings`;
	});

	afterEach(() => {
		vi.useRealTimers();
		vi.unstubAllEnvs();
	});

	afterAll(async () => {
		configureMailTransport(undefined);
		await db?.close();
		await isolated.drop();
	});

	it("writes to nobody before the button of the first email is pressed", async () => {
		const { GET } = await import("~/app/api/new-patient-alerts/route");
		const place = await town("Exempleville");
		const doctor = await practitioner(place);
		const email = newEmail("new");
		expect(await ask(email, place)).toEqual({ ok: true });
		expect(to(email).map((mail) => mail.subject)).toEqual([
			"Confirmez votre alerte sur les nouveaux patients",
		]);
		const token = tokenOf(email);

		// A mail scanner opens the link: nothing changes.
		const opened = await GET(new Request(actionOf(token)));
		expect(opened.status).toBe(303);
		expect(opened.headers.get("location")).toContain("/fr/alerte-nouveaux-patients/gerer?token=");
		expect(await alertsFor(token)).toMatchObject([{ confirmed: false, endsMs: null }]);
		await state(doctor, "open");
		expect((await run()).news).toMatchObject({ sent: 0 });

		// One more says yes just before the confirmation: no job has seen it.
		const justBefore = await practitioner(place);
		clock.now += MINUTE;
		await state(justBefore, "open");
		const [alert] = await alertsFor(token);
		await press(token, { kind: "confirm", alertId: alert?.id ?? "" });
		expect(await alertsFor(token)).toMatchObject([
			{ confirmed: true, renewable: false, endsMs: clock.now + 180 * DAY },
		]);
		// What already said yes when it was confirmed is on the pages: only what is new is sent.
		clock.now += MINUTE;
		expect((await run()).news).toMatchObject({ sent: 0 });
		const other = await practitioner(place, { meters: 2_000 });
		await state(other, "open");
		clock.now += MINUTE;
		expect((await run()).news).toEqual({ sent: 1, failed: 0, erased: 0 });
		const [, message] = to(email);
		expect(message?.subject).toBe(
			"Un professionnel près de chez vous accepte de nouveaux patients",
		);
		for (const said of [
			other.lastName,
			"Sage-femme · Exempleville",
			"Accepte de nouveaux patients · Indiqué le 1 mars 2027",
			`https://apercura.example/fr/praticien/${other.slug}`,
			"ni une recommandation ni un palmarès",
		]) {
			expect(message?.text.replace(/1er mars/, "1 mars"), said).toContain(said);
		}
		expect(message?.text).not.toContain(doctor.lastName);
		expect(message?.text).not.toContain(justBefore.lastName);
		expect(message?.text).not.toContain(email);
	});

	it("keeps an address encrypted, and erases one never confirmed after a day", async () => {
		const place = await town("Exempleville");
		const email = newEmail("never");
		await ask(email, place);
		const token = tokenOf(email);
		expect(JSON.stringify(await recipients())).not.toContain(email);
		clock.now = START + DAY - MINUTE;
		await run();
		expect(await recipients()).toHaveLength(1);
		clock.now = START + DAY;
		// Too late already, whenever the job comes.
		expect(await alertsFor(token)).toEqual([]);
		expect(await run()).toMatchObject({ unconfirmed: 1, erased: 1 });
		expect(await recipients()).toEqual([]);
	});

	it("tells of a practice at the distance asked, and of none beyond", async () => {
		const place = await town("Exempleville");
		const people = {
			10: await follow(place, { radiusKm: 10 }),
			20: await follow(place, { radiusKm: 20 }),
			50: await follow(place, { radiusKm: 50 }),
		};
		clock.now += MINUTE;
		const at: Record<number, Practitioner> = {};
		for (const meters of [9_999, 10_001, 19_999, 20_001, 49_999, 50_001]) {
			at[meters] = await practitioner(place, { meters });
			await state(at[meters], "open");
		}
		const elsewhere = await practitioner(place, { listingSlug: "chirurgien-dentiste" });
		await state(elsewhere, "open");
		await run();
		const named = (email: string) =>
			Object.entries(at)
				.filter(([, page]) => to(email)[0]?.text.includes(page.lastName))
				.map(([meters]) => Number(meters));
		expect(named(people[10].email)).toEqual([9_999]);
		expect(named(people[20].email)).toEqual([9_999, 10_001, 19_999]);
		expect(named(people[50].email)).toEqual([9_999, 10_001, 19_999, 20_001, 49_999]);
		expect(to(people[50].email)[0]?.text).not.toContain(elsewhere.lastName);
		// Nearest first, as the message says.
		const text = to(people[50].email)[0]?.text ?? "";
		const positions = [9_999, 10_001, 19_999, 20_001, 49_999].map((meters) =>
			text.indexOf(at[meters]?.lastName ?? "?"),
		);
		expect(positions).toEqual([...positions].sort((a, b) => a - b));
	});

	it("reads only what the public pages show: a yes, from its owner, where they receive", async () => {
		const place = await town("Exempleville");
		const { email } = await follow(place, { listingSlug: "medecin-generaliste" });
		clock.now += MINUTE;
		const doctor = () => practitioner(place, { listingSlug: "medecin-generaliste" });
		await state(await doctor(), "closed");
		await state(await doctor(), "waiting_list");
		await state(await doctor(), "open", false);
		const hidden = await doctor();
		await state(hidden, "open", true);
		await db.$client`UPDATE directory.activities SET hidden = true WHERE site_id = ${hidden.siteId}`;
		const draft = await doctor();
		await state(draft, "open", true);
		await db
			.update(practitionerProfiles)
			.set({ publishedAt: null })
			.where(eq(practitionerProfiles.practitionerId, draft.id));
		const withheld = await doctor();
		await state(withheld, "open", true);
		await db.$client`UPDATE directory.practitioners SET withheld_at = now() WHERE id = ${withheld.id}`;
		expect(await run()).toMatchObject({ openings: 0, news: { sent: 0 } });

		const family = await doctor();
		await state(family, "open", true);
		clock.now += MINUTE;
		await run();
		expect(to(email)).toHaveLength(1);
		expect(to(email)[0]?.text).toContain("y compris comme médecin traitant");
	});

	it("sends one message a day, with everything found since", async () => {
		const place = await town("Exempleville");
		const { email } = await follow(place);
		const [first, second, third] = [
			await practitioner(place),
			await practitioner(place),
			await practitioner(place),
		];
		clock.now += MINUTE;
		const sentAt = clock.now;
		await state(first, "open");
		await run();
		expect(to(email)).toHaveLength(1);
		clock.now += 5 * MINUTE;
		await state(second, "open");
		await run();
		clock.now += HOUR;
		await state(third, "open");
		await run();
		clock.now = sentAt + DAY - MINUTE;
		await run();
		expect(to(email)).toHaveLength(1);
		clock.now = sentAt + DAY;
		await run();
		expect(to(email)).toHaveLength(2);
		const text = to(email)[1]?.text ?? "";
		expect(text).toContain(second.lastName);
		expect(text).toContain(third.lastName);
		expect(text).not.toContain(first.lastName);
		// Nothing new: silence.
		clock.now += 2 * DAY;
		await run();
		expect(to(email)).toHaveLength(2);
	});

	it("does not tell twice of a page that changes its mind within 60 days", async () => {
		const place = await town("Exempleville");
		const { email } = await follow(place);
		const doctor = await practitioner(place);
		clock.now += MINUTE;
		const sentAt = clock.now;
		const flip = async () => {
			await state(doctor, "closed");
			await run();
			clock.now += MINUTE;
			await state(doctor, "open");
			await run();
		};
		await state(doctor, "open");
		await run();
		expect(to(email)).toHaveLength(1);
		// Confirmed again without a change: no news either.
		clock.now = sentAt + 10 * DAY;
		await state(doctor, "open");
		await run();
		clock.now = sentAt + 30 * DAY;
		await flip();
		clock.now = sentAt + 59 * DAY;
		await flip();
		expect(to(email)).toHaveLength(1);
		// Left out then, it is not told of late, when the 60 days are over: only a new change is.
		clock.now = sentAt + 61 * DAY;
		await run();
		expect(to(email)).toHaveLength(1);
		await flip();
		expect(to(email)).toHaveLength(2);
	});

	it("offers once to go on two weeks before the end, then erases the address", async () => {
		const place = await town("Exempleville");
		const silent = await follow(place);
		const going = await follow(place);
		clock.now = START + 166 * DAY - MINUTE;
		await run();
		expect(mails).toEqual([]);
		clock.now = START + 166 * DAY;
		expect((await run()).renewals).toMatchObject({ sent: 2 });
		expect(to(silent.email)[0]?.subject).toBe(
			"Votre alerte sur les nouveaux patients prend bientôt fin",
		);
		expect(to(silent.email)[0]?.text).toContain("28 août 2027");
		clock.now += 2 * DAY;
		await run();
		expect(mails).toHaveLength(2);

		expect(await alertsFor(going.token)).toMatchObject([{ renewable: true }]);
		await press(going.token, { kind: "renew", alertId: going.alertId });
		expect(await alertsFor(going.token)).toMatchObject([
			{ renewable: false, endsMs: clock.now + 180 * DAY },
		]);
		clock.now = START + 180 * DAY;
		// Nothing revives an alert that is over, even before the job deletes it.
		await press(silent.token, { kind: "renew", alertId: silent.alertId });
		expect(await run()).toMatchObject({ over: 1, erased: 1 });
		expect((await recipients()).map((row) => alertToken(row.id))).toEqual([going.token]);
	});

	it("changes the distance, stops one alert, and erases the address with the last", async () => {
		const place = await town("Exempleville");
		const other = await town("Autreville");
		const first = await follow(place, { radiusKm: 10 });
		clock.now += MINUTE;
		const second = await follow(other, { email: first.email });
		// One link for everything the address asked.
		expect(second.token).toBe(first.token);
		await press(first.token, { kind: "radius", alertId: first.alertId, radiusKm: "50" });
		expect((await alertsFor(first.token)).map((alert) => alert.radiusKm)).toEqual([50, 20]);
		const refused = await press(first.token, {
			kind: "radius",
			alertId: first.alertId,
			radiusKm: "500",
		});
		expect(refused.headers.get("location")).not.toContain("fait=");

		// A link opens its own alerts only, and a forged one nothing.
		const stranger = await follow(place);
		await press(stranger.token, { kind: "stop", alertId: first.alertId });
		const forged = first.token.replace(readAlertToken(first.token) ?? "", randomUUID());
		expect(readAlertToken(forged)).toBeNull();
		await press(forged, { kind: "stop_all" });
		expect(await alertsFor(first.token)).toHaveLength(2);

		await press(first.token, { kind: "stop", alertId: first.alertId });
		expect((await alertsFor(first.token)).map((alert) => alert.id)).toEqual([second.alertId]);
		await press(first.token, { kind: "stop", alertId: second.alertId });
		expect((await recipients()).map((row) => alertToken(row.id))).toEqual([stranger.token]);
	});

	it("stops everything with a mail client's own button", async () => {
		const place = await town("Exempleville");
		const { email, token } = await follow(place);
		const doctor = await practitioner(place);
		clock.now += MINUTE;
		await state(doctor, "open");
		await run();
		const headers = to(email)[0]?.headers ?? {};
		expect(headers["List-Unsubscribe"]).toBe(`<${actionOf(token)}>`);
		expect(headers["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");
		const oneClick = { "List-Unsubscribe": "One-Click" };
		expect((await press("not-a-token", oneClick)).status).toBe(400);
		expect((await press(token, oneClick)).status).toBe(200);
		// Nothing is left: not the address, what it asked, nor what it was told of.
		expect(await recipients()).toEqual([]);
		expect(await db.select().from(newPatientAlerts)).toEqual([]);
		expect(await db.select().from(newPatientAlertPages)).toEqual([]);
		expect((await press(token, oneClick)).status).toBe(200);
	});

	it("answers the same whatever the address asked before, and says it by email alone", async () => {
		const place = await town("Exempleville");
		const { email, token } = await follow(place, { radiusKm: 10 });
		// Somebody else types the address: what its owner confirmed does not move.
		expect(await ask(email, place, { radiusKm: 50 })).toEqual({ ok: true });
		expect(to(email).at(-1)?.subject).toBe(
			"Votre alerte sur les nouveaux patients est déjà active",
		);
		expect((await alertsFor(token)).map((alert) => alert.radiusKm)).toEqual([10]);
		for (let asked = 1; asked < 5; asked += 1) {
			await ask(email, await town(`Ville ${asked}`));
		}
		expect(await ask(email, await town("Ville de trop"))).toEqual({ ok: true });
		expect(to(email).at(-1)?.subject).toBe("Vous avez atteint le nombre d’alertes possible");
		expect(await alertsFor(token)).toHaveLength(5);
		// The same address, typed otherwise.
		await ask(` ${email.toUpperCase()} `, place);
		expect(await recipients()).toHaveLength(1);
	});

	it("refuses a request without a proof, a place or a kind of care it can serve", async () => {
		const place = await town("Exempleville");
		const department = await town("Exemple", "department", "01");
		const email = newEmail("refused");
		const code = (promise: Promise<unknown>) =>
			promise.then(
				() => "OK",
				(error: Error) => error.message,
			);
		expect(await code(ask(email, place, { altcha: "bm90LWEtcHJvb2Ytb2Ytd29yaw==" }))).toBe(
			"PROOF_REQUIRED",
		);
		expect(await code(ask("nobody", place))).toBe("INVALID_INPUT");
		expect(await code(ask(email, department))).toBe("NOT_FOUND");
		expect(await code(ask(email, 2_000_000_000))).toBe("NOT_FOUND");
		expect(await code(ask(email, place, { listingSlug: "pharmacie" }))).toBe("NOT_FOUND");
		expect(await recipients()).toEqual([]);
		expect(mails).toEqual([]);
	});

	it("asks around Paris from its department's page, the city's own", async () => {
		const city = await town("Paris", "commune", "75056");
		const department = await town("Paris", "department", "75");
		expect(await alertPlace(db, department)).toMatchObject({ id: city, code: "75056" });
	});

	it("tries again after a failure, and forgets an address that does not exist", async () => {
		const silence = vi.spyOn(console, "error").mockImplementation(() => {});
		const place = await town("Exempleville");
		const { email } = await follow(place);
		const doctor = await practitioner(place);
		clock.now += MINUTE;
		await state(doctor, "open");
		failMail = new Error(`421 try later <${email}>`);
		expect((await run()).news).toEqual({ sent: 0, failed: 1, erased: 0 });
		// The failure is logged without the address.
		expect(silence).toHaveBeenCalled();
		expect(JSON.stringify(silence.mock.calls)).not.toContain(email);
		failMail = null;
		clock.now += 5 * MINUTE;
		expect((await run()).news).toMatchObject({ sent: 1 });
		expect(to(email)[0]?.text).toContain(doctor.lastName);

		const next = await practitioner(place);
		clock.now += DAY;
		await state(next, "open");
		failMail = new PermanentMailError("550 no such user");
		expect((await run()).news).toMatchObject({ erased: 1 });
		expect(await recipients()).toEqual([]);
		silence.mockRestore();
	});

	it("tells a practitioner how many asked nearby, rounded, from five on", async () => {
		const place = await town("Exempleville");
		const near = await practitioner(place, { meters: 15_000 });
		const asking = async () =>
			(
				await peopleAskingNear(db, {
					practitionerId: near.id,
					siteIds: [near.siteId],
					nowMs: clock.now,
				})
			).get(near.siteId) ?? null;
		for (let person = 0; person < 4; person += 1) await follow(place);
		// Too close for this practice, another kind of care, or never confirmed: not counted.
		await follow(place, { radiusKm: 10 });
		await follow(place, { listingSlug: "chirurgien-dentiste" });
		await ask(newEmail("unconfirmed"), place);
		expect(await asking()).toBeNull();
		for (let person = 0; person < 3; person += 1) await follow(place, { radiusKm: 50 });
		expect(await asking()).toBe(5);
		vi.stubEnv("FEATURE_NEW_PATIENT_ALERTS", "");
		expect(await asking()).toBeNull();
	});

	it("does nothing but erase once the feature is off", async () => {
		const place = await town("Exempleville");
		const { token } = await follow(place);
		const doctor = await practitioner(place);
		clock.now += MINUTE;
		await state(doctor, "open");
		vi.stubEnv("FEATURE_NEW_PATIENT_ALERTS", "");
		await expect(ask(newEmail("off"), place)).rejects.toMatchObject({ message: "NOT_FOUND" });
		await expect(press(token, { kind: "stop_all" })).rejects.toThrow();
		expect(await run()).toMatchObject({ openings: 0, renewals: null, news: null });
		expect(mails).toEqual([]);
		expect(await recipients()).toHaveLength(1);
		clock.now = START + 180 * DAY;
		expect(await run()).toMatchObject({ over: 1, erased: 1 });
		expect(await recipients()).toEqual([]);
	});
});
