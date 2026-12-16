/** The way back from a provider: what it answers, and that the code and the state stop there. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const session = { current: null as null | { mfaVerifiedAt: Date | null } };
const finish = vi.fn();
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("~/server/auth/session", () => ({
	getSessionFor: async () =>
		session.current && {
			session: { id: "synthetic-session", ...session.current },
			user: { id: "synthetic-user" },
		},
}));
vi.mock("~/trpc/context", () => ({ createTRPCContext: async () => ({}) }));
vi.mock("~/trpc/booking-runtime", () => ({ bookingRuntime: () => ({}) }));
vi.mock("~/server/booking/calendar-sync/accounts/connect", () => ({ finishAccountLink: finish }));

const { GET } = await import("./route");

const CALENDAR = "0f8fad5b-d9cb-469f-a165-70867728950e";
const get = (provider: string, query = "state=the-state&code=the-code") =>
	GET(new Request(`https://apercura.example/api/pro/calendar-account/${provider}?${query}`), {
		params: Promise.resolve({ provider }),
	});

beforeEach(() => {
	vi.stubEnv("APP_URL", "https://apercura.example");
	vi.stubEnv("FEATURE_CALENDAR_SYNC", "true");
	vi.stubEnv("CALENDAR_GOOGLE_CLIENT_ID", "synthetic-client");
	vi.stubEnv("CALENDAR_GOOGLE_CLIENT_SECRET", "synthetic-secret");
	vi.stubEnv("CALENDAR_MICROSOFT_CLIENT_ID", "");
	vi.stubEnv("CALENDAR_MICROSOFT_CLIENT_SECRET", "");
	session.current = { mfaVerifiedAt: new Date() };
	finish.mockReset();
	finish.mockResolvedValue({ outcome: "linked", calendarId: CALENDAR, locale: "de" });
});
afterEach(() => vi.unstubAllEnvs());

describe("the return from a calendar account", () => {
	it("does not exist for a provider this server has no client for", async () => {
		expect((await get("microsoft")).status).toBe(404);
		expect((await get("other")).status).toBe(404);
		vi.stubEnv("FEATURE_CALENDAR_SYNC", "false");
		expect((await get("google")).status).toBe(404);
		expect(finish).not.toHaveBeenCalled();
	});

	it("goes to the settings, in the person's language, with one word", async () => {
		const response = await get("google");
		expect(response.status).toBe(303);
		const location = new URL(response.headers.get("location") ?? "");
		expect(location.origin).toBe("https://apercura.example");
		expect(location.pathname).toBe("/fr-de/pro/agenda/reglages");
		expect(Object.fromEntries(location.searchParams)).toEqual({
			account: "linked",
			calendar: CALENDAR,
		});
		expect(location.hash).toBe("#settings-sync");
		expect(location.href).not.toMatch(/the-state|the-code/);
		expect(response.headers.get("cache-control")).toContain("no-store");
		expect(response.headers.get("referrer-policy")).toBe("no-referrer");
		expect(finish).toHaveBeenCalledWith(
			{},
			{ sessionId: "synthetic-session", userId: "synthetic-user" },
			"google",
			{ state: "the-state", code: "the-code", error: null },
		);
	});

	it("never repeats the provider's own message", async () => {
		finish.mockResolvedValue({ outcome: "denied", calendarId: null, locale: null });
		const response = await get("google", "error=access_denied&error_description=Words");
		expect(response.headers.get("location")).toMatch(/\?account=denied#settings-sync$/);
	});

	it("links nothing for someone signed out, or not proved by a second factor", async () => {
		for (const current of [null, { mfaVerifiedAt: null }]) {
			session.current = current;
			const response = await get("google");
			expect(response.headers.get("location")).toContain("?account=expired#");
		}
		expect(finish).not.toHaveBeenCalled();
	});
});
