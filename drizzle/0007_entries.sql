CREATE TABLE `entries` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`day` text NOT NULL,
	`eaten_at` text,
	`meal` text NOT NULL,
	`name` text NOT NULL,
	`food_id` integer,
	`grams` real,
	`grams_basis` text,
	`edible_grams` real,
	`edible_ratio` real,
	`quantity_text` text,
	`source` text NOT NULL,
	`confidence` text NOT NULL,
	`note` text,
	`created_by` text NOT NULL,
	`deleted_at` text,
	FOREIGN KEY (`food_id`) REFERENCES `foods`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "entries_grams_positive" CHECK("entries"."grams" > 0 and "entries"."edible_grams" > 0)
);
--> statement-breakpoint
CREATE INDEX `entries_day_idx` ON `entries` (`day`);--> statement-breakpoint
CREATE TABLE `entry_nutrients` (
	`entry_id` integer NOT NULL,
	`nutrient_key` text NOT NULL,
	`amount` real NOT NULL,
	PRIMARY KEY(`entry_id`, `nutrient_key`),
	FOREIGN KEY (`entry_id`) REFERENCES `entries`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`nutrient_key`) REFERENCES `nutrients`(`key`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "entry_nutrients_not_negative" CHECK("entry_nutrients"."amount" >= 0)
);
