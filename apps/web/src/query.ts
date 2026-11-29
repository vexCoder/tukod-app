// TanStack Query over the API. Its cache keeps what the backend gave, and
// screens read and change it through `useTRPC()`.
import type {AppRouter} from '@tukod/desktop/api';
import {createTRPCContext} from '@trpc/tanstack-react-query';

export const {TRPCProvider, useTRPC, useTRPCClient} =
  createTRPCContext<AppRouter>();
