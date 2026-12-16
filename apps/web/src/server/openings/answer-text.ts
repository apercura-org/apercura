import "server-only";
import { openText, resealText, sealText } from "~/server/crypto/platform";

/*
 * The message of an answer at rest. Like the messages of the replacements, it belongs to two
 * sides and so to no practice's own key: the platform key protects it, bound to the answer's row.
 */

const TABLE = "locum.opening_answers";
const COLUMN = "message_enc";

export const sealAnswer = (text: string, answerId: string) =>
	sealText(text, TABLE, COLUMN, answerId);

export const openAnswer = (token: string, answerId: string) =>
	openText(token, TABLE, COLUMN, answerId);

/** Key rotation: null when the active key already protects it. */
export const resealAnswer = (token: string, answerId: string) =>
	resealText(token, TABLE, COLUMN, answerId);
