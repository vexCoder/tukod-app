import {TRPCError, type TRPCDefaultErrorShape} from '@trpc/server';
import {describe, expect, it} from 'vite-plus/test';
import {formatError} from './trpc';

class NotAGitRepoError extends Error {
  override readonly name = 'NotAGitRepoError';
}

const shape: TRPCDefaultErrorShape = {
  message: 'W:\\work is not in a git repo.',
  code: -32603,
  data: {
    code: 'INTERNAL_SERVER_ERROR',
    httpStatus: 500,
    path: 'projects.addProject',
  },
};

describe('formatError', () => {
  it('adds the name of the error tRPC wrapped', () => {
    const error = new TRPCError({
      code: 'INTERNAL_SERVER_ERROR',
      cause: new NotAGitRepoError('W:\\work is not in a git repo.'),
    });

    expect(formatError({shape, error})).toEqual({
      ...shape,
      data: {...shape.data, name: 'NotAGitRepoError'},
    });
  });

  it("uses tRPC's own name when nothing was wrapped", () => {
    const error = new TRPCError({code: 'BAD_REQUEST', message: 'Bad input'});

    expect(formatError({shape, error}).data.name).toBe('TRPCError');
  });
});
