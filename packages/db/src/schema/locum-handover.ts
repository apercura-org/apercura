/**
 * Schema `locum`, the handover of a confirmed engagement (docs/locum.md, "Handing over"): the
 * locum's temporary access to the replaced practitioner's agenda, and the practical notes of the
 * practice. Both die with their engagement. Only the app role reaches them.
 */
import { sql } from "drizzle-orm";
import { check, index, integer, jsonb, smallint, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { organization, user } from "./auth";
import { practitioners } from "./directory";
import { locumEngagements } from "./locum";
import { locum } from "./schemas";

const createdAt = () => timestamp({ withTimezone: true }).notNull().defaultNow();

/**
 * A temporary membership: the locum may run one practitioner's agenda between two instants. Kept
 * apart from `directory.member` on purpose: whatever reads the members of a practice (the team,
 * the notifications, who may own it, who may take a mission) never meets it, and only the guard
 * (`findMembership`) knows of it. The guard compares both instants with its clock on every
 * request and reads the engagement's status; the job only deletes what is over.
 */
export const locumAgendaAccess = locum.table(
	"agenda_access",
	{
		engagementId: uuid()
			.primaryKey()
			.references(() => locumEngagements.id, { onDelete: "cascade" }),
		organizationId: text()
			.notNull()
			.references(() => organization.id, { onDelete: "cascade" }),
		userId: text()
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		/** The replaced practitioner: no other agenda of the practice is read or changed. */
		practitionerId: integer()
			.notNull()
			.references(() => practitioners.id, { onDelete: "cascade" }),
		/** Days added before and after the engagement. */
		marginDays: smallint().notNull(),
		startsAt: timestamp({ withTimezone: true }).notNull(),
		/** The access is over at this instant. */
		expiresAt: timestamp({ withTimezone: true }).notNull(),
		grantedBy: text().references(() => user.id, { onDelete: "set null" }),
		createdAt: createdAt(),
	},
	(table) => [
		index("agenda_access_user_idx").on(table.userId, table.organizationId),
		index("agenda_access_organization_idx").on(table.organizationId),
		index("agenda_access_practitioner_idx").on(table.practitionerId),
		index("agenda_access_expires_at_idx").on(table.expiresAt),
		index("agenda_access_granted_by_idx").on(table.grantedBy),
		check("agenda_access_margin_check", sql`${table.marginDays} between 0 and 7`),
		check("agenda_access_window_check", sql`${table.startsAt} < ${table.expiresAt}`),
	],
);

/**
 * What the locum needs to know of the place. Plain text, never patient data, never a code or a
 * password (the app refuses the obvious ones). The locum reads it while the engagement is
 * confirmed and not over; a cancellation deletes it.
 */
export const locumHandoverSheets = locum.table(
	"handover_sheets",
	{
		engagementId: uuid()
			.primaryKey()
			.references(() => locumEngagements.id, { onDelete: "cascade" }),
		software: text(),
		/** How to get in: the door, the parking, who holds the keys. */
		access: text(),
		opening: text(),
		/** Where it is and whom to ask, never its code. */
		alarm: text(),
		/** `[{ "role": "…", "phone": "+33…" }]`: roles, never names. */
		contacts: jsonb()
			.$type<{ role: string; phone: string }[]>()
			.notNull()
			.default(sql`'[]'::jsonb`),
		waste: text(),
		laundry: text(),
		onCall: text(),
		createdAt: createdAt(),
		updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [
		check("handover_sheets_contacts_check", sql`jsonb_typeof(${table.contacts}) = 'array'`),
	],
);
