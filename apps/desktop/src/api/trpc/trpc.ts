import {
  initTRPC,
  type TRPCDefaultErrorShape,
  type TRPCError,
} from '@trpc/server';
import superjson from 'superjson';
import type {ApiContext} from './trpc.context';

/**
 * Adds the error's own name, like `NotAGitRepoError`, so the UI can tell
 * refusals apart. tRPC wraps errors it didn't make, so the name comes from the
 * one it wrapped.
 */
export function formatError({
  shape,
  error,
}: {
  shape: TRPCDefaultErrorShape;
  error: TRPCError;
}): TRPCDefaultErrorShape & {data: {name: string}} {
  return {
    ...shape,
    data: {...shape.data, name: error.cause?.name ?? error.name},
  };
}

/** The tRPC instance every middleware and router is built from. */
export const t = initTRPC.context<ApiContext>().create({
  // Keeps dates and the like intact on the way to the UI.
  transformer: superjson,
  errorFormatter: formatError,
});
