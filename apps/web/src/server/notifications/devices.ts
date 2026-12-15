import { createHash, ECDH } from "node:crypto";
import type { Database } from "@apercura/db";
import { pushSubscriptions } from "@apercura/db/schema";
import { and, desc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { deviceLabel } from "./device-label";
import { allowedPushEndpoint } from "./push-endpoint";

/** More browsers than anyone uses: past it, the one unused for the longest goes. */
const MAX_DEVICES = 10;

const decode = (value: string) => Buffer.from(value, "base64url");
const base64url = z
	.string()
	.max(120)
	.regex(/^[A-Za-z0-9_-]+={0,2}$/);

/** A point of the curve, not just 65 bytes: anything else could never be encrypted for. */
function isP256Point(key: string): boolean {
	try {
		return decode(key).length === 65 && Boolean(ECDH.convertKey(decode(key), "prime256v1"));
	} catch {
		return false;
	}
}

/** What `PushSubscription.toJSON()` gives: an endpoint, checked by `registerDevice`, and two keys. */
export const pushSubscriptionInput = z.object({
	endpoint: z.string().min(1).max(2_048),
	keys: z.object({
		p256dh: base64url.refine(isP256Point),
		auth: base64url.refine((value) => decode(value).length === 16),
	}),
});

/**
 * What a browser compares with its own endpoint to find itself in the list: the endpoint is a
 * secret, so it never comes back from the server, nor travels again once registered.
 */
export function endpointFingerprint(endpoint: string): string {
	return createHash("sha256").update(endpoint).digest("base64url");
}

/** The browser's push service is not one this server may call (`PUSH_SERVICE_HOSTS`). */
export class UnknownPushServiceError extends Error {
	constructor() {
		super("UNKNOWN_PUSH_SERVICE");
		this.name = "UnknownPushServiceError";
	}
}

/**
 * Registers the browser for an account. The endpoint belongs to the browser, not to a person:
 * registered by someone else before (a shared computer), it changes hands.
 */
export async function registerDevice(
	db: Database,
	userId: string,
	input: z.infer<typeof pushSubscriptionInput>,
	userAgent: string | null,
): Promise<void> {
	if (!allowedPushEndpoint(input.endpoint)) throw new UnknownPushServiceError();
	const values = { userId, ...input.keys, label: deviceLabel(userAgent), lastUsedAt: new Date() };
	await db.transaction(async (tx) => {
		const [device] = await tx
			.insert(pushSubscriptions)
			.values({ endpoint: input.endpoint, ...values })
			.onConflictDoUpdate({
				target: pushSubscriptions.endpoint,
				set: values,
				setWhere: eq(pushSubscriptions.userId, userId),
			})
			.returning({ id: pushSubscriptions.id });
		if (!device) {
			// Someone else's registration: deleted rather than updated, so that what was queued for
			// the previous person never reaches the browser of the new one.
			await tx.delete(pushSubscriptions).where(eq(pushSubscriptions.endpoint, input.endpoint));
			await tx.insert(pushSubscriptions).values({ endpoint: input.endpoint, ...values });
		}
		await tx.execute(sql`
			delete from directory.push_subscriptions where id in (
				select id from directory.push_subscriptions
				where user_id = ${userId}
				order by last_used_at desc
				offset ${MAX_DEVICES}
			)
		`);
	});
}

export async function listDevices(db: Database, userId: string) {
	const rows = await db
		.select({
			id: pushSubscriptions.id,
			label: pushSubscriptions.label,
			endpoint: pushSubscriptions.endpoint,
			createdAt: pushSubscriptions.createdAt,
		})
		.from(pushSubscriptions)
		.where(eq(pushSubscriptions.userId, userId))
		.orderBy(desc(pushSubscriptions.createdAt));
	return rows.map(({ endpoint, ...row }) => ({
		...row,
		fingerprint: endpointFingerprint(endpoint),
	}));
}

/** Stops sending to a device. Another account's id removes nothing. */
export async function removeDevice(db: Database, userId: string, id: string): Promise<void> {
	await db
		.delete(pushSubscriptions)
		.where(and(eq(pushSubscriptions.id, id), eq(pushSubscriptions.userId, userId)));
}
