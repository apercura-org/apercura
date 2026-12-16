import "server-only";
import { createHash } from "node:crypto";
import type { Database, Sql } from "@apercura/db";
import type { z } from "zod";
import { getDb } from "../db";
import { clientRateLimitKey, consumeRateLimit } from "../rate-limit";
import { type ApiScope, PRO_API_LIMITS, proApiEnabled } from "./config";
import { consumeApiQuota, findApiKey } from "./keys";
import { ApiProblem, problemResponse } from "./problem";

/*
 * What every answer of `/api/v1` goes through: the flag, the key, its scope, its quotas, then the
 * answer with its ETag, or the error as `application/problem+json`. The order matters: a request
 * without a valid key never reaches the directory, and one outside the key's scopes costs no quota.
 */

export type ApiRequest = {
	sql: Sql;
	/** The query string read by `schema`: an unknown, repeated or malformed parameter is a 400. */
	query: <T extends z.ZodType>(schema: T) => z.infer<T>;
};

/** Answers for one key must not be kept by a shared cache, and must be asked again each time. */
const CACHING = { "Cache-Control": "private, no-cache", Vary: "Authorization" };

export function apiNotFound(): ApiProblem {
	return new ApiProblem(404, "NOT_FOUND", "This API is not available here.");
}

/** Whether `If-None-Match` names this body: a list of tags, weak or not, or `*`. */
function matches(header: string | null, etag: string): boolean {
	return (header ?? "")
		.split(",")
		.map((tag) => tag.trim().replace(/^W\//, ""))
		.some((tag) => tag === etag || tag === "*");
}

/** A JSON body with its ETag, or 304 without it when the client already holds it. */
export function jsonWithEtag(request: Request, body: unknown, headers: Record<string, string>) {
	const text = JSON.stringify(body);
	const etag = `"${createHash("sha256").update(text, "utf8").digest("base64url").slice(0, 27)}"`;
	const all = { ...headers, ETag: etag };
	if (matches(request.headers.get("if-none-match"), etag)) {
		return new Response(null, { status: 304, headers: all });
	}
	return new Response(text, {
		status: 200,
		headers: { ...all, "Content-Type": "application/json; charset=utf-8" },
	});
}

function readQuery(request: Request) {
	return <T extends z.ZodType>(schema: T): z.infer<T> => {
		const values: Record<string, string> = {};
		for (const [name, value] of new URL(request.url).searchParams) {
			if (Object.hasOwn(values, name)) {
				throw new ApiProblem(400, "INVALID_PARAMETER", `${name} is given twice.`);
			}
			values[name] = value;
		}
		const parsed = schema.safeParse(values);
		if (parsed.success) return parsed.data;
		const detail = parsed.error.issues
			.slice(0, 5)
			.map((issue) => [issue.path.join("."), issue.message].filter(Boolean).join(": "))
			.join("; ");
		throw new ApiProblem(400, "INVALID_PARAMETER", detail);
	};
}

async function authorised(db: Database, request: Request, scope: ApiScope, nowMs: number) {
	const key = await findApiKey(db, request.headers.get("authorization"), nowMs);
	if (!key) {
		const client = clientRateLimitKey("pro-api-unknown", request.headers);
		if (!(await consumeRateLimit(db, client, PRO_API_LIMITS.unknownKeys))) {
			throw new ApiProblem(429, "TOO_MANY_REQUESTS", "Too many requests without a valid key.", {
				"Retry-After": "60",
			});
		}
		throw new ApiProblem(
			401,
			"INVALID_KEY",
			"Send a valid key in the Authorization header: Bearer apk_….",
			{ "WWW-Authenticate": "Bearer" },
		);
	}
	if (!key.scopes.includes(scope)) {
		throw new ApiProblem(403, "SCOPE_NOT_GRANTED", `This key does not open ${scope}.`);
	}
	const quota = await consumeApiQuota(db, key, nowMs);
	if (!quota.allowed) {
		throw new ApiProblem(
			429,
			quota.quota === "day" ? "DAILY_QUOTA_EXCEEDED" : "MINUTE_QUOTA_EXCEEDED",
			quota.quota === "day"
				? "The key's requests of the day are used up. Days are counted in UTC."
				: "The key's requests of the minute are used up.",
			{ "Retry-After": String(quota.retryAfterSeconds) },
		);
	}
	return {
		"X-Quota-Limit": String(key.quotaPerDay),
		"X-Quota-Remaining": String(quota.remainingToday),
	};
}

/** Answers one request of the API with what `run` reads. */
export async function answerApi(
	request: Request,
	scope: ApiScope,
	run: (api: ApiRequest) => Promise<unknown>,
	nowMs: number = Date.now(),
): Promise<Response> {
	let quota: Record<string, string> = {};
	try {
		if (!proApiEnabled()) throw apiNotFound();
		const db = getDb();
		quota = await authorised(db, request, scope, nowMs);
		// PostgreSQL's text has no NUL: said here, for an id and a parameter alike.
		if (request.url.includes("%00")) {
			throw new ApiProblem(400, "INVALID_PARAMETER", "The address holds a NUL character.");
		}
		const body = await run({ sql: db.$client, query: readQuery(request) });
		return jsonWithEtag(request, body, { ...CACHING, ...quota });
	} catch (error) {
		if (error instanceof ApiProblem) return problemResponse(error, quota);
		// Its name only: a query's error can quote its parameters.
		console.error(`API request failed: ${error instanceof Error ? error.name : "unknown error"}`);
		return problemResponse(
			new ApiProblem(500, "INTERNAL_ERROR", "The request could not be answered. Try again later."),
			quota,
		);
	}
}
