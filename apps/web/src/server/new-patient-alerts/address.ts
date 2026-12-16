import "server-only";
import { timingSafeEqual } from "node:crypto";
import { openText, resealText, sealText } from "~/server/crypto/platform";
import { newPatientAlertMac } from "~/server/phi";

/*
 * The address of somebody who asked to be told, at rest: it belongs to no practice, so the platform
 * key protects it, bound to its row. And the signed link (`<recipient id>.<signature>`) its messages
 * carry: a random id, nothing about the person.
 */

const TABLE = "new_patient_alert_recipients";
const COLUMN = "email_enc";

export const sealAlertEmail = (email: string, recipientId: string) =>
	sealText(email, TABLE, COLUMN, recipientId);

export const openAlertEmail = (token: string, recipientId: string) =>
	openText(token, TABLE, COLUMN, recipientId);

/** Key rotation: null when the active key already protects it. */
export const resealAlertEmail = (token: string, recipientId: string) =>
	resealText(token, TABLE, COLUMN, recipientId);

const TOKEN =
	/^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.([A-Za-z0-9_-]{43})$/;

export const alertToken = (recipientId: string) =>
	`${recipientId}.${newPatientAlertMac(recipientId)}`;

/** The recipient a token names, or null when this server did not sign it. */
export function readAlertToken(token: string): string | null {
	const [, recipientId, signature] = TOKEN.exec(token) ?? [];
	if (!recipientId || !signature) return null;
	const expected = Buffer.from(newPatientAlertMac(recipientId));
	return timingSafeEqual(expected, Buffer.from(signature)) ? recipientId : null;
}
