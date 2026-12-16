import { instantToLocalDate } from "../time";

/** An edition is named after its month: `2026-12`. */
export const EDITION_PATTERN = /^\d{4}-(?:0[1-9]|1[0-2])$/;

/** The edition of an instant: its month in France. */
export const editionOf = (instantMs: number): string =>
	instantToLocalDate(instantMs, "Europe/Paris").toString().slice(0, 7);
