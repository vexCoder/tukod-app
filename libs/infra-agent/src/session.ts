import {
  RequestError,
  type ClientContext,
  type RequestPermissionRequest,
  type RequestPermissionResponse,
  type SessionConfigOption,
} from '@agentclientprotocol/sdk';
import {ToolCalls, type ReadCommand} from './tool-calls';
import {
  AgentLoginRequired,
  type PermissionDecision,
  type PermissionRequest,
  type PlanEntry,
  type RawUpdate,
  type Session,
  type Setting,
  type ToolCall,
  type Usage,
} from './types';

/** ACP's error code for "authentication required". */
const AUTH_REQUIRED = -32000;

type Decide = (
  request: PermissionRequest,
) => PermissionDecision | Promise<PermissionDecision>;

class Listeners<T> {
  private readonly set = new Set<(value: T) => void>();
  add(listener: (value: T) => void): () => void {
    this.set.add(listener);
    return () => this.set.delete(listener);
  }
  emit(value: T): void {
    for (const listener of this.set) listener(value);
  }
}

/** The session object callers get, plus the hooks the connection uses to feed it. */
export interface SessionController {
  session: Session;
  handleUpdate(update: RawUpdate): void;
  handlePermission(
    request: RequestPermissionRequest,
  ): Promise<RequestPermissionResponse>;
  setMode(modeId: string): Promise<void>;
}

export function createSession(
  peer: ClientContext,
  sessionId: string,
  configOptions: SessionConfigOption[],
  readCommand: ReadCommand,
): SessionController {
  const toolCalls = new ToolCalls(readCommand);
  const on = {
    message: new Listeners<string>(),
    toolCall: new Listeners<ToolCall>(),
    usage: new Listeners<Usage>(),
    plan: new Listeners<PlanEntry[]>(),
    settings: new Listeners<Setting[]>(),
    raw: new Listeners<RawUpdate>(),
  };
  let settings = toSettings(configOptions);
  let decide: Decide | null = null;
  const waitingPermissions = new Set<() => void>();

  // Message chunks are joined until something else happens or the turn ends.
  let message = '';
  let messageId: string | null = null;
  const flushMessage = () => {
    if (!message) return;
    const text = message;
    message = '';
    messageId = null;
    on.message.emit(text);
  };

  const replaceSettings = (options: SessionConfigOption[]) => {
    settings = toSettings(options);
    on.settings.emit(settings);
  };

  const session: Session = {
    id: sessionId,
    get settings() {
      return settings;
    },

    async send(text) {
      try {
        const response = await peer.request('session/prompt', {
          sessionId,
          prompt: [{type: 'text', text}],
        });
        return response.stopReason;
      } catch (error) {
        if (error instanceof RequestError && error.code === AUTH_REQUIRED) {
          throw new AgentLoginRequired(error.message);
        }
        throw error;
      } finally {
        flushMessage();
      }
    },

    async stop() {
      for (const cancel of waitingPermissions) cancel();
      waitingPermissions.clear();
      await peer.notify('session/cancel', {sessionId});
    },

    async set(settingId, value) {
      const response = await peer.request(
        'session/set_config_option',
        typeof value === 'boolean'
          ? {sessionId, configId: settingId, type: 'boolean', value}
          : {sessionId, configId: settingId, value},
      );
      replaceSettings(response.configOptions);
    },

    onMessage: listener => on.message.add(listener),
    onToolCall: listener => on.toolCall.add(listener),
    onPermission(next) {
      decide = next;
    },
    onUsage: listener => on.usage.add(listener),
    onPlan: listener => on.plan.add(listener),
    onSettings: listener => on.settings.add(listener),
    onRawUpdate: listener => on.raw.add(listener),
  };

  return {
    session,

    handleUpdate(update) {
      on.raw.emit(update);
      switch (update.sessionUpdate) {
        case 'agent_message_chunk': {
          const id = update.messageId ?? null;
          if (id !== null && messageId !== null && id !== messageId)
            flushMessage();
          messageId = id;
          if (update.content.type === 'text') message += update.content.text;
          return;
        }
        case 'tool_call':
        case 'tool_call_update':
          flushMessage();
          on.toolCall.emit(toolCalls.apply(update).call);
          return;
        case 'plan':
          flushMessage();
          on.plan.emit(
            update.entries.map(({content, priority, status}) => ({
              content,
              priority,
              status,
            })),
          );
          return;
        case 'agent_thought_chunk':
        case 'user_message_chunk':
          flushMessage();
          return;
        case 'usage_update':
          on.usage.emit({
            used: update.used,
            size: update.size,
            cost: update.cost
              ? {amount: update.cost.amount, currency: update.cost.currency}
              : null,
          });
          return;
        case 'config_option_update':
          replaceSettings(update.configOptions);
          return;
        default:
          return;
      }
    },

    async handlePermission(request) {
      const {call, changed} = toolCalls.apply(request.toolCall);
      if (changed) on.toolCall.emit(call);

      let decision: PermissionDecision | 'cancelled' = 'reject';
      if (decide) {
        const current = decide;
        let release = () => {};
        const cancelled = new Promise<'cancelled'>(resolve => {
          release = () => resolve('cancelled');
          waitingPermissions.add(release);
        });
        try {
          decision = await Promise.race([
            Promise.resolve(current({toolCall: call})),
            cancelled,
          ]);
        } catch {
          decision = 'reject';
        } finally {
          waitingPermissions.delete(release);
        }
      }
      if (decision === 'cancelled') return {outcome: {outcome: 'cancelled'}};

      const wanted =
        decision === 'allow'
          ? ['allow_once']
          : ['reject_once', 'reject_always'];
      const option = request.options.find(o => wanted.includes(o.kind));
      return option
        ? {outcome: {outcome: 'selected', optionId: option.optionId}}
        : {outcome: {outcome: 'cancelled'}};
    },

    async setMode(modeId) {
      await peer.request('session/set_mode', {sessionId, modeId});
    },
  };
}

function toSettings(options: SessionConfigOption[]): Setting[] {
  return options.map(option => ({
    id: option.id,
    name: option.name,
    description: option.description ?? null,
    value: option.currentValue,
    choices:
      option.type === 'select'
        ? option.options
            .flatMap(entry => ('group' in entry ? entry.options : [entry]))
            .map(choice => ({
              value: choice.value,
              name: choice.name,
              description: choice.description ?? null,
            }))
        : [],
  }));
}
