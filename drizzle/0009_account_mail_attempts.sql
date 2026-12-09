CREATE TABLE "account_mail_attempts" (
	"id" uuid PRIMARY KEY NOT NULL,
	"request_hash" varchar(64) NOT NULL,
	"state" varchar(24) DEFAULT 'preparing' NOT NULL,
	"payload" text,
	"attempts" integer DEFAULT 0 NOT NULL,
	"provider_message_id" text,
	"expires_at" timestamp with time zone NOT NULL,
	"retry_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
