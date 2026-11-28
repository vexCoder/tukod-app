// Every core service, wired on one database the way the app's container does.
import type {Database} from '@tukod/infra-db';
import {Git} from '@tukod/infra-git';
import {
  ColumnService,
  FactService,
  GoalService,
  MilestoneService,
  ProjectService,
  QuestionService,
  TagService,
  TaskService,
  WorkItemService,
} from '../src/index';

export function servicesFor(db: Database) {
  const repositories = {
    projectRepository: db.projects,
    factRepository: db.facts,
    tagRepository: db.tags,
    columnRepository: db.columns,
    taskRepository: db.tasks,
    questionRepository: db.questions,
    milestoneRepository: db.milestones,
    goalRepository: db.goals,
    workItemRepository: db.workItems,
  };
  const factService = new FactService(repositories);
  const tagService = new TagService(repositories);
  const columnService = new ColumnService(repositories);
  const taskService = new TaskService({...repositories, columnService});
  const questionService = new QuestionService(repositories);
  const milestoneService = new MilestoneService(repositories);
  const goalService = new GoalService(repositories);
  const workItemService = new WorkItemService({
    ...repositories,
    columnService,
  });
  const projectService = new ProjectService({
    ...repositories,
    git: new Git(),
    factService,
    tagService,
    taskService,
    questionService,
    milestoneService,
    goalService,
    workItemService,
    columnService,
  });
  return {
    projectService,
    factService,
    tagService,
    columnService,
    taskService,
    questionService,
    milestoneService,
    goalService,
    workItemService,
  };
}
