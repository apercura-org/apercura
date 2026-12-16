/**
 * Google and Microsoft accounts, as this server is registered with them. Each exists only when its
 * client is configured (docs/calendar-accounts.md), and only with FEATURE_CALENDAR_SYNC. Nothing
 * here signs anyone in: these clients have no link with the sign-in ones.
 */
import { appOrigin } from "../../format";
import { calendarSyncEnabled } from "../config";

export const ACCOUNT_PROVIDERS = ["google", "microsoft"] as const;
export type AccountProvider = (typeof ACCOUNT_PROVIDERS)[number];

export interface AccountClient {
	provider: AccountProvider;
	clientId: string;
	clientSecret: string;
	authorizeUrl: string;
	tokenUrl: string;
}

const GOOGLE = "https://www.googleapis.com/auth/";

/**
 * The smallest accesses that work:
 *
 * - Google, reading: free/busy only (the events come without their title), and the names of the
 *   calendars, to choose which ones count. Writing: calendars this application made, no other
 *   (https://developers.google.com/workspace/calendar/api/auth).
 * - Microsoft, reading: events without their body nor attachments. Writing: Microsoft has nothing
 *   narrower than every calendar of the account, although only our own is written to
 *   (https://learn.microsoft.com/en-us/graph/permissions-reference#calendarsreadwrite).
 */
const SCOPES: Record<AccountProvider, { read: string[]; write: string[] }> = {
	google: {
		read: [`${GOOGLE}calendar.events.freebusy`, `${GOOGLE}calendar.calendarlist.readonly`],
		write: [`${GOOGLE}calendar.app.created`],
	},
	microsoft: { read: ["Calendars.ReadBasic"], write: ["Calendars.ReadWrite"] },
};

/** The client this server has at a provider, or null: the provider is then not offered. */
export function accountClient(
	provider: AccountProvider,
	env: NodeJS.ProcessEnv = process.env,
): AccountClient | null {
	if (!calendarSyncEnabled(env)) return null;
	if (provider === "google") {
		const { CALENDAR_GOOGLE_CLIENT_ID: clientId, CALENDAR_GOOGLE_CLIENT_SECRET: clientSecret } =
			env;
		if (!clientId || !clientSecret) return null;
		return {
			provider,
			clientId,
			clientSecret,
			authorizeUrl: "https://accounts.google.com/o/oauth2/v2/auth",
			tokenUrl: "https://oauth2.googleapis.com/token",
		};
	}
	const { CALENDAR_MICROSOFT_CLIENT_ID: clientId, CALENDAR_MICROSOFT_CLIENT_SECRET: clientSecret } =
		env;
	if (!clientId || !clientSecret) return null;
	const base = `https://login.microsoftonline.com/${encodeURIComponent(
		env.CALENDAR_MICROSOFT_TENANT || "common",
	)}/oauth2/v2.0`;
	return {
		provider,
		clientId,
		clientSecret,
		authorizeUrl: `${base}/authorize`,
		tokenUrl: `${base}/token`,
	};
}

/** The providers the settings offer. */
export function accountProviders(env: NodeJS.ProcessEnv = process.env): AccountProvider[] {
	return ACCOUNT_PROVIDERS.filter((provider) => accountClient(provider, env) !== null);
}

/** The address each provider must be told: where it sends the person back. */
export function redirectUri(provider: AccountProvider): string {
	return `${appOrigin()}/api/pro/calendar-account/${provider}`;
}

/** What is asked for. Writing to a Microsoft calendar covers reading it. */
export function requestedScopes(provider: AccountProvider, withWriting: boolean): string[] {
	const { read, write } = SCOPES[provider];
	if (provider === "microsoft") return [...(withWriting ? write : read), "offline_access"];
	return withWriting ? [...read, ...write] : read;
}

/** `https://graph.microsoft.com/Calendars.Read` and `calendars.read` are the same scope. */
const shortName = (scope: string) => scope.split("/").at(-1)?.toLowerCase() ?? "";

/**
 * What the person really allowed: both providers let them leave some of it out. Without a list, the
 * token has what was asked for (RFC 6749, section 5.1).
 */
export function grantedAccess(
	provider: AccountProvider,
	scopes: readonly string[] | null,
	asked: { withWriting: boolean },
): { read: boolean; write: boolean } {
	if (scopes === null) return { read: true, write: asked.withWriting };
	const granted = new Set(scopes.map(shortName));
	const write = SCOPES[provider].write.every((scope) => granted.has(shortName(scope)));
	const read =
		SCOPES[provider].read.every((scope) => granted.has(shortName(scope))) ||
		(provider === "microsoft" && (write || granted.has("calendars.read")));
	return { read, write: write && asked.withWriting };
}

export const ACCOUNT_LIMITS = {
	/** From the button to the return: the time to sign in, with a second factor. */
	requestTtlMs: 10 * 60_000,
	/** A token this close to its end is renewed first. */
	expiryMarginMs: 60_000,
	/** Tries of one request, the first included. */
	attempts: 3,
	/** Longest wait between two of them; a provider that asks for more is left until the next run. */
	maxWaitMs: 5_000,
	/** Longest delay a provider's Retry-After can put off the next reading. */
	maxRetryAfterMs: 24 * 60 * 60_000,
	/** Events remembered for one link, over all its calendars. */
	maxEvents: 20_000,
} as const;
