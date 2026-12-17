CREATE TABLE "project_issue_statuses" (
	"project_id" uuid NOT NULL,
	"issue_id" uuid NOT NULL,
	"status" varchar(80) NOT NULL,
	"position" double precision NOT NULL,
	CONSTRAINT "project_issue_statuses_project_id_issue_id_pk" PRIMARY KEY("project_id","issue_id")
);
--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "board_statuses" jsonb;--> statement-breakpoint
ALTER TABLE "project_issue_statuses" ADD CONSTRAINT "project_issue_statuses_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_issue_statuses" ADD CONSTRAINT "project_issue_statuses_issue_id_issues_id_fk" FOREIGN KEY ("issue_id") REFERENCES "public"."issues"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "project_issue_statuses_issue_idx" ON "project_issue_statuses" USING btree ("issue_id");--> statement-breakpoint
CREATE INDEX "project_issue_statuses_column_idx" ON "project_issue_statuses" USING btree ("project_id","status","position");