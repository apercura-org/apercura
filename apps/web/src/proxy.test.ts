import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import proxy, { config } from "./proxy";

/*
 * The hosts of the practice sites (PRACTICE_SITE_DOMAIN), and the page a 404 is served from. Every
 * other rule of the proxy has the tests of the module that decides it, and the e2e specs.
 */

const ask = (
	host: string,
	pathname: string,
	{ method = "GET", headers = {} }: { method?: string; headers?: Record<string, string> } = {},
) =>
	proxy(
		new NextRequest(`https://internal.example${pathname}`, {
			method,
			headers: { host, ...headers },
		}),
	);
const rewritten = (response: Response) => {
	const target = response.headers.get("x-middleware-rewrite");
	return target ? new URL(target).pathname : null;
};
const passed = (response: Response) => response.headers.get("x-middleware-next") === "1";

describe("the hosts of the practice sites", () => {
	beforeEach(() => {
		vi.stubEnv("NODE_ENV", "production");
		vi.stubEnv("APP_URL", "https://apercura.example.org");
		vi.stubEnv("PRACTICE_SITE_DOMAIN", "sites.example.org");
		vi.stubEnv("FEATURE_PRACTICE_SITES", "true");
		vi.stubEnv("TRUSTED_PROXY_COUNT", "0");
	});
	afterEach(() => vi.unstubAllEnvs());

	it("serves a site on its own host, without a cookie", async () => {
		const home = await ask("cabinet-exemple.sites.example.org", "/");
		expect(rewritten(home)).toBe("/site/cabinet-exemple");
		expect(home.headers.get("set-cookie")).toBeNull();
		expect(
			rewritten(await ask("Cabinet-Exemple.sites.example.org:8443", "/mentions-legales")),
		).toBe("/site/cabinet-exemple/mentions-legales");
		const robots = await ask("cabinet-exemple.sites.example.org", "/robots.txt");
		expect(await robots.text()).toBe("User-agent: *\nAllow: /\n");
	});

	it("answers nothing of the app there", async () => {
		for (const pathname of [
			"/fr",
			"/fr/pro/connexion",
			"/api/trpc/health.ping",
			"/api/auth/get-session",
			"/mcp",
			"/_next/static/chunks/main.js",
			"/pro-sw.js",
			"/site/autre-cabinet",
		]) {
			const response = await ask("cabinet-exemple.sites.example.org", pathname);
			expect(rewritten(response), pathname).toBe("/site/cabinet-exemple/not-found");
		}
		const post = await ask("cabinet-exemple.sites.example.org", "/api/trpc/x", { method: "POST" });
		expect(post.status).toBe(405);
	});

	it("has no site on the domain itself, under a name none can have, or with the feature off", async () => {
		for (const host of [
			"sites.example.org",
			"www.sites.example.org",
			"a.b.sites.example.org",
			"xn--cabinet-cva.sites.example.org",
		]) {
			expect((await ask(host, "/")).status, host).toBe(404);
			expect((await ask(host, "/api/health")).status, host).toBe(404);
		}
		vi.stubEnv("FEATURE_PRACTICE_SITES", "false");
		expect((await ask("cabinet-exemple.sites.example.org", "/")).status).toBe(404);
	});

	it("never takes a hostile host for a site's", async () => {
		for (const host of [
			"cabinet-exemple.sites.example.org.evil.example",
			"evilsites.example.org",
			"evil.example/.sites.example.org",
			"evil.example?.sites.example.org",
			"cabinet-exemple.sites.example.org@evil.example",
			"cabinet-exemple.sites.example.org, evil.example",
		]) {
			const response = await ask(host, "/fr");
			// Any other host of production: the page at its place on the app's own.
			expect(rewritten(response), host).toBeNull();
			expect(response.headers.get("location"), host).toBe("https://apercura.example.org/fr");
		}
	});

	it("reads the forwarded host only behind a trusted proxy", async () => {
		const headers = { "x-forwarded-host": "cabinet-exemple.sites.example.org" };
		expect(rewritten(await ask("apercura.example.org", "/fr", { headers }))).not.toBe(
			"/site/cabinet-exemple/not-found",
		);
		vi.stubEnv("TRUSTED_PROXY_COUNT", "1");
		expect(rewritten(await ask("internal", "/", { headers }))).toBe("/site/cabinet-exemple");
	});

	it("leaves the app's API and assets alone on every other host", async () => {
		for (const host of ["apercura.example.org", "www.example.org", "unknown.host.example"]) {
			for (const pathname of ["/api/trpc/x", "/mcp", "/_next/static/a.js", "/theme.js"]) {
				const response = await ask(host, pathname, { method: "POST" });
				expect(passed(response), `${host}${pathname}`).toBe(true);
			}
		}
		// A site by its path, on the app's host: its own route, untouched.
		expect(passed(await ask("apercura.example.org", "/site/cabinet-exemple"))).toBe(true);
	});

	it("sees the API and the assets on a host that may be a site's, and on no other", () => {
		const everything = config.matcher.find((entry) => typeof entry !== "string");
		const [rule] = typeof everything === "object" ? everything.has : [];
		const host = new RegExp(`^${rule?.value}$`);
		for (const name of ["cabinet.sites.localhost", "cabinet.sites.example.org"]) {
			expect(host.test(name), name).toBe(true);
		}
		for (const name of ["localhost", "apercura.org"]) expect(host.test(name), name).toBe(false);
	});
});

describe("the 404s decided here", () => {
	afterEach(() => vi.unstubAllEnvs());

	it("come from the page that answers 404 even when it is not in the cache", async () => {
		vi.stubEnv("NODE_ENV", "production");
		vi.stubEnv("APP_URL", "https://apercura.example.org");
		for (const feature of [
			"PRACTICE_SITES",
			"NOTIFICATIONS",
			"LOCUM",
			"WAITLIST",
			"NEW_PATIENT_ALERTS",
			"TELECONSULTATION",
		]) {
			vi.stubEnv(`FEATURE_${feature}`, "");
		}
		for (const [pathname, target] of [
			["/fr/pro/site", "/fr/-"],
			["/fr/pro/notifications", "/fr/-"],
			["/fr/pro/remplacements", "/fr/-"],
			["/fr/rdv/liste-attente", "/fr/-"],
			["/fr/alerte-nouveaux-patients", "/fr/-"],
			["/fr/alerte-nouveaux-patients/gerer", "/fr/-"],
			["/fr/rdv/teleconsultation", "/fr/-"],
			["/fr/pro/agenda/teleconsultation/2f0e8c4e-1111-4a4a-9b9b-123456789abc", "/fr/-"],
			// A place of a market that has its hub only.
			["/de/apotheken-notdienst/no-such/place/more", "/de-DE/-"],
		] as const) {
			expect(rewritten(await ask("apercura.example.org", pathname)), pathname).toBe(target);
		}
	});

	it("keep the alerts about new patients to France's pages, with the keys they need", async () => {
		vi.stubEnv("NODE_ENV", "production");
		vi.stubEnv("APP_URL", "https://apercura.example.org");
		vi.stubEnv("FEATURE_NEW_PATIENT_ALERTS", "true");
		for (const key of ["ENCRYPTION_KEYS", "ENCRYPTION_ACTIVE_KEY", "BLIND_INDEX_KEY"]) {
			vi.stubEnv(key, "set");
		}
		const target = async (pathname: string) =>
			rewritten(await ask("apercura.example.org", pathname));
		for (const prefix of ["fr", "fr-en"]) {
			expect((await target(`/${prefix}/alerte-nouveaux-patients`)) ?? "", prefix).not.toMatch(
				/\/-$/,
			);
		}
		expect(await target("/be-fr/alerte-nouveaux-patients")).toBe("/fr-BE/-");
		vi.stubEnv("BLIND_INDEX_KEY", "");
		expect(await target("/fr/alerte-nouveaux-patients")).toBe("/fr/-");
	});
});

describe("the pages that speak of a module", () => {
	beforeEach(() => {
		for (const feature of [
			"BILLING",
			"BOOKING",
			"CALENDAR_SYNC",
			"CLAIM_BY_POST",
			"HOME_ROUNDS",
			"LOCUM",
			"LOCUM_CONTRACTS",
			"LOCUM_CORRECTIONS",
			"MESSAGING",
			"NEW_PATIENT_ALERTS",
			"NOTIFICATIONS",
			"OPENINGS",
			"OPEN_DATA",
			"PATIENT_MESSAGES",
			"PRACTICE_SITES",
			"PRO_API",
			"PRO_API_PAGE",
			"SMS",
			"STRUCTURES",
			"TELECONSULTATION",
			"TERRITORIES",
			"VOICE_ASSISTANT",
			"WAITLIST",
		]) {
			vi.stubEnv(`FEATURE_${feature}`, "");
		}
		for (const key of ["PUBLIC_KEY", "PRIVATE_KEY", "SUBJECT"]) vi.stubEnv(`VAPID_${key}`, "");
	});
	afterEach(() => vi.unstubAllEnvs());

	const PRO = "/fr/pro";
	const CALCULATOR = "/fr/remplacement/calcul-retrocession";
	const CONTRACT = "/fr/remplacement/contrat";
	const at = (pathname: string) => ask("apercura.example.org", pathname);

	it("are served at their own place while no module is on", async () => {
		// The contracts are nothing without the replacements.
		vi.stubEnv("FEATURE_LOCUM_CONTRACTS", "true");
		for (const pathname of [PRO, CALCULATOR]) {
			expect(passed(await at(pathname)), pathname).toBe(true);
		}
	});

	it("are served from the copy for the modules on, read for each request", async () => {
		const copies = async () => [rewritten(await at(PRO)), rewritten(await at(CALCULATOR))];
		const copy = (modules: string) => [
			`/fr/with-modules/${modules}/pro`,
			`/fr/with-modules/${modules}/remplacement/calcul-retrocession`,
		];
		vi.stubEnv("FEATURE_OPENINGS", "true");
		expect(await copies()).toEqual(copy("openings"));
		expect(rewritten(await at(CONTRACT))).toBe("/fr/-");
		vi.stubEnv("FEATURE_LOCUM", "true");
		vi.stubEnv("FEATURE_LOCUM_CONTRACTS", "true");
		expect(await copies()).toEqual(copy("contracts-openings"));
		vi.stubEnv("FEATURE_OPENINGS", "");
		expect(await copies()).toEqual(copy("contracts"));
		expect(rewritten(await at(CONTRACT))).toBe("/fr/with-modules/contracts/remplacement/contrat");
		expect(rewritten(await at("/fr-en/locum/fee-split-calculator"))).toBe(
			"/en/with-modules/contracts/remplacement/calcul-retrocession",
		);
		// Cached as the page itself, and in France's pages only.
		expect((await at(PRO)).headers.get("cache-control")).toBe(
			"public, max-age=0, s-maxage=300, stale-while-revalidate=3600",
		);
		expect(rewritten(await at("/be-fr/pro"))).toBe("/fr-BE/pro");
	});

	it("name every module on in the privacy notice and the terms, whatever it is", async () => {
		const copy = (modules: string) => [
			`/fr/with-modules/${modules}/confidentialite`,
			`/fr/with-modules/${modules}/conditions`,
		];
		const copies = async () => [
			rewritten(await at("/fr/confidentialite")),
			rewritten(await at("/fr/conditions")),
		];
		expect(passed(await at("/fr/confidentialite"))).toBe(true);
		expect(passed(await at("/fr/conditions"))).toBe(true);

		vi.stubEnv("FEATURE_LOCUM", "true");
		expect(await copies()).toEqual(copy("locum"));
		expect(rewritten(await at("/fr-de/datenschutz"))).toBe(
			"/de/with-modules/locum/confidentialite",
		);
		// The pages with tools say nothing of it: no copy of theirs for it.
		expect(passed(await at(PRO))).toBe(true);

		vi.stubEnv("FEATURE_NOTIFICATIONS", "true");
		expect(await copies()).toEqual(copy("locum-notifications"));
		// On a device only once the three keys are there.
		vi.stubEnv("VAPID_PUBLIC_KEY", "public");
		vi.stubEnv("VAPID_PRIVATE_KEY", "private");
		expect(await copies()).toEqual(copy("locum-notifications"));
		vi.stubEnv("VAPID_SUBJECT", "mailto:contact@apercura.example.org");
		expect(await copies()).toEqual(copy("locum-notifications-push"));

		// The waiting list is nothing without online booking.
		vi.stubEnv("FEATURE_WAITLIST", "true");
		expect(await copies()).toEqual(copy("locum-notifications-push"));
		expect((await at("/fr/confidentialite")).headers.get("cache-control")).toBe(
			(await at(PRO)).headers.get("cache-control"),
		);
		// Another market's notice is its own.
		expect(rewritten(await at("/be-fr/confidentialite"))).toBe("/fr-BE/confidentialite");
	});

	it("name a module only with all it needs", async () => {
		const modules = async () =>
			rewritten(await at("/fr/confidentialite"))
				?.split("/")[3]
				?.split("-") ?? [];
		const set = (values: Record<string, string>) => {
			for (const [name, value] of Object.entries(values)) vi.stubEnv(name, value);
		};

		// Part of online booking: nothing without it.
		set({
			FEATURE_PATIENT_MESSAGES: "true",
			FEATURE_HOME_ROUNDS: "true",
			FEATURE_VOICE_ASSISTANT: "true",
			FEATURE_SMS: "true",
			FEATURE_TELECONSULTATION: "true",
			SMS_PROVIDER: "",
			LIVEKIT_URL: "",
			LIVEKIT_API_KEY: "key",
			LIVEKIT_API_SECRET: "secret",
		});
		expect(await modules()).toEqual([]);
		set({ FEATURE_BOOKING: "true" });
		expect(await modules()).toEqual(["patientmessages", "voice", "rounds"]);
		// No text message without a provider, no call without a media server.
		set({
			SMS_PROVIDER: "gateway",
			SMS_GATEWAY_URL: "https://sms.example.org",
			SMS_GATEWAY_SECRET: "secret",
			LIVEKIT_URL: "wss://media.example.org",
		});
		expect(await modules()).toEqual(["patientmessages", "sms", "voice", "video", "rounds"]);

		set({
			FEATURE_PATIENT_MESSAGES: "",
			FEATURE_HOME_ROUNDS: "",
			FEATURE_VOICE_ASSISTANT: "",
			FEATURE_SMS: "",
			FEATURE_TELECONSULTATION: "",
			FEATURE_STRUCTURES: "true",
		});
		expect(await modules()).toEqual(["structures", "agendas"]);
		set({ FEATURE_BOOKING: "" });
		expect(await modules()).toEqual(["structures"]);
		set({ FEATURE_STRUCTURES: "", FEATURE_LOCUM_CORRECTIONS: "true" });
		expect(await modules()).toEqual([]);
		set({ FEATURE_LOCUM: "true" });
		expect(await modules()).toEqual(["locum", "corrections"]);
	});

	it("name a company's calendar accounts only with both its credentials", async () => {
		const copy = async () => rewritten(await at("/fr/confidentialite"));
		for (const company of ["GOOGLE", "MICROSOFT"]) {
			vi.stubEnv(`CALENDAR_${company}_CLIENT_ID`, "");
			vi.stubEnv(`CALENDAR_${company}_CLIENT_SECRET`, "");
		}
		vi.stubEnv("FEATURE_CALENDAR_SYNC", "true");
		vi.stubEnv("CALENDAR_GOOGLE_CLIENT_ID", "id");
		vi.stubEnv("CALENDAR_MICROSOFT_CLIENT_ID", "id");
		expect(await copy()).toBe("/fr/with-modules/calendar/confidentialite");
		vi.stubEnv("CALENDAR_MICROSOFT_CLIENT_SECRET", "secret");
		expect(await copy()).toBe("/fr/with-modules/calendar-microsoft/confidentialite");
		vi.stubEnv("CALENDAR_GOOGLE_CLIENT_SECRET", "secret");
		expect(await copy()).toBe("/fr/with-modules/calendar-google-microsoft/confidentialite");
		vi.stubEnv("FEATURE_CALENDAR_SYNC", "");
		expect(await copy()).toBeNull();
	});

	it("name the modules of the directory, in the notice and the terms only", async () => {
		for (const feature of ["BILLING", "TERRITORIES", "OPEN_DATA", "PRO_API", "PRO_API_PAGE"]) {
			vi.stubEnv(`FEATURE_${feature}`, "true");
		}
		const directory = "billing-territories-opendata-api-apipage";
		for (const page of ["confidentialite", "conditions"]) {
			expect(rewritten(await at(`/fr/${page}`))).toBe(`/fr/with-modules/${directory}/${page}`);
		}
		expect(passed(await at(PRO))).toBe(true);
		expect(passed(await at("/fr/guides"))).toBe(true);

		// Nothing can be kept without the keys that encrypt it.
		const keys = ["ENCRYPTION_KEYS", "ENCRYPTION_ACTIVE_KEY", "BLIND_INDEX_KEY"];
		for (const key of keys) vi.stubEnv(key, "");
		vi.stubEnv("FEATURE_NEW_PATIENT_ALERTS", "true");
		vi.stubEnv("FEATURE_CLAIM_BY_POST", "true");
		expect(rewritten(await at("/fr/confidentialite"))).toContain(`/${directory}/`);
		for (const key of keys) vi.stubEnv(key, "set");
		expect(rewritten(await at("/fr/confidentialite"))).toContain(`/alerts-letters-${directory}/`);
	});

	it("list and serve the guide to a module only while it is on", async () => {
		const guide = "/fr/guides/remplacement-entre-professionnels";
		expect(passed(await at("/fr/guides"))).toBe(true);
		expect(rewritten(await at(guide))).toBe("/fr/-");
		expect(passed(await at("/fr/guides/revendiquer-sa-page-praticien"))).toBe(true);

		vi.stubEnv("FEATURE_LOCUM", "true");
		expect(rewritten(await at("/fr/guides"))).toBe("/fr/with-modules/locum/guides");
		expect(passed(await at(guide))).toBe(true);
	});

	it("have no other address", async () => {
		vi.stubEnv("FEATURE_OPENINGS", "true");
		expect(rewritten(await at("/fr/with-modules/openings/pro"))).toBe("/fr/-");
		expect(rewritten(await at("/fr-en/with-modules/openings/pro"))).toBe("/en/-");
	});
});

describe("the messages of a practice with its patients", () => {
	afterEach(() => vi.unstubAllEnvs());

	it("exist where patients book online, with both features on", async () => {
		const at = async (pathname: string) =>
			rewritten(await ask("apercura.example.org", pathname))?.endsWith("/-") ?? false;
		const thread = "/pro/messages-patients/3f0c1a52-0000-4000-8000-000000000000";
		vi.stubEnv("FEATURE_BOOKING", "");
		vi.stubEnv("FEATURE_PATIENT_MESSAGES", "true");
		expect(await at("/fr/pro/messages-patients")).toBe(true);
		vi.stubEnv("FEATURE_BOOKING", "true");
		expect(await at("/fr/pro/messages-patients")).toBe(false);
		expect(await at(`/fr${thread}`)).toBe(false);
		expect(await at(`/be-fr${thread}`)).toBe(true);
		vi.stubEnv("FEATURE_PATIENT_MESSAGES", "");
		expect(await at(`/fr${thread}`)).toBe(true);
	});
});

describe("the round of home visits", () => {
	afterEach(() => vi.unstubAllEnvs());

	it("does not exist without its feature, and leaves the agenda alone", async () => {
		const hidden = async (pathname: string) =>
			rewritten(await ask("apercura.example.org", pathname))?.endsWith("/-") ?? false;
		vi.stubEnv("FEATURE_BOOKING", "true");
		vi.stubEnv("FEATURE_HOME_ROUNDS", "");
		expect(await hidden("/fr/pro/agenda/tournee")).toBe(true);
		expect(await hidden("/fr/pro/agenda")).toBe(false);
		vi.stubEnv("FEATURE_HOME_ROUNDS", "true");
		expect(await hidden("/fr/pro/agenda/tournee")).toBe(false);
	});
});

describe("the pages of the API for professionals' software", () => {
	beforeEach(() => {
		vi.stubEnv("FEATURE_PRO_API", "");
		vi.stubEnv("FEATURE_PRO_API_PAGE", "");
	});
	afterEach(() => vi.unstubAllEnvs());

	const PUBLIC = ["/fr/api", "/fr/opposition-demarchage", "/fr-en/api"];
	const ADMIN = ["/fr/pro/admin/demandes-api", "/fr/pro/admin/opposition-demarchage"];
	const hidden = async (pathname: string) =>
		/\/-$/.test(rewritten(await ask("apercura.example.org", pathname)) ?? "");

	it("do not exist while their switch is off", async () => {
		for (const pathname of [...PUBLIC, ...ADMIN]) {
			expect(await hidden(pathname), pathname).toBe(true);
		}
	});

	it("open with the page's switch; the administrators' with either one", async () => {
		vi.stubEnv("FEATURE_PRO_API_PAGE", "true");
		for (const pathname of [...PUBLIC, ...ADMIN]) {
			expect(await hidden(pathname), pathname).toBe(false);
		}
		vi.stubEnv("FEATURE_PRO_API_PAGE", "");
		vi.stubEnv("FEATURE_PRO_API", "true");
		for (const pathname of PUBLIC) expect(await hidden(pathname), pathname).toBe(true);
		for (const pathname of ADMIN) expect(await hidden(pathname), pathname).toBe(false);
	});
});

describe("the page of the open data files", () => {
	afterEach(() => vi.unstubAllEnvs());

	it("exists with the feature on only", async () => {
		const hidden = async (pathname: string) =>
			rewritten(await ask("apercura.example.org", pathname))?.endsWith("/-") ?? false;
		vi.stubEnv("FEATURE_OPEN_DATA", "");
		expect(await hidden("/fr/donnees-ouvertes")).toBe(true);
		expect(await hidden("/fr-en/open-data")).toBe(true);
		vi.stubEnv("FEATURE_OPEN_DATA", "true");
		expect(await hidden("/fr/donnees-ouvertes")).toBe(false);
		expect(await hidden("/fr-en/open-data")).toBe(false);
	});
});

describe("the pages of establishments managed by their structure", () => {
	afterEach(() => vi.unstubAllEnvs());

	it("exist in France with the feature on, and nowhere else", async () => {
		const at = async (pathname: string) =>
			rewritten(await ask("apercura.example.org", pathname))?.endsWith("/-") ?? false;
		const page = "/pro/structures/3f0c1a52-0000-4000-8000-000000000000/horaires";
		expect(await at("/fr/pro/structures")).toBe(true);
		vi.stubEnv("FEATURE_STRUCTURES", "true");
		expect(await at("/fr/pro/structures")).toBe(false);
		expect(await at(`/fr${page}`)).toBe(false);
		expect(await at(`/be-fr${page}`)).toBe(true);
	});
});

describe("the page of the paid services", () => {
	afterEach(() => vi.unstubAllEnvs());

	it("exists in France with the feature on, and nowhere else", async () => {
		const missing = async (pathname: string) =>
			rewritten(await ask("apercura.example.org", pathname))?.endsWith("/-") ?? false;
		expect(await missing("/fr/pro/facturation")).toBe(true);
		vi.stubEnv("FEATURE_BILLING", "true");
		expect(await missing("/fr/pro/facturation")).toBe(false);
		expect(await missing("/be-fr/pro/facturation")).toBe(true);
		// The fee notes of the replacements have a page of the same name, under their own feature.
		vi.stubEnv("FEATURE_BILLING", "false");
		vi.stubEnv("FEATURE_LOCUM", "true");
		expect(await missing("/fr/pro/remplacements/facturation")).toBe(false);
	});
});

describe("the pages of territories", () => {
	afterEach(() => vi.unstubAllEnvs());
	const at = async (pathname: string) => rewritten(await ask("apercura.example.org", pathname));

	it("do not exist while the feature is off", async () => {
		vi.stubEnv("FEATURE_TERRITORIES", "");
		expect(await at("/fr/remplacement/territoires/pays-exemple")).toBe("/fr/-");
		expect(await at("/fr-en/locum/territories/pays-exemple")).toBe("/en/-");
		expect(await at("/fr/pro/territoire")).toBe("/fr/-");
		expect(await at("/fr/pro/admin/territoires")).toBe("/fr/-");
	});

	it("exist in France only", async () => {
		vi.stubEnv("FEATURE_TERRITORIES", "true");
		expect(await at("/fr/pro/territoire")).not.toBe("/fr/-");
		expect(await at("/fr/pro/admin/territoires")).not.toBe("/fr/-");
		expect(await at("/be-fr/pro/territoire")).toBe("/fr-BE/-");
		expect(await at("/be-fr/remplacement/territoires/pays-exemple")).toBe("/fr-BE/-");
	});
});

describe("the pages of claims by post", () => {
	afterEach(() => vi.unstubAllEnvs());

	it("exist with the feature on and a key to encrypt the codes", async () => {
		const at = async (pathname: string) =>
			rewritten(await ask("apercura.example.org", pathname))?.endsWith("/-") ?? false;
		const pages = ["/fr/pro/courrier", "/fr/pro/admin/courriers"];
		vi.stubEnv("ENCRYPTION_KEYS", "");
		vi.stubEnv("BLIND_INDEX_KEY", "synthetic");
		for (const page of pages) expect(await at(page)).toBe(true);
		vi.stubEnv("FEATURE_CLAIM_BY_POST", "true");
		for (const page of pages) expect(await at(page)).toBe(true);
		vi.stubEnv("ENCRYPTION_KEYS", "1:synthetic");
		vi.stubEnv("ENCRYPTION_ACTIVE_KEY", "1");
		for (const page of pages) expect(await at(page)).toBe(false);
	});
});

describe("the phone assistant's page", () => {
	afterEach(() => vi.unstubAllEnvs());

	it("exists with the feature and online booking on, and not otherwise", async () => {
		const missing = async () =>
			rewritten(await ask("apercura.example.org", "/fr/pro/assistant"))?.endsWith("/-") ?? false;
		expect(await missing()).toBe(true);
		vi.stubEnv("FEATURE_VOICE_ASSISTANT", "true");
		expect(await missing()).toBe(true);
		vi.stubEnv("FEATURE_BOOKING", "true");
		expect(await missing()).toBe(false);
	});
});

describe("the pages of a video consultation", () => {
	afterEach(() => vi.unstubAllEnvs());

	it("alone may reach the media server", async () => {
		for (const [name, value] of [
			["NODE_ENV", "production"],
			["APP_URL", "https://apercura.example.org"],
			["FEATURE_BOOKING", "true"],
			["FEATURE_TELECONSULTATION", "true"],
			["LIVEKIT_URL", "wss://media.example.org"],
			["LIVEKIT_API_KEY", "synthetic-key"],
			["LIVEKIT_API_SECRET", "synthetic-secret-used-in-tests-only"],
		] as const) {
			vi.stubEnv(name, value);
		}
		const policy = async (pathname: string) =>
			(await ask("apercura.example.org", pathname)).headers.get("content-security-policy");
		expect(await policy("/fr/rdv/teleconsultation")).toMatch(
			/connect-src [^;]* wss:\/\/media\.example\.org https:\/\/media\.example\.org;/,
		);
		expect(await policy("/fr/rdv")).not.toContain("media.example.org");
		expect(await policy("/fr")).not.toContain("media.example.org");
	});
});
