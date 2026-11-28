import {
  AlreadyAGitRepoError,
  BlankFactLabelError,
  BlankProjectNameError,
  BlankTagNameError,
  FactNotFoundError,
  InvalidFactKeyError,
  NotAGitRepoError,
  PermissionRequestNotFoundError,
  ProjectAlreadyAddedError,
  ProjectNotFoundError,
  SessionNotFoundError,
  TagNameTakenError,
  TagNotFoundError,
  UnknownBaseBranchError,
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
  [FactNotFoundError, 'NOT_FOUND'],
  [InvalidFactKeyError, 'BAD_REQUEST'],
  [BlankFactLabelError, 'BAD_REQUEST'],
  [TagNotFoundError, 'NOT_FOUND'],
  [BlankTagNameError, 'BAD_REQUEST'],
  [TagNameTakenError, 'CONFLICT'],

  // Sessions
  [SessionNotFoundError, 'NOT_FOUND'],
  [PermissionRequestNotFoundError, 'NOT_FOUND'],
  [AgentLoginRequiredError, 'UNAUTHORIZED'],
];
