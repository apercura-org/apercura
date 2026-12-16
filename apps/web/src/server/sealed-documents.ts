import "server-only";
import { randomUUID } from "node:crypto";
import type { Database } from "@apercura/db";
import { sql } from "drizzle-orm";
import { at } from "./booking/sql-time";
import { openBytes, sealBytes } from "./crypto/platform";
import type { StorageDriver } from "./storage";

/*
 * Supporting documents read by an administrator: the proofs of a claim, a student's licence. One
 * set of rules for both: the accepted types and size, sealed with the platform key before they
 * reach the object storage, never public, deleted a month after the decision.
 */

const DOCUMENT_TYPES = ["application/pdf", "image/jpeg", "image/png", "image/webp"] as const;
export const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024;
const DOCUMENT_RETENTION_DAYS = 30;

/** When a document goes once the decision it served is taken. */
export function documentPurgeDate(decidedAtMs: number): Date {
	return new Date(decidedAtMs + DOCUMENT_RETENTION_DAYS * 86_400_000);
}

/** Tables that describe such documents; part of the sealing context, never changed. */
type DocumentTable = "claim_documents" | "student_licences";

const TABLES: Record<DocumentTable, { row: string; prefix: string }> = {
	claim_documents: { row: "directory.claim_documents", prefix: "claims" },
	student_licences: { row: "locum.student_licences", prefix: "licences" },
};

/** Magic bytes of the accepted document types (the declared type is never trusted alone). */
function sniffDocumentType(bytes: Uint8Array): (typeof DOCUMENT_TYPES)[number] | null {
	const starts = (...values: number[]) => values.every((value, index) => bytes[index] === value);
	if (starts(0x25, 0x50, 0x44, 0x46, 0x2d)) return "application/pdf";
	if (starts(0xff, 0xd8, 0xff)) return "image/jpeg";
	if (starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "image/png";
	if (starts(0x52, 0x49, 0x46, 0x46) && String.fromCharCode(...bytes.subarray(8, 12)) === "WEBP") {
		return "image/webp";
	}
	return null;
}

/** The type of an upload, or null when it is empty, too large or of another type. */
export function documentType(bytes: Uint8Array): (typeof DOCUMENT_TYPES)[number] | null {
	if (bytes.byteLength === 0 || bytes.byteLength > MAX_DOCUMENT_BYTES) return null;
	return sniffDocumentType(bytes);
}

/** Seals the bytes for the row `id`, stores them under a random key and returns that key. */
export async function storeDocument(
	storage: StorageDriver,
	table: DocumentTable,
	id: string,
	bytes: Uint8Array,
): Promise<string> {
	const storageKey = `${TABLES[table].prefix}/${randomUUID()}`;
	await storage.put(storageKey, sealBytes(bytes, table, "object", id), "application/octet-stream");
	return storageKey;
}

/** Decrypts the document of the row `id`, or null when its object is gone. */
export async function openDocument(
	storage: StorageDriver,
	table: DocumentTable,
	document: { id: string; storageKey: string; contentType: string },
) {
	const object = await storage.get(document.storageKey);
	if (!object) return null;
	return {
		body: openBytes(object.body, table, "object", document.id),
		contentType: document.contentType,
	};
}

/** A decrypted document for an administrator's own tab: nothing is cached, nothing runs in it. */
export function documentResponse(document: { body: Uint8Array; contentType: string }): Response {
	return new Response(new Uint8Array(document.body), {
		headers: {
			"content-type": document.contentType,
			"content-disposition": "inline",
			"cache-control": "no-store, private",
			"x-content-type-options": "nosniff",
			// A PDF or image only: no script, no frame, no form, no outgoing request.
			"content-security-policy":
				"default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox",
		},
	});
}

/** Deletes the documents of one table whose retention ended, 500 at a time; returns how many. */
export async function purgeDocuments(
	db: Database,
	storage: StorageDriver,
	table: DocumentTable,
	nowMs: number,
): Promise<number> {
	const rows = sql.raw(TABLES[table].row);
	const due = await db.execute<{ id: string; storage_key: string }>(sql`
		select id, storage_key from ${rows}
		where purged_at is null and purge_after is not null and purge_after <= ${at(nowMs)}
		order by purge_after
		limit 500
	`);
	for (const document of due) {
		await storage.delete(document.storage_key);
		await db.execute(sql`
			update ${rows} set purged_at = ${at(nowMs)} where id::text = ${document.id}
		`);
	}
	return due.length;
}
