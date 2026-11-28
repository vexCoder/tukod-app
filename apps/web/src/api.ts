import {createTRPCClient} from '@trpc/client';
import type {inferRouterOutputs} from '@trpc/server';
import type {AppRouter} from '@tukod/desktop/api';
import {ipcLink} from 'electron-trpc/renderer';
import superjson from 'superjson';

// Only the router's type comes from desktop, so none of its code ends up
// here. `@tukod/desktop/api` is a path in tsconfig, not a package: desktop
// already depends on web for its build. This is the one file that knows the
// API runs over Electron's IPC.

export type Api = ReturnType<typeof createApi>;

type Outputs = inferRouterOutputs<AppRouter>;
export type Project = Outputs['projects']['listProjects'][number];
export type Fact = Project['facts'][number];
export type Rule = Outputs['projects']['rules']['listRules'][number];
export type Tag = Outputs['projects']['tags']['listTags'][number];

/** What to show when a call fails: a refusal's message says why. */
export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** `true` inside the desktop app, where its preload exposes the API. */
export function hasDesktopHost(): boolean {
  return 'electronTRPC' in window;
}

export function createApi() {
  return createTRPCClient<AppRouter>({
    links: [ipcLink({transformer: superjson})],
  });
}
