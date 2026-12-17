CREATE TABLE `model_configs` (
	`provider_id` text NOT NULL,
	`model` text NOT NULL,
	`context_tokens` integer NOT NULL,
	`max_tokens` integer DEFAULT 4096 NOT NULL,
	`temperature` real DEFAULT 0.2 NOT NULL,
	`top_k` integer DEFAULT 8 NOT NULL,
	`updated_at` integer,
	PRIMARY KEY(`provider_id`, `model`)
);
--> statement-breakpoint
ALTER TABLE `profiles` DROP COLUMN `max_tokens`;--> statement-breakpoint
ALTER TABLE `profiles` DROP COLUMN `temperature`;--> statement-breakpoint
ALTER TABLE `profiles` DROP COLUMN `top_k`;