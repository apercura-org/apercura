-- Messages between a practice and a locum (FEATURE_LOCUM, docs/locum.md).
--
-- - One conversation per practice and locum. A side that leaves becomes null: the other keeps what
--   it wrote. The app deletes the text and the author of the side that left, in the same
--   transaction; these keys only make sure that nothing here ever blocks a deletion.
-- - The text is encrypted by the app with the platform key (ENCRYPTION_KEYS). A deleted message
--   keeps its row, without a text: the check holds both together.
-- - A report about a conversation joins the administrators' existing queue, as one more kind.
-- - Only the app's role is granted anything on the new tables, as in 0062.
--
-- Safe on a live database: three new tables, and one check of directory.reports replaced by a wider
-- one (a short table, read once under its lock; the version still running writes none of the new
-- kind). Each statement waits at most 5 seconds for a lock, then the migration fails and can be
-- run again. Forward-only.
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
CREATE TABLE "locum"."conversation_reads" (
	"conversation_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"read_up_to" integer NOT NULL,
	CONSTRAINT "conversation_reads_pk" PRIMARY KEY("conversation_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "locum"."conversations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" text,
	"profile_id" uuid,
	"last_number" integer DEFAULT 0 NOT NULL,
	"last_message_at" timestamp with time zone DEFAULT now() NOT NULL,
	"closed_at" timestamp with time zone,
	"closed_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "conversations_closed_by_check" CHECK ("locum"."conversations"."closed_by" in ('practice', 'locum')),
	CONSTRAINT "conversations_closed_check" CHECK (("locum"."conversations"."closed_at" is null) = ("locum"."conversations"."closed_by" is null))
);
--> statement-breakpoint
CREATE TABLE "locum"."messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"conversation_id" uuid NOT NULL,
	"number" integer NOT NULL,
	"side" text NOT NULL,
	"author_user_id" text,
	"body_enc" text,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "messages_side_check" CHECK ("locum"."messages"."side" in ('practice', 'locum')),
	CONSTRAINT "messages_deleted_check" CHECK (("locum"."messages"."body_enc" is null) = ("locum"."messages"."deleted_at" is not null))
);
--> statement-breakpoint
ALTER TABLE "directory"."reports" DROP CONSTRAINT "reports_kind_check";
--> statement-breakpoint
ALTER TABLE "locum"."conversation_reads" ADD CONSTRAINT "conversation_reads_conversation_id_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "locum"."conversations"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "locum"."conversation_reads" ADD CONSTRAINT "conversation_reads_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "directory"."user"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "locum"."conversations" ADD CONSTRAINT "conversations_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "directory"."organization"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "locum"."conversations" ADD CONSTRAINT "conversations_profile_id_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "locum"."profiles"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "locum"."messages" ADD CONSTRAINT "messages_conversation_id_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "locum"."conversations"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "locum"."messages" ADD CONSTRAINT "messages_author_user_id_user_id_fk" FOREIGN KEY ("author_user_id") REFERENCES "directory"."user"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "conversation_reads_user_idx" ON "locum"."conversation_reads" USING btree ("user_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "conversations_pair_uq" ON "locum"."conversations" USING btree ("organization_id","profile_id");
--> statement-breakpoint
CREATE INDEX "conversations_profile_idx" ON "locum"."conversations" USING btree ("profile_id");
--> statement-breakpoint
CREATE INDEX "conversations_last_message_at_idx" ON "locum"."conversations" USING btree ("last_message_at");
--> statement-breakpoint
CREATE UNIQUE INDEX "messages_conversation_number_uq" ON "locum"."messages" USING btree ("conversation_id","number");
--> statement-breakpoint
CREATE INDEX "messages_author_idx" ON "locum"."messages" USING btree ("author_user_id");
--> statement-breakpoint
ALTER TABLE "directory"."reports" ADD CONSTRAINT "reports_kind_check" CHECK ("directory"."reports"."kind" in ('wrong_info', 'retired', 'deceased', 'impersonation', 'conversation'));
--> statement-breakpoint

GRANT SELECT, INSERT, UPDATE, DELETE ON
	locum.conversations, locum.messages, locum.conversation_reads
TO apercura_app;
--> statement-breakpoint

RESET lock_timeout;
