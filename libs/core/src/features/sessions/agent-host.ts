import type {Agent} from '@tukod/infra-agent';
import {AgentExitedError} from './session.errors';

/** Starts the agent program that sessions run in. */
export interface AgentStarter {
  /** The agent profile's id, like `claude-code`. */
  readonly agentId: string;
  start(): Promise<Agent>;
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
 * The agent program, and the sessions running in it. The program starts when
 * a session first needs it, and again after it exits.
 */
export class AgentHost<Live extends Closable = Closable> {
  private readonly agentStarter: AgentStarter;
  private current: (AgentRun & {hasExited: boolean}) | null = null;
  private readonly live = new Map<string, Live>();

  constructor({agentStarter}: AgentHostDeps) {
    this.agentStarter = agentStarter;
  }

  /** The id of the agent sessions are made with. */
  get agentId(): string {
    return this.agentStarter.agentId;
  }

  /** The program's current run, starting it if it isn't running. */
  run(): AgentRun {
    if (this.current && !this.current.hasExited) return this.current;
    let exit!: (error: Error) => void;
    const exited = new Promise<never>((_, reject) => {
      exit = reject;
    });
    // Only turns racing it need to hear it.
    exited.catch(() => {});
    const run = {agent: this.agentStarter.start(), exited, hasExited: false};
    this.current = run;
    run.agent.then(
      agent =>
        agent.onExit(code => {
          run.hasExited = true;
          exit(new AgentExitedError(code));
          if (this.current === run) this.current = null;
        }),
      // It never started, so the next run tries again.
      () => {
        if (this.current === run) this.current = null;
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

  /** Closes every live session, then the program. */
  async close(): Promise<void> {
    for (const live of this.live.values()) live.close();
    const run = this.current;
    this.current = null;
    // A program that never started has nothing to close.
    const agent = await run?.agent.catch(() => null);
    await agent?.close();
  }
}
