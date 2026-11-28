import {
  AlreadyAGitRepoError,
  BlankAnswerError,
  BlankFactLabelError,
  BlankGoalError,
  BlankMilestoneTitleError,
  BlankOptionLabelError,
  BlankProjectNameError,
  BlankQuestionError,
  BlankTagNameError,
  BlankTaskTitleError,
  BlankWorkItemTitleError,
  ColumnNotFoundError,
  FactNotFoundError,
  GoalNotFoundError,
  InvalidFactKeyError,
  InvalidProjectKeyError,
  InvalidOptionError,
  OneOptionOnlyError,
  MilestoneNotFoundError,
  NotAGitRepoError,
  PermissionRequestNotFoundError,
  ProjectAlreadyAddedError,
  ProjectKeyTakenError,
  ProjectNotFoundError,
  QuestionNotFoundError,
  SessionNotFoundError,
  TagNameTakenError,
  TagNotFoundError,
  TaskNotFoundError,
  UnknownBaseBranchError,
  WorkItemNotFoundError,
} from '@tukod/core';
import {AgentLoginRequiredError} from '@tukod/infra-agent';
import type {ErrorCodes} from './error.middleware';

/**
 * Refusals from core and the agent, in tRPC's terms. Anything not listed stays
 * `INTERNAL_SERVER_ERROR`: a real failure, which gets logged as one.
 */
export const errorCodes: ErrorCodes = [
  // Projects
  [ProjectNotFoundError, 'NOT_FOUND'],
  [NotAGitRepoError, 'BAD_REQUEST'],
  [UnknownBaseBranchError, 'BAD_REQUEST'],
  [BlankProjectNameError, 'BAD_REQUEST'],
  [AlreadyAGitRepoError, 'CONFLICT'],
  [ProjectAlreadyAddedError, 'CONFLICT'],
  [InvalidProjectKeyError, 'BAD_REQUEST'],
  [ProjectKeyTakenError, 'CONFLICT'],
  [FactNotFoundError, 'NOT_FOUND'],
  [InvalidFactKeyError, 'BAD_REQUEST'],
  [BlankFactLabelError, 'BAD_REQUEST'],
  [TagNotFoundError, 'NOT_FOUND'],
  [BlankTagNameError, 'BAD_REQUEST'],
  [TagNameTakenError, 'CONFLICT'],

  // Tasks
  [TaskNotFoundError, 'NOT_FOUND'],
  [BlankTaskTitleError, 'BAD_REQUEST'],
  [QuestionNotFoundError, 'NOT_FOUND'],
  [BlankQuestionError, 'BAD_REQUEST'],
  [BlankOptionLabelError, 'BAD_REQUEST'],
  [InvalidOptionError, 'BAD_REQUEST'],
  [OneOptionOnlyError, 'BAD_REQUEST'],
  [BlankAnswerError, 'BAD_REQUEST'],
  [MilestoneNotFoundError, 'NOT_FOUND'],
  [BlankMilestoneTitleError, 'BAD_REQUEST'],
  [GoalNotFoundError, 'NOT_FOUND'],
  [BlankGoalError, 'BAD_REQUEST'],
  [ColumnNotFoundError, 'NOT_FOUND'],
  [WorkItemNotFoundError, 'NOT_FOUND'],
  [BlankWorkItemTitleError, 'BAD_REQUEST'],

  // Sessions
  [SessionNotFoundError, 'NOT_FOUND'],
  [PermissionRequestNotFoundError, 'NOT_FOUND'],
  [AgentLoginRequiredError, 'UNAUTHORIZED'],
];
