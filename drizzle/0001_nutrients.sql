CREATE TABLE `nutrients` (
	`key` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`unit` text NOT NULL,
	`group` text NOT NULL,
	`sort_order` integer DEFAULT 1000 NOT NULL,
	`active` integer DEFAULT 1 NOT NULL
);
