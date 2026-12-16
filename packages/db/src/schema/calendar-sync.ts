/**
 * Schema `care`, external calendars (FEATURE_CALENDAR_SYNC): what links a bookable calendar to
 * the practitioner's own one, the times it is busy, and the appointments to write into it.
 *
 * Nothing of an external event but its times ever reaches the database: no title, place, guest,
 * description or identifier, which may all be health data. The address and the credentials are
 * encrypted with the practice's data key (`server/phi`) and never sent back to a browser.
 */
import { sql } from "drizzle-orm";
import {
	boolean,
	check,
	index,
	integer,
	primaryKey,
	text,
	timestamp,
	uniqueIndex,
	uuid,
} from "drizzle-orm/pg-core";
import { appointments, calendars } from "./care";
import { care } from "./schemas";

const instant = () => timestamp({ withTimezone: true });

/**
 * How an external calendar is read: a private iCalendar address, a CalDAV account, or an access
 * the practitioner gave on their Google or Microsoft account.
 */
export const CALENDAR_LINK_PROVIDERS = ["ics", "caldav", "google", "microsoft"] as const;

/** The external calendar of one bookable calendar (one at most), and the state of its reading. */
export const calendarLinks = care.table(
	"calendar_links",
	{
		id: uuid().primaryKey().defaultRandom(),
		organizationId: text().notNull(),
		calendarId: uuid()
			.notNull()
			.references(() => calendars.id, { onDelete: "cascade" }),
		/** Denormalized from the calendar, as in `appointments`: busy times cover every place. */
		practitionerId: integer().notNull(),
		provider: text().notNull(),
		/**
		 * Address, user name and password, or the tokens of the account, and the chosen calendars
		 * (JSON), encrypted with the practice's data key, AAD `calendar_links.secret_enc.<id>`.
		 */
		secretEnc: text().notNull(),
		/** Not for an iCalendar address: confirmed appointments are written to the external calendar. */
		writeEnabled: boolean().notNull().default(false),
		/** The written event carries the reason ("motif"). Never the patient, whatever this says. */
		writeReason: boolean().notNull().default(false),
		/** What the server answered last (ETag, or a hash of the calendars' tags): same tag, no read. */
		changeTag: text(),
		/** The busy times are known up to this instant. */
		windowUntil: instant(),
		/**
		 * Google and Microsoft: where the incremental reading stopped, and the times it knows (hashed
		 * event identifiers, never a title), encrypted like the address, AAD
		 * `calendar_links.sync_state_enc.<id>`.
		 */
		syncStateEnc: text(),
		/**
		 * Google: keyed fingerprint of the account. Giving one access back ends every one the account
		 * gave, so it waits until no link carries the same fingerprint.
		 */
		accountHash: text(),
		/** Events of the last read that could not be understood, so do not block anything. */
		unreadEvents: integer().notNull().default(0),
		nextSyncAt: instant().notNull().defaultNow(),
		leaseToken: uuid(),
		leaseUntil: instant(),
		/** Failed reads in a row, and since when. */
		failures: integer().notNull().default(0),
		failingSince: instant(),
		/** Set once the practitioner was told of this failure; cleared by the next success. */
		failureNotifiedAt: instant(),
		/** Code of the last failure (`SYNC_UNREACHABLE`…), never an address nor a server's text. */
		lastError: text(),
		lastSyncedAt: instant(),
		createdAt: instant().notNull().defaultNow(),
	},
	(table) => [
		uniqueIndex("calendar_links_calendar_uq").on(table.calendarId),
		index("calendar_links_due_idx").on(table.nextSyncAt),
		index("calendar_links_organization_idx").on(table.organizationId),
		index("calendar_links_account_idx")
			.on(table.accountHash)
			.where(sql`${table.accountHash} is not null`),
		check(
			"calendar_links_provider_check",
			sql`${table.provider} in ('ics', 'caldav', 'google', 'microsoft')`,
		),
		check(
			"calendar_links_write_check",
			sql`not ${table.writeEnabled} or ${table.provider} <> 'ics'`,
		),
	],
);

/** Busy times read from an external calendar: merged ranges, nothing else. */
export const calendarBusy = care.table(
	"calendar_busy",
	{
		linkId: uuid()
			.notNull()
			.references(() => calendarLinks.id, { onDelete: "cascade" }),
		practitionerId: integer().notNull(),
		startsAt: instant().notNull(),
		endsAt: instant().notNull(),
	},
	(table) => [
		primaryKey({ columns: [table.linkId, table.startsAt] }),
		index("calendar_busy_practitioner_idx").on(table.practitionerId, table.endsAt),
		check("calendar_busy_times_check", sql`${table.endsAt} > ${table.startsAt}`),
	],
);

/**
 * Appointments whose copy in the external calendar must follow: one row per appointment, written
 * in the transaction that changes it. The worker reads the appointment's state when it sends, so
 * two changes in a row make one request, and the event's UID makes a repeated one harmless.
 */
export const calendarWrites = care.table(
	"calendar_writes",
	{
		appointmentId: uuid()
			.primaryKey()
			.references(() => appointments.id, { onDelete: "cascade" }),
		linkId: uuid()
			.notNull()
			.references(() => calendarLinks.id, { onDelete: "cascade" }),
		/** Bumped by every change: one made during a request keeps the row `pending`. */
		version: integer().notNull().default(1),
		/** `pending`, `sent`, or `dead` (out of retries until the next change or refresh). */
		status: text().notNull().default("pending"),
		attempts: integer().notNull().default(0),
		nextAttemptAt: instant().notNull().defaultNow(),
		leaseUntil: instant(),
		/** Code of the last failure. */
		lastError: text(),
	},
	(table) => [
		index("calendar_writes_due_idx")
			.on(table.nextAttemptAt)
			.where(sql`${table.status} = 'pending'`),
		index("calendar_writes_link_idx").on(table.linkId),
		check("calendar_writes_status_check", sql`${table.status} in ('pending', 'sent', 'dead')`),
	],
);

/**
 * Authorizations under way at Google or Microsoft: one row from the button to the return, used
 * once, gone after ten minutes. Bound to the session that asked and to the calendar it is for.
 */
export const calendarOauthRequests = care.table(
	"calendar_oauth_requests",
	{
		/** SHA-256 of the `state` parameter. The PKCE verifier is derived from the state, not kept. */
		stateHash: text().primaryKey(),
		provider: text().notNull(),
		sessionId: text().notNull(),
		userId: text().notNull(),
		organizationId: text().notNull(),
		calendarId: uuid()
			.notNull()
			.references(() => calendars.id, { onDelete: "cascade" }),
		/** The person also asked for their appointments to be written to a calendar of their own. */
		withWriting: boolean().notNull(),
		/** Language of the page to come back to. */
		locale: text().notNull(),
		expiresAt: instant().notNull(),
	},
	(table) => [
		index("calendar_oauth_requests_calendar_idx").on(table.calendarId),
		index("calendar_oauth_requests_expiry_idx").on(table.expiresAt),
		check(
			"calendar_oauth_requests_provider_check",
			sql`${table.provider} in ('google', 'microsoft')`,
		),
	],
);

/**
 * Accesses to give back to the provider, written in the transaction that removes the link: the
 * request itself cannot be part of it. Google only: Microsoft has no way to end one access.
 */
export const calendarRevocations = care.table(
	"calendar_revocations",
	{
		id: uuid().primaryKey().defaultRandom(),
		provider: text().notNull(),
		/** As in `calendar_links`; null when the account is not known. */
		accountHash: text(),
		/**
		 * The refresh token, encrypted with the platform key, AAD
		 * `platform:calendar_revocations.token_enc.<id>`: the practice's own key may be deleted first.
		 */
		tokenEnc: text().notNull(),
		attempts: integer().notNull().default(0),
		nextAttemptAt: instant().notNull().defaultNow(),
		createdAt: instant().notNull().defaultNow(),
	},
	(table) => [
		index("calendar_revocations_due_idx").on(table.nextAttemptAt),
		check("calendar_revocations_provider_check", sql`${table.provider} = 'google'`),
	],
);
