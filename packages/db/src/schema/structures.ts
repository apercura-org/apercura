/**
 * The professionals of a structure (a health centre, a maison de santé), in schema `directory`
 * (app-owned: the import has no access to it).
 *
 * A structure is an establishment's page owned by an organization, like a practitioner's page:
 * its claim, content, hours and team are in the same tables. Only this link is its own.
 */
import { sql } from "drizzle-orm";
import { check, index, integer, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";
import { practitioners } from "./directory";
import { directory } from "./schemas";

/**
 * A structure says that a practitioner works there, and the practitioner agreed or not. Both pages
 * show accepted links only. It gives the structure no right on the practitioner's page, agenda or
 * figures. What the register itself says of a practitioner's places is not here and never changes
 * with it.
 */
export const structureProfessionals = directory.table(
	"structure_professionals",
	{
		id: integer().primaryKey().generatedAlwaysAsIdentity(),
		/** The structure's page (`practitioners`, scheme `FR-FINESS`). */
		structureId: integer()
			.notNull()
			.references(() => practitioners.id, { onDelete: "cascade" }),
		/** The practitioner's page. */
		practitionerId: integer()
			.notNull()
			.references(() => practitioners.id, { onDelete: "cascade" }),
		/**
		 * `pending`: invited. `accepted`: shown on both pages. `declined`: the practitioner refused or
		 * left; kept for a while so that the structure cannot ask again at once. A structure that
		 * withdraws its invitation or ends the link deletes the row.
		 */
		status: text().notNull().default("pending"),
		invitedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
		/** When the practitioner last answered. */
		answeredAt: timestamp({ withTimezone: true }),
	},
	(table) => [
		uniqueIndex("structure_professionals_pair_uq").on(table.structureId, table.practitionerId),
		index("structure_professionals_practitioner_idx").on(table.practitionerId),
		check(
			"structure_professionals_status_check",
			sql`${table.status} in ('pending', 'accepted', 'declined') and (${table.status} = 'pending') = (${table.answeredAt} is null)`,
		),
		check(
			"structure_professionals_pair_check",
			sql`${table.structureId} <> ${table.practitionerId}`,
		),
	],
);
