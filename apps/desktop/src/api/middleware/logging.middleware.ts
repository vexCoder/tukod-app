import type {TRPCError} from '@trpc/server';
import {t} from '../trpc/trpc';

/**
 * One line about a finished call, like
 * `mutation projects.addProject BAD_REQUEST NotAGitRepoError: … (3ms)`.
 */
export function describeCall({
  type,
  path,
  ms,
  error,
}: {
  type: string;
  path: string;
  ms: number;
  error: TRPCError | null;
}): string {
  const outcome = error
    ? `${error.code} ${error.cause?.name ?? error.name}: ${error.message}`
    : 'ok';
  return `${type} ${path} ${outcome} (${ms}ms)`;
}

/** Logs every call. A real failure is logged as an error, with what caused it. */
export const loggingMiddleware = t.middleware(
  async ({ctx, type, path, next}) => {
    const started = Date.now();
    const result = await next();
    const error = result.ok ? null : result.error;
    const line = describeCall({type, path, ms: Date.now() - started, error});
    if (error?.code === 'INTERNAL_SERVER_ERROR') {
      ctx.logger.error(line, error.cause ?? error);
    } else {
      ctx.logger.info(line);
    }
    return result;
  },
);
