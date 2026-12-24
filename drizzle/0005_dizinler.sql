CREATE INDEX "connections_user_idx" ON "connections" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "entries_user_food_idx" ON "entries" USING btree ("user_id","food_id") WHERE "entries"."food_id" is not null;--> statement-breakpoint
-- Elle yazıldı: tablonun şeması üretilir ve elle düzenlenmez. Her giriş, süresi dolmuş oturumları buradan bulup siler.
CREATE INDEX "session_expires_at_idx" ON "session" USING btree ("expires_at");
