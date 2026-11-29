DROP TABLE "email_log" CASCADE;--> statement-breakpoint
DROP TABLE "login_tokens" CASCADE;--> statement-breakpoint
DROP TABLE "members" CASCADE;--> statement-breakpoint
DROP TABLE "otp_codes" CASCADE;--> statement-breakpoint
ALTER TABLE "organisers" ADD COLUMN "password_hash" text;--> statement-breakpoint
ALTER TABLE "organisers" ADD COLUMN "failed_logins" smallint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "organisers" ADD COLUMN "locked_until" timestamp with time zone;