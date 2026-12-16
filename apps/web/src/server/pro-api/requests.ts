import "server-only";
import { randomUUID } from "node:crypto";
import type { Database } from "@apercura/db";
import { apiRequests } from "@apercura/db/schema";
import { eq, sql } from "drizzle-orm";
import { recordAudit } from "../audit";
import { at } from "../booking/sql-time";
import { openText, sealText } from "../crypto/platform";
import { API_REQUEST_RETENTION_MONTHS } from "./config";

/*
 * "We would like to use the API": who asks, for what. Stored encrypted for the administrators'
 * queue, who write back by e-mail. Nothing here creates a key.
 */

export const API_REQUEST_STATUSES = ["new", "contacted", "closed"] as const;
export type ApiRequestStatus = (typeof API_REQUEST_STATUSES)[number];

export type ApiRequestContent = {
	organization: string;
	role: string;
	need: string;
	/** What they expect to ask, in their own words. */
	volume: string;
	email: string;
};

const TABLE = "api_requests";
const COLUMN = "content_enc";

export async function submitApiRequest(
	db: Database,
	{ locale, ...content }: ApiRequestContent & { locale: string },
) {
	const id = randomUUID();
	await db.insert(apiRequests).values({
		id,
		contentEnc: sealText(JSON.stringify(content), TABLE, COLUMN, id),
		locale,
	});
	return { id };
}

/** The queue of one status: new requests oldest first (a queue), the others newest first. */
export async function apiRequestQueue(db: Database, status: ApiRequestStatus) {
	return db
		.select({
			id: apiRequests.id,
			locale: apiRequests.locale,
			createdAt: apiRequests.createdAt,
			updatedAt: apiRequests.updatedAt,
		})
		.from(apiRequests)
		.where(eq(apiRequests.status, status))
		.orderBy(
			status === "new" ? sql`${apiRequests.createdAt} asc` : sql`${apiRequests.createdAt} desc`,
		)
		.limit(200);
}

/** How many requests each status holds. */
export async function apiRequestCounts(db: Database) {
	const rows = await db
		.select({ status: apiRequests.status, count: sql<number>`count(*)::integer` })
		.from(apiRequests)
		.groupBy(apiRequests.status);
	const counts: Record<ApiRequestStatus, number> = { new: 0, contacted: 0, closed: 0 };
	for (const row of rows) counts[row.status as ApiRequestStatus] = row.count;
	return counts;
}

/** Decrypts one request for an administrator, after the audit entry. Null: no such request. */
export async function readApiRequest(
	db: Database,
	input: { id: string; adminId: string; headers?: Headers },
): Promise<(ApiRequestContent & { id: string }) | null> {
	const [row] = await db.select().from(apiRequests).where(eq(apiRequests.id, input.id));
	if (!row) return null;
	await recordAudit(db, {
		actor: input.adminId,
		action: "api_request.decrypt",
		subjectType: "api_request",
		subjectId: row.id,
		headers: input.headers,
	});
	const content = JSON.parse(openText(row.contentEnc, TABLE, COLUMN, row.id)) as ApiRequestContent;
	return { id: row.id, ...content };
}

/** Moves a request to another status (audited). False: no such request. */
export async function setApiRequestStatus(
	db: Database,
	input: { id: string; adminId: string; status: ApiRequestStatus; headers?: Headers },
): Promise<boolean> {
	const updated = await db
		.update(apiRequests)
		.set({ status: input.status, handledBy: input.adminId, updatedAt: new Date() })
		.where(eq(apiRequests.id, input.id))
		.returning({ id: apiRequests.id });
	if (updated.length === 0) return false;
	await recordAudit(db, {
		actor: input.adminId,
		action: "api_request.status",
		subjectType: "api_request",
		subjectId: input.id,
		headers: input.headers,
	});
	return true;
}

/**
 * Deletes the requests sent 12 months ago or more, whatever their status: what the form promises.
 * Runs with the flags off too.
 */
export async function purgeApiRequests(db: Database, nowMs: number): Promise<number> {
	const deleted = await db.execute(sql`
		delete from directory.api_requests
		where created_at <= ${at(nowMs)} - make_interval(months => ${API_REQUEST_RETENTION_MONTHS}::integer)
	`);
	return deleted.count ?? 0;
}
