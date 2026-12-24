CREATE TABLE `app_settings` (
	`id` text PRIMARY KEY,
	`theme` text,
	`text_size` text,
	`code_font` text,
	`diff_font` text,
	`reduce_motion` integer,
	`worktree_root` text,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `code_comments` (
	`id` text PRIMARY KEY,
	`task_id` text NOT NULL,
	`number` integer NOT NULL,
	`work_item_id` text,
	`path` text NOT NULL,
	`place` text NOT NULL,
	`text` text NOT NULL,
	`asked_at` integer,
	`done_at` integer,
	`outcome` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT `fk_code_comments_task_id_tasks_id_fk` FOREIGN KEY (`task_id`) REFERENCES `tasks`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_code_comments_work_item_id_work_items_id_fk` FOREIGN KEY (`work_item_id`) REFERENCES `work_items`(`id`) ON DELETE SET NULL
);
--> statement-breakpoint
CREATE TABLE `coding_agents` (
	`agent` text PRIMARY KEY,
	`mode` text,
	`model` text,
	`effort` text,
	`auto_compact` text,
	`signed_out` integer DEFAULT false NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `workflow_columns` (
	`id` text PRIMARY KEY,
	`workflow_id` text NOT NULL,
	`name` text NOT NULL,
	`position` integer NOT NULL,
	`category` text NOT NULL,
	`color` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT `fk_workflow_columns_workflow_id_workflows_id_fk` FOREIGN KEY (`workflow_id`) REFERENCES `workflows`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `project_counters` (
	`project_id` text PRIMARY KEY,
	`value` integer NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT `fk_project_counters_project_id_projects_id_fk` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `project_envs` (
	`id` text PRIMARY KEY,
	`project_id` text NOT NULL,
	`name` text NOT NULL,
	`files` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT `fk_project_envs_project_id_projects_id_fk` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `fact_labels` (
	`fact_id` text NOT NULL,
	`label_id` text NOT NULL,
	`position` integer NOT NULL,
	CONSTRAINT `fact_labels_pk` PRIMARY KEY(`fact_id`, `label_id`),
	CONSTRAINT `fk_fact_labels_fact_id_facts_id_fk` FOREIGN KEY (`fact_id`) REFERENCES `facts`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_fact_labels_label_id_labels_id_fk` FOREIGN KEY (`label_id`) REFERENCES `labels`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `facts` (
	`id` text PRIMARY KEY,
	`project_id` text NOT NULL,
	`key` text NOT NULL,
	`label` text NOT NULL,
	`value` text NOT NULL,
	`position` integer NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT `fk_facts_project_id_projects_id_fk` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `project_file_versions` (
	`id` text PRIMARY KEY,
	`file_id` text NOT NULL,
	`name` text NOT NULL,
	`content` blob NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT `fk_project_file_versions_file_id_project_files_id_fk` FOREIGN KEY (`file_id`) REFERENCES `project_files`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `goals` (
	`id` text PRIMARY KEY,
	`task_id` text NOT NULL,
	`number` integer NOT NULL,
	`text` text NOT NULL,
	`description` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT `fk_goals_task_id_tasks_id_fk` FOREIGN KEY (`task_id`) REFERENCES `tasks`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `labels` (
	`id` text PRIMARY KEY,
	`project_id` text NOT NULL,
	`name` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT `fk_labels_project_id_projects_id_fk` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `milestones` (
	`id` text PRIMARY KEY,
	`task_id` text NOT NULL,
	`number` integer NOT NULL,
	`title` text NOT NULL,
	`description` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT `fk_milestones_task_id_tasks_id_fk` FOREIGN KEY (`task_id`) REFERENCES `tasks`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `project_files` (
	`id` text PRIMARY KEY,
	`project_id` text NOT NULL,
	`path` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT `fk_project_files_project_id_projects_id_fk` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `projects` (
	`id` text PRIMARY KEY,
	`name` text NOT NULL,
	`key` text NOT NULL,
	`path` text NOT NULL,
	`folders` text NOT NULL,
	`base_branch` text NOT NULL,
	`workflow_id` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT `fk_projects_workflow_id_workflows_id_fk` FOREIGN KEY (`workflow_id`) REFERENCES `workflows`(`id`)
);
--> statement-breakpoint
CREATE TABLE `questions` (
	`id` text PRIMARY KEY,
	`task_id` text NOT NULL,
	`number` integer NOT NULL,
	`text` text NOT NULL,
	`options` text NOT NULL,
	`multiple` integer NOT NULL,
	`chosen_options` text NOT NULL,
	`custom_answer` text,
	`answered_at` integer,
	`skipped_at` integer,
	`told_answer` text,
	`work_item_id` text,
	`session_id` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT `fk_questions_task_id_tasks_id_fk` FOREIGN KEY (`task_id`) REFERENCES `tasks`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_questions_work_item_id_work_items_id_fk` FOREIGN KEY (`work_item_id`) REFERENCES `work_items`(`id`) ON DELETE SET NULL,
	CONSTRAINT `fk_questions_session_id_sessions_id_fk` FOREIGN KEY (`session_id`) REFERENCES `sessions`(`id`) ON DELETE SET NULL
);
--> statement-breakpoint
CREATE TABLE `session_events` (
	`id` text PRIMARY KEY,
	`session_id` text NOT NULL,
	`seq` integer NOT NULL,
	`created_at` integer NOT NULL,
	`type` text NOT NULL,
	`data` text NOT NULL,
	`work_item_id` text,
	CONSTRAINT `fk_session_events_session_id_sessions_id_fk` FOREIGN KEY (`session_id`) REFERENCES `sessions`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_session_events_work_item_id_work_items_id_fk` FOREIGN KEY (`work_item_id`) REFERENCES `work_items`(`id`) ON DELETE SET NULL
);
--> statement-breakpoint
CREATE TABLE `sessions` (
	`id` text PRIMARY KEY,
	`project_id` text,
	`task_id` text,
	`story` integer NOT NULL,
	`agent_id` text,
	`agent` text NOT NULL,
	`agent_session_id` text,
	`cleared_at` integer,
	`told` text,
	`mode` text,
	`model` text,
	`effort` text,
	`auto_compact` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT `fk_sessions_project_id_projects_id_fk` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_sessions_task_id_tasks_id_fk` FOREIGN KEY (`task_id`) REFERENCES `tasks`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_sessions_agent_id_workflow_agents_id_fk` FOREIGN KEY (`agent_id`) REFERENCES `workflow_agents`(`id`) ON DELETE SET NULL
);
--> statement-breakpoint
CREATE TABLE `task_needs` (
	`task_id` text NOT NULL,
	`needs_id` text NOT NULL,
	`position` integer NOT NULL,
	CONSTRAINT `task_needs_pk` PRIMARY KEY(`task_id`, `needs_id`),
	CONSTRAINT `fk_task_needs_task_id_tasks_id_fk` FOREIGN KEY (`task_id`) REFERENCES `tasks`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_task_needs_needs_id_tasks_id_fk` FOREIGN KEY (`needs_id`) REFERENCES `tasks`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `tasks` (
	`id` text PRIMARY KEY,
	`project_id` text NOT NULL,
	`number` integer NOT NULL,
	`title` text NOT NULL,
	`overview` text NOT NULL,
	`scope` text NOT NULL,
	`left_out` text NOT NULL,
	`type` text NOT NULL,
	`cancelled_at` integer,
	`worktree_path` text,
	`archived_at` integer,
	`cleaning` text,
	`from_branch` text,
	`column_id` text,
	`last_agent_id` text,
	`send_counts` text NOT NULL,
	`held_send` text,
	`env_id` text,
	`env_by` text,
	`file_picks` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT `fk_tasks_project_id_projects_id_fk` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_tasks_column_id_workflow_columns_id_fk` FOREIGN KEY (`column_id`) REFERENCES `workflow_columns`(`id`),
	CONSTRAINT `fk_tasks_last_agent_id_workflow_agents_id_fk` FOREIGN KEY (`last_agent_id`) REFERENCES `workflow_agents`(`id`) ON DELETE SET NULL,
	CONSTRAINT `fk_tasks_env_id_project_envs_id_fk` FOREIGN KEY (`env_id`) REFERENCES `project_envs`(`id`) ON DELETE SET NULL
);
--> statement-breakpoint
CREATE TABLE `test_cases` (
	`id` text PRIMARY KEY,
	`work_item_id` text NOT NULL,
	`number` integer NOT NULL,
	`text` text NOT NULL,
	`expected` text NOT NULL,
	`status` text NOT NULL,
	`note` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT `fk_test_cases_work_item_id_work_items_id_fk` FOREIGN KEY (`work_item_id`) REFERENCES `work_items`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `workflow_wires` (
	`id` text PRIMARY KEY,
	`workflow_id` text NOT NULL,
	`from_node_id` text NOT NULL,
	`from_port` text NOT NULL,
	`to_node_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT `fk_workflow_wires_workflow_id_workflows_id_fk` FOREIGN KEY (`workflow_id`) REFERENCES `workflows`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_workflow_wires_from_node_id_workflow_nodes_id_fk` FOREIGN KEY (`from_node_id`) REFERENCES `workflow_nodes`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_workflow_wires_to_node_id_workflow_nodes_id_fk` FOREIGN KEY (`to_node_id`) REFERENCES `workflow_nodes`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `work_item_goals` (
	`work_item_id` text NOT NULL,
	`goal_id` text NOT NULL,
	`position` integer NOT NULL,
	CONSTRAINT `work_item_goals_pk` PRIMARY KEY(`work_item_id`, `goal_id`),
	CONSTRAINT `fk_work_item_goals_work_item_id_work_items_id_fk` FOREIGN KEY (`work_item_id`) REFERENCES `work_items`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_work_item_goals_goal_id_goals_id_fk` FOREIGN KEY (`goal_id`) REFERENCES `goals`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `work_item_labels` (
	`work_item_id` text NOT NULL,
	`label_id` text NOT NULL,
	`position` integer NOT NULL,
	CONSTRAINT `work_item_labels_pk` PRIMARY KEY(`work_item_id`, `label_id`),
	CONSTRAINT `fk_work_item_labels_work_item_id_work_items_id_fk` FOREIGN KEY (`work_item_id`) REFERENCES `work_items`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_work_item_labels_label_id_labels_id_fk` FOREIGN KEY (`label_id`) REFERENCES `labels`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `work_items` (
	`id` text PRIMARY KEY,
	`task_id` text NOT NULL,
	`number` integer NOT NULL,
	`title` text NOT NULL,
	`description` text NOT NULL,
	`status` text NOT NULL,
	`request` text,
	`milestone_id` text,
	`outcome` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT `fk_work_items_task_id_tasks_id_fk` FOREIGN KEY (`task_id`) REFERENCES `tasks`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_work_items_milestone_id_milestones_id_fk` FOREIGN KEY (`milestone_id`) REFERENCES `milestones`(`id`) ON DELETE SET NULL
);
--> statement-breakpoint
CREATE TABLE `workflow_agents` (
	`id` text PRIMARY KEY,
	`workflow_id` text NOT NULL,
	`name` text NOT NULL,
	`position` integer NOT NULL,
	`agent` text NOT NULL,
	`mode` text,
	`model` text,
	`effort` text,
	`instructions` text NOT NULL,
	`auto_compact` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT `fk_workflow_agents_workflow_id_workflows_id_fk` FOREIGN KEY (`workflow_id`) REFERENCES `workflows`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `workflow_nodes` (
	`id` text PRIMARY KEY,
	`workflow_id` text NOT NULL,
	`kind` text NOT NULL,
	`type` text NOT NULL,
	`config` text NOT NULL,
	`x` real NOT NULL,
	`y` real NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT `fk_workflow_nodes_workflow_id_workflows_id_fk` FOREIGN KEY (`workflow_id`) REFERENCES `workflows`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `workflows` (
	`id` text PRIMARY KEY,
	`name` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `code_comments_task_number` ON `code_comments` (`task_id`,`number`);--> statement-breakpoint
CREATE UNIQUE INDEX `workflow_columns_position` ON `workflow_columns` (`workflow_id`,`position`);--> statement-breakpoint
CREATE UNIQUE INDEX `project_envs_name` ON `project_envs` (`project_id`,`name`);--> statement-breakpoint
CREATE UNIQUE INDEX `facts_project_key` ON `facts` (`project_id`,`key`);--> statement-breakpoint
CREATE INDEX `facts_project_position` ON `facts` (`project_id`,`position`);--> statement-breakpoint
CREATE UNIQUE INDEX `project_file_versions_name` ON `project_file_versions` (`file_id`,`name`);--> statement-breakpoint
CREATE UNIQUE INDEX `goals_task_number` ON `goals` (`task_id`,`number`);--> statement-breakpoint
CREATE UNIQUE INDEX `labels_project_name` ON `labels` (`project_id`,`name`);--> statement-breakpoint
CREATE UNIQUE INDEX `milestones_task_number` ON `milestones` (`task_id`,`number`);--> statement-breakpoint
CREATE UNIQUE INDEX `project_files_path` ON `project_files` (`project_id`,`path`);--> statement-breakpoint
CREATE UNIQUE INDEX `projects_path` ON `projects` (`path`);--> statement-breakpoint
CREATE UNIQUE INDEX `projects_key` ON `projects` (`key`);--> statement-breakpoint
CREATE UNIQUE INDEX `questions_task_number` ON `questions` (`task_id`,`number`);--> statement-breakpoint
CREATE UNIQUE INDEX `session_events_seq` ON `session_events` (`session_id`,`seq`);--> statement-breakpoint
CREATE INDEX `session_events_work_item` ON `session_events` (`work_item_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `sessions_project` ON `sessions` (`project_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `sessions_task` ON `sessions` (`task_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `sessions_agent` ON `sessions` (`agent_id`,`task_id`);--> statement-breakpoint
CREATE INDEX `task_needs_needs` ON `task_needs` (`needs_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `tasks_project_number` ON `tasks` (`project_id`,`number`);--> statement-breakpoint
CREATE INDEX `tasks_project` ON `tasks` (`project_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `tasks_column` ON `tasks` (`column_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `test_cases_work_item_number` ON `test_cases` (`work_item_id`,`number`);--> statement-breakpoint
CREATE UNIQUE INDEX `workflow_wires_link` ON `workflow_wires` (`from_node_id`,`from_port`,`to_node_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `work_items_task_number` ON `work_items` (`task_id`,`number`);--> statement-breakpoint
CREATE UNIQUE INDEX `workflow_agents_position` ON `workflow_agents` (`workflow_id`,`position`);--> statement-breakpoint
CREATE INDEX `workflow_nodes_workflow` ON `workflow_nodes` (`workflow_id`);