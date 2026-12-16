import "server-only";
import { marketOffers } from "@apercura/core";
import { authSchema, claims, practitioners, user as userTable } from "@apercura/db/schema";
import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import { passkey } from "@better-auth/passkey";
import { betterAuth } from "better-auth";
import { APIError, createAuthMiddleware, getSessionFromCtx, isAPIError } from "better-auth/api";
import { nextCookies } from "better-auth/next-js";
import { genericOAuth, organization, twoFactor } from "better-auth/plugins";
import { eq } from "drizzle-orm";
import { serverEnv } from "~/env";
import { getDb } from "~/server/db";
import { pscConfigured } from "~/server/features";
import { emailLocale, sendVerificationEmail } from "~/server/mail/auth-emails";
import { consumeRateLimit, emailRateLimitKey } from "~/server/rate-limit";
import { ac, roles } from "./access";
import { CLIENT_IP_HEADER, truncateIp } from "./client-ip";
import { hasSecondFactor, secondFactors } from "./membership";
import {
	alwaysRequiresMfa,
	DISABLED_PATHS,
	EMAIL_RATE_LIMITS,
	factorsLeftAfter,
	MFA_SESSION_PATHS,
	mfaMethodOf,
	OAUTH_PATHS,
	PSC_PROVIDER_ID,
	pscRequestProblem,
	pscReturnOf,
	requiresStepUp,
	sessionTooOld,
	TRUST_DEVICE_PATHS,
} from "./policy";
import { pscProviderConfig } from "./psc";
import { AUTH_RATE_LIMIT_RULES, authRateLimitStorage } from "./rate-limit-storage";

const HOUR = 60 * 60;

/** Error code the client shows as "confirm with your second factor first". */
const MFA_REQUIRED = "MFA_REQUIRED";

/**
 * Whether a Pro Santé Connect request comes from a market that accepts it (`claimPolicyOf`):
 * the market of the page a sign-in returns to, or of the practitioner a linked claim is for.
 */
async function pscAcceptedFor(path: string, callbackURL: unknown): Promise<boolean> {
	const target = pscReturnOf(path, callbackURL);
	if (!target) return false;
	if ("market" in target) return marketOffers(target.market, "psc");
	const [row] = await getDb()
		.select({ country: practitioners.country })
		.from(claims)
		.innerJoin(practitioners, eq(practitioners.id, claims.practitionerId))
		.where(eq(claims.id, target.claimId))
		.limit(1);
	return row !== undefined && marketOffers(row.country, "psc");
}

function mfaRequired() {
	return new APIError("FORBIDDEN", {
		code: MFA_REQUIRED,
		message: "This action needs a session confirmed with a second factor.",
	});
}

function createAuth() {
	const baseURL = serverEnv.BETTER_AUTH_URL ?? serverEnv.APP_URL;
	const isProduction = process.env.NODE_ENV === "production";

	return betterAuth({
		appName: "Apercura",
		baseURL,
		secret: serverEnv.BETTER_AUTH_SECRET,
		trustedOrigins: [serverEnv.APP_URL, baseURL].filter(Boolean),
		database: drizzleAdapter(getDb(), { provider: "pg", schema: authSchema }),
		telemetry: { enabled: false },
		disabledPaths: DISABLED_PATHS,

		emailAndPassword: {
			enabled: true,
			requireEmailVerification: true,
			autoSignIn: false,
			minPasswordLength: 12,
			maxPasswordLength: 128,
		},
		emailVerification: {
			sendOnSignUp: true,
			sendOnSignIn: true,
			// The verification link alone never opens a session: the person signs in with their password.
			autoSignInAfterVerification: false,
			expiresIn: HOUR,
			sendVerificationEmail: async ({ user, url }) => {
				await sendVerificationEmail({
					to: user.email,
					name: user.name,
					url,
					locale: (user as { locale?: unknown }).locale,
				});
			},
		},
		account: {
			// Linking exists for Pro Santé Connect only, and only explicitly: a
			// signed-in, second-factor session links it from the claim page. It is
			// never linked implicitly by email at sign-in (its profile email is a
			// placeholder anyway, see ./psc).
			accountLinking: {
				enabled: true,
				disableImplicitLinking: true,
				trustedProviders: [PSC_PROVIDER_ID],
				allowDifferentEmails: true,
				updateUserInfoOnLink: false,
			},
		},

		user: {
			additionalFields: {
				locale: { type: "string", required: false, defaultValue: "fr", input: true },
				isPlatformAdmin: {
					type: "boolean",
					required: false,
					defaultValue: false,
					input: false,
				},
			},
		},
		session: {
			// Database sessions with a 12 h idle expiry: each use more than 15 min after
			// the last refresh pushes the expiry back to 12 h from now.
			expiresIn: 12 * HOUR,
			updateAge: 15 * 60,
			additionalFields: {
				mfaVerifiedAt: { type: "date", required: false, input: false },
				mfaMethod: { type: "string", required: false, input: false },
			},
		},

		rateLimit: {
			enabled: isProduction,
			window: 60,
			max: 100,
			customRules: AUTH_RATE_LIMIT_RULES,
			// Counters in directory.auth_rate_limit, keyed by a keyed hash of the address.
			customStorage: authRateLimitStorage(getDb()),
		},
		advanced: {
			cookiePrefix: "apercura",
			useSecureCookies: isProduction && baseURL?.startsWith("https://"),
			// The route handler sets this header from X-Forwarded-For and
			// TRUSTED_PROXY_COUNT, after removing any client-sent value.
			ipAddress: { ipAddressHeaders: [CLIENT_IP_HEADER] },
		},

		databaseHooks: {
			user: {
				create: {
					before: async (user) => ({
						data: { ...user, locale: emailLocale(user.locale), isPlatformAdmin: false },
					}),
				},
				update: {
					before: async (data) => {
						if (!("locale" in data)) {
							return { data };
						}
						return { data: { ...data, locale: emailLocale(data.locale) } };
					},
				},
			},
			session: {
				create: {
					// The only place mfaVerifiedAt is set on a new session: the endpoint
					// that created it has just verified a second factor (or it is a Pro
					// Santé Connect callback). A frozen account gets no session at all.
					// The client's address is kept truncated (IPv4 /24, IPv6 /48), never in
					// full; the rate limits read the request, not the session.
					before: async (created, ctx) => {
						const session = { ...created, ipAddress: truncateIp(created.ipAddress) };
						const [owner] = await getDb()
							.select({ frozenAt: userTable.frozenAt })
							.from(userTable)
							.where(eq(userTable.id, session.userId))
							.limit(1);
						if (owner?.frozenAt) {
							throw new APIError("FORBIDDEN", {
								code: "ACCOUNT_FROZEN",
								message: "This account is frozen.",
							});
						}
						const method = mfaMethodOf(
							ctx?.path,
							(ctx as { params?: Record<string, unknown> } | undefined)?.params,
						);
						if (!method) {
							return { data: session };
						}
						return { data: { ...session, mfaVerifiedAt: new Date(), mfaMethod: method } };
					},
				},
				update: {
					before: async (data) =>
						"ipAddress" in data
							? { data: { ...data, ipAddress: truncateIp(data.ipAddress as string | null) } }
							: { data },
				},
			},
		},

		hooks: {
			before: createAuthMiddleware(async (ctx) => {
				const path = ctx.path;
				const body = ctx.body as Record<string, unknown> | undefined;
				if (path === "/passkey/verify-registration" && body?.createSession) {
					throw new APIError("BAD_REQUEST", { message: "createSession is not supported" });
				}
				if (
					OAUTH_PATHS.has(path) &&
					(pscRequestProblem(body, pscConfigured()) ||
						!(await pscAcceptedFor(path, body?.callbackURL)))
				) {
					throw new APIError("NOT_FOUND", { message: "Not found" });
				}
				const emailLimit = EMAIL_RATE_LIMITS[path];
				if (emailLimit && isProduction && typeof body?.email === "string") {
					const key = emailRateLimitKey(`auth${path}`, body.email);
					if (!(await consumeRateLimit(getDb(), key, emailLimit))) {
						throw new APIError("TOO_MANY_REQUESTS", { message: "Too many requests." });
					}
				}
				if (!alwaysRequiresMfa(path) && !requiresStepUp(path)) {
					if (TRUST_DEVICE_PATHS.has(path) && body?.trustDevice) {
						// A trusted device would let the next password sign-in skip the second factor.
						return { context: { body: { ...body, trustDevice: false } } };
					}
					return;
				}
				const current = await getSessionFromCtx(ctx);
				if (!current) {
					// No session: the endpoint itself refuses (or it is a trusted server call).
					return;
				}
				if (sessionTooOld(current.session.createdAt)) {
					throw new APIError("UNAUTHORIZED", { message: "Session expired." });
				}
				if (!current.session.mfaVerifiedAt && alwaysRequiresMfa(path)) {
					throw mfaRequired();
				}
				const factors = await secondFactors(getDb(), current.user.id);
				if (!current.session.mfaVerifiedAt && hasSecondFactor(factors)) {
					throw mfaRequired();
				}
				const remaining = factorsLeftAfter(path, factors);
				if (remaining !== null && remaining < 1) {
					throw new APIError("BAD_REQUEST", {
						code: "LAST_SECOND_FACTOR",
						message: "Add another second factor before removing this one.",
					});
				}
			}),
			after: createAuthMiddleware(async (ctx) => {
				const path = ctx.path;
				if (isAPIError(ctx.context.returned) || ctx.context.returned instanceof Error) {
					return;
				}
				// Step-up: an existing password session proves a second factor without
				// a new session being created (Better Auth only creates one at sign-in
				// or when the factor is first confirmed, see databaseHooks above).
				const method =
					path === "/passkey/verify-registration" ? "passkey" : MFA_SESSION_PATHS[path];
				if (!method || path === "/passkey/verify-authentication" || ctx.context.newSession) {
					return;
				}
				const current = await getSessionFromCtx(ctx);
				// Checked again in the same session: the time moves, for what asks for a recent check
				// (the signature of a replacement contract). Adding a passkey checks nothing again.
				if (
					!current ||
					(current.session.mfaVerifiedAt && path === "/passkey/verify-registration")
				) {
					return;
				}
				await ctx.context.internalAdapter.updateSession(current.session.token, {
					mfaVerifiedAt: new Date(),
					mfaMethod: method,
				});
			}),
		},

		plugins: [
			// Pro Santé Connect only when configured (an empty list registers no provider).
			genericOAuth({ config: pscConfigured() ? [pscProviderConfig()] : [] }),
			twoFactor({
				issuer: "Apercura",
				backupCodeOptions: { amount: 10, length: 10 },
			}),
			passkey({
				rpName: "Apercura",
				authenticatorSelection: { userVerification: "required", residentKey: "preferred" },
			}),
			organization({
				ac,
				roles,
				creatorRole: "owner",
				// Organizations are created by the claim flow (server side), not by users.
				allowUserToCreateOrganization: false,
				// Invitations are created and accepted by tRPC `team.*` (the endpoints are
				// disabled, see ./policy); this keeps Better Auth's own default in line.
				invitationExpiresIn: 48 * HOUR,
				requireEmailVerificationOnInvitation: true,
			}),
			// Must stay last: forwards Set-Cookie from server-side auth calls.
			nextCookies(),
		],
	});
}

export type Auth = ReturnType<typeof createAuth>;

const globalForAuth = globalThis as typeof globalThis & { apercuraAuth?: Auth };

/** The Better Auth instance, created on first use (builds never need the database). */
export function getAuth(): Auth {
	globalForAuth.apercuraAuth ??= createAuth();
	return globalForAuth.apercuraAuth;
}

export type AuthSession = NonNullable<Awaited<ReturnType<Auth["api"]["getSession"]>>>;
