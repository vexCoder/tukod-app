CREATE TABLE `events` (
	`id` text PRIMARY KEY,
	`session_id` text NOT NULL,
	`turn_id` text,
	`seq` integer NOT NULL,
	`at` integer NOT NULL,
	`type` text NOT NULL,
	`data` text NOT NULL,
	CONSTRAINT `fk_events_session_id_sessions_id_fk` FOREIGN KEY (`session_id`) REFERENCES `sessions`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_events_turn_id_turns_id_fk` FOREIGN KEY (`turn_id`) REFERENCES `turns`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `file_changes` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`tool_call_id` text NOT NULL,
	`position` integer NOT NULL,
	`path` text NOT NULL,
	`old_text` text,
	`new_text` text NOT NULL,
	CONSTRAINT `fk_file_changes_tool_call_id_tool_calls_id_fk` FOREIGN KEY (`tool_call_id`) REFERENCES `tool_calls`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `sessions` (
	`id` text PRIMARY KEY,
	`agent` text NOT NULL,
	`cwd` text NOT NULL,
	`model` text,
	`effort` text,
	`started_at` integer NOT NULL,
	`closed_at` integer
);
--> statement-breakpoint
CREATE TABLE `tool_calls` (
	`id` text PRIMARY KEY,
	`turn_id` text NOT NULL,
	`call_id` text NOT NULL,
	`name` text,
	`kind` text NOT NULL,
	`title` text NOT NULL,
	`status` text NOT NULL,
	`command` text,
	`input` text,
	`output` text DEFAULT '' NOT NULL,
	`permission` text,
	`started_at` integer NOT NULL,
	`finished_at` integer,
	CONSTRAINT `fk_tool_calls_turn_id_turns_id_fk` FOREIGN KEY (`turn_id`) REFERENCES `turns`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `turns` (
	`id` text PRIMARY KEY,
	`session_id` text NOT NULL,
	`prompt` text NOT NULL,
	`stop_reason` text,
	`started_at` integer NOT NULL,
	`ended_at` integer,
	`context_used` integer,
	`context_size` integer,
	`cost_amount` real,
	`cost_currency` text,
	CONSTRAINT `fk_turns_session_id_sessions_id_fk` FOREIGN KEY (`session_id`) REFERENCES `sessions`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE UNIQUE INDEX `events_session_seq` ON `events` (`session_id`,`seq`);--> statement-breakpoint
CREATE INDEX `file_changes_tool_call` ON `file_changes` (`tool_call_id`,`position`);--> statement-breakpoint
CREATE INDEX `file_changes_path` ON `file_changes` (`path`);--> statement-breakpoint
CREATE INDEX `sessions_started_at` ON `sessions` (`started_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `tool_calls_turn_call` ON `tool_calls` (`turn_id`,`call_id`);--> statement-breakpoint
CREATE INDEX `tool_calls_turn_started` ON `tool_calls` (`turn_id`,`started_at`);--> statement-breakpoint
CREATE INDEX `turns_session_id` ON `turns` (`session_id`,`started_at`);