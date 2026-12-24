// A tRPC link that answers from an implementation of the API in memory,
// instead of the desktop app over IPC. The client, its types and its errors
// are tRPC's own, so a screen can't tell the difference.
import {TRPCClientError, type TRPCLink} from '@trpc/client';
import type {
  AnyProcedure,
  inferProcedureInput,
  inferProcedureOutput,
} from '@trpc/server';
import {observable} from '@trpc/server/observable';
import type {AppRouter} from '@tukod/desktop/api';

type Yielded<T> = T extends AsyncIterable<infer U> ? U : never;

/** What a subscription's implementation gets: a way to send each value. */
export type Emit<T> = (value: T) => void;

/** The API, procedure by procedure, as plain functions. */
export type Implementation<Record> = {
  [K in keyof Record]: Record[K] extends AnyProcedure
    ? Record[K]['_def']['type'] extends 'subscription'
      ? (
          input: inferProcedureInput<Record[K]>,
          emit: Emit<Yielded<inferProcedureOutput<Record[K]>>>,
        ) => () => void
      : (
          input: inferProcedureInput<Record[K]>,
        ) => Promise<inferProcedureOutput<Record[K]>>
    : Implementation<Record[K]>;
};

export type ApiImplementation = Implementation<AppRouter['_def']['record']>;

type Procedure = (input: unknown, emit?: Emit<unknown>) => unknown;

/** The function at a dotted path like `projects.labels.addLabel`. */
function procedureAt(api: ApiImplementation, path: string): Procedure {
  let at: unknown = api;
  for (const part of path.split('.')) {
    at = (at as Record<string, unknown>)[part];
  }
  if (typeof at !== 'function') throw new Error(`No procedure "${path}".`);
  return at as Procedure;
}

/** As the desktop app sends a refusal: an error with the service's message. */
function refusal(error: unknown): TRPCClientError<AppRouter> {
  return TRPCClientError.from(
    error instanceof Error ? error : new Error(String(error)),
  );
}

/** Answers every call from `api`, a turn later, as IPC would. */
export function fakeLink(api: ApiImplementation): TRPCLink<AppRouter> {
  return () =>
    ({op}) =>
      observable(observer => {
        const run = procedureAt(api, op.path);
        if (op.type === 'subscription') {
          observer.next({result: {type: 'started'}});
          let stop: (() => void) | null = null;
          let closed = false;
          queueMicrotask(() => {
            if (closed) return;
            try {
              stop = run(op.input, data =>
                observer.next({result: {type: 'data', data}}),
              ) as () => void;
            } catch (error) {
              observer.error(refusal(error));
            }
          });
          return () => {
            closed = true;
            stop?.();
          };
        }
        let closed = false;
        Promise.resolve()
          .then(() => run(op.input))
          .then(
            data => {
              if (closed) return;
              observer.next({result: {type: 'data', data}});
              observer.complete();
            },
            (error: unknown) => {
              if (!closed) observer.error(refusal(error));
            },
          );
        return () => {
          closed = true;
        };
      });
}
