import { describe, expect, it } from "vitest";
import {
	CLIENT_IP_HEADER,
	resolveClientIp,
	trustedProxyCount,
	withClientIpHeader,
} from "./client-ip";
import {
	alwaysRequiresMfa,
	DISABLED_PATHS,
	EMAIL_RATE_LIMITS,
	factorsLeftAfter,
	MFA_SESSION_PATHS,
	mfaMethodOf,
	pscRequestProblem,
	pscReturnOf,
	requiresStepUp,
	SESSION_MAX_AGE_MS,
	sessionTooOld,
	TRUST_DEVICE_PATHS,
} from "./policy";

describe("sign-in methods", () => {
	it("only TOTP, backup codes and passkeys mark a new session as strongly authenticated", () => {
		expect(MFA_SESSION_PATHS).toEqual({
			"/two-factor/verify-totp": "totp",
			"/two-factor/verify-backup-code": "backup_code",
			"/passkey/verify-authentication": "passkey",
		});
		for (const path of ["/sign-in/email", "/sign-up/email", "/verify-email", "/change-password"]) {
			expect(MFA_SESSION_PATHS[path]).toBeUndefined();
		}
	});

	it("disables the endpoints that would skip or weaken the second factor", () => {
		for (const path of [
			"/two-factor/send-otp",
			"/two-factor/verify-otp",
			"/unlink-account",
			"/request-password-reset",
			"/update-session",
			"/list-sessions",
		]) {
			expect(DISABLED_PATHS).toContain(path);
		}
	});

	it("leaves invitations and member changes to tRPC team.* alone", () => {
		for (const path of [
			"/organization/invite-member",
			"/organization/accept-invitation",
			"/organization/update-member-role",
			"/organization/remove-member",
		]) {
			expect(DISABLED_PATHS).toContain(path);
		}
		// What the app still uses stays reachable (and needs a second factor).
		expect(DISABLED_PATHS).not.toContain("/organization/list");
		expect(alwaysRequiresMfa("/organization/list")).toBe(true);
	});

	it("opens OAuth to Pro Santé Connect redirects only", () => {
		expect(pscRequestProblem({ provider: "psc" }, true)).toBeNull();
		expect(pscRequestProblem({ provider: "psc" }, false)).toBe("provider");
		expect(pscRequestProblem({ provider: "google" }, true)).toBe("provider");
		expect(pscRequestProblem(undefined, true)).toBe("provider");
		expect(pscRequestProblem({ provider: "psc", idToken: { token: "x" } }, true)).toBe("id_token");
		// Linking it to an account needs a session that proved a second factor.
		expect(alwaysRequiresMfa("/link-social")).toBe(true);
	});

	it("reads the market a Pro Santé Connect sign-in returns to, from the page's prefix", () => {
		expect(pscReturnOf("/sign-in/social", "/fr/pro/tableau-de-bord")).toEqual({ market: "FR" });
		// France's interface translations are France's pages.
		expect(pscReturnOf("/sign-in/social", "/fr-en/pro/tableau-de-bord")).toEqual({
			market: "FR",
		});
		expect(pscReturnOf("/sign-in/social", "https://apercura.org/fr/pro")).toEqual({
			market: "FR",
		});
		expect(pscReturnOf("/sign-in/social", "/gb/pro/tableau-de-bord")).toEqual({ market: "GB" });
		expect(pscReturnOf("/sign-in/social", "/ch-fr/pro")).toEqual({ market: "CH" });
		// No page of a market, no market: the request is refused.
		for (const callbackURL of [undefined, 42, "", "/", "/pro/tableau-de-bord", "/xx/pro"]) {
			expect(pscReturnOf("/sign-in/social", callbackURL)).toBeNull();
		}
	});

	it("reads the claim a Pro Santé Connect link returns to, and nothing else", () => {
		const id = "0b6f4c1e-7a1d-4f8e-9c2b-3d4e5f6a7b8c";
		expect(pscReturnOf("/link-social", `/api/pro/claims/${id}/psc?locale=fr`)).toEqual({
			claimId: id,
		});
		expect(pscReturnOf("/link-social", `/api/pro/claims/${id.toUpperCase()}/psc`)).toEqual({
			claimId: id,
		});
		// The locale of the link never decides: the claim's practitioner does.
		expect(pscReturnOf("/link-social", "/fr/pro/tableau-de-bord")).toBeNull();
		expect(pscReturnOf("/link-social", "/api/pro/claims/not-a-uuid/psc")).toBeNull();
		expect(pscReturnOf("/sign-in/email", "/fr/pro")).toBeNull();
	});

	it("counts a Pro Santé Connect sign-in as strong authentication, and no other OAuth callback", () => {
		expect(mfaMethodOf("/callback/:id", { id: "psc" })).toBe("psc");
		expect(mfaMethodOf("/callback/:id", { id: "github" })).toBeNull();
		expect(mfaMethodOf("/two-factor/verify-totp")).toBe("totp");
		expect(mfaMethodOf("/sign-in/email")).toBeNull();
		expect(mfaMethodOf(undefined)).toBeNull();
	});

	it("never lets a device be trusted to skip the second factor", () => {
		expect(TRUST_DEVICE_PATHS.has("/two-factor/verify-totp")).toBe(true);
		expect(TRUST_DEVICE_PATHS.has("/two-factor/verify-backup-code")).toBe(true);
	});

	it("needs a strong session for team management and for changing how one signs in", () => {
		expect(alwaysRequiresMfa("/organization/invite-member")).toBe(true);
		expect(alwaysRequiresMfa("/organization/update-member-role")).toBe(true);
		expect(alwaysRequiresMfa("/sign-in/email")).toBe(false);
		for (const path of [
			"/two-factor/enable",
			"/two-factor/disable",
			"/passkey/generate-register-options",
			"/passkey/verify-registration",
			"/passkey/delete-passkey",
			"/change-password",
			"/change-email",
		]) {
			expect(requiresStepUp(path)).toBe(true);
		}
		// Signing out (one session or all) must always work.
		expect(requiresStepUp("/revoke-sessions")).toBe(false);
		expect(requiresStepUp("/sign-out")).toBe(false);
	});

	it("keeps at least one second factor", () => {
		expect(factorsLeftAfter("/two-factor/disable", { totp: true, passkeys: 0 })).toBe(0);
		expect(factorsLeftAfter("/two-factor/disable", { totp: true, passkeys: 1 })).toBe(1);
		expect(factorsLeftAfter("/passkey/delete-passkey", { totp: false, passkeys: 1 })).toBe(0);
		expect(factorsLeftAfter("/passkey/delete-passkey", { totp: true, passkeys: 1 })).toBe(1);
		expect(factorsLeftAfter("/passkey/delete-passkey", { totp: false, passkeys: 2 })).toBe(1);
		expect(factorsLeftAfter("/sign-out", { totp: false, passkeys: 0 })).toBeNull();
	});
});

describe("client IP", () => {
	it("trusts X-Forwarded-For only through the declared number of proxies", () => {
		expect(resolveClientIp("203.0.113.7", 0)).toBeNull();
		expect(resolveClientIp("203.0.113.7", 1)).toBe("203.0.113.7");
		// The client wrote the first entry; the single proxy appended the real address.
		expect(resolveClientIp("198.51.100.1, 203.0.113.7", 1)).toBe("203.0.113.7");
		expect(resolveClientIp("198.51.100.1, 203.0.113.7, 10.0.0.2", 2)).toBe("203.0.113.7");
		expect(resolveClientIp("2001:db8::1", 1)).toBe("2001:db8::1");
		expect(resolveClientIp("203.0.113.7", 2)).toBeNull();
		expect(resolveClientIp("not-an-ip", 1)).toBeNull();
		expect(resolveClientIp(null, 1)).toBeNull();
	});

	it("replaces any client-sent value of the header Better Auth reads", () => {
		const spoofed = new Headers({
			[CLIENT_IP_HEADER]: "192.0.2.99",
			"x-forwarded-for": "203.0.113.7",
		});
		expect(withClientIpHeader(spoofed, 0).get(CLIENT_IP_HEADER)).toBeNull();
		expect(withClientIpHeader(spoofed, 1).get(CLIENT_IP_HEADER)).toBe("203.0.113.7");
	});

	it("reads TRUSTED_PROXY_COUNT defensively", () => {
		expect(trustedProxyCount(undefined)).toBe(0);
		expect(trustedProxyCount("2")).toBe(2);
		expect(trustedProxyCount("-1")).toBe(0);
		expect(trustedProxyCount("abc")).toBe(0);
	});
});

describe("session lifetime and per-address limits", () => {
	it("ends a session a week after it was created, however active", () => {
		const now = Date.parse("2026-11-22T10:00:00Z");
		expect(sessionTooOld(new Date(now - SESSION_MAX_AGE_MS + 60_000), now)).toBe(false);
		expect(sessionTooOld(new Date(now - SESSION_MAX_AGE_MS - 60_000), now)).toBe(true);
		expect(sessionTooOld(null, now)).toBe(false);
	});

	it("limits password guesses and emails per address (plan §10: 3 sign-ups a day)", () => {
		expect(EMAIL_RATE_LIMITS["/sign-in/email"]).toEqual({ max: 10, windowSeconds: 900 });
		expect(EMAIL_RATE_LIMITS["/sign-up/email"]).toEqual({ max: 3, windowSeconds: 86_400 });
		expect(EMAIL_RATE_LIMITS["/send-verification-email"]?.max).toBe(3);
	});
});
