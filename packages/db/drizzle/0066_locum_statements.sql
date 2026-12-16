-- Statements of replacements (FEATURE_LOCUM, docs/locum.md): what was collected on each worked day
-- of an engagement, who owes the other how much, and the fee note of the side that is owed.
--
-- 1. engagements.fees_collected_by: which side receives the patients' payments, null until said.
-- 2. statements and statement_days. A day belongs to the engagement by a foreign key. Two exclusion
--    constraints keep, for each period of an engagement, one statement being written or answered and
--    one accepted: a correction waits beside the statement it will replace.
-- 3. billing_details and fee_notes. The last number of a series is a column of its issuer's row,
--    incremented under that row's lock: continuous, whatever runs at once.
-- 4. What was agreed stays as it was. Triggers refuse to change or delete an accepted statement and
--    its days while the engagement exists (its deletion, by the retention, takes them all). The
--    app's role may only read and add fee notes; the foreign keys' own actions run as the owner.
--
-- Amounts only: no patient data. Everything is the app's alone, as in 0062.
--
-- Safe on a live database: new, empty tables, and a nullable column without a default on
-- locum.engagements, whose check reads a table of a few rows. Each statement waits at most
-- 5 seconds for a lock, then the migration fails and can be run again. Forward-only.
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
CREATE TABLE "locum"."billing_details" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" text NOT NULL,
	"name" text NOT NULL,
	"sole_trader" boolean NOT NULL,
	"address_line" text NOT NULL,
	"postcode" text NOT NULL,
	"town" text NOT NULL,
	"siren" text NOT NULL,
	"last_number" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "billing_details_siren_check" CHECK ("locum"."billing_details"."siren" ~ '^[0-9]{9}$')
);
--> statement-breakpoint
CREATE TABLE "locum"."fee_notes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"statement_id" uuid NOT NULL,
	"billing_details_id" uuid,
	"number" integer NOT NULL,
	"replaces_id" uuid,
	"issued_on" date NOT NULL,
	"issuer_name" text NOT NULL,
	"issuer_sole_trader" boolean NOT NULL,
	"issuer_address_line" text NOT NULL,
	"issuer_postcode" text NOT NULL,
	"issuer_town" text NOT NULL,
	"issuer_siren" text NOT NULL,
	"client_name" text NOT NULL,
	"client_address_line" text NOT NULL,
	"client_postcode" text NOT NULL,
	"client_town" text NOT NULL,
	"vat" text NOT NULL,
	"due_on" date,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "fee_notes_number_check" CHECK ("locum"."fee_notes"."number" > 0),
	CONSTRAINT "fee_notes_vat_check" CHECK ("locum"."fee_notes"."vat" in ('care', 'occasional'))
);
--> statement-breakpoint
CREATE TABLE "locum"."statement_days" (
	"statement_id" uuid NOT NULL,
	"engagement_id" uuid NOT NULL,
	"date" date NOT NULL,
	"fees_cents" integer NOT NULL,
	"travel_cents" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "statement_days_pk" PRIMARY KEY("statement_id","date"),
	CONSTRAINT "statement_days_fees_check" CHECK ("locum"."statement_days"."fees_cents" between 0 and 5000000),
	CONSTRAINT "statement_days_travel_check" CHECK ("locum"."statement_days"."travel_cents" between 0 and 5000000)
);
--> statement-breakpoint
CREATE TABLE "locum"."statements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"engagement_id" uuid NOT NULL,
	"corrects_id" uuid,
	"month" text,
	"starts_on" date NOT NULL,
	"ends_on" date NOT NULL,
	"collected_by" text NOT NULL,
	"locum_share_bps" integer,
	"travel_share_bps" integer,
	"daily_minimum_cents" integer,
	"note" text,
	"status" text DEFAULT 'draft' NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"contest_reason" text,
	"due_cents" bigint,
	"due_from" text,
	"sent_at" timestamp with time zone,
	"accepted_at" timestamp with time zone,
	"counted_on" date,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "statements_engagement_uq" UNIQUE("id","engagement_id"),
	CONSTRAINT "statements_status_check" CHECK ("locum"."statements"."status" in ('draft', 'sent', 'contested', 'accepted', 'superseded')),
	CONSTRAINT "statements_period_check" CHECK ("locum"."statements"."starts_on" <= "locum"."statements"."ends_on"),
	CONSTRAINT "statements_collected_by_check" CHECK ("locum"."statements"."collected_by" in ('locum', 'practice')),
	CONSTRAINT "statements_locum_share_check" CHECK ("locum"."statements"."locum_share_bps" between 0 and 10000),
	CONSTRAINT "statements_travel_share_check" CHECK ("locum"."statements"."travel_share_bps" between 0 and 10000),
	CONSTRAINT "statements_daily_minimum_check" CHECK ("locum"."statements"."daily_minimum_cents" between 1 and 1000000),
	CONSTRAINT "statements_note_check" CHECK (char_length("locum"."statements"."note") <= 300),
	CONSTRAINT "statements_contest_reason_check" CHECK (char_length("locum"."statements"."contest_reason") <= 300),
	CONSTRAINT "statements_due_check" CHECK ("locum"."statements"."due_cents" >= 0 and ("locum"."statements"."due_cents" = 0) = ("locum"."statements"."due_from" is null) and ("locum"."statements"."due_from" is null or "locum"."statements"."due_from" in ('locum', 'practice'))),
	CONSTRAINT "statements_accepted_check" CHECK ("locum"."statements"."status" not in ('accepted', 'superseded') or num_nonnulls("locum"."statements"."due_cents", "locum"."statements"."sent_at", "locum"."statements"."accepted_at", "locum"."statements"."counted_on") = 4)
);
--> statement-breakpoint
ALTER TABLE "locum"."engagements" ADD COLUMN "fees_collected_by" text;
--> statement-breakpoint
ALTER TABLE "locum"."billing_details" ADD CONSTRAINT "billing_details_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "directory"."organization"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "locum"."fee_notes" ADD CONSTRAINT "fee_notes_statement_id_statements_id_fk" FOREIGN KEY ("statement_id") REFERENCES "locum"."statements"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "locum"."fee_notes" ADD CONSTRAINT "fee_notes_billing_details_id_billing_details_id_fk" FOREIGN KEY ("billing_details_id") REFERENCES "locum"."billing_details"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "locum"."fee_notes" ADD CONSTRAINT "fee_notes_replaces_id_fee_notes_id_fk" FOREIGN KEY ("replaces_id") REFERENCES "locum"."fee_notes"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "locum"."statement_days" ADD CONSTRAINT "statement_days_statement_fk" FOREIGN KEY ("statement_id","engagement_id") REFERENCES "locum"."statements"("id","engagement_id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "locum"."statement_days" ADD CONSTRAINT "statement_days_engagement_day_fk" FOREIGN KEY ("engagement_id","date") REFERENCES "locum"."engagement_days"("engagement_id","date") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "locum"."statements" ADD CONSTRAINT "statements_engagement_id_engagements_id_fk" FOREIGN KEY ("engagement_id") REFERENCES "locum"."engagements"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "locum"."statements" ADD CONSTRAINT "statements_corrects_id_statements_id_fk" FOREIGN KEY ("corrects_id") REFERENCES "locum"."statements"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "billing_details_organization_uq" ON "locum"."billing_details" USING btree ("organization_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "fee_notes_statement_uq" ON "locum"."fee_notes" USING btree ("statement_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "fee_notes_number_uq" ON "locum"."fee_notes" USING btree ("billing_details_id","number");
--> statement-breakpoint
CREATE INDEX "fee_notes_replaces_idx" ON "locum"."fee_notes" USING btree ("replaces_id");
--> statement-breakpoint
CREATE INDEX "statement_days_engagement_day_idx" ON "locum"."statement_days" USING btree ("engagement_id","date");
--> statement-breakpoint
CREATE INDEX "statements_engagement_idx" ON "locum"."statements" USING btree ("engagement_id","starts_on");
--> statement-breakpoint
CREATE INDEX "statements_corrects_idx" ON "locum"."statements" USING btree ("corrects_id");
--> statement-breakpoint
ALTER TABLE "locum"."engagements" ADD CONSTRAINT "engagements_fees_collected_by_check" CHECK ("locum"."engagements"."fees_collected_by" in ('locum', 'practice'));
--> statement-breakpoint

-- Closed day ranges: two months of an engagement never overlap, the whole engagement overlaps both.
ALTER TABLE "locum"."statements" ADD CONSTRAINT "statements_one_open"
	EXCLUDE USING gist ("engagement_id" WITH =, daterange("starts_on", "ends_on", '[]') WITH &&)
	WHERE ("status" in ('draft', 'sent', 'contested'));
--> statement-breakpoint
ALTER TABLE "locum"."statements" ADD CONSTRAINT "statements_one_accepted"
	EXCLUDE USING gist ("engagement_id" WITH =, daterange("starts_on", "ends_on", '[]') WITH &&)
	WHERE ("status" = 'accepted');
--> statement-breakpoint

-- `corrects_id` may still become null (its foreign key), and the status may go from accepted to
-- superseded: nothing else of an accepted statement changes.
CREATE FUNCTION locum.keep_accepted_statement() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
	v_free constant text[] := ARRAY['status', 'revision', 'updated_at', 'corrects_id'];
BEGIN
	IF OLD.status NOT IN ('accepted', 'superseded') THEN
		RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
	END IF;
	IF TG_OP = 'DELETE' THEN
		IF NOT EXISTS (SELECT 1 FROM locum.engagements e WHERE e.id = OLD.engagement_id) THEN
			RETURN OLD;
		END IF;
	ELSIF (to_jsonb(NEW) - v_free) = (to_jsonb(OLD) - v_free)
		AND (NEW.status = OLD.status OR NEW.status = 'superseded')
		AND (NEW.corrects_id IS NULL OR NEW.corrects_id = OLD.corrects_id) THEN
		RETURN NEW;
	END IF;
	RAISE EXCEPTION 'an accepted statement is final' USING ERRCODE = 'restrict_violation';
END
$$;
--> statement-breakpoint
CREATE TRIGGER keep_accepted_statement BEFORE UPDATE OR DELETE ON locum.statements
	FOR EACH ROW EXECUTE FUNCTION locum.keep_accepted_statement();
--> statement-breakpoint
CREATE FUNCTION locum.keep_accepted_statement_days() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
	v_day locum.statement_days := CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
BEGIN
	IF EXISTS (
		SELECT 1 FROM locum.statements s JOIN locum.engagements e ON e.id = s.engagement_id
		WHERE s.status IN ('accepted', 'superseded')
			AND (s.id = v_day.statement_id OR (TG_OP = 'UPDATE' AND s.id = OLD.statement_id))
	) THEN
		RAISE EXCEPTION 'an accepted statement is final' USING ERRCODE = 'restrict_violation';
	END IF;
	RETURN v_day;
END
$$;
--> statement-breakpoint
CREATE TRIGGER keep_accepted_statement_days
	BEFORE INSERT OR UPDATE OR DELETE ON locum.statement_days
	FOR EACH ROW EXECUTE FUNCTION locum.keep_accepted_statement_days();
--> statement-breakpoint

GRANT SELECT, INSERT, UPDATE, DELETE ON
	locum.billing_details, locum.statements, locum.statement_days
TO apercura_app;
--> statement-breakpoint
GRANT SELECT, INSERT ON locum.fee_notes TO apercura_app;
--> statement-breakpoint

RESET lock_timeout;
