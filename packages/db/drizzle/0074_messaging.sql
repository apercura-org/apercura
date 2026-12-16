-- Messages between health professionals (FEATURE_MESSAGING, docs/messaging.md): a new schema,
-- `messaging`, with the conversations of two people, their messages, the read marks and the setting
-- "colleagues may write to me".
--
-- - One conversation per pair of people, whoever wrote first: conversations_pair_uq. A side that
--   deletes its account becomes null, and the other keeps what it wrote. The app deletes the text of
--   the side that left in the same transaction; no key here ever blocks a deletion.
-- - messages.body_enc is ciphertext under the platform key (ENCRYPTION_KEYS). A deleted message
--   keeps its row, without a text: a check holds both together.
-- - The alerts gain one topic, `messages`.
-- - Only the app's role is granted anything: the schema is not one of those the default privileges
--   (0004) cover, so the import, the read-only role and the jobs' role reach nothing here.
--
-- Safe on a live database: new, empty tables, and the topic checks of two small tables replaced by
-- wider ones (each read once under its lock; the version still running writes none of the new
-- topic). Each statement waits at most 5 seconds for a lock, then the migration fails and can be run
-- again. Forward-only.
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
CREATE SCHEMA "messaging";
--> statement-breakpoint
CREATE TABLE "messaging"."conversation_reads" (
	"conversation_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"read_up_to" integer NOT NULL,
	CONSTRAINT "conversation_reads_pk" PRIMARY KEY("conversation_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "messaging"."conversations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"requester_user_id" text,
	"recipient_user_id" text,
	"status" text DEFAULT 'pending' NOT NULL,
	"decided_at" timestamp with time zone,
	"requester_blocked_at" timestamp with time zone,
	"recipient_blocked_at" timestamp with time zone,
	"last_number" integer DEFAULT 0 NOT NULL,
	"last_message_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "conversations_status_check" CHECK ("messaging"."conversations"."status" in ('pending', 'open', 'declined')),
	CONSTRAINT "conversations_people_check" CHECK ("messaging"."conversations"."requester_user_id" <> "messaging"."conversations"."recipient_user_id")
);
--> statement-breakpoint
CREATE TABLE "messaging"."messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"conversation_id" uuid NOT NULL,
	"number" integer NOT NULL,
	"side" text NOT NULL,
	"author_user_id" text,
	"body_enc" text,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "messages_side_check" CHECK ("messaging"."messages"."side" in ('requester', 'recipient')),
	CONSTRAINT "messages_deleted_check" CHECK (("messaging"."messages"."body_enc" is null) = ("messaging"."messages"."deleted_at" is not null))
);
--> statement-breakpoint
CREATE TABLE "messaging"."settings" (
	"user_id" text PRIMARY KEY NOT NULL,
	"accepts_requests" boolean NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "directory"."notification_preferences" DROP CONSTRAINT "notification_preferences_topic_check";
--> statement-breakpoint
ALTER TABLE "directory"."notifications" DROP CONSTRAINT "notifications_topic_check";
--> statement-breakpoint
ALTER TABLE "messaging"."conversation_reads" ADD CONSTRAINT "conversation_reads_conversation_id_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "messaging"."conversations"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "messaging"."conversation_reads" ADD CONSTRAINT "conversation_reads_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "directory"."user"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "messaging"."conversations" ADD CONSTRAINT "conversations_requester_user_id_user_id_fk" FOREIGN KEY ("requester_user_id") REFERENCES "directory"."user"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "messaging"."conversations" ADD CONSTRAINT "conversations_recipient_user_id_user_id_fk" FOREIGN KEY ("recipient_user_id") REFERENCES "directory"."user"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "messaging"."messages" ADD CONSTRAINT "messages_conversation_id_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "messaging"."conversations"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "messaging"."messages" ADD CONSTRAINT "messages_author_user_id_user_id_fk" FOREIGN KEY ("author_user_id") REFERENCES "directory"."user"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "messaging"."settings" ADD CONSTRAINT "settings_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "directory"."user"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "conversation_reads_user_idx" ON "messaging"."conversation_reads" USING btree ("user_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "conversations_pair_uq" ON "messaging"."conversations" USING btree (least("requester_user_id", "recipient_user_id"),greatest("requester_user_id", "recipient_user_id")) WHERE "messaging"."conversations"."requester_user_id" is not null and "messaging"."conversations"."recipient_user_id" is not null;
--> statement-breakpoint
CREATE INDEX "conversations_requester_idx" ON "messaging"."conversations" USING btree ("requester_user_id");
--> statement-breakpoint
CREATE INDEX "conversations_recipient_idx" ON "messaging"."conversations" USING btree ("recipient_user_id");
--> statement-breakpoint
CREATE INDEX "conversations_last_message_at_idx" ON "messaging"."conversations" USING btree ("last_message_at");
--> statement-breakpoint
CREATE UNIQUE INDEX "messages_conversation_number_uq" ON "messaging"."messages" USING btree ("conversation_id","number");
--> statement-breakpoint
CREATE INDEX "messages_author_idx" ON "messaging"."messages" USING btree ("author_user_id");
--> statement-breakpoint
ALTER TABLE "directory"."notification_preferences" ADD CONSTRAINT "notification_preferences_topic_check" CHECK ("directory"."notification_preferences"."topic" in ('bookings', 'account', 'locum', 'messages'));
--> statement-breakpoint
ALTER TABLE "directory"."notifications" ADD CONSTRAINT "notifications_topic_check" CHECK ("directory"."notifications"."topic" in ('bookings', 'account', 'locum', 'messages'));
--> statement-breakpoint

GRANT USAGE ON SCHEMA messaging TO apercura_app;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON
	messaging.conversations, messaging.messages, messaging.conversation_reads, messaging.settings
TO apercura_app;
--> statement-breakpoint

RESET lock_timeout;
