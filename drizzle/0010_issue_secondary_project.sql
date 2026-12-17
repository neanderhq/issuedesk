ALTER TABLE "issues" ADD COLUMN "secondary_project_id" uuid;--> statement-breakpoint
ALTER TABLE "issues" ADD CONSTRAINT "issues_secondary_project_id_projects_id_fk" FOREIGN KEY ("secondary_project_id") REFERENCES "public"."projects"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "issues_workspace_secondary_project_idx" ON "issues" USING btree ("workspace_id","secondary_project_id");--> statement-breakpoint
ALTER TABLE "issues" ADD CONSTRAINT "issues_distinct_projects_check" CHECK ("issues"."project_id" <> "issues"."secondary_project_id");