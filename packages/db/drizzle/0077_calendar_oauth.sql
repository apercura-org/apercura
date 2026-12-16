-- External calendars reached through a Google or a Microsoft account (docs/calendar-accounts.md).
--
-- - care.calendar_links: two more providers; the state of their incremental reading, one ciphertext
--   under the practice's data key, and a keyed fingerprint of the Google account, which tells
--   whether another link still needs the access before it is revoked.
-- - care.calendar_oauth_requests: the one-time states of the authorizations under way (10 minutes).
--   Only the hash of a state is kept; the PKCE verifier is derived from the state with a server key.
-- - care.calendar_revocations: tokens to give back to the provider, under the platform key: the
--   practice and its own keys may be gone by then.
--
-- The app's role alone: nothing for the import (apercura_etl), and the read-only role, whose
-- grants on calendar_links are by column, sees none of this.
--
-- Safe on a live database: the new columns are nullable, the two checks are widened (the scan of
-- care.calendar_links, one row per linked calendar, is instant), the new tables are empty. Each
-- statement waits at most 5 seconds for a lock. Forward-only.
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
CREATE TABLE "care"."calendar_oauth_requests" (
	"state_hash" text PRIMARY KEY NOT NULL,
	"provider" text NOT NULL,
	"session_id" text NOT NULL,
	"user_id" text NOT NULL,
	"organization_id" text NOT NULL,
	"calendar_id" uuid NOT NULL,
	"with_writing" boolean NOT NULL,
	"locale" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "calendar_oauth_requests_provider_check" CHECK ("care"."calendar_oauth_requests"."provider" in ('google', 'microsoft'))
);
--> statement-breakpoint
CREATE TABLE "care"."calendar_revocations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"provider" text NOT NULL,
	"account_hash" text,
	"token_enc" text NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "calendar_revocations_provider_check" CHECK ("care"."calendar_revocations"."provider" = 'google')
);
--> statement-breakpoint
ALTER TABLE "care"."calendar_links" DROP CONSTRAINT "calendar_links_provider_check";
--> statement-breakpoint
ALTER TABLE "care"."calendar_links" DROP CONSTRAINT "calendar_links_write_check";
--> statement-breakpoint
ALTER TABLE "care"."calendar_links" ADD COLUMN "sync_state_enc" text;
--> statement-breakpoint
ALTER TABLE "care"."calendar_links" ADD COLUMN "account_hash" text;
--> statement-breakpoint
ALTER TABLE "care"."calendar_oauth_requests" ADD CONSTRAINT "calendar_oauth_requests_calendar_id_calendars_id_fk" FOREIGN KEY ("calendar_id") REFERENCES "care"."calendars"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "calendar_oauth_requests_calendar_idx" ON "care"."calendar_oauth_requests" USING btree ("calendar_id");
--> statement-breakpoint
CREATE INDEX "calendar_oauth_requests_expiry_idx" ON "care"."calendar_oauth_requests" USING btree ("expires_at");
--> statement-breakpoint
CREATE INDEX "calendar_revocations_due_idx" ON "care"."calendar_revocations" USING btree ("next_attempt_at");
--> statement-breakpoint
CREATE INDEX "calendar_links_account_idx" ON "care"."calendar_links" USING btree ("account_hash") WHERE "care"."calendar_links"."account_hash" is not null;
--> statement-breakpoint
ALTER TABLE "care"."calendar_links" ADD CONSTRAINT "calendar_links_provider_check" CHECK ("care"."calendar_links"."provider" in ('ics', 'caldav', 'google', 'microsoft'));
--> statement-breakpoint
ALTER TABLE "care"."calendar_links" ADD CONSTRAINT "calendar_links_write_check" CHECK (not "care"."calendar_links"."write_enabled" or "care"."calendar_links"."provider" <> 'ics');
--> statement-breakpoint

GRANT SELECT, INSERT, UPDATE, DELETE ON
	care.calendar_oauth_requests, care.calendar_revocations
TO apercura_app;
--> statement-breakpoint
-- The default privileges of 0004 give the read-only role every new table of `care`.
REVOKE ALL ON
	care.calendar_oauth_requests, care.calendar_revocations
FROM apercura_etl, apercura_readonly;
--> statement-breakpoint

RESET lock_timeout;
