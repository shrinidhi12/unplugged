CREATE TYPE "public"."pay_method" AS ENUM('card', 'venmo', 'cash');--> statement-breakpoint
CREATE TYPE "public"."payment_status" AS ENUM('pending', 'paid');--> statement-breakpoint
CREATE TABLE "stripe_accounts" (
	"host_email" text PRIMARY KEY NOT NULL,
	"account_id" text NOT NULL,
	"charges_enabled" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "stripe_accounts_account_id_unique" UNIQUE("account_id")
);
--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "price_cents" integer;--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "pay_cash" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "pay_venmo" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "pay_card" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "venmo_handle" text;--> statement-breakpoint
ALTER TABLE "rsvps" ADD COLUMN "pay_method" "pay_method";--> statement-breakpoint
ALTER TABLE "rsvps" ADD COLUMN "payment_status" "payment_status";--> statement-breakpoint
ALTER TABLE "rsvps" ADD COLUMN "amount_cents" integer;--> statement-breakpoint
ALTER TABLE "rsvps" ADD COLUMN "charged_cents" integer;--> statement-breakpoint
ALTER TABLE "rsvps" ADD COLUMN "stripe_session_id" text;--> statement-breakpoint
ALTER TABLE "rsvps" ADD COLUMN "stripe_payment_intent_id" text;--> statement-breakpoint
ALTER TABLE "rsvps" ADD COLUMN "paid_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "rsvps" ADD CONSTRAINT "rsvps_stripe_session_id_unique" UNIQUE("stripe_session_id");