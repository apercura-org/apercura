import { z } from "zod";

/** Highest cap a practice may set, in cents: 10,000 euros. The database refuses more too. */
const MAX_CAP_CENTS = 1_000_000;

export const spendingCapSchema = z.number().int().min(0).max(MAX_CAP_CENTS).nullable();
