import type {McpServer, SessionUpdate} from '@agentclientprotocol/sdk/unstable';
import type {z} from 'zod';
import type {ContextReport} from './context-report';

/** An ACP update exactly as the agent sent it. The escape hatch for anything not wrapped. */
export type RawUpdate = SessionUpdate;
export type {McpServer};

export interface AgentInfo {
  name: string;
  version: string;
}

export type ToolKind =
  | 'read'
  | 'edit'
  | 'delete'
  | 'move'
  | 'search'
  | 'execute'
  | 'think'
  | 'fetch'
  | 'switch_mode'
  | 'other';

export type ToolStatus = 'pending' | 'in_progress' | 'completed' | 'failed';

export interface FileChange {
  path: string;
  /** `null` when the file is new. */
  oldText: string | null;
  newText: string;
}

/** One tool call, put together from all the updates the agent sent about it so far. */
export interface ToolCall {
  id: string;
  /** The agent's own tool name, like `Write` or `PowerShell`, if it gave one. */
  name: string | null;
  kind: ToolKind;
  title: string;
  status: ToolStatus;
  /** Every file the call touches or points at. */
  files: string[];
  changes: FileChange[];
  /** The command line, for `execute` calls. */
  command: string | null;
  /** What the agent says the call does, in its own words, if it said. */
  description: string | null;
  /** The text the call produced, like command output, without the agent's own wrapping. */
  output: string;
  /** The tool's input, in the agent's own shape. */
  input: unknown;
  /** The tool's raw result, in the agent's own shape. */
  rawOutput: unknown;
}

/** What a call can do that its ACP kind doesn't tell apart. */
export type ToolAct =
  | 'search_web'
  | 'open_page'
  | 'find_files'
  | 'search_text'
  | 'create_file'
  | 'ask_helper'
  | 'load_skill'
  | 'stop_command'
  | 'watch_command'
  | 'update_plan'
  | 'compact'
  /** A tool of another app's, over MCP. */
  | 'use_app';

/** What a call does, and to what, as far as one of its updates says. */
export interface ToolDeed {
  act: ToolAct;
  /** What it does it to: what is searched for, a skill, an app's tool. */
  to?: string;
  /** The folder or file it looks in. */
  in?: string;
  /** The app whose tool it is, as its server is called. */
  app?: string;
}

/** Lines of a file, as a call read them. */
export interface ToolFile {
  path: string;
  text: string;
  /** The number of its first line. */
  from: number;
  /** There is more of the file than this. */
  part: boolean;
}

/**
 * What one update of a tool call says, in fields every agent shares: only
 * what this update says itself. Its agent's profile reads it.
 */
export interface ToolReading {
  /** Which of tukod's own tools it calls, by its name here, like `get_board`. */
  ownTool?: string;
  /** The command line, if the call is an `execute` one: not every update says its kind. */
  command?: string;
  /** What the agent says the call does, in its own words. */
  description?: string;
  /** What it does, where its kind doesn't say. */
  deed?: ToolDeed;
  /** What it read of a file, without the agent's own line numbers. */
  file?: ToolFile;
  /** The text it produced, without the agent's own wrapping. */
  output?: string;
}

export interface PermissionRequest {
  toolCall: ToolCall;
}

export type PermissionDecision = 'allow' | 'reject';

export interface Usage {
  /** Context tokens in use. */
  used: number;
  /** Size of the context window. */
  size: number;
  cost: {amount: number; currency: string} | null;
}

/**
 * A session's line to its agent past ACP's own methods: the plain parts a
 * profile builds an agent's own ways from, like reading its context.
 */
export interface AgentChannel {
  readonly sessionId: string;
  /**
   * Sends a prompt whose replies are neither logged nor streamed, like a
   * command for the agent itself. Resolves when its turn ends.
   */
  quietPrompt(text: string): Promise<StopReason>;
  /** Hears each of the agent's extension notifications of `method`, until stopped. */
  listen(method: string, handler: (params: unknown) => void): () => void;
  /** Sends the agent an extension request, and resolves with its answer. */
  request(method: string, params?: unknown): Promise<unknown>;
  /** What the session last said fills its context, if it said. */
  lastUsage(): Usage | null;
}

export interface PlanEntry {
  content: string;
  priority: 'high' | 'medium' | 'low';
  status: 'pending' | 'in_progress' | 'completed';
}

export interface SettingChoice {
  value: string;
  name: string;
  description: string | null;
}

/** A session setting the agent offers, like its model or effort. */
export interface Setting {
  id: string;
  name: string;
  description: string | null;
  /** What kind of setting it is, as ACP names it: `model`, `thought_level`, `mode`, … */
  category: string | null;
  value: string | boolean;
  /** Allowed values for a choice setting. Empty for on/off settings. */
  choices: SettingChoice[];
}

export type StopReason =
  | 'end_turn'
  | 'max_tokens'
  | 'max_turn_requests'
  | 'refusal'
  | 'cancelled';

type Unsubscribe = () => void;

/** A piece of the agent's message or thought, as it streams in. */
export interface TextChunk {
  kind: 'message' | 'thought';
  text: string;
  messageId: string | null;
}

interface Logged<Type extends string, Data> {
  type: Type;
  at: Date;
  data: Data;
}

/**
 * One entry in a session's log. Read top to bottom, a session's events replay it:
 * what we sent, and everything the agent sent back. Only message and thought
 * chunks are merged; every other agent update is kept exactly as it was sent.
 */
export type SessionEvent =
  | Logged<
      'prompt',
      {
        text: string;
        context?: string;
        images?: PromptImage[];
        files?: PromptFile[];
      }
    >
  | Logged<'message' | 'thought', {text: string; messageId: string | null}>
  | Logged<
      | 'tool_call'
      | 'tool_update'
      | 'usage'
      | 'plan'
      | 'settings'
      | 'mode'
      | 'other',
      RawUpdate
    >
  | Logged<
      'permission',
      {
        toolCallId: string;
        decision: PermissionDecision | 'cancelled';
        /** The agent's request exactly as it was sent. */
        request: unknown;
      }
    >
  | Logged<'setting', {id: string; value: string | boolean}>
  | Logged<'cancel', Record<string, never>>
  | Logged<'stop', {stopReason: StopReason}>
  /** What filled the context window when it was read. */
  | Logged<'context', ContextReport>;

export type SessionEventType = SessionEvent['type'];

/** How a prompt is sent. */
export interface PromptOptions {
  /**
   * Said to the agent before the text, as a part of its own: what the agent
   * should know with it, like where the person is in the app. The log keeps
   * it apart from the text.
   */
  context?: string;
  /** Pictures sent after the text, like a pasted screenshot. */
  images?: PromptImage[];
  /** Files sent with the text, which the agent is told where to find. */
  files?: PromptFile[];
}

/** A picture in a prompt: its type, like `image/png`, and its bytes in base64. */
export interface PromptImage {
  mimeType: string;
  data: string;
  /** Its file's name, for the person: the agent isn't told it. */
  name?: string | undefined;
}

/** A file on the computer that goes with a prompt, for the agent to read. */
export interface PromptFile {
  name: string;
  /** Where it is, whole. */
  path: string;
  /** In bytes. */
  size: number;
}

export interface Session {
  readonly id: string;
  /** The agent's current settings. */
  readonly settings: Setting[];
  /** Gives the agent a task and resolves when its turn ends. */
  send(text: string, options?: PromptOptions): Promise<StopReason>;
  /** Cancels the current turn. A permission request still waiting is answered as cancelled. */
  stop(): Promise<void>;
  /**
   * Lets the conversation go: the agent ends whatever it runs for it, and
   * nothing can be sent anymore. An agent that has no way to is left as it is.
   */
  close(): Promise<void>;
  set(settingId: string, value: string | boolean): Promise<void>;
  /** Changes the mode it runs in, like `auto` or `plan`. */
  setMode(modeId: string): Promise<void>;

  /** Whole messages from the agent, not chunks. */
  onMessage(listener: (text: string) => void): Unsubscribe;
  /**
   * Each piece of a message or thought as it streams in. The log gets the
   * whole message or thought once it ends.
   */
  onChunk(listener: (chunk: TextChunk) => void): Unsubscribe;
  /** Called each time a tool call starts or changes, with everything known about it so far. */
  onToolCall(listener: (call: ToolCall) => void): Unsubscribe;
  /** Decides what the agent may do. With no decider, everything is rejected. */
  onPermission(
    decide: (
      request: PermissionRequest,
    ) => PermissionDecision | Promise<PermissionDecision>,
  ): void;
  onUsage(listener: (usage: Usage) => void): Unsubscribe;
  /**
   * Reads what fills the context window now, row by row. Quiet: the log
   * gets the breakdown as a `context` event, and nothing else. `null` from an
   * agent that can't say. Don't call it while a turn runs.
   */
  readContext(): Promise<ContextReport | null>;
  /** The agent's own todo list, replaced whole each time. */
  onPlan(listener: (entries: PlanEntry[]) => void): Unsubscribe;
  onSettings(listener: (settings: Setting[]) => void): Unsubscribe;
  /** The session's log, one event at a time, in order. */
  onEvent(listener: (event: SessionEvent) => void): Unsubscribe;
}

/**
 * A tool tukod gives the agent for one session. It is served over the ACP
 * connection itself, and only that session's work can call it. The agent may
 * use it without asking.
 */
export interface AgentTool {
  name: string;
  description: string;
  /** What the tool takes. The agent's input is checked against it first. */
  input: z.ZodObject;
  /**
   * What it returns goes back to the agent: a string as it is, anything else
   * as JSON. An error it throws goes back as the tool's failure.
   */
  run(input: Record<string, unknown>): Promise<unknown>;
}

export interface SessionOptions {
  cwd: string;
  /**
   * More folders the agent may work in besides `cwd`, each a full path.
   * Relative paths still start from `cwd`.
   */
  additionalDirectories?: string[];
  /**
   * The agent's mode to run in, like `auto` or `plan`, set right after the
   * session opens. Left out, the agent runs in its own default.
   */
  mode?: string;
  /** Its model, set right after it opens, if the agent offers it. */
  model?: string;
  /** How hard it thinks, set right after it opens, if the agent offers it. */
  effort?: string;
  /**
   * When the agent compacts the conversation on its own as it fills, where
   * it can be told when a session opens. Left out, its own default.
   */
  autoCompact?: AutoCompact;
  systemPrompt?: {mode: 'append' | 'override'; text: string};
  mcpServers?: McpServer[];
  tools?: AgentTool[];
  /**
   * Decides what the agent asks to do, other than tukod's own tools. The same
   * as calling `onPermission` on the session. With neither, everything is
   * rejected.
   */
  canUseTool?: (
    request: PermissionRequest,
  ) => PermissionDecision | Promise<PermissionDecision>;
}

export interface Agent {
  readonly info: AgentInfo;
  newSession(options: SessionOptions): Promise<Session>;
  /**
   * Picks up a session the agent ran before, by the id it had, with what it
   * remembers. The system prompt is the one it started with.
   */
  resumeSession(id: string, options: SessionOptions): Promise<Session>;
  /**
   * The modes, models and efforts it offers, from a session it opens in
   * `cwd` for that and closes again.
   */
  options(cwd: string): Promise<AgentOptions>;
  /** The ways to log in to it that tukod offers, its preferred first. */
  readonly logins: LoginMethod[];
  /**
   * Logs in to it one of those ways, as its own login does: in the browser,
   * by the agent itself or by its program run for that. Resolves once it is
   * logged in.
   */
  login(methodId: string): Promise<void>;
  /**
   * Whether it is logged in now, as it says itself; `null` for one that
   * can't say. One logged in to or out of elsewhere says so too.
   */
  signedIn(): Promise<boolean | null>;
  /** Whether it can be logged out of. */
  readonly canLogOut: boolean;
  /** Whether it can see pictures sent with a prompt. */
  readonly canSeeImages: boolean;
  /**
   * Logs out of it, so its account is forgotten everywhere its program runs
   * on this computer, not only in tukod. Resolves once it is logged out.
   */
  logout(): Promise<void>;
  /** Called when the agent program exits or the connection closes. */
  onExit(listener: (code: number | null) => void): Unsubscribe;
  close(): Promise<void>;
}

/** An agent tukod can start. */
export interface AgentSummary {
  /** Pass this to `startAgent`. */
  id: string;
  name: string;
}

/**
 * When an agent compacts its conversation on its own: never; where it's
 * tuned to for its model; or once it holds this many tokens, at least
 * {@link MIN_AUTO_COMPACT}.
 */
export type AutoCompact = 'off' | 'auto' | number;

/** The fewest tokens an agent can be told to compact at. */
export const MIN_AUTO_COMPACT = 100_000;

/** A way to log in to an agent, as the agent names it. */
export interface LoginMethod {
  id: string;
  name: string;
  description: string | null;
}

/** What an agent's sessions can be set to, as the agent offers it. */
export interface AgentOptions {
  /** Its modes, its own default first. */
  modes: AgentChoice[];
  models: AgentChoice[];
  /** How hard it can think. */
  efforts: AgentChoice[];
}

/** One of an agent's modes, models or efforts: its id, and what it shows as. */
export interface AgentChoice {
  id: string;
  name: string;
}

export interface AgentCommand {
  command: string;
  args?: string[];
  cwd?: string;
  /** The agent's whole environment. Defaults to this process's environment. */
  env?: NodeJS.ProcessEnv;
  onStderr?: (text: string) => void;
}

/** The agent needs its user to log in before it can work. */
export class AgentLoginRequiredError extends Error {
  override name = 'AgentLoginRequiredError';
}

/** A login the agent doesn't offer, or tukod doesn't. */
export class UnknownLoginMethodError extends Error {
  override name = 'UnknownLoginMethodError';
  constructor(readonly methodId: string) {
    super(`No login ${methodId}`);
  }
}

/** The agent has no logout of its own. */
export class AgentLogoutUnsupportedError extends Error {
  override name = 'AgentLogoutUnsupportedError';
  constructor() {
    super("This agent can't be logged out of from tukod.");
  }
}

/** The login didn't finish, with what the agent said. */
/** Pictures sent to an agent that can't take them. */
export class AgentImagesUnsupportedError extends Error {
  override name = 'AgentImagesUnsupportedError';
  constructor() {
    super("This agent can't see pictures.");
  }
}

export class AgentLoginFailedError extends Error {
  override name = 'AgentLoginFailedError';
}
