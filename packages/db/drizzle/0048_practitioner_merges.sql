-- Merged pages (#280): a page its source now lists as part of another place (a Walloon care
-- home's site at the home's own address, which had a page of its own) is removed and points at
-- that place's practitioner row, so its URL answers a permanent redirect there instead of a 404.
--
-- Import-owned: the import sets the pointer when it removes such a page and clears it when the
-- source lists the place on its own again. Deleting the target (a purge) clears the pointer: the
-- old URL then answers 404, as any removed page. The partial index serves that ON DELETE action,
-- which would otherwise scan the table for every practitioner a purge deletes. Safe on a live
-- database: a nullable column without a default, every existing row NULL. Forward-only.
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint

ALTER TABLE "directory"."practitioners" ADD COLUMN "merged_into_id" integer;--> statement-breakpoint
ALTER TABLE "directory"."practitioners" ADD CONSTRAINT "practitioners_merged_into_id_practitioners_id_fk" FOREIGN KEY ("merged_into_id") REFERENCES "directory"."practitioners"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "practitioners_merged_into_idx" ON "directory"."practitioners" USING btree ("merged_into_id") WHERE "directory"."practitioners"."merged_into_id" IS NOT NULL;
--> statement-breakpoint

-- As the other import-owned columns of practitioners (0004): the import's role may write it.
GRANT UPDATE (merged_into_id) ON directory.practitioners TO apercura_etl;
--> statement-breakpoint

RESET lock_timeout;
