import { timingSafeEqual } from "node:crypto";
import type { Database } from "@apercura/db";
import { waitlistEntries } from "@apercura/db/schema";
import { and, eq } from "drizzle-orm";
import { waitlistWithdrawalMac } from "~/server/phi";
import { endEntries } from "./lifecycle";

/*
 * The signed link each waiting-list email carries (`<entry id>.<signature>`). It names a random
 * id and nothing about the person; only opening it and pressing the button, or a mail client's
 * one-click post, takes the entry off the list.
 */

const TOKEN =
	/^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.([A-Za-z0-9_-]{43})$/;

export function withdrawalToken(entryId: string): string {
	return `${entryId}.${waitlistWithdrawalMac(entryId)}`;
}

/** The entry a token names, or null when this server did not sign it. */
export function readWithdrawalToken(token: string): string | null {
	const [, entryId, signature] = TOKEN.exec(token) ?? [];
	if (!entryId || !signature) {
		return null;
	}
	const expected = Buffer.from(waitlistWithdrawalMac(entryId));
	return timingSafeEqual(expected, Buffer.from(signature)) ? entryId : null;
}

export async function isWaiting(db: Database, entryId: string): Promise<boolean> {
	const [row] = await db
		.select({ id: waitlistEntries.id })
		.from(waitlistEntries)
		.where(and(eq(waitlistEntries.id, entryId), eq(waitlistEntries.status, "active")))
		.limit(1);
	return row !== undefined;
}

/** Takes the entry off the list. An entry already gone is the same success. */
export async function withdraw(db: Database, entryId: string, nowMs: number) {
	await db.transaction((tx) => endEntries(tx, eq(waitlistEntries.id, entryId), "withdrawn", nowMs));
}
