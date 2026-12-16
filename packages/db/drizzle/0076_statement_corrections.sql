-- Corrections of the statements of replacements (FEATURE_LOCUM_CORRECTIONS, docs/locum-corrections.md).
--
-- 1. worked_day_lists and worked_days: the days worked before a replacement was cancelled, proposed
--    by one side and agreed by the other. One waiting list and one agreed list per engagement.
-- 2. statement_days.part: what was worked of the day, as the statement counted it. Null on the rows
--    written until now, which counted the day as the engagement planned it.
-- 3. fee_notes.credits_id: a credit note is a row of the same table, so that the unique index on
--    (billing_details_id, number) holds one single series for both. It names the note it cancels,
--    on the same statement, once. A statement still has one fee note, and one credit note with it.
--
-- fee_notes stays append-only for the app (SELECT and INSERT, 0066): an issued document is never
-- changed. Amounts and days only: no patient data. Everything is the app's alone, as in 0062.
--
-- Safe on a live database: two new tables, two nullable columns without a default, and indexes and
-- checks that read tables of a few rows. Each statement waits at most 5 seconds for a lock, then
-- the migration fails and can be run again. Forward-only.
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
CREATE TABLE "locum"."worked_day_lists" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"engagement_id" uuid NOT NULL,
	"proposed_by" text NOT NULL,
	"proposed_at" timestamp with time zone NOT NULL,
	"agreed_at" timestamp with time zone,
	CONSTRAINT "worked_day_lists_engagement_uq" UNIQUE("id","engagement_id"),
	CONSTRAINT "worked_day_lists_proposed_by_check" CHECK ("locum"."worked_day_lists"."proposed_by" in ('locum', 'practice'))
);
--> statement-breakpoint
CREATE TABLE "locum"."worked_days" (
	"list_id" uuid NOT NULL,
	"engagement_id" uuid NOT NULL,
	"date" date NOT NULL,
	"part" text NOT NULL,
	CONSTRAINT "worked_days_pk" PRIMARY KEY("list_id","date"),
	CONSTRAINT "worked_days_part_check" CHECK ("locum"."worked_days"."part" in ('full', 'morning', 'afternoon'))
);
--> statement-breakpoint
ALTER TABLE "locum"."statement_days" ADD COLUMN "part" text;
--> statement-breakpoint
ALTER TABLE "locum"."fee_notes" ADD COLUMN "credits_id" uuid;
--> statement-breakpoint
ALTER TABLE "locum"."worked_day_lists" ADD CONSTRAINT "worked_day_lists_engagement_id_engagements_id_fk" FOREIGN KEY ("engagement_id") REFERENCES "locum"."engagements"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "locum"."worked_days" ADD CONSTRAINT "worked_days_list_fk" FOREIGN KEY ("list_id","engagement_id") REFERENCES "locum"."worked_day_lists"("id","engagement_id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "locum"."worked_days" ADD CONSTRAINT "worked_days_engagement_day_fk" FOREIGN KEY ("engagement_id","date") REFERENCES "locum"."engagement_days"("engagement_id","date") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "worked_day_lists_one_proposed_uq" ON "locum"."worked_day_lists" USING btree ("engagement_id") WHERE "locum"."worked_day_lists"."agreed_at" is null;
--> statement-breakpoint
CREATE UNIQUE INDEX "worked_day_lists_one_agreed_uq" ON "locum"."worked_day_lists" USING btree ("engagement_id") WHERE "locum"."worked_day_lists"."agreed_at" is not null;
--> statement-breakpoint
CREATE INDEX "worked_days_engagement_day_idx" ON "locum"."worked_days" USING btree ("engagement_id","date");
--> statement-breakpoint
ALTER TABLE "locum"."statement_days" ADD CONSTRAINT "statement_days_part_check" CHECK ("locum"."statement_days"."part" in ('full', 'morning', 'afternoon'));
--> statement-breakpoint
ALTER TABLE "locum"."fee_notes" ADD CONSTRAINT "fee_notes_statement_id_uq" UNIQUE("id","statement_id");
--> statement-breakpoint
ALTER TABLE "locum"."fee_notes" ADD CONSTRAINT "fee_notes_credits_fk" FOREIGN KEY ("credits_id","statement_id") REFERENCES "locum"."fee_notes"("id","statement_id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "locum"."fee_notes" ADD CONSTRAINT "fee_notes_credit_check" CHECK ("locum"."fee_notes"."credits_id" is null or ("locum"."fee_notes"."credits_id" <> "locum"."fee_notes"."id" and "locum"."fee_notes"."replaces_id" is null and "locum"."fee_notes"."due_on" is null));
--> statement-breakpoint
DROP INDEX "locum"."fee_notes_statement_uq";
--> statement-breakpoint
CREATE UNIQUE INDEX "fee_notes_statement_uq" ON "locum"."fee_notes" USING btree ("statement_id") WHERE "locum"."fee_notes"."credits_id" is null;
--> statement-breakpoint
CREATE UNIQUE INDEX "fee_notes_credits_uq" ON "locum"."fee_notes" USING btree ("credits_id");
--> statement-breakpoint

GRANT SELECT, INSERT, UPDATE, DELETE ON locum.worked_day_lists, locum.worked_days TO apercura_app;
--> statement-breakpoint

RESET lock_timeout;
