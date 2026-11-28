import {TRPCError, type TRPC_ERROR_CODE_KEY} from '@trpc/server';
import {errorCodes} from './error-codes';
import {t} from '../trpc/trpc';

/** Which tRPC code each of core's error classes stands for. */
export type ErrorCodes = ReadonlyArray<
  readonly [abstract new (...args: never[]) => Error, TRPC_ERROR_CODE_KEY]
>;

/** The code listed for the error's class, or `null` if it isn't listed. */
export function codeFor(
  error: unknown,
  codes: ErrorCodes,
): TRPC_ERROR_CODE_KEY | null {
  const entry = codes.find(([errorClass]) => error instanceof errorClass);
  return entry?.[1] ?? null;
}

/** Gives core's refusals their own code, like `BAD_REQUEST`, in place of `INTERNAL_SERVER_ERROR`. */
export const errorMiddleware = t.middleware(async ({next}) => {
  const result = await next();
  if (result.ok) return result;
  const {cause, message} = result.error;
  const code = codeFor(cause, errorCodes);
  if (code === null) return result;
  throw new TRPCError({code, message, cause});
});
