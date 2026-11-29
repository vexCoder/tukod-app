CREATE TABLE `workflow_columns` (
	`id` text PRIMARY KEY,
	`workflow_id` text NOT NULL,
	`name` text NOT NULL,
	`position` integer NOT NULL,
	`x` real NOT NULL,
	`y` real NOT NULL,
	`kind` text NOT NULL,
	`category` text NOT NULL,
	`prompt` text NOT NULL,
	`can_edit` integer NOT NULL,
	`session` text NOT NULL,
	`on_enter` text NOT NULL,
	`on_leave` text NOT NULL,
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
CREATE TABLE `fact_tags` (
	`fact_id` text NOT NULL,
	`tag_id` text NOT NULL,
	`position` integer NOT NULL,
	CONSTRAINT `fact_tags_pk` PRIMARY KEY(`fact_id`, `tag_id`),
	CONSTRAINT `fk_fact_tags_fact_id_facts_id_fk` FOREIGN KEY (`fact_id`) REFERENCES `facts`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_fact_tags_tag_id_tags_id_fk` FOREIGN KEY (`tag_id`) REFERENCES `tags`(`id`) ON DELETE CASCADE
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
CREATE TABLE `goals` (
	`id` text PRIMARY KEY,
	`task_id` text NOT NULL,
	`number` integer NOT NULL,
	`text` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT `fk_goals_task_id_tasks_id_fk` FOREIGN KEY (`task_id`) REFERENCES `tasks`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `milestones` (
	`id` text PRIMARY KEY,
	`task_id` text NOT NULL,
	`number` integer NOT NULL,
	`title` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT `fk_milestones_task_id_tasks_id_fk` FOREIGN KEY (`task_id`) REFERENCES `tasks`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `projects` (
	`id` text PRIMARY KEY,
	`name` text NOT NULL,
	`key` text NOT NULL,
	`path` text NOT NULL,
	`folders` text NOT NULL,
	`base_branch` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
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
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT `fk_questions_task_id_tasks_id_fk` FOREIGN KEY (`task_id`) REFERENCES `tasks`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `session_events` (
	`id` text PRIMARY KEY,
	`session_id` text NOT NULL,
	`seq` integer NOT NULL,
	`created_at` integer NOT NULL,
	`type` text NOT NULL,
	`data` text NOT NULL,
	CONSTRAINT `fk_session_events_session_id_sessions_id_fk` FOREIGN KEY (`session_id`) REFERENCES `sessions`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `sessions` (
	`id` text PRIMARY KEY,
	`project_id` text NOT NULL,
	`work_item_id` text,
	`column_id` text,
	`agent` text NOT NULL,
	`agent_session_id` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT `fk_sessions_project_id_projects_id_fk` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_sessions_work_item_id_work_items_id_fk` FOREIGN KEY (`work_item_id`) REFERENCES `work_items`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_sessions_column_id_workflow_columns_id_fk` FOREIGN KEY (`column_id`) REFERENCES `workflow_columns`(`id`) ON DELETE SET NULL
);
--> statement-breakpoint
CREATE TABLE `tags` (
	`id` text PRIMARY KEY,
	`project_id` text NOT NULL,
	`name` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT `fk_tags_project_id_projects_id_fk` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `tasks` (
	`id` text PRIMARY KEY,
	`project_id` text NOT NULL,
	`number` integer NOT NULL,
	`title` text NOT NULL,
	`goal` text NOT NULL,
	`scope` text NOT NULL,
	`type` text NOT NULL,
	`cancelled_at` integer,
	`worktree_path` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT `fk_tasks_project_id_projects_id_fk` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE CASCADE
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
CREATE TABLE `workflow_transitions` (
	`id` text PRIMARY KEY,
	`workflow_id` text NOT NULL,
	`from_column_id` text NOT NULL,
	`to_column_id` text NOT NULL,
	`name` text NOT NULL,
	`trigger` text NOT NULL,
	`prompt` text NOT NULL,
	`form_label` text,
	`before` text NOT NULL,
	`after` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT `fk_workflow_transitions_workflow_id_workflows_id_fk` FOREIGN KEY (`workflow_id`) REFERENCES `workflows`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_workflow_transitions_from_column_id_workflow_columns_id_fk` FOREIGN KEY (`from_column_id`) REFERENCES `workflow_columns`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_workflow_transitions_to_column_id_workflow_columns_id_fk` FOREIGN KEY (`to_column_id`) REFERENCES `workflow_columns`(`id`) ON DELETE CASCADE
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
CREATE TABLE `work_item_questions` (
	`work_item_id` text NOT NULL,
	`question_id` text NOT NULL,
	`position` integer NOT NULL,
	CONSTRAINT `work_item_questions_pk` PRIMARY KEY(`work_item_id`, `question_id`),
	CONSTRAINT `fk_work_item_questions_work_item_id_work_items_id_fk` FOREIGN KEY (`work_item_id`) REFERENCES `work_items`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_work_item_questions_question_id_questions_id_fk` FOREIGN KEY (`question_id`) REFERENCES `questions`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `work_item_tags` (
	`work_item_id` text NOT NULL,
	`tag_id` text NOT NULL,
	`position` integer NOT NULL,
	CONSTRAINT `work_item_tags_pk` PRIMARY KEY(`work_item_id`, `tag_id`),
	CONSTRAINT `fk_work_item_tags_work_item_id_work_items_id_fk` FOREIGN KEY (`work_item_id`) REFERENCES `work_items`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_work_item_tags_tag_id_tags_id_fk` FOREIGN KEY (`tag_id`) REFERENCES `tags`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `work_items` (
	`id` text PRIMARY KEY,
	`task_id` text NOT NULL,
	`number` integer NOT NULL,
	`title` text NOT NULL,
	`description` text NOT NULL,
	`column_id` text,
	`milestone_id` text,
	`approved_at` integer,
	`outcome` text,
	`pending_transition_id` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT `fk_work_items_task_id_tasks_id_fk` FOREIGN KEY (`task_id`) REFERENCES `tasks`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_work_items_column_id_workflow_columns_id_fk` FOREIGN KEY (`column_id`) REFERENCES `workflow_columns`(`id`),
	CONSTRAINT `fk_work_items_milestone_id_milestones_id_fk` FOREIGN KEY (`milestone_id`) REFERENCES `milestones`(`id`) ON DELETE SET NULL,
	CONSTRAINT `fk_work_items_pending_transition_id_workflow_transitions_id_fk` FOREIGN KEY (`pending_transition_id`) REFERENCES `workflow_transitions`(`id`) ON DELETE SET NULL
);
--> statement-breakpoint
CREATE TABLE `workflows` (
	`id` text PRIMARY KEY,
	`name` text NOT NULL,
	`task_id` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT `fk_workflows_task_id_tasks_id_fk` FOREIGN KEY (`task_id`) REFERENCES `tasks`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE UNIQUE INDEX `workflow_columns_position` ON `workflow_columns` (`workflow_id`,`position`);--> statement-breakpoint
CREATE UNIQUE INDEX `facts_project_key` ON `facts` (`project_id`,`key`);--> statement-breakpoint
CREATE INDEX `facts_project_position` ON `facts` (`project_id`,`position`);--> statement-breakpoint
CREATE UNIQUE INDEX `goals_task_number` ON `goals` (`task_id`,`number`);--> statement-breakpoint
CREATE UNIQUE INDEX `milestones_task_number` ON `milestones` (`task_id`,`number`);--> statement-breakpoint
CREATE UNIQUE INDEX `projects_path` ON `projects` (`path`);--> statement-breakpoint
CREATE UNIQUE INDEX `projects_key` ON `projects` (`key`);--> statement-breakpoint
CREATE UNIQUE INDEX `questions_task_number` ON `questions` (`task_id`,`number`);--> statement-breakpoint
CREATE UNIQUE INDEX `session_events_seq` ON `session_events` (`session_id`,`seq`);--> statement-breakpoint
CREATE INDEX `sessions_project` ON `sessions` (`project_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `sessions_work_item` ON `sessions` (`work_item_id`,`created_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `tags_project_name` ON `tags` (`project_id`,`name`);--> statement-breakpoint
CREATE UNIQUE INDEX `tasks_project_number` ON `tasks` (`project_id`,`number`);--> statement-breakpoint
CREATE INDEX `tasks_project` ON `tasks` (`project_id`,`created_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `test_cases_work_item_number` ON `test_cases` (`work_item_id`,`number`);--> statement-breakpoint
CREATE UNIQUE INDEX `workflow_transitions_pair` ON `workflow_transitions` (`from_column_id`,`to_column_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `work_items_task_number` ON `work_items` (`task_id`,`number`);--> statement-breakpoint
CREATE UNIQUE INDEX `workflows_task` ON `workflows` (`task_id`);