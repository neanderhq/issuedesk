CREATE TABLE "cycle_burndowns" (
	"cycle_id" uuid PRIMARY KEY NOT NULL,
	"started_at" timestamp with time zone,
	"closed_series" jsonb
);
--> statement-breakpoint
ALTER TABLE "cycle_burndowns" ADD CONSTRAINT "cycle_burndowns_cycle_id_cycles_id_fk" FOREIGN KEY ("cycle_id") REFERENCES "public"."cycles"("id") ON DELETE cascade ON UPDATE no action;