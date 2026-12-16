/**
 * Validation of a practice site, shared by the editor (inline errors) and the server (the only
 * one trusted), as `profile-schema.ts` for the page's content, whose rules its texts follow.
 */
import {
	normalizeSiret,
	PRACTICE_SITE_LIMITS,
	PRACTICE_SITE_SECTIONS,
	PRACTICE_SITE_THEMES,
	practiceSiteSlugProblem,
} from "@apercura/core/practice-site";
import { z } from "zod";
import { optionalText } from "./profile-schema";

export const practiceSiteSchema = z
	.object({
		slug: z
			.string()
			.max(200)
			.transform((value, context) => {
				const slug = value.trim().toLowerCase();
				const problem = practiceSiteSlugProblem(slug);
				if (problem) {
					context.addIssue({ code: "custom", message: `slug.${problem}` });
					return z.NEVER;
				}
				return slug;
			}),
		theme: z.enum(PRACTICE_SITE_THEMES),
		/** Every section once, in the order of the site. */
		sections: z
			.array(z.object({ kind: z.enum(PRACTICE_SITE_SECTIONS), visible: z.boolean() }))
			.max(PRACTICE_SITE_SECTIONS.length)
			.refine(
				(sections) =>
					new Set(sections.map(({ kind }) => kind)).size === PRACTICE_SITE_SECTIONS.length,
			),
		welcome: optionalText(PRACTICE_SITE_LIMITS.welcome, true),
		legalName: optionalText(PRACTICE_SITE_LIMITS.legalName),
		legalAddress: optionalText(PRACTICE_SITE_LIMITS.legalAddress, true),
		legalSiret: z
			.string()
			.max(40)
			.nullable()
			.transform((value, context) => {
				if (!value?.trim()) return null;
				const siret = normalizeSiret(value);
				if (siret) return siret;
				context.addIssue({ code: "custom", message: "siret" });
				return z.NEVER;
			}),
		/** The owner certifies the three facts above: needed to publish and to export. */
		legalConfirmed: z.boolean(),
	})
	.superRefine((site, context) => {
		if (!site.legalConfirmed) return;
		for (const field of ["legalName", "legalAddress"] as const) {
			if (!site[field]) context.addIssue({ code: "custom", message: "required", path: [field] });
		}
	});
export type PracticeSiteInput = z.input<typeof practiceSiteSchema>;
export type PracticeSiteData = z.output<typeof practiceSiteSchema>;
