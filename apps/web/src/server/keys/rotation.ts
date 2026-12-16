import "server-only";
import type { Database } from "@apercura/db";
import {
	claimDocuments,
	locumContracts,
	locumMessages,
	locumOpeningAnswers,
	locumStudentLicences,
	practitionerContactRequests,
	removalRequests,
	reports,
} from "@apercura/db/schema";
import { and, asc, eq, gt, isNotNull, isNull } from "drizzle-orm";
import { resealBytes, resealText } from "../crypto/platform";
import { resealDocument } from "../locum/contract-store";
import { resealMessage } from "../locum/message-text";
import { resealAnswer } from "../openings/answer-text";
import { rewrapDataKeys } from "../phi";
import type { StorageDriver } from "../storage";

export interface RotationResult {
	/** Organization data keys re-wrapped by the active master key, and those left. */
	dataKeys: { rewrapped: number; remaining: number };
	/**
	 * Platform-key texts (reports, removal and contact requests, messages about replacements)
	 * re-encrypted with the active key.
	 */
	texts: number;
	/** Claim documents, student licences and contracts re-encrypted in the storage (null: none configured). */
	documents: number | null;
}

/**
 * Moves everything encrypted with an older master key to the active one
 * (`jobs:tick rotate-keys`), after ENCRYPTION_ACTIVE_KEY changed:
 *
 * 1. organization data keys are re-wrapped (patient data itself is encrypted
 *    with them and does not change);
 * 2. the platform-key texts of reports, removal requests, contact requests and messages about
 *    replacements are re-encrypted;
 * 3. claim documents, student licences and replacement contracts held in object storage are
 *    re-encrypted.
 *
 * Idempotent: a second run finds nothing to do. Once `dataKeys.remaining` is 0
 * and the run touched nothing, the old master key can leave ENCRYPTION_KEYS.
 */
export async function rotateKeys(
	db: Database,
	storage: StorageDriver | null,
): Promise<RotationResult> {
	const dataKeys = await rewrapDataKeys(db);

	let texts = 0;
	for (const row of await db
		.select({ id: reports.id, contentEnc: reports.contentEnc })
		.from(reports)) {
		const content = resealText(row.contentEnc, "reports", "content_enc", row.id);
		if (!content) continue;
		await db.update(reports).set({ contentEnc: content }).where(eq(reports.id, row.id));
		texts += 1;
	}
	for (const row of await db
		.select({
			id: removalRequests.id,
			contactEnc: removalRequests.contactEnc,
			messageEnc: removalRequests.messageEnc,
		})
		.from(removalRequests)) {
		const contact = resealText(row.contactEnc, "removal_requests", "contact_enc", row.id);
		const message = row.messageEnc
			? resealText(row.messageEnc, "removal_requests", "message_enc", row.id)
			: null;
		if (!contact && !message) continue;
		await db
			.update(removalRequests)
			.set({
				...(contact ? { contactEnc: contact } : {}),
				...(message ? { messageEnc: message } : {}),
			})
			.where(eq(removalRequests.id, row.id));
		texts += 1;
	}
	for (const row of await db
		.select({
			id: practitionerContactRequests.id,
			contentEnc: practitionerContactRequests.contentEnc,
		})
		.from(practitionerContactRequests)) {
		const content = resealText(
			row.contentEnc,
			"practitioner_contact_requests",
			"content_enc",
			row.id,
		);
		if (!content) continue;
		// The status clock (`updated_at`, the retention's start) is kept as it was.
		await db
			.update(practitionerContactRequests)
			.set({ contentEnc: content })
			.where(eq(practitionerContactRequests.id, row.id));
		texts += 1;
	}
	// Page by page: these are the only texts that can be many.
	let after = "00000000-0000-0000-0000-000000000000";
	for (;;) {
		const rows = await db
			.select({ id: locumMessages.id, bodyEnc: locumMessages.bodyEnc })
			.from(locumMessages)
			.where(and(isNotNull(locumMessages.bodyEnc), gt(locumMessages.id, after)))
			.orderBy(asc(locumMessages.id))
			.limit(500);
		for (const row of rows) {
			const body = row.bodyEnc && resealMessage(row.bodyEnc, row.id);
			if (!body) continue;
			// Not if its author deleted it meanwhile: the text never comes back.
			await db
				.update(locumMessages)
				.set({ bodyEnc: body })
				.where(and(eq(locumMessages.id, row.id), isNotNull(locumMessages.bodyEnc)));
			texts += 1;
		}
		const last = rows.at(-1);
		if (!last) break;
		after = last.id;
	}

	for (const row of await db
		.select({ id: locumOpeningAnswers.id, messageEnc: locumOpeningAnswers.messageEnc })
		.from(locumOpeningAnswers)
		.where(isNotNull(locumOpeningAnswers.messageEnc))) {
		const message = row.messageEnc && resealAnswer(row.messageEnc, row.id);
		if (!message) continue;
		// Not if its author took it back meanwhile: the text never comes back.
		await db
			.update(locumOpeningAnswers)
			.set({ messageEnc: message })
			.where(and(eq(locumOpeningAnswers.id, row.id), isNotNull(locumOpeningAnswers.messageEnc)));
		texts += 1;
	}

	let documents: number | null = null;
	if (storage) {
		documents = 0;
		for (const row of await db
			.select({
				id: locumContracts.id,
				documentKey: locumContracts.documentKey,
				signedKey: locumContracts.signedKey,
			})
			.from(locumContracts)) {
			for (const key of [row.documentKey, row.signedKey]) {
				if (key && (await resealDocument(storage, key, row.id))) documents += 1;
			}
		}
		const held = [
			{ table: "claim_documents", rows: claimDocuments },
			{ table: "student_licences", rows: locumStudentLicences },
		] as const;
		for (const { table, rows } of held) {
			for (const row of await db
				.select({ id: rows.id, storageKey: rows.storageKey })
				.from(rows)
				.where(isNull(rows.purgedAt))) {
				const object = await storage.get(row.storageKey);
				if (!object) continue;
				const sealed = resealBytes(object.body, table, "object", row.id);
				if (!sealed) continue;
				await storage.put(row.storageKey, sealed, "application/octet-stream");
				documents += 1;
			}
		}
	}
	return { dataKeys, texts, documents };
}
