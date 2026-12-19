CREATE TABLE `profile` (
	`id` integer PRIMARY KEY NOT NULL,
	`birth_year` integer,
	`sex` text,
	`height_cm` real,
	`weight_kg` real,
	`activity_level` text,
	`goal` text,
	`time_zone` text NOT NULL,
	`day_start` text NOT NULL,
	CONSTRAINT "profile_single_row" CHECK("profile"."id" = 1)
);
