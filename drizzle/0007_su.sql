CREATE TABLE "water" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "water_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"user_id" text NOT NULL,
	"day" date NOT NULL,
	"drunk_at" text,
	"amount_ml" integer NOT NULL,
	"created_by" text NOT NULL,
	"deleted_at" timestamp (3) with time zone,
	CONSTRAINT "water_amount_range" CHECK ("water"."amount_ml" between 1 and 5000)
);
--> statement-breakpoint
ALTER TABLE "water" ADD CONSTRAINT "water_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "water_user_day_idx" ON "water" USING btree ("user_id","day");--> statement-breakpoint
CREATE INDEX "water_user_last_idx" ON "water" USING btree ("user_id","id") WHERE "water"."created_by" = 'manual' and "water"."deleted_at" is null;