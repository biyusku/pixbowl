CREATE TABLE `client_requests` (
	`client_request_id` text PRIMARY KEY NOT NULL,
	`operation` text NOT NULL,
	`input_hash` text NOT NULL,
	`response` text NOT NULL,
	`created_at` text NOT NULL
);
