import type { Event } from "@sentry/core";
import { describe, expect, it } from "vitest";
import { describeError, safeMessage } from "./redaction";
import { createScrubber, scrubEvent, scrubPath, scrubUrl } from "./scrub";

/** What must never reach the error tracker: one of each kind, as a page or a query could hold. */
const SECRETS = {
	patientName: "Jeanne Dupont-Moreau",
	email: "jeanne.dupont@example.test",
	phone: "+33 6 12 34 56 78",
	note: "Allergic to penicillin, second opinion on her chemotherapy",
	token: "eyJhbGciOiJIUzI1NiJ9.c2Vzc2lvbi10b2tlbg.dGVzdA",
	rpps: "10101234567",
};
const ALL = Object.values(SECRETS);

const leaks = (value: unknown) => {
	const text = JSON.stringify(value);
	return ALL.filter((secret) => text.includes(secret) || text.includes(encodeURIComponent(secret)));
};

/** The segments the web app passes: its static routes in every locale. */
const scrub = createScrubber({ pathSegments: ["fr", "praticien", "rdv", "recherche", "trpc"] });

/** An event as the SDK builds it, with every secret in every place it could land. */
function leakyEvent(): Event {
	const sentence = `Booking failed for ${SECRETS.patientName} <${SECRETS.email}>, ${SECRETS.phone}: ${SECRETS.note} (token ${SECRETS.token}, RPPS ${SECRETS.rpps})`;
	return {
		event_id: "0123456789abcdef0123456789abcdef",
		level: "error",
		platform: "node",
		release: "0781a77",
		environment: "production",
		server_name: "web",
		message: sentence,
		logentry: { message: sentence, params: [SECRETS.email] },
		transaction: `GET /fr/praticien/jeanne-dupont-${SECRETS.rpps}`,
		exception: {
			values: [
				{
					type: "PostgresError",
					value: `duplicate key value violates unique constraint, Key (email)=(${SECRETS.email})`,
					mechanism: { type: "generic", handled: false, data: { note: SECRETS.note } },
					stacktrace: {
						frames: [
							{
								filename: "/app/apps/web/.next/server/chunks/booking.js",
								function: "createAppointment",
								lineno: 12,
								colno: 4,
								in_app: true,
								context_line: `const note = "${SECRETS.note}";`,
								pre_context: [SECRETS.patientName],
								vars: { email: SECRETS.email, token: SECRETS.token },
							},
						],
					},
				},
			],
		},
		breadcrumbs: [
			{ category: "console", message: `Patient ${SECRETS.patientName} called ${SECRETS.phone}` },
			{ category: "fetch", data: { url: `/api/trpc/booking.create?input=${SECRETS.email}` } },
		],
		extra: { note: SECRETS.note, rpps: SECRETS.rpps, patient: { name: SECRETS.patientName } },
		user: {
			id: "42",
			email: SECRETS.email,
			username: SECRETS.patientName,
			ip_address: "203.0.113.7",
		},
		request: {
			method: "POST",
			url: `https://annuaire.example.org/fr/praticien/jeanne-dupont-${SECRETS.rpps}/rdv?quoi=${encodeURIComponent(SECRETS.note)}&ou=paris#token=${SECRETS.token}`,
			query_string: `quoi=${SECRETS.note}&ou=paris`,
			cookies: { "__Secure-better-auth.session_token": SECRETS.token },
			data: { patientName: SECRETS.patientName, note: SECRETS.note },
			env: { REMOTE_ADDR: "203.0.113.7" },
			headers: {
				"content-type": "application/json",
				authorization: `Bearer ${SECRETS.token}`,
				cookie: `session=${SECRETS.token}`,
				"x-forwarded-for": "203.0.113.7",
				"user-agent": "Mozilla/5.0",
				referer: `https://annuaire.example.org/fr/recherche?quoi=${SECRETS.note}`,
			},
		},
		tags: {
			service: "web",
			route: "/[locale]/praticien/[slug]",
			patient: SECRETS.patientName,
			trpc_path: `booking.create ${SECRETS.email}`,
		},
		contexts: {
			runtime: { name: "node", version: "v26.13.1" },
			os: { name: "Linux", version: "6.8.0" },
			culture: { locale: "fr-FR", timezone: "Europe/Paris" },
			device: { boot_time: "2026-11-30T00:00:00Z" },
			booking: { patient: SECRETS.patientName, email: SECRETS.email },
		},
		fingerprint: ["{{ default }}", SECRETS.email],
		modules: { next: "16.4.6" },
	};
}

describe("error report scrubber", () => {
	it("leaves no patient name, email, phone, note, token or RPPS number anywhere", () => {
		const event = leakyEvent();
		const scrubbed = scrub(event, {
			originalException: Object.assign(new Error(), { code: "23505" }),
		});
		expect(leaks(event)).toEqual(ALL);
		expect(leaks(scrubbed)).toEqual([]);
	});

	it("withholds free-text messages, keeping the error's class and code", () => {
		const scrubbed = scrub(leakyEvent(), {
			originalException: Object.assign(new Error(), { code: "23505" }),
		});
		expect(scrubbed.message).toBe("[redacted]");
		expect(scrubbed.logentry).toBeUndefined();
		expect(scrubbed.exception?.values?.[0]).toMatchObject({
			type: "PostgresError",
			value: "[redacted] (23505)",
			mechanism: { type: "generic", handled: false },
		});
		expect(scrubbed.exception?.values?.[0]?.mechanism).not.toHaveProperty("data");
	});

	it("keeps business codes and engines' messages about code", () => {
		const event = (value: string): Event => ({
			exception: { values: [{ type: "TypeError", value }] },
		});
		const scrubbedValue = (value: string) => scrubEvent(event(value)).exception?.values?.[0]?.value;
		expect(scrubbedValue("SLOT_TAKEN")).toBe("SLOT_TAKEN");
		expect(scrubbedValue("Cannot read properties of undefined (reading 'agenda')")).toBe(
			"Cannot read properties of undefined (reading 'agenda')",
		);
		expect(scrubbedValue("props.slots.map is not a function")).toBe(
			"props.slots.map is not a function",
		);
		expect(
			scrubbedValue(
				`Minified React error #418; visit https://react.dev/errors/418?args[]=${SECRETS.patientName}`,
			),
		).toBe("Minified React error #418;");
		expect(
			scrubbedValue(`Cannot read properties of undefined (reading '${SECRETS.patientName}')`),
		).toBe("[redacted]");
		expect(scrubbedValue(`${SECRETS.email} is not defined`)).toBe("[redacted]");
		expect(scrubbedValue(`Patient ${SECRETS.rpps}`)).toBe("[redacted]");
	});

	it("keeps the place in the code: file, function, line and column, nothing else", () => {
		const frame = scrub(leakyEvent()).exception?.values?.[0]?.stacktrace?.frames?.[0];
		expect(frame).toEqual({
			filename: "/app/apps/web/.next/server/chunks/booking.js",
			function: "createAppointment",
			lineno: 12,
			colno: 4,
			in_app: true,
		});
	});

	it("drops breadcrumbs, extra data, the user and sets the IP address to none", () => {
		const scrubbed = scrub(leakyEvent());
		expect(scrubbed.breadcrumbs).toBeUndefined();
		expect(scrubbed.extra).toBeUndefined();
		expect(scrubbed.user).toEqual({ ip_address: null });
		expect(scrubbed.modules).toBeUndefined();
	});

	it("reduces the request to its method, a scrubbed URL and the content headers", () => {
		const scrubbed = scrub(leakyEvent());
		expect(scrubbed.request).toEqual({
			method: "POST",
			url: "https://annuaire.example.org/fr/praticien/:x/rdv",
			headers: { "content-type": "application/json" },
		});
		expect(scrubbed.transaction).toBe("GET /fr/praticien/:x");
	});

	it("keeps only the listed tags and contexts, with short values", () => {
		const scrubbed = scrub(leakyEvent());
		expect(scrubbed.tags).toEqual({ service: "web", route: "/[locale]/praticien/[slug]" });
		expect(scrubbed.contexts).toEqual({
			runtime: { name: "node", version: "v26.13.1" },
			os: { name: "Linux", version: "6.8.0" },
		});
		expect(scrubbed.fingerprint).toEqual(["{{ default }}"]);
	});

	it("scrubs the spans of a transaction", () => {
		const scrubbed = scrub({
			type: "transaction",
			transaction: `GET /fr/recherche`,
			spans: [
				{
					span_id: "1",
					status: "ok",
					trace_id: "2",
					start_timestamp: 0,
					description: `GET https://annuaire.example.org/fr/praticien/x-${SECRETS.rpps}?quoi=${SECRETS.note}`,
					data: {
						"http.method": "GET",
						"url.full": `https://annuaire.example.org/?q=${SECRETS.email}`,
						"db.statement": `select * from patients where name = '${SECRETS.patientName}'`,
					},
				},
			],
		});
		expect(leaks(scrubbed)).toEqual([]);
		expect(scrubbed.spans?.[0]?.description).toBe(
			"GET https://annuaire.example.org/fr/praticien/:x",
		);
		expect(scrubbed.spans?.[0]?.data).toEqual({ "http.method": "GET" });
	});
});

describe("URLs in error reports", () => {
	it("drop the query string and fragment: no search terms (`quoi`, `ou`)", () => {
		expect(
			scrubUrl(
				"https://a.example/fr/recherche?quoi=psychiatre&ou=Lyon#x",
				new Set(["fr", "recherche"]),
			),
		).toBe("https://a.example/fr/recherche");
		expect(scrubPath("/fr/recherche?quoi=sida", new Set(["fr", "recherche"]))).toBe(
			"/fr/recherche",
		);
	});

	it("keep only known static segments and route patterns", () => {
		const known = new Set(["fr", "praticien", "api", "trpc"]);
		expect(scrubPath(`/fr/praticien/jeanne-dupont-${SECRETS.rpps}`, known)).toBe(
			"/fr/praticien/:x",
		);
		expect(scrubPath("/fr/praticien/jeanne", known)).toBe("/fr/praticien/:x");
		expect(scrubPath("/[locale]/praticien/[slug]", known)).toBe("/[locale]/praticien/[slug]");
		expect(scrubPath(`/api/ics/${SECRETS.token}`, known)).toBe("/api/:x/:x");
		expect(scrubPath("/_next/static/chunks/abc123.js", known)).toBe("/_next/static/chunks/:x");
	});

	it("withhold credentials and anything that is not an http(s) URL", () => {
		expect(scrubUrl(`https://user:${SECRETS.token}@a.example/fr`, new Set(["fr"]))).toBe(
			"https://a.example/fr",
		);
		expect(scrubUrl(`mailto:${SECRETS.email}`)).toBe("mailto://:x");
		expect(scrubUrl(SECRETS.patientName)).toBe("[redacted]");
	});
});

describe("redaction shared with the logs", () => {
	it("describes an error by its class, code and first frame of our code, never its message", () => {
		const error = Object.assign(new Error(`Key (email)=(${SECRETS.email})`), { code: "23505" });
		expect(describeError(error)).toMatch(/^Error \(23505\) at /);
		expect(describeError(error)).not.toContain(SECRETS.email);
		expect(describeError(SECRETS.email)).toBe("string");
	});

	it("appends the code to a withheld message once", () => {
		expect(safeMessage("boom", "ECONNREFUSED")).toBe("[redacted] (ECONNREFUSED)");
		expect(safeMessage("ECONNREFUSED", "ECONNREFUSED")).toBe("ECONNREFUSED");
		expect(safeMessage(undefined)).toBe("[redacted]");
	});
});
