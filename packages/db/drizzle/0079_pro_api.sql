-- The API for professionals' software and the commercial opt-outs (FEATURE_PRO_API,
-- FEATURE_PRO_API_PAGE, docs/pro-api.md): its keys and their use, the requests for access, and
-- the people who do not want to be approached by the sales person.
--
-- - api_keys.key_hash is the SHA-256 of a random 256-bit token shown once; the token is never
--   stored. api_requests.content_enc is ciphertext under the platform key.
-- - contact_optouts keeps a keyed hash of an e-mail address or a phone number, never the address or
--   the number; or a page, by its register's number as directory.suppressions does, with no
--   foreign key: the objection outlives a page that leaves the register and comes back.
-- - Only the app's role is granted anything: the import and the read-only role reach none of it.
--
-- Safe on a live database: four new tables, whose one foreign key is between two of them.
-- Forward-only.
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
CREATE TABLE "directory"."api_keys" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_name" text NOT NULL,
	"key_prefix" text NOT NULL,
	"key_hash" text NOT NULL,
	"scopes" text[] NOT NULL,
	"quota_per_minute" integer NOT NULL,
	"quota_per_day" integer NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"revoked_at" timestamp with time zone,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "api_keys_name_check" CHECK (char_length("directory"."api_keys"."organization_name") between 1 and 200),
	CONSTRAINT "api_keys_scopes_check" CHECK (cardinality("directory"."api_keys"."scopes") > 0 and "directory"."api_keys"."scopes" <@ array['practitioners', 'establishments', 'duty', 'places']::text[]),
	CONSTRAINT "api_keys_quota_check" CHECK ("directory"."api_keys"."quota_per_minute" > 0 and "directory"."api_keys"."quota_per_day" > 0)
);
--> statement-breakpoint
CREATE TABLE "directory"."api_key_usage" (
	"key_id" uuid NOT NULL,
	"day" date NOT NULL,
	"requests" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "api_key_usage_key_id_day_pk" PRIMARY KEY("key_id","day")
);
--> statement-breakpoint
CREATE TABLE "directory"."api_requests" (
	"id" text PRIMARY KEY NOT NULL,
	"status" text DEFAULT 'new' NOT NULL,
	"content_enc" text NOT NULL,
	"locale" text DEFAULT 'fr' NOT NULL,
	"handled_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "api_requests_status_check" CHECK ("directory"."api_requests"."status" in ('new', 'contacted', 'closed'))
);
--> statement-breakpoint
CREATE TABLE "directory"."contact_optouts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" text NOT NULL,
	"value_hash" text,
	"country" text,
	"id_scheme" text,
	"national_id" text,
	"source" text NOT NULL,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "contact_optouts_kind_check" CHECK ("directory"."contact_optouts"."kind" in ('email', 'phone', 'page')),
	CONSTRAINT "contact_optouts_source_check" CHECK ("directory"."contact_optouts"."source" in ('form', 'admin')),
	CONSTRAINT "contact_optouts_value_check" CHECK (case when "directory"."contact_optouts"."kind" = 'page' then "directory"."contact_optouts"."value_hash" is null and num_nonnulls("directory"."contact_optouts"."country", "directory"."contact_optouts"."id_scheme", "directory"."contact_optouts"."national_id") = 3 else "directory"."contact_optouts"."value_hash" is not null and num_nonnulls("directory"."contact_optouts"."country", "directory"."contact_optouts"."id_scheme", "directory"."contact_optouts"."national_id") = 0 end)
);
--> statement-breakpoint
ALTER TABLE "directory"."api_key_usage" ADD CONSTRAINT "api_key_usage_key_id_api_keys_id_fk" FOREIGN KEY ("key_id") REFERENCES "directory"."api_keys"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "api_keys_hash_uq" ON "directory"."api_keys" USING btree ("key_hash");
--> statement-breakpoint
CREATE INDEX "api_requests_queue_idx" ON "directory"."api_requests" USING btree ("status","created_at");
--> statement-breakpoint
CREATE INDEX "api_requests_created_idx" ON "directory"."api_requests" USING btree ("created_at");
--> statement-breakpoint
CREATE UNIQUE INDEX "contact_optouts_value_uq" ON "directory"."contact_optouts" USING btree ("kind","value_hash");
--> statement-breakpoint
CREATE UNIQUE INDEX "contact_optouts_page_uq" ON "directory"."contact_optouts" USING btree ("country","id_scheme","national_id");
--> statement-breakpoint

GRANT SELECT, INSERT, UPDATE, DELETE ON
	directory.api_keys, directory.api_key_usage, directory.api_requests, directory.contact_optouts
	TO apercura_app;
--> statement-breakpoint
-- The schema's default privileges let the read-only role read every new table.
REVOKE ALL ON
	directory.api_keys, directory.api_key_usage, directory.api_requests, directory.contact_optouts
	FROM apercura_readonly;
--> statement-breakpoint

RESET lock_timeout;
