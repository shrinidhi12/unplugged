ALTER TABLE "events" ADD COLUMN "short_link" text;--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_short_link_unique" UNIQUE("short_link");