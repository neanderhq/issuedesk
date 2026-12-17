CREATE TABLE "milestone_release_issues" (
	"milestone_id" uuid NOT NULL,
	"issue_id" uuid NOT NULL,
	CONSTRAINT "milestone_release_issues_milestone_id_issue_id_pk" PRIMARY KEY("milestone_id","issue_id")
);
--> statement-breakpoint
ALTER TABLE "milestones" ADD COLUMN "release_notes" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "milestone_release_issues" ADD CONSTRAINT "milestone_release_issues_milestone_id_milestones_id_fk" FOREIGN KEY ("milestone_id") REFERENCES "public"."milestones"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "milestone_release_issues" ADD CONSTRAINT "milestone_release_issues_issue_id_issues_id_fk" FOREIGN KEY ("issue_id") REFERENCES "public"."issues"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "milestone_release_issues_issue_idx" ON "milestone_release_issues" USING btree ("issue_id");