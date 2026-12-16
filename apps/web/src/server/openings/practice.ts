import "server-only";
import { concernedPractice } from "~/server/locum/practice";
import { openingsEnabled } from "./config";

/**
 * The person's practice the pages of the openings are about, or undefined: the feature is off, or
 * no practice of theirs is in France and one of the five professions. Navigation and the choice of
 * a page only: every procedure checks again.
 */
export const openingsPractice: typeof concernedPractice = (practices) =>
	openingsEnabled() ? concernedPractice(practices) : undefined;
