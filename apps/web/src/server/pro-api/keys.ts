import "server-only";
import type { Database } from "@apercura/db";
import { apiKeys, apiKeyUsage } from "@apercura/db/schema";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { recordAudit } from "../audit";
import { generateManageToken, hashToken } from "../crypto/platform";
import { consumeRateLimit } from "../rate-limit";
import { API_SCOPES, type ApiScope } from "./config";

/*
 * The keys of the API: an administrator creates one for an organisation, sees it once, and the
 * database keeps its SHA-256 only. A key is 256 random bits, so its hash needs no salt and is
 * looked up directly. Its use is one counter by UTC day, which is also its daily quota: nothing
 * records what was asked.
 */

const KEY_START = "apk_";
/** `apk_` and eight characters: enough to tell two keys apart, 48 bits of 256. */
const PREFIX_LENGTH = 12;
const KEY_SHAPE = /^apk_[A-Za-z0-9_-]{43}$/;

export type ApiKeyInput = {
	organizationName: string;
	scopes: ApiScope[];
	quotaPerMinute: number;
	quotaPerDay: number;
	expiresAt: Date;
};

/** The key as a request uses it. */
export type ActiveApiKey = {
	id: string;
	scopes: ApiScope[];
	quotaPerMinute: number;
	quotaPerDay: number;
};

/** Creates a key; `key` is in this answer only, and can never be read again. */
export async function createApiKey(
	db: Database,
	input: ApiKeyInput & { adminId: string; headers?: Headers },
): Promise<{ id: string; key: string; prefix: string }> {
	const key = `${KEY_START}${generateManageToken()}`;
	const prefix = key.slice(0, PREFIX_LENGTH);
	return db.transaction(async (tx) => {
		const [row] = await tx
			.insert(apiKeys)
			.values({
				organizationName: input.organizationName,
				keyPrefix: prefix,
				keyHash: hashToken(key),
				scopes: [...new Set(input.scopes)],
				quotaPerMinute: input.quotaPerMinute,
				quotaPerDay: input.quotaPerDay,
				expiresAt: input.expiresAt,
				createdBy: input.adminId,
			})
			.returning({ id: apiKeys.id });
		if (!row) throw new Error("The API key was not stored");
		await recordAudit(tx, {
			actor: input.adminId,
			action: "api_key.create",
			subjectType: "api_key",
			subjectId: row.id,
			headers: input.headers,
		});
		return { id: row.id, key, prefix };
	});
}

/** Stops a key at once. False when there is no such key, or it was already stopped. */
export async function revokeApiKey(
	db: Database,
	input: { id: string; adminId: string; headers?: Headers },
): Promise<boolean> {
	return db.transaction(async (tx) => {
		const revoked = await tx
			.update(apiKeys)
			.set({ revokedAt: sql`now()` })
			.where(and(eq(apiKeys.id, input.id), isNull(apiKeys.revokedAt)))
			.returning({ id: apiKeys.id });
		if (revoked.length === 0) return false;
		await recordAudit(tx, {
			actor: input.adminId,
			action: "api_key.revoke",
			subjectType: "api_key",
			subjectId: input.id,
			headers: input.headers,
		});
		return true;
	});
}

/** Every key, the latest first, with its use today and over the last 30 days. Never its hash. */
export async function listApiKeys(db: Database, nowMs: number) {
	const today = utcDay(nowMs);
	const requests = (since: string) =>
		sql<number>`coalesce(sum(${apiKeyUsage.requests}) filter (where ${apiKeyUsage.day} >= ${since}::date), 0)::integer`;
	const rows = await db
		.select({
			id: apiKeys.id,
			organizationName: apiKeys.organizationName,
			prefix: apiKeys.keyPrefix,
			scopes: apiKeys.scopes,
			quotaPerMinute: apiKeys.quotaPerMinute,
			quotaPerDay: apiKeys.quotaPerDay,
			expiresAt: apiKeys.expiresAt,
			revokedAt: apiKeys.revokedAt,
			createdAt: apiKeys.createdAt,
			requestsToday: requests(today),
			requestsMonth: requests(utcDay(nowMs - 29 * 86_400_000)),
		})
		.from(apiKeys)
		.leftJoin(apiKeyUsage, eq(apiKeyUsage.keyId, apiKeys.id))
		.groupBy(apiKeys.id)
		.orderBy(desc(apiKeys.createdAt));
	return rows.map(({ revokedAt, ...row }) => ({
		...row,
		scopes: knownScopes(row.scopes),
		status: revokedAt
			? ("revoked" as const)
			: row.expiresAt.getTime() <= nowMs
				? ("expired" as const)
				: ("active" as const),
	}));
}

const knownScopes = (scopes: readonly string[]): ApiScope[] =>
	API_SCOPES.filter((scope) => scopes.includes(scope));

/** The key of an `Authorization: Bearer` header, or null when it opens nothing now. */
export async function findApiKey(
	db: Database,
	authorization: string | null,
	nowMs: number,
): Promise<ActiveApiKey | null> {
	const key = /^Bearer +(\S+)$/i.exec(authorization ?? "")?.[1];
	if (!key || !KEY_SHAPE.test(key)) return null;
	const [row] = await db
		.select({
			id: apiKeys.id,
			scopes: apiKeys.scopes,
			quotaPerMinute: apiKeys.quotaPerMinute,
			quotaPerDay: apiKeys.quotaPerDay,
			expiresAt: apiKeys.expiresAt,
		})
		.from(apiKeys)
		.where(and(eq(apiKeys.keyHash, hashToken(key)), isNull(apiKeys.revokedAt)))
		.limit(1);
	if (!row || row.expiresAt.getTime() <= nowMs) return null;
	const { expiresAt: _, ...active } = row;
	return { ...active, scopes: knownScopes(active.scopes) };
}

export type QuotaResult =
	| { allowed: true; remainingToday: number }
	| { allowed: false; quota: "minute" | "day"; retryAfterSeconds: number };

/**
 * Counts one request against a key's two quotas. Each is a single atomic statement, so requests
 * sent together never pass more than the quota. A request refused for the minute is not counted
 * for the day.
 */
export async function consumeApiQuota(
	db: Database,
	key: ActiveApiKey,
	nowMs: number,
): Promise<QuotaResult> {
	const minute = { max: key.quotaPerMinute, windowSeconds: 60 };
	if (!(await consumeRateLimit(db, `pro-api:${key.id}`, minute))) {
		return { allowed: false, quota: "minute", retryAfterSeconds: 60 };
	}
	const [row] = await db
		.insert(apiKeyUsage)
		.values({ keyId: key.id, day: utcDay(nowMs), requests: 1 })
		.onConflictDoUpdate({
			target: [apiKeyUsage.keyId, apiKeyUsage.day],
			set: { requests: sql`${apiKeyUsage.requests} + 1` },
			setWhere: sql`${apiKeyUsage.requests} < ${key.quotaPerDay}`,
		})
		.returning({ requests: apiKeyUsage.requests });
	if (!row) {
		const midnight = Date.parse(`${utcDay(nowMs)}T00:00:00Z`) + 86_400_000;
		return {
			allowed: false,
			quota: "day",
			retryAfterSeconds: Math.max(1, Math.ceil((midnight - nowMs) / 1000)),
		};
	}
	return { allowed: true, remainingToday: key.quotaPerDay - row.requests };
}

function utcDay(nowMs: number): string {
	return new Date(nowMs).toISOString().slice(0, 10);
}
