import {errorMiddleware} from '../middleware/error.middleware';
import {loggingMiddleware} from '../middleware/logging.middleware';
import {t} from './trpc';

/** What every router is built from. */
export const router = t.router;

/** Every procedure is logged, and has core's refusals mapped to their codes. */
export const procedure = t.procedure
  // Logging comes first, so it sees each error with its final code.
  .use(loggingMiddleware)
  .use(errorMiddleware);
