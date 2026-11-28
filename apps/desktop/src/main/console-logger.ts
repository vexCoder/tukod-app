import type {Logger} from '../api/trpc/trpc.context';

/** Writes to main's console: the terminal in dev, stdout once packaged. */
export const consoleLogger: Logger = {
  info: line => console.log(line),
  error: (line, error) => console.error(line, error),
};
