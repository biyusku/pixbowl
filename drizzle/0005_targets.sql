CREATE TABLE `targets` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`nutrient_key` text NOT NULL,
	`amount` real,
	`type` text NOT NULL,
	`valid_from` text NOT NULL,
	FOREIGN KEY (`nutrient_key`) REFERENCES `nutrients`(`key`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "targets_amount_positive" CHECK("targets"."amount" > 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `targets_nutrient_date_idx` ON `targets` (`nutrient_key`,`valid_from`);