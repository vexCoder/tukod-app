// The contract every database adapter implements. Nothing in this file knows
// which database is behind it. Ids are strings the adapter generates, so any
// engine can store them.

export interface SessionRecord {
  id: string;
  /** The agent profile id, like `claude-code`. */
  agent: string;
  cwd: string;
  model: string | null;
  effort: string | null;
  startedAt: Date;
  closedAt: Date | null;
}

export interface NewSession {
  /** The agent's own session id. */
  id: string;
  agent: string;
  cwd: string;
  model?: string | null;
  effort?: string | null;
  startedAt: Date;
}

export interface Usage {
  contextUsed: number;
  contextSize: number;
  cost: {amount: number; currency: string} | null;
}

export interface TurnRecord {
  id: string;
  sessionId: string;
  prompt: string;
  stopReason: string | null;
  startedAt: Date;
  endedAt: Date | null;
  /** The last usage report of the turn. */
  usage: Usage | null;
}

export interface EventRecord {
  id: string;
  sessionId: string;
  /** `null` for events outside a turn. */
  turnId: string | null;
  /** The event's place in its session's log: 1, 2, 3, … */
  seq: number;
  at: Date;
  type: string;
  data: unknown;
}

export interface NewEvent {
  sessionId: string;
  turnId: string | null;
  at: Date;
  type: string;
  data: unknown;
}

export interface FileChangeRecord {
  path: string;
  /** `null` when the file is new. */
  oldText: string | null;
  newText: string;
}

export interface ToolCallRecord {
  id: string;
  turnId: string;
  /** The agent's own id for the call. Unique within a turn. */
  callId: string;
  name: string | null;
  kind: string;
  title: string;
  status: string;
  command: string | null;
  input: unknown;
  output: string;
  /** Our final answer, if the agent asked. */
  permission: string | null;
  startedAt: Date;
  finishedAt: Date | null;
  changes: FileChangeRecord[];
}

export type ToolCallState = Omit<ToolCallRecord, 'id'>;

export interface SessionStore {
  create(session: NewSession): Promise<void>;
  close(id: string, closedAt: Date): Promise<void>;
  get(id: string): Promise<SessionRecord | null>;
  /** Newest first. */
  list(): Promise<SessionRecord[]>;
}

export interface TurnStore {
  /** Returns the new turn's id. */
  start(turn: {
    sessionId: string;
    prompt: string;
    startedAt: Date;
  }): Promise<string>;
  end(
    id: string,
    end: {stopReason: string; endedAt: Date; usage: Usage | null},
  ): Promise<void>;
  /** Oldest first. */
  listBySession(sessionId: string): Promise<TurnRecord[]>;
}

export interface EventStore {
  /** Adds the event at the end of its session's log. */
  append(event: NewEvent): Promise<EventRecord>;
  /** The whole log, in order. */
  listBySession(sessionId: string): Promise<EventRecord[]>;
}

export interface ToolCallStore {
  /**
   * Saves the latest state of a call. The same `(turnId, callId)` updates the
   * call, and its file changes are replaced, all in one step. Returns its id.
   */
  save(call: ToolCallState): Promise<string>;
  /** In the order they started. */
  listByTurn(turnId: string): Promise<ToolCallRecord[]>;
  /** Every call that changed this file, oldest first. */
  listByFile(path: string): Promise<ToolCallRecord[]>;
}

export interface Database {
  readonly sessions: SessionStore;
  readonly turns: TurnStore;
  readonly events: EventStore;
  readonly toolCalls: ToolCallStore;
  close(): Promise<void>;
}

/** Which database to open. More kinds come with more adapters. */
export type DatabaseConfig = {kind: 'sqlite'; path: string};
