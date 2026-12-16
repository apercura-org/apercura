/**
 * Validation of the territories' forms, shared by the client (inline errors) and the server (the
 * only one trusted). The text is plain: its few formats are read by `territoryTextBlocks`, and
 * markup is refused like everywhere else.
 */
import { normalizeWebsite, toE164Fr } from "@apercura/core";
import { isTerritorySlug, parseTerritoryCodes, TERRITORY_LIMITS } from "@apercura/core/territories";
import { z } from "zod";
import { optionalText, plainText } from "./profile-schema";

/** The codes typed for the places of a territory: at most as many as a territory may hold. */
const TERRITORY_CODES_LENGTH = TERRITORY_LIMITS.places * 8;

/** An optional field whose typed form is turned into the one that is stored, or refused. */
const normalized = (max: number, message: string, normalize: (value: string) => string | null) =>
	z
		.string()
		.max(max, { message: "tooLong" })
		.nullable()
		.transform((value, context) => {
			if (!value?.trim()) return null;
			const stored = normalize(value);
			if (stored === null) {
				context.addIssue({ code: "custom", message });
				return z.NEVER;
			}
			return stored;
		});

/** What a territory writes: every field is optional, the page leaves out what is empty. */
export const territoryContentSchema = z.object({
	introduction: optionalText(TERRITORY_LIMITS.introduction, true),
	website: normalized(TERRITORY_LIMITS.website, "website", normalizeWebsite),
	contactName: optionalText(TERRITORY_LIMITS.contactName),
	contactEmail: normalized(TERRITORY_LIMITS.contactEmail, "email", (value) => {
		const email = z.email().safeParse(value.trim());
		return email.success ? email.data : null;
	}),
	contactPhone: normalized(40, "phone", toE164Fr),
});
export type TerritoryContent = z.output<typeof territoryContentSchema>;

/** What an administrator sets: the name, the address and the official codes of the places. */
export const territorySetupSchema = z.object({
	name: plainText(TERRITORY_LIMITS.name).refine((value) => value.length > 0, {
		message: "required",
	}),
	slug: z.string().trim().refine(isTerritorySlug, { message: "slug" }),
	places: z
		.string()
		.max(TERRITORY_CODES_LENGTH, { message: "tooLong" })
		.refine((value) => parseTerritoryCodes(value).invalid.length === 0, { message: "codes" }),
});
export type TerritorySetup = z.output<typeof territorySetupSchema>;

export const territoryReasonSchema = plainText(TERRITORY_LIMITS.reason, true).refine(
	(value) => value.length > 0,
	{ message: "required" },
);
