/**
 * Validation of the handover forms, shared by the client (inline errors) and the server (the only
 * one trusted). Every text is plain text, limited in length, refused with markup and with what
 * obviously is a code or a password.
 */
import { toE164Fr } from "@apercura/core";
import { HANDOVER_LIMITS, holdsSecret, MAX_ACCESS_MARGIN_DAYS } from "@apercura/core/locum";
import { z } from "zod";
import { plainText } from "./profile-schema";

/** The free texts of the sheet, in the order they are asked and read. */
export const SHEET_TEXTS = [
	"software",
	"access",
	"opening",
	"alarm",
	"waste",
	"laundry",
	"onCall",
] as const;

/** The issue of a text that holds a code or a password, told apart from the others. */
export const SECRET_ISSUE = "secret";

const sheetText = (max: number, multiline: boolean) =>
	plainText(max, multiline).refine((value) => !holdsSecret(value), { message: SECRET_ISSUE });

const optionalText = sheetText(HANDOVER_LIMITS.text, true)
	.nullable()
	.transform((value) => value || null);

const phone = z
	.string()
	.trim()
	.max(20)
	.transform((value, context) => {
		const number = toE164Fr(value);
		if (!number) {
			context.addIssue({ code: "custom", message: "phone" });
			return z.NEVER;
		}
		return number;
	});

export const handoverSheetSchema = z.object({
	software: optionalText,
	access: optionalText,
	opening: optionalText,
	alarm: optionalText,
	waste: optionalText,
	laundry: optionalText,
	onCall: optionalText,
	contacts: z
		.array(
			z.object({
				/** A role, never a name. */
				role: sheetText(HANDOVER_LIMITS.role, false).refine((value) => value.length > 0, {
					message: "required",
				}),
				phone,
			}),
		)
		.max(HANDOVER_LIMITS.contacts),
});
export type HandoverSheetData = z.output<typeof handoverSheetSchema>;

export const accessMarginSchema = z.number().int().min(0).max(MAX_ACCESS_MARGIN_DAYS);
