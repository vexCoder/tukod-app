// TanStack Query over the API. Its cache keeps what the backend gave, and
// screens read and change it through `useTRPC()`: every call goes through it.
import type {QueryClient} from '@tanstack/react-query';
import {
  createTRPCContext,
  createTRPCOptionsProxy,
  type TRPCOptionsProxy,
} from '@trpc/tanstack-react-query';
import type {AppRouter} from '@tukod/desktop/api';
import type {Api} from './api';

export const {TRPCProvider, useTRPC, useTRPCClient} =
  createTRPCContext<AppRouter>();

/** The API's query and mutation options, for use outside React, like in loaders. */
export type Trpc = TRPCOptionsProxy<AppRouter>;

export function createTrpc(api: Api, queryClient: QueryClient): Trpc {
  return createTRPCOptionsProxy<AppRouter>({client: api, queryClient});
}
