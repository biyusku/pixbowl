CREATE TABLE "consents" (
	"user_id" text NOT NULL,
	"consent_version" text NOT NULL,
	"notice_version" text NOT NULL,
	"given_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "consents_user_id_consent_version_notice_version_pk" PRIMARY KEY("user_id","consent_version","notice_version")
);
--> statement-breakpoint
ALTER TABLE "consents" ADD CONSTRAINT "consents_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;