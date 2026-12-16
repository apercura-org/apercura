/**
 * OAuth 2 with the two providers: the authorization code flow with PKCE (RFC 6749, RFC 7636), the
 * renewal of the tokens, and giving an access back.
 *
 * - https://developers.google.com/identity/protocols/oauth2/web-server
 * - https://learn.microsoft.com/en-us/entra/identity-platform/v2-oauth2-auth-code-flow
 */
import { createHash } from "node:crypto";
import { SYNC_LIMITS } from "../config";
import { CalendarSyncError } from "../errors";
import { ACCOUNT_LIMITS, type AccountClient, redirectUri, requestedScopes } from "./config";
import {
	field,
	type ProviderAnswer,
	type ProviderRequest,
	providerRequest,
	textField,
} from "./http";

export interface TokenGrant {
	accessToken: string;
	/** Epoch milliseconds. */
	accessExpiresAt: number;
	/** Absent when the provider keeps the former one valid (Google); Microsoft sends a new one. */
	refreshToken: string | null;
	scopes: string[] | null;
}

/** Where the person gives the access: the provider's own page, never one of ours. */
export function authorizationUrl(
	client: AccountClient,
	request: { state: string; verifier: string; withWriting: boolean },
): string {
	const url = new URL(client.authorizeUrl);
	url.search = new URLSearchParams({
		client_id: client.clientId,
		response_type: "code",
		redirect_uri: redirectUri(client.provider),
		scope: requestedScopes(client.provider, request.withWriting).join(" "),
		state: request.state,
		code_challenge: createHash("sha256").update(request.verifier).digest("base64url"),
		code_challenge_method: "S256",
		// Google only gives a refresh token offline, and only once unless consent is asked again.
		...(client.provider === "google"
			? { access_type: "offline", prompt: "consent select_account" }
			: { response_mode: "query", prompt: "select_account" }),
	}).toString();
	return url.href;
}

export function exchangeCode(
	client: AccountClient,
	input: { code: string; verifier: string },
): Promise<TokenGrant> {
	return tokenRequest(
		client,
		{
			grant_type: "authorization_code",
			code: input.code,
			code_verifier: input.verifier,
			redirect_uri: redirectUri(client.provider),
		},
		// The code works once: a second try could only fail, and make the provider suspicious.
		false,
	);
}

export function renewTokens(client: AccountClient, refreshToken: string): Promise<TokenGrant> {
	return tokenRequest(client, { grant_type: "refresh_token", refresh_token: refreshToken }, true);
}

/** The access was taken back, expired, or needs the person again. */
const RECONNECT = new Set(["invalid_grant", "interaction_required", "consent_required"]);
/** Our own registration is wrong: whoever runs this server has to know. */
const MISCONFIGURED = new Set(["invalid_client", "unauthorized_client", "invalid_scope"]);

async function tokenRequest(
	client: AccountClient,
	form: Record<string, string>,
	repeatable: boolean,
): Promise<TokenGrant> {
	const { status, body } = await providerRequest(client.tokenUrl, {
		method: "POST",
		form: { ...form, client_id: client.clientId, client_secret: client.clientSecret },
		repeatable,
		// A renewal holds a database connection meanwhile.
		deadlineMs: Date.now() + SYNC_LIMITS.requestTimeoutMs,
	});
	const accessToken = textField(body, "access_token");
	if (status === 200 && accessToken) {
		const lifetime = Number(field(body, "expires_in"));
		return {
			accessToken,
			accessExpiresAt: Date.now() + (Number.isFinite(lifetime) ? lifetime : 0) * 1000,
			refreshToken: textField(body, "refresh_token"),
			scopes: textField(body, "scope")?.split(/\s+/).filter(Boolean) ?? null,
		};
	}
	const code = textField(body, "error") ?? "";
	if (RECONNECT.has(code)) throw new CalendarSyncError("SYNC_RECONNECT");
	if (MISCONFIGURED.has(code)) {
		console.error(`Calendar accounts: ${client.provider} refuses this server's client (${code})`);
	}
	throw new CalendarSyncError("SYNC_UNREACHABLE");
}

/**
 * Gives an access back to Google, which ends every token the account gave to this client's project
 * ("Revocation removes all OAuth 2.0 scopes previously granted to a project", page above). True
 * once it is over, also when it already was. Microsoft has no such request: its only one signs the
 * person out of everything (https://learn.microsoft.com/en-us/graph/api/user-revokesigninsessions).
 */
export async function revokeGoogleToken(refreshToken: string): Promise<boolean> {
	const { status, body } = await providerRequest("https://oauth2.googleapis.com/revoke", {
		method: "POST",
		form: { token: refreshToken },
	});
	return status === 200 || (status === 400 && textField(body, "error") === "invalid_token");
}

/** Gives a valid access token; `refused` is one the provider just turned down. */
export type AccessToken = (refused?: string) => Promise<string>;

/** The token of a fresh authorization, before there is a link to keep it. */
export function grantedToken(grant: TokenGrant): AccessToken {
	return async (refused) => {
		if (refused !== undefined) throw new CalendarSyncError("SYNC_AUTH_FAILED");
		return grant.accessToken;
	};
}

/** Whether a stored access token may still be used. */
export function isFresh(
	tokens: { accessToken: string | null; accessExpiresAt: number },
	refused?: string,
): tokens is { accessToken: string; accessExpiresAt: number } {
	return (
		tokens.accessToken !== null &&
		tokens.accessToken !== refused &&
		tokens.accessExpiresAt - ACCOUNT_LIMITS.expiryMarginMs > Date.now()
	);
}

/** What the providers have in common: a request signed with the account's token. */
export async function accountRequest(
	token: AccessToken,
	url: string,
	request: ProviderRequest = {},
): Promise<ProviderAnswer> {
	let bearer = await token();
	for (let renewed = false; ; renewed = true) {
		const answer = await providerRequest(url, {
			...request,
			headers: { ...request.headers, authorization: `Bearer ${bearer}` },
		});
		if (answer.status !== 401) return answer;
		// Taken back before its end: one new token, then the access itself is the problem.
		if (renewed) throw new CalendarSyncError("SYNC_AUTH_FAILED");
		bearer = await token(bearer);
	}
}
