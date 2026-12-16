/**
 * Synthetic Google and Microsoft calendar accounts for the tests: what stands for the network of
 * `accounts/http.ts`. No request ever leaves the process.
 */
import { createHash, randomUUID } from "node:crypto";
import { configureProviderNetwork } from "~/server/booking/calendar-sync/accounts/http";

export interface SentRequest {
	method: string;
	url: URL;
	authorization: string | null;
	headers: Headers;
	form: URLSearchParams;
	json: Record<string, unknown> | null;
}

export interface FakeAnswer {
	status?: number;
	body?: unknown;
	headers?: Record<string, string>;
}

/** Answers every request with `answer`; "silence" is a connection that fails. */
export function fakeNetwork(
	answer: (request: SentRequest) => FakeAnswer | "silence" | Promise<FakeAnswer | "silence">,
) {
	const requests: SentRequest[] = [];
	const waits: number[] = [];
	configureProviderNetwork({
		fetch: async (url, init) => {
			const headers = new Headers(init.headers);
			const text = typeof init.body === "string" ? init.body : "";
			const isJson = headers.get("content-type") === "application/json";
			const request: SentRequest = {
				method: init.method ?? "GET",
				url: new URL(url),
				authorization: headers.get("authorization"),
				headers,
				form: new URLSearchParams(isJson ? "" : text),
				json: isJson ? (JSON.parse(text) as Record<string, unknown>) : null,
			};
			requests.push(request);
			const given = await answer(request);
			if (given === "silence") throw new TypeError("fetch failed");
			const status = given.status ?? 200;
			const body = given.body === undefined ? null : JSON.stringify(given.body);
			return new Response(status === 204 ? null : body, { status, headers: given.headers });
		},
		sleep: async (ms) => {
			waits.push(ms);
		},
	});
	return { requests, waits };
}

interface SyntheticCalendar {
	name: string;
	primary: boolean;
	/** Every change ever made, in the provider's own words: a reading resumes from an index. */
	changes: Record<string, unknown>[];
	/** Events this application wrote, by identifier. */
	written: Map<string, Record<string, unknown>>;
}

export interface SyntheticAccount {
	calendars: Map<string, SyntheticCalendar>;
	add: (id: string, name: string, primary?: boolean) => SyntheticCalendar;
	/** The person agrees on the provider's page: the query they come back with. */
	consent: (authorizationUrl: string, scopes?: string[]) => { state: string; code: string };
	/** Ends every access token, as an hour does. */
	expireTokens: () => void;
	/** The person, or the provider, takes the access back. */
	withdraw: () => void;
	/** The cursors given so far are refused once. */
	expireCursors: () => void;
	/** Tokens given back to the provider. */
	revoked: string[];
	/** Every secret handed out: none may be found in clear anywhere. */
	secrets: string[];
	/** Answers instead of the account while it is set. */
	outage: FakeAnswer | "silence" | null;
	/** Renewals asked for. */
	renewals: () => number;
	answer: (request: SentRequest) => FakeAnswer | "silence";
}

export function syntheticAccount(provider: "google" | "microsoft"): SyntheticAccount {
	const google = provider === "google";
	const codes = new Map<string, { challenge: string; redirect: string; scope: string }>();
	const access = new Set<string>();
	const refresh = new Map<string, string>();
	const calendars = new Map<string, SyntheticCalendar>();
	const secrets: string[] = [];
	const revoked: string[] = [];
	let staleCursors = false;
	let renewals = 0;

	const secret = (kind: string) => {
		const value = `${kind}-${randomUUID()}`;
		secrets.push(value);
		return value;
	};
	const add = (id: string, name: string, primary = false) => {
		const calendar: SyntheticCalendar = { name, primary, changes: [], written: new Map() };
		calendars.set(id, calendar);
		return calendar;
	};
	const tokens = (scope: string, withRefresh: boolean): FakeAnswer => {
		const accessToken = secret("access");
		access.add(accessToken);
		const refreshToken = withRefresh ? secret("refresh") : null;
		if (refreshToken) refresh.set(refreshToken, scope);
		return {
			body: {
				access_token: accessToken,
				expires_in: 3599,
				token_type: "Bearer",
				scope,
				...(refreshToken ? { refresh_token: refreshToken } : {}),
			},
		};
	};
	const refused: FakeAnswer = {
		status: 400,
		body: { error: "invalid_grant", error_description: "Synthetic refusal" },
	};

	const token = ({ form }: SentRequest): FakeAnswer => {
		if (form.get("grant_type") === "authorization_code") {
			const code = codes.get(form.get("code") ?? "");
			codes.delete(form.get("code") ?? "");
			const challenge = createHash("sha256")
				.update(form.get("code_verifier") ?? "")
				.digest("base64url");
			const valid = code?.challenge === challenge && code.redirect === form.get("redirect_uri");
			return code && valid ? tokens(code.scope, true) : refused;
		}
		renewals += 1;
		const used = form.get("refresh_token") ?? "";
		const scope = refresh.get(used);
		if (scope === undefined) return refused;
		// Microsoft sends a new refresh token at each use. Stricter than the real one, which tolerates
		// the former: whoever does not keep the new one, or uses the same one twice, is out.
		if (!google) refresh.delete(used);
		return tokens(scope, !google);
	};

	const cursorOf = (url: URL) => url.searchParams.get(google ? "syncToken" : "$deltatoken");
	const changes = (calendar: SyntheticCalendar, url: URL): FakeAnswer => {
		const cursor = cursorOf(url);
		if (cursor !== null && staleCursors) {
			staleCursors = false;
			return google
				? { status: 410 }
				: { status: 410, body: { error: { code: "syncStateNotFound" } } };
		}
		const items = calendar.changes.slice(Number(cursor ?? 0));
		const next = String(calendar.changes.length);
		if (google) return { body: { items, nextSyncToken: next } };
		const link = new URL(url.pathname, url.origin);
		link.searchParams.set("$deltatoken", next);
		return { body: { value: items, "@odata.deltaLink": link.href } };
	};

	const list = (): FakeAnswer => {
		const all = [...calendars];
		return google
			? { body: { items: all.map(([id, { name, primary }]) => ({ id, summary: name, primary })) } }
			: {
					body: {
						value: all.map(([id, { name, primary }]) => ({ id, name, isDefaultCalendar: primary })),
					},
				};
	};

	const create = (json: SentRequest["json"]): FakeAnswer => {
		const id = `made-${randomUUID()}`;
		add(id, String(json?.summary ?? json?.name));
		return { status: google ? 200 : 201, body: { id } };
	};

	/** The events of one calendar, as each API addresses them. */
	const events = (
		calendar: SyntheticCalendar,
		{ method, url, json }: SentRequest,
		id: string | undefined,
	): FakeAnswer => {
		const { written } = calendar;
		if (method === "GET") {
			const filter = url.searchParams.get("$filter");
			if (!filter) return changes(calendar, url);
			const wanted = /ep\/value eq '([^']+)'/.exec(filter)?.[1];
			const found = [...written].filter(([, event]) => {
				const [property] = event.singleValueExtendedProperties as { value: string }[];
				return property?.value === wanted;
			});
			return { body: { value: found.map(([key]) => ({ id: key })) } };
		}
		if (method === "POST") {
			const key = google ? String(json?.id) : `event-${randomUUID()}`;
			if (written.has(key)) return { status: 409 };
			written.set(key, json ?? {});
			return { status: google ? 200 : 201, body: { id: key } };
		}
		const before = id === undefined ? undefined : written.get(id);
		if (id === undefined || !before) return { status: 404 };
		if (method === "DELETE") {
			written.delete(id);
			return { status: 204 };
		}
		written.set(id, { ...before, ...json });
		return { body: { id } };
	};

	const account: SyntheticAccount = {
		calendars,
		add,
		revoked,
		secrets,
		outage: null,
		renewals: () => renewals,
		consent: (authorizationUrl, scopes) => {
			const asked = new URL(authorizationUrl).searchParams;
			const code = secret("code");
			codes.set(code, {
				challenge: asked.get("code_challenge") ?? "",
				redirect: asked.get("redirect_uri") ?? "",
				scope: scopes?.join(" ") ?? asked.get("scope") ?? "",
			});
			return { state: asked.get("state") ?? "", code };
		},
		expireTokens: () => access.clear(),
		withdraw: () => {
			access.clear();
			refresh.clear();
		},
		expireCursors: () => {
			staleCursors = true;
		},
		answer: (request) => {
			const { url, method, json } = request;
			if (account.outage) return account.outage;
			if (url.pathname.endsWith("/token")) return token(request);
			if (url.pathname.endsWith("/revoke")) {
				revoked.push(request.form.get("token") ?? "");
				return {};
			}
			if (!access.has(request.authorization?.replace("Bearer ", "") ?? "")) return { status: 401 };
			const parts = url.pathname.split("/").map(decodeURIComponent);
			// Microsoft: /v1.0/me/events/{id}, whatever its calendar.
			if (parts.at(-2) === "events" && !parts.includes("calendars")) {
				const id = parts.at(-1) ?? "";
				const holder = [...calendars.values()].find(({ written }) => written.has(id));
				return holder ? events(holder, request, id) : { status: 404 };
			}
			const at = parts.indexOf("calendars");
			if (at < 0) return list();
			const calendarId = parts[at + 1];
			if (calendarId === undefined) return method === "POST" ? create(json) : list();
			const calendar = calendars.get(calendarId);
			if (!calendar) return { status: 404 };
			const rest = parts.slice(at + 2);
			if (rest.length === 0) return { body: { id: calendarId } };
			if (rest[0] === "calendarView") return changes(calendar, url);
			return events(calendar, request, rest[1]);
		},
	};
	return account;
}
