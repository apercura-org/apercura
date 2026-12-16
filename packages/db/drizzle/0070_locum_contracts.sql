-- Replacement contracts (FEATURE_LOCUM_CONTRACTS, docs/locum.md): the contracts and amendments of
-- an engagement, and the append-only trail of who proposed, signed and sent them.
--
-- - No patient data, and only the app's role is granted anything, as for the rest of the schema.
--   It may add events and read them, never change or delete one: they go with their contract.
-- - A signed contract is final, whatever the app does: only what follows it (sent on, kept longer)
--   may change, and it is deleted with its engagement only.
-- - The PDFs are in the object storage: the keys a row stops naming are queued in
--   directory.storage_deletions, which the claim-documents job empties.
--
-- Safe on a live database: new, empty tables only. The foreign keys lock the referenced tables
-- against writes for an instant; each statement waits at most 5 seconds for a lock, then the
-- migration fails and can be run again. Forward-only.
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
CREATE TABLE "locum"."contract_events" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "locum"."contract_events_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"contract_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"kind" text NOT NULL,
	"side" text NOT NULL,
	"user_id" text,
	"at" timestamp with time zone NOT NULL,
	"document_sha256" text,
	"template_version" text,
	"signer_name" text,
	"mfa_verified_at" timestamp with time zone,
	CONSTRAINT "contract_events_kind_check" CHECK ("locum"."contract_events"."kind" in ('proposed', 'completed', 'change_requested', 'signed', 'signed_on_paper', 'reopened', 'voided', 'sent_to_council')),
	CONSTRAINT "contract_events_side_check" CHECK ("locum"."contract_events"."side" in ('practice', 'locum')),
	CONSTRAINT "contract_events_signed_check" CHECK ("locum"."contract_events"."kind" <> 'signed' or num_nulls("locum"."contract_events"."document_sha256", "locum"."contract_events"."template_version", "locum"."contract_events"."signer_name", "locum"."contract_events"."mfa_verified_at") = 0)
);
--> statement-breakpoint
CREATE TABLE "locum"."contracts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"engagement_id" uuid NOT NULL,
	"amends_id" uuid,
	"replaced_practitioner_id" integer,
	"status" text DEFAULT 'draft' NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"content" jsonb NOT NULL,
	"template_version" text,
	"proposed_at" timestamp with time zone,
	"document_key" text,
	"document_sha256" text,
	"signed_key" text,
	"signed_sha256" text,
	"concluded_at" timestamp with time zone,
	"change_request" text,
	"change_requested_by" text,
	"practice_sent_on" date,
	"locum_sent_on" date,
	"council_reminders" smallint DEFAULT 0 NOT NULL,
	"practice_keeps" boolean DEFAULT false NOT NULL,
	"locum_keeps" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "contracts_status_check" CHECK ("locum"."contracts"."status" in ('draft', 'proposed', 'partly_signed', 'signed', 'signed_on_paper', 'void')),
	CONSTRAINT "contracts_document_check" CHECK ("locum"."contracts"."status" in ('draft', 'void') or num_nulls("locum"."contracts"."document_key", "locum"."contracts"."document_sha256", "locum"."contracts"."template_version", "locum"."contracts"."proposed_at") = 0),
	CONSTRAINT "contracts_signed_check" CHECK ("locum"."contracts"."status" <> 'signed' or num_nulls("locum"."contracts"."signed_key", "locum"."contracts"."signed_sha256") = 0),
	CONSTRAINT "contracts_concluded_check" CHECK (("locum"."contracts"."status" in ('signed', 'signed_on_paper')) = ("locum"."contracts"."concluded_at" is not null)),
	CONSTRAINT "contracts_council_reminders_check" CHECK ("locum"."contracts"."council_reminders" between 0 and 2),
	CONSTRAINT "contracts_change_request_check" CHECK (char_length("locum"."contracts"."change_request") <= 1000),
	CONSTRAINT "contracts_change_requested_by_check" CHECK ("locum"."contracts"."change_requested_by" in ('practice', 'locum'))
);
--> statement-breakpoint
ALTER TABLE "locum"."contract_events" ADD CONSTRAINT "contract_events_contract_id_contracts_id_fk" FOREIGN KEY ("contract_id") REFERENCES "locum"."contracts"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "locum"."contract_events" ADD CONSTRAINT "contract_events_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "directory"."user"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "locum"."contracts" ADD CONSTRAINT "contracts_engagement_id_engagements_id_fk" FOREIGN KEY ("engagement_id") REFERENCES "locum"."engagements"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "locum"."contracts" ADD CONSTRAINT "contracts_amends_id_contracts_id_fk" FOREIGN KEY ("amends_id") REFERENCES "locum"."contracts"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "locum"."contracts" ADD CONSTRAINT "contracts_replaced_practitioner_id_practitioners_id_fk" FOREIGN KEY ("replaced_practitioner_id") REFERENCES "directory"."practitioners"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "contract_events_contract_idx" ON "locum"."contract_events" USING btree ("contract_id","id");
--> statement-breakpoint
CREATE INDEX "contract_events_user_idx" ON "locum"."contract_events" USING btree ("user_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "contract_events_one_signature_uq" ON "locum"."contract_events" USING btree ("contract_id","version","side") WHERE "locum"."contract_events"."kind" = 'signed';
--> statement-breakpoint
CREATE UNIQUE INDEX "contracts_one_open_uq" ON "locum"."contracts" USING btree ("engagement_id") WHERE "locum"."contracts"."status" in ('draft', 'proposed', 'partly_signed');
--> statement-breakpoint
CREATE UNIQUE INDEX "contracts_one_original_uq" ON "locum"."contracts" USING btree ("engagement_id") WHERE "locum"."contracts"."amends_id" is null and "locum"."contracts"."status" <> 'void';
--> statement-breakpoint
CREATE INDEX "contracts_engagement_idx" ON "locum"."contracts" USING btree ("engagement_id");
--> statement-breakpoint
CREATE INDEX "contracts_amends_idx" ON "locum"."contracts" USING btree ("amends_id");
--> statement-breakpoint
CREATE INDEX "contracts_replaced_practitioner_idx" ON "locum"."contracts" USING btree ("replaced_practitioner_id");
--> statement-breakpoint

CREATE FUNCTION locum.keep_signed_contract() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
	v_free constant text[] := ARRAY['practice_sent_on', 'locum_sent_on', 'council_reminders',
		'practice_keeps', 'locum_keeps', 'updated_at', 'replaced_practitioner_id'];
BEGIN
	IF OLD.status <> 'signed' THEN
		RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
	END IF;
	IF TG_OP = 'DELETE' THEN
		IF NOT EXISTS (SELECT 1 FROM locum.engagements e WHERE e.id = OLD.engagement_id) THEN
			RETURN OLD;
		END IF;
	ELSIF (to_jsonb(NEW) - v_free) = (to_jsonb(OLD) - v_free)
		-- Only the purge of the page it names clears it.
		AND (NEW.replaced_practitioner_id IS NULL
			OR NEW.replaced_practitioner_id = OLD.replaced_practitioner_id) THEN
		RETURN NEW;
	END IF;
	RAISE EXCEPTION 'a signed contract is final' USING ERRCODE = 'restrict_violation';
END
$$;
--> statement-breakpoint
CREATE TRIGGER contracts_keep_signed BEFORE UPDATE OR DELETE ON locum.contracts
	FOR EACH ROW EXECUTE FUNCTION locum.keep_signed_contract();
--> statement-breakpoint
-- Runs as its caller: the app may add to the queue, and a cascade runs as the tables' owner.
CREATE FUNCTION locum.release_contract_documents() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
	v_kept text[] := CASE WHEN TG_OP = 'DELETE' THEN ARRAY[]::text[]
		ELSE ARRAY[NEW.document_key, NEW.signed_key] END;
BEGIN
	INSERT INTO directory.storage_deletions (key)
	SELECT k FROM unnest(ARRAY[OLD.document_key, OLD.signed_key]) AS k
	WHERE k IS NOT NULL AND k <> ALL (array_remove(v_kept, NULL))
	ON CONFLICT DO NOTHING;
	RETURN NULL;
END
$$;
--> statement-breakpoint
CREATE TRIGGER contracts_release_documents
	AFTER DELETE OR UPDATE OF document_key, signed_key ON locum.contracts
	FOR EACH ROW EXECUTE FUNCTION locum.release_contract_documents();
--> statement-breakpoint

GRANT SELECT, INSERT, UPDATE, DELETE ON locum.contracts TO apercura_app;
--> statement-breakpoint
GRANT SELECT, INSERT ON locum.contract_events TO apercura_app;
--> statement-breakpoint

RESET lock_timeout;
