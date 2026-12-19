CREATE TABLE `food_nutrients` (
	`food_id` integer NOT NULL,
	`nutrient_key` text NOT NULL,
	`amount` real NOT NULL,
	PRIMARY KEY(`food_id`, `nutrient_key`),
	FOREIGN KEY (`food_id`) REFERENCES `foods`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`nutrient_key`) REFERENCES `nutrients`(`key`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "food_nutrients_not_negative" CHECK("food_nutrients"."amount" >= 0)
);
--> statement-breakpoint
CREATE TABLE `foods` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`brand` text,
	`aliases` text NOT NULL,
	`edible_ratio` real,
	`default_portion_g` real,
	`source` text NOT NULL,
	`verified` integer NOT NULL,
	CONSTRAINT "foods_edible_ratio_range" CHECK("foods"."edible_ratio" > 0 and "foods"."edible_ratio" <= 1)
);
