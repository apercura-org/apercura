import "server-only";
import type { Database } from "@apercura/db";
import {
	apiRequests,
	calendarRevocations,
	claimDocuments,
	claimLetters,
	locumContracts,
	locumMessages,
	locumOpeningAnswers,
	locumStudentLicences,
	messagingMessages,
	newPatientAlertRecipients,
	practitionerContactRequests,
	removalRequests,
	reports,
} from "@apercura/db/schema";
import { and, asc, eq, gt, isNotNull, isNull } from "drizzle-orm";
import { resealLetterCode } from "../claims/letters/code";
import { resealBytes, resealText } from "../crypto/platform";
import { resealDocument } from "../locum/contract-store";
import { resealMessage as resealLocumMessage } from "../locum/message-text";
import { resealMessage } from "../messaging/message-text";
import { resealAlertEmail } from "../new-patient-alerts/address";
import { resealAnswer } from "../openings/answer-text";
import { rewrapDataKeys } from "../phi";
import type { StorageDriver } from "../storage";

export interface RotationResult {
	/** Organization data keys re-wrapped by the active master key, and those left. */
	dataKeys: { rewrapped: number; remaining: number };
	/**
	 * Platform-key texts (reports, removal, contact and API requests, messages of practitioners,
	 * addresses of the alerts about new patients, codes of the letters not posted yet) re-encrypted
	 * with the active key.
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
 * 2. the platform-key texts of reports, removal requests, contact requests, requests for the API
 *    and messages of practitioners, the addresses of the alerts about new patients, the codes of the
 *    letters not posted yet and the calendar accesses waiting to be given back are re-encrypted;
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
	for (const row of await db
		.select({ id: apiRequests.id, contentEnc: apiRequests.contentEnc })
		.from(apiRequests)) {
		const content = resealText(row.contentEnc, "api_requests", "content_enc", row.id);
		if (!content) continue;
		await db.update(apiRequests).set({ contentEnc: content }).where(eq(apiRequests.id, row.id));
		texts += 1;
	}
	texts += await rotateMessages(db, locumMessages, resealLocumMessage);
	texts += await rotateMessages(db, messagingMessages, resealMessage);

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
	for (const row of await db
		.select({ id: calendarRevocations.id, tokenEnc: calendarRevocations.tokenEnc })
		.from(calendarRevocations)) {
		const token = resealText(row.tokenEnc, "calendar_revocations", "token_enc", row.id);
		if (!token) continue;
		await db
			.update(calendarRevocations)
			.set({ tokenEnc: token })
			.where(eq(calendarRevocations.id, row.id));
		texts += 1;
	}

	// Page by page, as the messages below: the addresses that asked to be told who takes new patients.
	let after = "00000000-0000-0000-0000-000000000000";
	for (;;) {
		const rows = await db
			.select({ id: newPatientAlertRecipients.id, emailEnc: newPatientAlertRecipients.emailEnc })
			.from(newPatientAlertRecipients)
			.where(gt(newPatientAlertRecipients.id, after))
			.orderBy(asc(newPatientAlertRecipients.id))
			.limit(500);
		for (const row of rows) {
			const email = resealAlertEmail(row.emailEnc, row.id);
			if (!email) continue;
			await db
				.update(newPatientAlertRecipients)
				.set({ emailEnc: email })
				.where(eq(newPatientAlertRecipients.id, row.id));
			texts += 1;
		}
		const last = rows.at(-1);
		if (!last) break;
		after = last.id;
	}

	for (const row of await db
		.select({ id: claimLetters.id, codeEnc: claimLetters.codeEnc })
		.from(claimLetters)
		.where(isNotNull(claimLetters.codeEnc))) {
		const code = row.codeEnc && resealLetterCode(row.codeEnc, row.id);
		if (!code) continue;
		// Not if the letter left or ended meanwhile: its code never comes back.
		await db
			.update(claimLetters)
			.set({ codeEnc: code })
			.where(and(eq(claimLetters.id, row.id), isNotNull(claimLetters.codeEnc)));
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

/** The messages of one module, page by page: these are the only texts that can be many. */
async function rotateMessages(
	db: Database,
	table: typeof locumMessages | typeof messagingMessages,
	reseal: (token: string, messageId: string) => string | null,
): Promise<number> {
	let count = 0;
	let after = "00000000-0000-0000-0000-000000000000";
	for (;;) {
		const rows = await db
			.select({ id: table.id, bodyEnc: table.bodyEnc })
			.from(table)
			.where(and(isNotNull(table.bodyEnc), gt(table.id, after)))
			.orderBy(asc(table.id))
			.limit(500);
		for (const row of rows) {
			const body = row.bodyEnc && reseal(row.bodyEnc, row.id);
			if (!body) continue;
			// Not if its author deleted it meanwhile: the text never comes back.
			await db
				.update(table)
				.set({ bodyEnc: body })
				.where(and(eq(table.id, row.id), isNotNull(table.bodyEnc)));
			count += 1;
		}
		const last = rows.at(-1);
		if (!last) return count;
		after = last.id;
	}
}
