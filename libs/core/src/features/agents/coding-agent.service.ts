import {tmpdir} from 'node:os';
import {
  AgentLoginRequiredError,
  type AgentInfo,
  type AgentOptions,
  type AgentSummary,
  type LoginMethod,
  type SessionOptions,
} from '@tukod/infra-agent';
import type {AutoCompact, CodingAgentRepository} from '@tukod/infra-db';
import type {AgentHost} from '../sessions/agent-host';
import type {TurnEndListener} from '../sessions/session.service';
import {UnknownCodingAgentError} from './coding-agent.errors';

/** What hears each turn end, like SessionService. */
export interface TurnEnds {
  onTurnEnd(listener: TurnEndListener): () => void;
}

/** Said of an agent that is logged out. */
export const NOT_SIGNED_IN = 'Log in from tukod to use it.';

/** The coding agents tukod can start, like infra-agent's `listAgents`. */
export interface CodingAgentCatalog {
  list(): AgentSummary[];
}

export interface CodingAgentServiceDeps {
  codingAgentRepository: CodingAgentRepository;
  agentHost: AgentHost;
  agentCatalog: CodingAgentCatalog;
}

/** What a session can be set to, each `null` where it leaves it to the defaults. */
export interface CodingAgentSettings {
  mode: string | null;
  model: string | null;
  effort: string | null;
  autoCompact: AutoCompact | null;
}

/** A coding agent as Settings shows it: whether it runs, what it offers, its defaults. */
export interface CodingAgentInfo extends AgentSummary {
  /** Ready; not installed; needs its login; or failed some other way. */
  status: 'ready' | 'missing' | 'login' | 'failed';
  /** What went wrong, as the agent says it. `null` while it's ready. */
  problem: string | null;
  /** The modes, models and efforts it offers. `null` while it can't say. */
  options: AgentOptions | null;
  /** When it last said what it offers; `null` while it can't say. */
  readAt: Date | null;
  /** The ways tukod can log in to it; none while it can't start. */
  logins: LoginMethod[];
  /** Whether tukod can log out of it; `false` while it can't start. */
  canLogOut: boolean;
  /** Its program's own name and version; `null` while it can't start. */
  version: AgentInfo | null;
  defaults: CodingAgentSettings;
}

/**
 * The mode a session runs in where nobody picked one: the agents' own Auto,
 * where they decide what needs asking about. One that doesn't offer it keeps
 * its own.
 */
const AUTO_MODE = 'auto';

const NONE: CodingAgentSettings = {
  mode: null,
  model: null,
  effort: null,
  autoCompact: null,
};

/**
 * The coding agents sessions run on, like Claude Code and Antigravity: what
 * each offers, as it says itself, and what each does unless a chat or a
 * named agent says otherwise.
 */
export class CodingAgentService {
  private readonly codingAgentRepository: CodingAgentRepository;
  private readonly agentHost: AgentHost;
  private readonly agentCatalog: CodingAgentCatalog;
  /**
   * What each agent said it offers, and when: asked once, again after a
   * failure or when asked afresh.
   */
  private readonly offered = new Map<
    string,
    Promise<{options: AgentOptions; readAt: Date}>
  >();

  constructor({
    codingAgentRepository,
    agentHost,
    agentCatalog,
  }: CodingAgentServiceDeps) {
    this.codingAgentRepository = codingAgentRepository;
    this.agentHost = agentHost;
    this.agentCatalog = agentCatalog;
  }

  /**
   * Every coding agent tukod can start, in its order. `fresh` asks each
   * again what it offers, as after installing one or logging in. Whether
   * it is logged in, each says itself. One that can't say is when it opens a
   * session, unless it was logged out of or refused a turn for want of a
   * login since.
   */
  async listAgents({fresh = false}: {fresh?: boolean} = {}): Promise<
    CodingAgentInfo[]
  > {
    if (fresh) this.offered.clear();
    return Promise.all(
      this.agentCatalog.list().map(async summary => {
        const defaults = await this.getDefaults(summary.id);
        const started = await this.agentHost.run(summary.id).agent.then(
          agent => agent,
          () => null,
        );
        const logins = started?.logins ?? [];
        const canLogOut = started?.canLogOut ?? false;
        const version = started?.info ?? null;
        const said = (await started?.signedIn().catch(() => null)) ?? null;
        try {
          const {options, readAt} = await this.optionsOf(summary.id);
          // It just opened a session: asked afresh, that says it all.
          if (fresh && said === null)
            await this.setSignedOut(summary.id, false);
          const signedIn =
            logins.length === 0 ||
            (said ?? !(await this.isSignedOut(summary.id)));
          return {
            ...summary,
            status: signedIn ? 'ready' : 'login',
            problem: signedIn ? null : NOT_SIGNED_IN,
            options,
            readAt,
            logins,
            canLogOut,
            version,
            defaults,
          };
        } catch (error) {
          return {
            ...summary,
            status: statusOf(error),
            problem: error instanceof Error ? error.message : String(error),
            options: null,
            readAt: null,
            logins,
            canLogOut,
            version,
            defaults,
          };
        }
      }),
    );
  }

  /** What the coding agent does unless told otherwise; all `null` until set. */
  async getDefaults(agentId: string): Promise<CodingAgentSettings> {
    const saved = await this.codingAgentRepository.getDefaults(agentId);
    if (saved === null) return {...NONE};
    const {mode, model, effort, autoCompact} = saved;
    return {mode, model, effort, autoCompact};
  }

  /**
   * Logs in to the coding agent one of its ways, as in the browser; resolves
   * once it is logged in. What it offers is asked again after.
   */
  async login(agentId: string, methodId: string): Promise<void> {
    this.known(agentId);
    const agent = await this.agentHost.run(agentId).agent;
    await agent.login(methodId);
    this.offered.delete(agentId);
    await this.setSignedOut(agentId, false);
  }

  /**
   * Logs out of the coding agent, for tukod and its own program alike. It
   * needs a login before it is used again. One that fails to is still
   * logged in.
   */
  async logout(agentId: string): Promise<void> {
    this.known(agentId);
    const agent = await this.agentHost.run(agentId).agent;
    await agent.logout();
    this.offered.delete(agentId);
    await this.setSignedOut(agentId, true);
  }

  /**
   * Hears each turn end, and marks the agent logged out when it refused one
   * for want of a login, as when its login expired, until one works again.
   * Returns how to stop.
   */
  watchLogins(sessions: TurnEnds): () => void {
    return sessions.onTurnEnd((session, _, {failure}) => {
      // Another failure says nothing about its login.
      if (failure !== null && failure.reason !== 'login_required') return;
      void this.setSignedOut(session.agent, failure !== null).catch(() => {});
    });
  }

  /** Sets what is given; `null` leaves it to the agent itself. */
  async setDefaults(
    agentId: string,
    changes: Partial<CodingAgentSettings>,
  ): Promise<void> {
    this.known(agentId);
    await this.codingAgentRepository.setDefaults(agentId, changes);
  }

  /**
   * What a session on the coding agent runs with: its own settings first,
   * then the agent's defaults. A mode neither sets is Auto; what else neither
   * sets is left out, so the agent picks.
   */
  async settingsFor(
    agentId: string,
    own: CodingAgentSettings,
  ): Promise<
    Pick<SessionOptions, 'mode' | 'model' | 'effort' | 'autoCompact'>
  > {
    const defaults = await this.getDefaults(agentId);
    const mode = own.mode ?? defaults.mode ?? AUTO_MODE;
    const model = own.model ?? defaults.model;
    const effort = own.effort ?? defaults.effort;
    const autoCompact = own.autoCompact ?? defaults.autoCompact;
    return {
      mode,
      ...(model !== null && {model}),
      ...(effort !== null && {effort}),
      ...(autoCompact !== null && {autoCompact}),
    };
  }

  private async isSignedOut(agentId: string): Promise<boolean> {
    const saved = await this.codingAgentRepository.getDefaults(agentId);
    return saved?.signedOut ?? false;
  }

  private async setSignedOut(agentId: string, signedOut: boolean) {
    if ((await this.isSignedOut(agentId)) === signedOut) return;
    await this.codingAgentRepository.setDefaults(agentId, {signedOut});
  }

  private known(agentId: string): void {
    if (!this.agentCatalog.list().some(a => a.id === agentId)) {
      throw new UnknownCodingAgentError(agentId);
    }
  }

  /** What the agent offers, asked from a session it opens for that, then kept. */
  private optionsOf(
    agentId: string,
  ): Promise<{options: AgentOptions; readAt: Date}> {
    let asked = this.offered.get(agentId);
    if (!asked) {
      asked = this.agentHost
        .run(agentId)
        .agent.then(agent => agent.options(tmpdir()))
        .then(options => ({options, readAt: new Date()}));
      this.offered.set(agentId, asked);
      // It could not say: the next ask tries again.
      asked.catch(() => {
        if (this.offered.get(agentId) === asked) this.offered.delete(agentId);
      });
    }
    return asked;
  }
}

/** Why a coding agent can't be used: not installed, or not logged in. */
function statusOf(error: unknown): CodingAgentInfo['status'] {
  if (error instanceof AgentLoginRequiredError) return 'login';
  const code = (error as {code?: unknown} | null)?.code;
  return code === 'ENOENT' ? 'missing' : 'failed';
}
