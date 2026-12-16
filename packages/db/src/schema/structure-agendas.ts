/**
 * Schema `care`, agendas hosted by a structure (FEATURE_STRUCTURES with FEATURE_BOOKING): which
 * practitioner agreed that a health centre or a maison de santé runs their agenda there.
 *
 * The agenda itself is an ordinary calendar that belongs to the structure's organization, so its
 * appointments, their encryption key and their access log are the structure's. This row is the
 * agreement behind it, and what lets the practitioner read that one agenda without being in the
 * structure's team.
 */
import { sql } from "drizzle-orm";
import {
	boolean,
	check,
	index,
	integer,
	text,
	timestamp,
	uniqueIndex,
	uuid,
} from "drizzle-orm/pg-core";
import { organization } from "./auth";
import { calendars } from "./care";
import { practitioners } from "./directory";
import { care } from "./schemas";

const instant = () => timestamp({ withTimezone: true });

export const structureAgendas = care.table(
	"structure_agendas",
	{
		id: uuid().primaryKey().defaultRandom(),
		/** The structure's organization: the agenda's owner once the other side agreed. */
		organizationId: text()
			.notNull()
			.references(() => organization.id, { onDelete: "cascade" }),
		/** The structure's page (`practitioners`, scheme `FR-FINESS`). */
		structureId: integer()
			.notNull()
			.references(() => practitioners.id, { onDelete: "cascade" }),
		/** The practitioner's page, claimed by its owner. */
		practitionerId: integer()
			.notNull()
			.references(() => practitioners.id, { onDelete: "cascade" }),
		/** The agenda the structure runs; null until the other side agreed. */
		calendarId: uuid().references(() => calendars.id, { onDelete: "cascade" }),
		/** Who asked, `structure` or `practitioner`: the other side answers. */
		requestedBy: text().notNull(),
		/**
		 * On the practitioner's own request: whether the appointments their practice already has at the
		 * place move to the structure if it accepts. They say it when asking; asked by the structure,
		 * they say it when answering.
		 */
		handOver: boolean().notNull().default(false),
		/**
		 * `requested`, `accepted`, `ending` (over, but patients are still expected: both sides keep
		 * the agenda until the last one) or `declined` (kept for a while, so that nobody is asked again
		 * at once). An agreement that is over is deleted; its past appointments stay the structure's.
		 */
		status: text().notNull().default("requested"),
		requestedAt: instant().notNull().defaultNow(),
		answeredAt: instant(),
		/** When one side ended it, while patients are still expected. */
		endedAt: instant(),
		/**
		 * The agenda's next free start, for the structure's page. `practitioners.next_free_at` covers
		 * every place the practitioner works at, so it cannot say this one's.
		 */
		nextFreeAt: instant(),
	},
	(table) => [
		uniqueIndex("structure_agendas_pair_uq").on(table.organizationId, table.practitionerId),
		uniqueIndex("structure_agendas_calendar_uq").on(table.calendarId),
		index("structure_agendas_practitioner_idx").on(table.practitionerId),
		index("structure_agendas_structure_idx").on(table.structureId),
		check(
			"structure_agendas_requested_by_check",
			sql`${table.requestedBy} in ('structure', 'practitioner')`,
		),
		check(
			"structure_agendas_status_check",
			sql`${table.status} in ('requested', 'accepted', 'ending', 'declined') and (${table.status} = 'requested') = (${table.answeredAt} is null) and (${table.status} in ('accepted', 'ending')) = (${table.calendarId} is not null) and (${table.status} = 'ending') = (${table.endedAt} is not null)`,
		),
		check("structure_agendas_pair_check", sql`${table.structureId} <> ${table.practitionerId}`),
	],
);
