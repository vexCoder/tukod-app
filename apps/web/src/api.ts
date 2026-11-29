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
export type Fact = Outputs['projects']['facts']['listFacts'][number];
export type Tag = Outputs['projects']['tags']['listTags'][number];
/** A saved workflow, as listed. */
export type WorkflowSummary = Outputs['workflows']['listWorkflows'][number];
/** A workflow whole: its columns and transitions. */
export type Workflow = Outputs['workflows']['getWorkflow'];
export type Column = Workflow['columns'][number];
export type Transition = Workflow['transitions'][number];
/** A built-in action a column or transition runs. */
export type WorkflowAction = Column['onEnter'][number];
/** One of a project's chats with its agent. */
export type Chat = Outputs['sessions']['listProjectSessions'][number];
/** What the session stream sends: its status, saved events and live text. */
export type SessionUpdate =
  Outputs['sessions']['watchEvents'] extends AsyncIterable<infer Update>
    ? Update
    : never;
export type SessionEvent = Extract<SessionUpdate, {type: 'event'}>['event'];
export type SessionStatus = Extract<SessionUpdate, {type: 'status'}>['status'];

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
