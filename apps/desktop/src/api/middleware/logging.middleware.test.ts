import {TRPCError} from '@trpc/server';
import {describe, expect, it} from 'vite-plus/test';
import {describeCall} from './logging.middleware';

class NotAGitRepoError extends Error {
  override readonly name = 'NotAGitRepoError';
}

describe('describeCall', () => {
  it('says which call it was, that it worked, and how long it took', () => {
    expect(
      describeCall({
        type: 'mutation',
        path: 'projects.addProject',
        ms: 12,
        error: null,
      }),
    ).toBe('mutation projects.addProject ok (12ms)');
  });

  it("gives a failed call's code, and the name and message of what it wrapped", () => {
    const error = new TRPCError({
      code: 'BAD_REQUEST',
      message: 'W:\\work is not in a git repo.',
      cause: new NotAGitRepoError('W:\\work is not in a git repo.'),
    });

    expect(
      describeCall({
        type: 'query',
        path: 'projects.inspectFolder',
        ms: 3,
        error,
      }),
    ).toBe(
      'query projects.inspectFolder BAD_REQUEST NotAGitRepoError: W:\\work is not in a git repo. (3ms)',
    );
  });

  it("uses tRPC's own name when it wrapped nothing", () => {
    const error = new TRPCError({code: 'BAD_REQUEST', message: 'Bad input'});

    expect(
      describeCall({
        type: 'mutation',
        path: 'projects.addProject',
        ms: 0,
        error,
      }),
    ).toBe(
      'mutation projects.addProject BAD_REQUEST TRPCError: Bad input (0ms)',
    );
  });
});
