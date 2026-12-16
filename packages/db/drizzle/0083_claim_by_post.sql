-- Claiming a page with a code sent by post (FEATURE_CLAIM_BY_POST, docs/claim-by-post.md).
--
-- 1. directory.claim_letters: one row per letter, from its request to its end. The code is kept as an
--    HMAC under a key of the app, plus a ciphertext under the platform key for the print, deleted
--    when the letter leaves. The address is the register's, as it was when the letter was asked for.
-- 2. directory.claim_checks: one more method, `letter`.
-- 3. directory.admin_alerts: one more queue, `letters`.
--
-- The new table is the app's alone: nothing for the import, and nothing for the read-only role, as
-- it says who asked for which page. Removing a claim, its page or its account takes its letters
-- along.
--
-- Safe on a live database: one new, empty table, and two checks widened on small tables (one row per
-- proof of a claim, one per queue), read again under their lock. Each statement waits at most 5
-- seconds for a lock, then the migration fails and can be run again. Forward-only.
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
CREATE TABLE "directory"."claim_letters" (
	"id" text PRIMARY KEY NOT NULL,
	"claim_id" text NOT NULL,
	"practitioner_id" integer NOT NULL,
	"user_id" text NOT NULL,
	"status" text DEFAULT 'requested' NOT NULL,
	"cancel_reason" text,
	"recipient" text NOT NULL,
	"address_lines" text[] NOT NULL,
	"address_key" text NOT NULL,
	"code_hash" text,
	"code_enc" text,
	"attempts" smallint DEFAULT 0 NOT NULL,
	"requested_at" timestamp with time zone DEFAULT now() NOT NULL,
	"printed_at" timestamp with time zone,
	"sent_at" timestamp with time zone,
	"expires_at" timestamp with time zone,
	"reminded_at" timestamp with time zone,
	"closed_at" timestamp with time zone,
	"handled_by" text,
	CONSTRAINT "claim_letters_status_check" CHECK ("directory"."claim_letters"."status" in ('requested', 'sent', 'used', 'returned', 'cancelled', 'expired', 'failed')),
	CONSTRAINT "claim_letters_reason_check" CHECK (("directory"."claim_letters"."status" = 'cancelled') = ("directory"."claim_letters"."cancel_reason" is not null) and "directory"."claim_letters"."cancel_reason" in ('claimant', 'admin', 'address_changed', 'claim_closed')),
	CONSTRAINT "claim_letters_closed_check" CHECK (("directory"."claim_letters"."status" in ('requested', 'sent')) = ("directory"."claim_letters"."closed_at" is null)),
	CONSTRAINT "claim_letters_code_check" CHECK (("directory"."claim_letters"."code_hash" is not null) = ("directory"."claim_letters"."status" in ('requested', 'sent')) and ("directory"."claim_letters"."code_enc" is not null) = ("directory"."claim_letters"."status" = 'requested')),
	CONSTRAINT "claim_letters_sent_check" CHECK ("directory"."claim_letters"."status" <> 'sent' or ("directory"."claim_letters"."sent_at" is not null and "directory"."claim_letters"."expires_at" is not null))
);
--> statement-breakpoint
ALTER TABLE "directory"."claim_letters" ADD CONSTRAINT "claim_letters_claim_id_claims_id_fk" FOREIGN KEY ("claim_id") REFERENCES "directory"."claims"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "directory"."claim_letters" ADD CONSTRAINT "claim_letters_practitioner_id_practitioners_id_fk" FOREIGN KEY ("practitioner_id") REFERENCES "directory"."practitioners"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "directory"."claim_letters" ADD CONSTRAINT "claim_letters_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "directory"."user"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "claim_letters_one_live_uq" ON "directory"."claim_letters" USING btree ("practitioner_id","user_id") WHERE "directory"."claim_letters"."status" in ('requested', 'sent');
--> statement-breakpoint
CREATE INDEX "claim_letters_claim_idx" ON "directory"."claim_letters" USING btree ("claim_id");
--> statement-breakpoint
CREATE INDEX "claim_letters_user_idx" ON "directory"."claim_letters" USING btree ("user_id");
--> statement-breakpoint
CREATE INDEX "claim_letters_live_idx" ON "directory"."claim_letters" USING btree ("requested_at") WHERE "directory"."claim_letters"."status" in ('requested', 'sent');
--> statement-breakpoint
CREATE INDEX "claim_letters_closed_idx" ON "directory"."claim_letters" USING btree ("closed_at");
--> statement-breakpoint
ALTER TABLE "directory"."claim_checks" DROP CONSTRAINT "claim_checks_method_check";
--> statement-breakpoint
ALTER TABLE "directory"."claim_checks" ADD CONSTRAINT "claim_checks_method_check" CHECK ("directory"."claim_checks"."method" in ('psc', 'registry_email', 'document', 'phone_callback', 'letter'));
--> statement-breakpoint
ALTER TABLE "directory"."admin_alerts" DROP CONSTRAINT "admin_alerts_kind_check";
--> statement-breakpoint
ALTER TABLE "directory"."admin_alerts" ADD CONSTRAINT "admin_alerts_kind_check" CHECK ("directory"."admin_alerts"."kind" in ('claims', 'contact_requests', 'licences', 'letters'));
--> statement-breakpoint

GRANT SELECT, INSERT, UPDATE, DELETE ON directory.claim_letters TO apercura_app;
--> statement-breakpoint
REVOKE ALL ON directory.claim_letters FROM apercura_etl, apercura_readonly;
--> statement-breakpoint

RESET lock_timeout;
