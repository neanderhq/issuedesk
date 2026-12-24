ALTER TABLE "issues" ADD CONSTRAINT "issues_workspace_id_unique" UNIQUE("workspace_id","id");
--> statement-breakpoint
CREATE TABLE "issue_related_links" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"first_issue_id" uuid NOT NULL,
	"second_issue_id" uuid NOT NULL,
	CONSTRAINT "issue_related_links_pair_unique" UNIQUE("workspace_id","first_issue_id","second_issue_id"),
	CONSTRAINT "issue_related_links_ordered_pair_check" CHECK ("issue_related_links"."first_issue_id" < "issue_related_links"."second_issue_id")
);
--> statement-breakpoint
ALTER TABLE "issue_related_links" ADD CONSTRAINT "issue_related_links_first_issue_fk" FOREIGN KEY ("workspace_id","first_issue_id") REFERENCES "public"."issues"("workspace_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "issue_related_links" ADD CONSTRAINT "issue_related_links_second_issue_fk" FOREIGN KEY ("workspace_id","second_issue_id") REFERENCES "public"."issues"("workspace_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "issue_related_links_second_issue_idx" ON "issue_related_links" USING btree ("workspace_id","second_issue_id");
--> statement-breakpoint
CREATE TRIGGER "issue_related_links_change_cursor" AFTER INSERT OR DELETE ON "public"."issue_related_links" FOR EACH ROW EXECUTE FUNCTION "public"."bump_workspace_change_cursor"();
