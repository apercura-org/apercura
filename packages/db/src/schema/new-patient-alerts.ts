/**
 * Schema `care`, the alerts "tell me when a practitioner nearby takes new patients"
 * (`FEATURE_NEW_PATIENT_ALERTS`, docs/new-patient-alerts.md). No account: an address, encrypted,
 * and what it asked. The specialty somebody looks for can say something about their health, so only
 * the app role reads these tables and nothing else about the person is kept.
 */
import { sql } from "drizzle-orm";
import {
	check,
	foreignKey,
	index,
	integer,
	primaryKey,
	smallint,
	text,
	timestamp,
	uniqueIndex,
	uuid,
} from "drizzle-orm/pg-core";
import { places, practitioners, sites } from "./directory";
import { care } from "./schemas";

const createdAt = () => timestamp({ withTimezone: true }).notNull().defaultNow();

/** An address that asked to be told. Deleted with its last alert. */
export const newPatientAlertRecipients = care.table(
	"new_patient_alert_recipients",
	{
		id: uuid().primaryKey().defaultRandom(),
		/** Encrypted with the platform key (AAD `platform:new_patient_alert_recipients.email_enc.<id>`). */
		emailEnc: text().notNull(),
		/** Keyed hash of the address, of a key used for nothing else: one row per address. */
		emailBidx: text().notNull(),
		/** The last message the job sent: at most one a day, whatever the number of alerts. */
		lastMessageAt: timestamp({ withTimezone: true }),
		createdAt: createdAt(),
	},
	(table) => [uniqueIndex("new_patient_alert_recipients_email_uq").on(table.emailBidx)],
);

/** A specialty looked for around a place. Deleted when stopped, at the latest 180 days after `confirmedAt`. */
export const newPatientAlerts = care.table(
	"new_patient_alerts",
	{
		id: uuid().primaryKey().defaultRandom(),
		recipientId: uuid().notNull(),
		/** `unconfirmed` until the button of the first email is pressed, a day at most. */
		status: text().notNull().default("unconfirmed"),
		listingSlug: text().notNull(),
		/** The commune or arrondissement the distance is measured from (its `centroid`). */
		placeId: integer()
			.notNull()
			.references(() => places.id, { onDelete: "cascade" }),
		radiusKm: smallint().notNull(),
		/** Language of the page it was asked on, hence of its messages. */
		locale: text().notNull().default("fr"),
		/** The last time the person said they want it: what the 180 days run from. */
		confirmedAt: timestamp({ withTimezone: true }),
		/** Openings seen until then are dealt with: told, or too close to an earlier message. */
		checkedAt: timestamp({ withTimezone: true }),
		/** When the person was offered to go on, once per confirmation. */
		renewalSentAt: timestamp({ withTimezone: true }),
		createdAt: createdAt(),
	},
	(table) => [
		// Named by hand, as below: the generated names are longer than PostgreSQL keeps.
		foreignKey({
			name: "new_patient_alerts_recipient_id_fk",
			columns: [table.recipientId],
			foreignColumns: [newPatientAlertRecipients.id],
		}).onDelete("cascade"),
		uniqueIndex("new_patient_alerts_asked_uq").on(
			table.recipientId,
			table.listingSlug,
			table.placeId,
		),
		index("new_patient_alerts_place_idx").on(table.placeId),
		index("new_patient_alerts_listing_idx")
			.on(table.listingSlug)
			.where(sql`${table.status} = 'active'`),
		index("new_patient_alerts_confirmed_idx")
			.on(table.confirmedAt)
			.where(sql`${table.status} = 'active'`),
		index("new_patient_alerts_unconfirmed_idx")
			.on(table.createdAt)
			.where(sql`${table.status} = 'unconfirmed'`),
		check("new_patient_alerts_status_check", sql`${table.status} in ('unconfirmed', 'active')`),
		check(
			"new_patient_alerts_confirmed_check",
			sql`(${table.status} = 'active') = (${table.confirmedAt} is not null and ${table.checkedAt} is not null)`,
		),
		check("new_patient_alerts_radius_check", sql`${table.radiusKm} in (10, 20, 50)`),
		check(
			"new_patient_alerts_locale_check",
			sql`${table.locale} in ('fr', 'en', 'de', 'es', 'it')`,
		),
	],
);

/** The pages an address was told of: none comes twice within 60 days. Deleted after them. */
export const newPatientAlertPages = care.table(
	"new_patient_alert_pages",
	{
		recipientId: uuid().notNull(),
		practitionerId: integer()
			.notNull()
			.references(() => practitioners.id, { onDelete: "cascade" }),
		sentAt: timestamp({ withTimezone: true }).notNull(),
	},
	(table) => [
		primaryKey({ columns: [table.recipientId, table.practitionerId] }),
		foreignKey({
			name: "new_patient_alert_pages_recipient_id_fk",
			columns: [table.recipientId],
			foreignColumns: [newPatientAlertRecipients.id],
		}).onDelete("cascade"),
		index("new_patient_alert_pages_practitioner_idx").on(table.practitionerId),
	],
);

/**
 * The statements "takes new patients" shown now, as the job last saw them, each with the run that
 * found it: the ones found since an alert was last checked are its news. `confirmed_at` of the
 * statement cannot say it, as confirming an unchanged statement moves it too.
 */
export const newPatientOpenings = care.table(
	"new_patient_openings",
	{
		practitionerId: integer()
			.notNull()
			.references(() => practitioners.id, { onDelete: "cascade" }),
		siteId: integer()
			.notNull()
			.references(() => sites.id, { onDelete: "cascade" }),
		openedAt: timestamp({ withTimezone: true }).notNull(),
	},
	(table) => [
		primaryKey({ columns: [table.practitionerId, table.siteId] }),
		// The cascade from `sites`, which imports delete from in bulk.
		index("new_patient_openings_site_idx").on(table.siteId),
		index("new_patient_openings_opened_idx").on(table.openedAt),
	],
);
