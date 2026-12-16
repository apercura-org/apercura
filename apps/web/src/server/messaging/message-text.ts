import "server-only";
import { openText, resealText, sealText } from "~/server/crypto/platform";

/*
 * The text of a message at rest. A conversation belongs to two people, so to no practice's own
 * key: the platform key protects it, bound to the message's row. Nothing else reads the column.
 */

const TABLE = "messaging.messages";
const COLUMN = "body_enc";

export const sealMessage = (text: string, messageId: string) =>
	sealText(text, TABLE, COLUMN, messageId);

export const openMessage = (token: string, messageId: string) =>
	openText(token, TABLE, COLUMN, messageId);

/** Key rotation: null when the active key already protects it. */
export const resealMessage = (token: string, messageId: string) =>
	resealText(token, TABLE, COLUMN, messageId);
