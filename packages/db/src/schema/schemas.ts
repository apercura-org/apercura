import { pgSchema } from "drizzle-orm/pg-core";

/** Public, open-data side: practitioners, places, specialties. */
export const directory = pgSchema("directory");

/** Care side: accounts, bookings and anything touching health data. */
export const care = pgSchema("care");

/** Replacements between practitioners: profiles, missions, applications. Never patient data. */
export const locum = pgSchema("locum");

/** Messages between health professionals. Never patient data. */
export const messaging = pgSchema("messaging");

/** Paid services: customers, subscriptions and usage. No card, no invoice, never patient data. */
export const billing = pgSchema("billing");
