import { createHash, randomBytes } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { calendarVerifier } from "~/server/phi";
import { type FakeAnswer, fakeNetwork } from "~/test/calendar-accounts";
import { CalendarSyncError } from "../errors";
import {
	ACCOUNT_LIMITS,
	type AccountClient,
	type AccountProvider,
	accountClient,
	accountProviders,
	grantedAccess,
	requestedScopes,
} from "./config";
import { configureProviderNetwork, providerRequest, retryAfter } from "./http";
import {
	accountRequest,
	authorizationUrl,
	exchangeCode,
	isFresh,
	renewTokens,
	revokeGoogleToken,
} from "./tokens";

const GOOGLE = "https://www.googleapis.com/auth/";
const CLIENT_SECRET = "client-secret-synthetic";
const ENV = {
	NODE_ENV: "test",
	FEATURE_CALENDAR_SYNC: "true",
	CALENDAR_GOOGLE_CLIENT_ID: "google-client",
	CALENDAR_GOOGLE_CLIENT_SECRET: CLIENT_SECRET,
	CALENDAR_MICROSOFT_CLIENT_ID: "microsoft-client",
	CALENDAR_MICROSOFT_CLIENT_SECRET: CLIENT_SECRET,
} as const satisfies NodeJS.ProcessEnv;

const client = (provider: AccountProvider): AccountClient => {
	const found = accountClient(provider, ENV);
	if (!found) throw new Error("Not configured");
	return found;
};
const failure = async (promise: Promise<unknown>): Promise<CalendarSyncError> => {
	const error = await promise.then(
		() => null,
		(reason: unknown) => reason,
	);
	if (!(error instanceof CalendarSyncError)) throw new Error("Expected a CalendarSyncError");
	return error;
};

const printed: string[] = [];
beforeEach(() => {
	vi.stubEnv("APP_URL", "https://apercura.example");
	vi.stubEnv("BLIND_INDEX_KEY", randomBytes(32).toString("base64"));
	printed.length = 0;
	for (const method of ["log", "info", "warn", "error"] as const) {
		vi.spyOn(console, method).mockImplementation((...parts) => {
			printed.push(parts.map(String).join(" "));
		});
	}
});
afterEach(() => {
	configureProviderNetwork(undefined);
	vi.unstubAllEnvs();
	vi.restoreAllMocks();
});

describe("the providers on offer", () => {
	it("are the ones with a client, and none without the feature", () => {
		expect(accountProviders(ENV)).toEqual(["google", "microsoft"]);
		expect(accountProviders({ ...ENV, FEATURE_CALENDAR_SYNC: "false" })).toEqual([]);
		expect(accountProviders({ ...ENV, CALENDAR_GOOGLE_CLIENT_SECRET: "" })).toEqual(["microsoft"]);
		expect(accountProviders({ ...ENV, CALENDAR_MICROSOFT_CLIENT_ID: undefined })).toEqual([
			"google",
		]);
	});

	it("keep Microsoft to one tenant when asked", () => {
		expect(client("microsoft").tokenUrl).toBe(
			"https://login.microsoftonline.com/common/oauth2/v2.0/token",
		);
		const single = accountClient("microsoft", { ...ENV, CALENDAR_MICROSOFT_TENANT: "tenant-1" });
		expect(single?.authorizeUrl).toBe(
			"https://login.microsoftonline.com/tenant-1/oauth2/v2.0/authorize",
		);
	});
});

describe("scopes", () => {
	it("ask for writing only when it is wanted", () => {
		expect(requestedScopes("google", false)).toEqual([
			`${GOOGLE}calendar.events.freebusy`,
			`${GOOGLE}calendar.calendarlist.readonly`,
		]);
		expect(requestedScopes("google", true)).toContain(`${GOOGLE}calendar.app.created`);
		expect(requestedScopes("microsoft", false)).toEqual(["Calendars.ReadBasic", "offline_access"]);
		expect(requestedScopes("microsoft", true)).toEqual(["Calendars.ReadWrite", "offline_access"]);
	});

	it("are judged on what was really allowed", () => {
		const asked = { withWriting: true };
		const all = requestedScopes("google", true);
		expect(grantedAccess("google", all, asked)).toEqual({ read: true, write: true });
		expect(grantedAccess("google", all.slice(0, 2), asked)).toEqual({ read: true, write: false });
		expect(grantedAccess("google", all.slice(1), asked)).toEqual({ read: false, write: true });
		// An earlier grant that was wider does not turn writing on by itself.
		expect(grantedAccess("google", all, { withWriting: false }).write).toBe(false);
		expect(
			grantedAccess("microsoft", ["https://graph.microsoft.com/Calendars.ReadWrite"], asked),
		).toEqual({ read: true, write: true });
		expect(grantedAccess("microsoft", ["openid"], asked)).toEqual({ read: false, write: false });
		expect(grantedAccess("microsoft", null, asked)).toEqual({ read: true, write: true });
	});
});

describe("the authorization request", () => {
	it.each(["google", "microsoft"] as const)(
		"carries the challenge, never the verifier (%s)",
		(provider) => {
			const state = "synthetic-state";
			const verifier = calendarVerifier(state);
			// RFC 7636, section 4.1.
			expect(verifier).toMatch(/^[A-Za-z0-9._~-]{43,128}$/);
			const url = new URL(
				authorizationUrl(client(provider), { state, verifier, withWriting: false }),
			);
			expect(Object.fromEntries(url.searchParams)).toMatchObject({
				client_id: `${provider}-client`,
				response_type: "code",
				redirect_uri: `https://apercura.example/api/pro/calendar-account/${provider}`,
				scope: requestedScopes(provider, false).join(" "),
				state,
				code_challenge: createHash("sha256").update(verifier).digest("base64url"),
				code_challenge_method: "S256",
			});
			expect(url.href).not.toContain(verifier);
			expect(url.href).not.toContain(CLIENT_SECRET);
		},
	);

	it("asks Google for a refresh token every time", () => {
		const url = authorizationUrl(client("google"), {
			state: "s",
			verifier: "v",
			withWriting: true,
		});
		expect(new URL(url).searchParams.get("access_type")).toBe("offline");
		expect(new URL(url).searchParams.get("prompt")).toContain("consent");
	});

	it("has one verifier for each state", () => {
		const first = calendarVerifier("one");
		expect(calendarVerifier("one")).toBe(first);
		expect(calendarVerifier("two")).not.toBe(first);
	});
});

describe("tokens", () => {
	const body = {
		access_token: "access-1",
		refresh_token: "refresh-1",
		expires_in: 3600,
		scope: "a b",
	};

	it("trades the code with its verifier, once", async () => {
		const { requests } = fakeNetwork(() => ({ body }));
		const before = Date.now();
		const grant = await exchangeCode(client("google"), { code: "the-code", verifier: "ver" });
		expect(grant).toMatchObject({
			accessToken: "access-1",
			refreshToken: "refresh-1",
			scopes: ["a", "b"],
		});
		expect(grant.accessExpiresAt).toBeGreaterThanOrEqual(before + 3_600_000);
		expect(requests).toHaveLength(1);
		expect(requests[0]?.url.href).toBe("https://oauth2.googleapis.com/token");
		expect(Object.fromEntries(requests[0]?.form ?? [])).toEqual({
			grant_type: "authorization_code",
			code: "the-code",
			code_verifier: "ver",
			redirect_uri: "https://apercura.example/api/pro/calendar-account/google",
			client_id: "google-client",
			client_secret: CLIENT_SECRET,
		});

		const down = fakeNetwork(() => ({ status: 503 }));
		const error = await failure(exchangeCode(client("google"), { code: "c", verifier: "v" }));
		expect(error.code).toBe("SYNC_UNREACHABLE");
		expect(down.requests).toHaveLength(1);
	});

	it("keeps the new refresh token when there is one, and says when there is none", async () => {
		fakeNetwork(() => ({ body }));
		expect((await renewTokens(client("microsoft"), "old")).refreshToken).toBe("refresh-1");
		fakeNetwork(() => ({ body: { access_token: "access-2", expires_in: 60 } }));
		const grant = await renewTokens(client("google"), "old");
		expect(grant).toMatchObject({ refreshToken: null, scopes: null });
	});

	it("tells an access that is over from a server that is misconfigured or down", async () => {
		const codeOf = async (answer: FakeAnswer) => {
			fakeNetwork(() => answer);
			return (await failure(renewTokens(client("microsoft"), "old"))).code;
		};
		for (const error of ["invalid_grant", "interaction_required", "consent_required"]) {
			expect(await codeOf({ status: 400, body: { error } })).toBe("SYNC_RECONNECT");
		}
		expect(printed).toEqual([]);
		expect(await codeOf({ status: 401, body: { error: "invalid_client" } })).toBe(
			"SYNC_UNREACHABLE",
		);
		expect(printed).toEqual([
			"Calendar accounts: microsoft refuses this server's client (invalid_client)",
		]);
		expect(await codeOf({ status: 500 })).toBe("SYNC_UNREACHABLE");
		// A 200 that holds no token is no token.
		expect(await codeOf({ status: 200, body: {} })).toBe("SYNC_UNREACHABLE");
	});

	it("gives an access back to Google, also one that is already over", async () => {
		const { requests } = fakeNetwork(() => ({}));
		expect(await revokeGoogleToken("refresh-1")).toBe(true);
		expect(requests[0]).toMatchObject({ method: "POST" });
		expect(requests[0]?.url.href).toBe("https://oauth2.googleapis.com/revoke");
		expect(requests[0]?.form.get("token")).toBe("refresh-1");
		fakeNetwork(() => ({ status: 400, body: { error: "invalid_token" } }));
		expect(await revokeGoogleToken("refresh-1")).toBe(true);
		fakeNetwork(() => ({ status: 400, body: { error: "invalid_request" } }));
		expect(await revokeGoogleToken("refresh-1")).toBe(false);
	});

	it("are renewed a minute before their end, or once refused", () => {
		const until = (ms: number) => ({ accessToken: "a", accessExpiresAt: Date.now() + ms });
		expect(isFresh(until(10 * 60_000))).toBe(true);
		expect(isFresh(until(ACCOUNT_LIMITS.expiryMarginMs - 1_000))).toBe(false);
		expect(isFresh(until(10 * 60_000), "a")).toBe(false);
		expect(isFresh({ accessToken: null, accessExpiresAt: Number.MAX_SAFE_INTEGER })).toBe(false);
	});

	it("ask for another one after a 401, once", async () => {
		const url = "https://graph.microsoft.com/v1.0/me/calendars";
		const tokens = vi.fn(async (refused?: string) => (refused ? "second" : "first"));
		const { requests } = fakeNetwork(({ authorization }) => ({
			status: authorization === "Bearer second" ? 200 : 401,
		}));
		expect((await accountRequest(tokens, url)).status).toBe(200);
		expect(tokens).toHaveBeenLastCalledWith("first");
		expect(requests).toHaveLength(2);

		fakeNetwork(() => ({ status: 401 }));
		expect((await failure(accountRequest(tokens, url))).code).toBe("SYNC_AUTH_FAILED");
	});
});

describe("requests", () => {
	const url = "https://www.googleapis.com/calendar/v3/users/me/calendarList";
	/** The answers in turn; the last one repeats. */
	const inTurn = (...answers: (FakeAnswer | "silence")[]) => {
		let index = 0;
		return fakeNetwork(() => answers[Math.min(index++, answers.length - 1)] ?? {});
	};

	it("go to the providers' own origins and nowhere else", async () => {
		const { requests } = fakeNetwork(() => ({}));
		for (const other of [
			"https://graph.microsoft.com.example.test/",
			"http://graph.microsoft.com/",
			"https://127.0.0.1/",
		]) {
			expect((await failure(providerRequest(other))).code).toBe("SYNC_ADDRESS_REFUSED");
		}
		expect(requests).toEqual([]);
	});

	it("are tried again after a moment, longer each time", async () => {
		const { requests, waits } = inTurn({ status: 503 }, "silence", { body: { ok: true } });
		expect(await providerRequest(url)).toMatchObject({ status: 200, body: { ok: true } });
		expect(requests).toHaveLength(3);
		expect(waits[0]).toBeGreaterThanOrEqual(500);
		expect(waits[0]).toBeLessThanOrEqual(750);
		expect(waits[1]).toBeGreaterThanOrEqual(1000);
		expect(waits[1]).toBeLessThanOrEqual(1500);
	});

	it("wait as long as the server asks, and leave a long wait to the next run", async () => {
		const short = inTurn({ status: 429, headers: { "retry-after": "3" } }, {});
		await providerRequest(url);
		expect(short.waits).toEqual([3000]);

		const long = inTurn({ status: 429, headers: { "retry-after": "600" } });
		const error = await failure(providerRequest(url));
		expect(error).toMatchObject({ code: "SYNC_UNREACHABLE", retryAfterMs: 600_000 });
		expect(long.requests).toHaveLength(1);
		expect(long.waits).toEqual([]);
	});

	it("give up after three tries, or when nobody waits any more", async () => {
		const { requests } = inTurn({ status: 500 });
		expect((await failure(providerRequest(url))).code).toBe("SYNC_UNREACHABLE");
		expect(requests).toHaveLength(ACCOUNT_LIMITS.attempts);
		const late = inTurn({ status: 500 });
		await failure(providerRequest(url, { deadlineMs: Date.now() + 200 }));
		expect(late.requests).toHaveLength(1);
		const over = inTurn({});
		await failure(providerRequest(url, { deadlineMs: Date.now() - 1 }));
		expect(over.requests).toHaveLength(0);
	});

	it("know Google's quota from a refusal, both being a 403", async () => {
		const because = (reason: string) => ({
			status: 403,
			body: { error: { code: 403, errors: [{ reason }] } },
		});
		const quota = inTurn(because("userRateLimitExceeded"), {});
		expect((await providerRequest(url)).status).toBe(200);
		expect(quota.requests).toHaveLength(2);
		const refused = inTurn(because("insufficientPermissions"));
		expect((await providerRequest(url)).status).toBe(403);
		expect(refused.requests).toHaveLength(1);
	});

	it("read Retry-After as seconds or as a date", () => {
		const now = Date.UTC(2026, 0, 5, 9);
		expect(retryAfter(null, now)).toBeNull();
		expect(retryAfter("soon", now)).toBeNull();
		expect(retryAfter("120", now)).toBe(120_000);
		expect(retryAfter("Mon, 05 Jan 2026 09:01:00 GMT", now)).toBe(60_000);
		expect(retryAfter("Mon, 05 Jan 2026 08:00:00 GMT", now)).toBe(0);
		expect(retryAfter("99999999", now)).toBe(ACCOUNT_LIMITS.maxRetryAfterMs);
	});

	it("leave no token in an error or a log, whatever fails", async () => {
		const token = "access-very-secret";
		const refresh = "refresh-very-secret";
		const echo = { error: "invalid_client", error_description: `${refresh} ${CLIENT_SECRET}` };
		const errors: CalendarSyncError[] = [];
		for (const answer of [
			{ status: 400, body: echo },
			{ status: 400, body: { ...echo, error: "invalid_grant" } },
			{ status: 503, body: echo },
			"silence",
		] as const) {
			fakeNetwork(() => answer);
			errors.push(await failure(renewTokens(client("google"), refresh)));
			fakeNetwork(() => (answer === "silence" ? answer : { ...answer, status: 401 }));
			errors.push(await failure(accountRequest(async () => token, url)));
		}
		const said = [
			...printed,
			...errors.flatMap((error) => [
				error.message,
				error.stack,
				String(error.cause),
				JSON.stringify(error),
			]),
		].join("\n");
		for (const secret of [token, refresh, CLIENT_SECRET]) expect(said).not.toContain(secret);
	});
});
