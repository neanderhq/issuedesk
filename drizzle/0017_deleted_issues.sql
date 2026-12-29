ALTER TABLE "issues" ADD COLUMN "deleted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "issues" ADD COLUMN "deleted_by_id" text;--> statement-breakpoint
ALTER TABLE "issues" ADD CONSTRAINT "issues_deleted_by_id_user_id_fk" FOREIGN KEY ("deleted_by_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "issues_deleted_idx" ON "issues" USING btree ("deleted_at") WHERE "issues"."deleted_at" is not null;--> statement-breakpoint
ALTER TABLE "issues" ADD CONSTRAINT "issues_deleted_is_archived_check" CHECK ("issues"."deleted_at" is null or "issues"."archived_at" is not null);