CREATE TABLE "issue_field_values" (
	"issue_id" uuid NOT NULL,
	"field_id" uuid NOT NULL,
	"option_id" uuid NOT NULL,
	CONSTRAINT "issue_field_values_issue_id_field_id_pk" PRIMARY KEY("issue_id","field_id")
);
--> statement-breakpoint
CREATE TABLE "project_issue_field_options" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"field_id" uuid NOT NULL,
	"name" varchar(80) NOT NULL,
	"position" integer NOT NULL,
	"retired_at" timestamp with time zone,
	CONSTRAINT "project_issue_field_options_field_id_key" UNIQUE("field_id","id")
);
--> statement-breakpoint
CREATE TABLE "project_issue_fields" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"name" varchar(80) NOT NULL
);
--> statement-breakpoint
ALTER TABLE "issue_field_values" ADD CONSTRAINT "issue_field_values_issue_id_issues_id_fk" FOREIGN KEY ("issue_id") REFERENCES "public"."issues"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "issue_field_values" ADD CONSTRAINT "issue_field_values_field_option_fk" FOREIGN KEY ("field_id","option_id") REFERENCES "public"."project_issue_field_options"("field_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_issue_field_options" ADD CONSTRAINT "project_issue_field_options_field_id_project_issue_fields_id_fk" FOREIGN KEY ("field_id") REFERENCES "public"."project_issue_fields"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_issue_fields" ADD CONSTRAINT "project_issue_fields_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "issue_field_values_option_idx" ON "issue_field_values" USING btree ("option_id","issue_id");--> statement-breakpoint
CREATE INDEX "issue_field_values_field_idx" ON "issue_field_values" USING btree ("field_id");--> statement-breakpoint
CREATE UNIQUE INDEX "project_issue_field_options_name_idx" ON "project_issue_field_options" USING btree ("field_id",lower("name"));--> statement-breakpoint
CREATE UNIQUE INDEX "project_issue_fields_name_idx" ON "project_issue_fields" USING btree ("project_id",lower("name"));