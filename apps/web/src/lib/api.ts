import {createTRPCClient, type TRPCLink} from '@trpc/client';
import type {inferRouterOutputs} from '@trpc/server';
import type {AppRouter} from '@tukod/desktop/api';
import {ipcLink} from 'electron-trpc/renderer';
import superjson from 'superjson';

// Only the router's type comes from desktop, so none of its code ends up
// here. `@tukod/desktop/api` is a path in tsconfig, not a package: desktop
// already depends on web for its build. This is the one file that knows the
// API runs over Electron's IPC; tests hand in their own link.

export type Api = ReturnType<typeof createApi>;

type Outputs = inferRouterOutputs<AppRouter>;
export type Project = Outputs['projects']['listProjects'][number];
export type RepoInfo = Outputs['projects']['inspectFolder'];
export type Fact = Outputs['projects']['facts']['listFacts'][number];
export type Label = Outputs['projects']['labels']['listLabels'][number];
/** A named set of .env files a task can have in place of the project's own. */
export type Env = Outputs['projects']['envs']['listEnvs'][number];
/** One of an env's .env files: where it is in the project, and what it says. */
export type EnvFile = Outputs['projects']['envs']['readEnv'][number];
/** A file git ignores that each task gets, with its versions. */
export type ProjectFile = Outputs['projects']['files']['listFiles'][number];
export type FileVersion = ProjectFile['versions'][number];
/** A saved workflow, as listed. */
export type WorkflowSummary = Outputs['workflows']['listWorkflows'][number];
/** A workflow whole: its columns, named agents and graph. */
export type Workflow = Outputs['workflows']['getWorkflow'];
export type Column = Workflow['columns'][number];
/** One of a workflow's named agents, like Build. */
export type WorkflowAgent = Workflow['agents'][number];
/** One small panel of a workflow's graph. */
export type WorkflowNode = Workflow['nodes'][number];
/** An arrow between two nodes. It carries the task. */
export type Wire = Workflow['wires'][number];
/** A node's way out. */
export type NodePort = Wire['fromPort'];
/**
 * A coding agent sessions run on, like Claude Code: whether it runs, the
 * modes, models and efforts it offers as it says itself, and its defaults.
 */
export type CodingAgent = Outputs['codingAgents']['listAgents'][number];
/** One mode, model or effort a coding agent offers. */
export type CodingAgentChoice = NonNullable<
  CodingAgent['options']
>['modes'][number];
/** tukod's own settings, for every project: how it looks, and where tasks' folders go. */
export type AppSettings = Outputs['settings']['getSettings'];
/** tukod's theme, like Dark or Wove. */
export type Theme = AppSettings['theme'];
/** How large tukod's text is, a pixel either side of Normal. */
export type TextSize = AppSettings['textSize'];
/** What code is drawn in: its font, size and weight. */
export type CodeFont = AppSettings['codeFont'];
/** tukod itself: its version and where its database is. */
export type About = Outputs['about']['about'];
/** What one kind of node is: its label, ways out and defaults. */
export type NodeTypeInfo = Outputs['workflows']['nodeTypes'][number];
/** Something wrong with a workflow, and where. */
export type WorkflowProblem = Outputs['workflows']['problems'][number];
/** Two nodes that can't be wired, and why. */
export type RefusedWire = Outputs['workflows']['wiring']['refused'][number];
/** A column's colour, by name from the palette. */
export type ColumnColor = Column['color'];
/** A task, named by its key, and where it is. */
export type Task = Outputs['tasks']['listTasks'][number];
export type TaskType = Task['type'];
/** The tasks it needs first, those that wait for it, and those it has to do with. */
export type TaskLinks = Outputs['tasks']['listLinks'];
export type TaskStatus = Task['status'];
export type Question = Outputs['tasks']['questions']['listQuestions'][number];
/** A question a chat asked that the person still has in front of them there. */
export type ChatQuestion =
  Outputs['tasks']['questions']['listChatQuestions'][number];
export type Milestone =
  Outputs['tasks']['milestones']['listMilestones'][number];
/** What the person says about lines of a task's changes. */
export type CodeComment =
  Outputs['tasks']['codeComments']['listComments'][number];
export type Goal = Outputs['tasks']['goals']['listGoals'][number];
export type WorkItem = Outputs['tasks']['workItems']['listWorkItems'][number];
export type TestCase = Outputs['tasks']['testCases']['listTestCases'][number];
/** A task on its project's board, with everything its card says. */
export type BoardTask = Outputs['tasks']['board']['listTasks'][number];
/** What about a task waits on the person. */
/** One of a task's named agents, and what it is doing. */
export type TaskAgent = BoardTask['agents'][number];
export type Attention = NonNullable<BoardTask['attention']>;
/** How a drag or a workflow's Move went. */
export type MoveOutcome = Outputs['tasks']['board']['moveTask'];
/** What archiving or deleting a task now would lose, and who it would stop. */
export type WouldLose = Outputs['tasks']['board']['wouldLose'];
/** Everything logged for a task, each with who it's from. */
export type TaskEvent = Outputs['tasks']['listEvents'][number];
/** Everything a task changed, with the work items each part belongs to. */
export type TaskDiff = Outputs['tasks']['taskDiff'];
/** One of a project's chats with its agent, with what it is doing now. */
export type Chat = Outputs['sessions']['listProjectSessions'][number];
/** A session working or waiting on you, in any project, and what it is. */
export type RunningSession = Outputs['sessions']['listRunning'][number];
/** What the session stream sends: its status, saved events and live text. */
export type SessionUpdate =
  Outputs['sessions']['watchEvents'] extends AsyncIterable<infer Update>
    ? Update
    : never;
export type SessionEvent = Extract<SessionUpdate, {type: 'event'}>['event'];
export type SessionStatus = Extract<SessionUpdate, {type: 'status'}>['status'];
/** A message that waits for the session's turn to end. */
export type QueuedMessage = Extract<
  SessionUpdate,
  {type: 'status'}
>['queued'][number];
export type TextChunk = Extract<SessionUpdate, {type: 'text'}>['chunk'];
/** What fills a session's context window, as tukod reports it for any agent. */
export type ContextReport = NonNullable<Outputs['sessions']['readContext']>;

/** Something found by its words, and where it is. */
export type Found = Outputs['search']['search'][number];

/** What to show when a call fails: a refusal's message says why. */
export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** `true` inside the desktop app, where its preload exposes the API. */
export function hasDesktopHost(): boolean {
  return 'electronTRPC' in window;
}

/** The API over Electron's IPC, or over the link given, as tests do. */
export function createApi(link?: TRPCLink<AppRouter>) {
  return createTRPCClient<AppRouter>({
    links: [link ?? ipcLink({transformer: superjson})],
  });
}
