import type {Agent} from '@tukod/infra-agent';
import {AgentExitedError} from './session.errors';

/** Starts the coding agents' programs that sessions run in. */
export interface AgentStarter {
  /** The coding agent sessions are made with unless told otherwise, like `claude-code`. */
  readonly agentId: string;
  /** Starts this coding agent's program. */
  start(agentId: string): Promise<Agent>;
}

export interface AgentHostDeps {
  agentStarter: AgentStarter;
}

/** One run of the agent program, from its start until it exits. */
export interface AgentRun {
  readonly agent: Promise<Agent>;
  /** Rejects with AgentExitedError when this run's program exits. */
  readonly exited: Promise<never>;
  readonly hasExited: boolean;
}

/** What AgentHost keeps for each session: anything it can close. */
export interface Closable {
  /** The app is closing: drop what is waiting, and log no failures. */
  close(): void;
}

/**
 * The coding agents' programs, one for each, and the sessions running in
 * them. A program starts when a session first needs it, and again after it
 * exits.
 */
export class AgentHost<Live extends Closable = Closable> {
  private readonly agentStarter: AgentStarter;
  private readonly runs = new Map<string, AgentRun & {hasExited: boolean}>();
  private readonly live = new Map<string, Live>();

  constructor({agentStarter}: AgentHostDeps) {
    this.agentStarter = agentStarter;
  }

  /** The coding agent sessions are made with unless told otherwise. */
  get agentId(): string {
    return this.agentStarter.agentId;
  }

  /** The coding agent's current run, starting it if it isn't running. */
  run(agentId: string = this.agentId): AgentRun {
    const current = this.runs.get(agentId);
    if (current && !current.hasExited) return current;
    let exit!: (error: Error) => void;
    const exited = new Promise<never>((_, reject) => {
      exit = reject;
    });
    // Only turns racing it need to hear it.
    exited.catch(() => {});
    const run = {
      agent: this.agentStarter.start(agentId),
      exited,
      hasExited: false,
    };
    this.runs.set(agentId, run);
    run.agent.then(
      agent =>
        agent.onExit(code => {
          run.hasExited = true;
          exit(new AgentExitedError(code));
          if (this.runs.get(agentId) === run) this.runs.delete(agentId);
        }),
      // It never started, so the next run tries again.
      () => {
        if (this.runs.get(agentId) === run) this.runs.delete(agentId);
      },
    );
    return run;
  }

  /** The session's live state, made by `create` the first time it is asked for. */
  liveSession(sessionId: string, create: () => Live): Live {
    let live = this.live.get(sessionId);
    if (!live) {
      live = create();
      this.live.set(sessionId, live);
    }
    return live;
  }

  /** The session's live state, if it has any yet. */
  findLiveSession(sessionId: string): Live | undefined {
    return this.live.get(sessionId);
  }

  liveSessions(): Live[] {
    return [...this.live.values()];
  }

  /** Closes the session's live state, if it has any, and forgets it. */
  forget(sessionId: string): void {
    this.live.get(sessionId)?.close();
    this.live.delete(sessionId);
  }

  /** Closes every live session, then every program. */
  async close(): Promise<void> {
    for (const live of this.live.values()) live.close();
    const runs = [...this.runs.values()];
    this.runs.clear();
    await Promise.all(
      runs.map(async run => {
        // A program that never started has nothing to close.
        const agent = await run.agent.catch(() => null);
        await agent?.close();
      }),
    );
  }
}
