import {
  AlreadyAGitRepoError,
  BlankProjectNameError,
  NotAGitRepoError,
  ProjectAlreadyAddedError,
  ProjectNotFoundError,
  UnknownBaseBranchError,
} from '@tukod/core';
import type {ErrorCodes} from './error.middleware';

/**
 * Core's refusals, in tRPC's terms. Anything not listed stays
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
];
