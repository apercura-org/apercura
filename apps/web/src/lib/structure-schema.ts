/**
 * Validation of what a structure states on its page, shared by the client (inline errors) and the
 * server (the only one trusted): the rules of a practitioner's page (`profileInputSchema`) for the
 * facts both have, and the structure's own telephone.
 */
import { toE164Fr } from "@apercura/core";
import { z } from "zod";
import { profileInputSchema } from "./profile-schema";

export const structureInputSchema = profileInputSchema
	.pick({ bio: true, languages: true, accessibility: true, website: true, showPhone: true })
	.extend({
		phone: z
			.string()
			.max(30)
			.nullable()
			.transform((value, context) => {
				if (!value?.trim()) return null;
				const phone = toE164Fr(value);
				if (!phone) {
					context.addIssue({ code: "custom", message: "phone" });
					return z.NEVER;
				}
				return phone;
			}),
	});

export type StructureInput = z.input<typeof structureInputSchema>;
export type StructureData = z.output<typeof structureInputSchema>;
