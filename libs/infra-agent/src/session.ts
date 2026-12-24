import {
  RequestError,
  type ClientContext,
  type ContentBlock,
  type RequestPermissionRequest,
  type RequestPermissionResponse,
  type SessionConfigOption,
} from '@agentclientprotocol/sdk/unstable';
import {ChunkJoiner, type Chunk, type ChunkKind} from './chunks';
import {toSettings} from './settings';
import {ToolCalls, type ToolWays} from './tool-calls';
import {
  AgentImagesUnsupportedError,
  AgentLoginRequiredError,
  type PermissionDecision,
  type PermissionRequest,
  type PlanEntry,
  type PromptFile,
  type PromptOptions,
  type RawUpdate,
  type Session,
  type SessionEvent,
  type Setting,
  type AgentChannel,
  type StopReason,
  type TextChunk,
  type ToolCall,
  type Usage,
} from './types';
import {checkReport} from './context-report';

/** ACP's error code for "authentication required". */
const AUTH_REQUIRED = -32000;

/** How each agent update is named in the log. Anything else is logged as `other`. */
const EVENT_TYPE: Partial<
  Record<
    RawUpdate['sessionUpdate'],
    'tool_call' | 'tool_update' | 'usage' | 'plan' | 'settings' | 'mode'
  >
> = {
  tool_call: 'tool_call',
  tool_call_update: 'tool_update',
  usage_update: 'usage',
  plan: 'plan',
  config_option_update: 'settings',
  current_mode_update: 'mode',
};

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
  toolWays: ToolWays,
  /** Names of tukod's own tools for this session: allowed without asking. */
  ownTools: ReadonlySet<string> = new Set(),
  /** The agent's own ways, past ACP's methods, from its profile. */
  {
    listen = () => () => {},
    readContext = () => Promise.resolve(null),
    canSeeImages = false,
  }: {
    listen?: AgentChannel['listen'];
    readContext?: (channel: AgentChannel) => Promise<unknown>;
    /** Whether the agent takes pictures in a prompt. */
    canSeeImages?: boolean;
  } = {},
): SessionController {
  const toolCalls = new ToolCalls(toolWays);
  const on = {
    message: new Listeners<string>(),
    chunk: new Listeners<TextChunk>(),
    toolCall: new Listeners<ToolCall>(),
    usage: new Listeners<Usage>(),
    plan: new Listeners<PlanEntry[]>(),
    settings: new Listeners<Setting[]>(),
    event: new Listeners<SessionEvent>(),
  };
  const log = (event: SessionEvent) => on.event.emit(event);
  const setMode = async (modeId: string) => {
    await peer.request('session/set_mode', {sessionId, modeId});
    log({type: 'setting', at: new Date(), data: {id: 'mode', value: modeId}});
  };
  let settings = toSettings(configOptions);
  let lastUsage: Usage | null = null;
  let decide: Decide | null = null;
  /** A quiet prompt runs: what the agent says on it is neither logged nor streamed. */
  let quiet = false;
  const waitingPermissions = new Set<() => void>();

  // Message and thought chunks are joined until something else happens, a new
  // message starts, or the turn ends. This is the only place chunks are joined.
  const joiner = new ChunkJoiner();
  const emitPiece = (piece: Chunk | null) => {
    if (!piece) return;
    const {kind, text, messageId, at} = piece;
    log({type: kind, at, data: {text, messageId}});
    if (kind === 'message') on.message.emit(text);
  };
  const flushChunk = () => emitPiece(joiner.flush());
  const addChunk = (
    kind: ChunkKind,
    update: {messageId?: string | null; content: {type: string; text?: string}},
  ) => {
    const text =
      update.content.type === 'text' ? (update.content.text ?? '') : '';
    const messageId = update.messageId ?? null;
    // The piece this chunk ended goes in the log first, so a listener sees
    // the log and the live chunks in the order they happened.
    emitPiece(joiner.add(kind, {text, messageId}, new Date()));
    if (text) on.chunk.emit({kind, text, messageId});
  };

  const replaceSettings = (options: SessionConfigOption[]) => {
    settings = toSettings(options);
    on.settings.emit(settings);
  };

  const channel: AgentChannel = {
    sessionId,
    async quietPrompt(text): Promise<StopReason> {
      quiet = true;
      try {
        const {stopReason} = await peer.request('session/prompt', {
          sessionId,
          prompt: [{type: 'text', text}],
        });
        return stopReason;
      } catch (error) {
        if (error instanceof RequestError && error.code === AUTH_REQUIRED) {
          throw new AgentLoginRequiredError(error.message);
        }
        throw error;
      } finally {
        quiet = false;
      }
    },
    listen,
    request: (method, params) => peer.request(method, params),
    lastUsage: () => lastUsage,
  };

  const session: Session = {
    id: sessionId,
    get settings() {
      return settings;
    },

    async send(text, {context, images = [], files = []}: PromptOptions = {}) {
      if (images.length > 0 && !canSeeImages) {
        throw new AgentImagesUnsupportedError();
      }
      log({
        type: 'prompt',
        at: new Date(),
        data: {
          text,
          ...(context !== undefined && {context}),
          ...(images.length > 0 && {images}),
          ...(files.length > 0 && {files}),
        },
      });
      const prompt: ContentBlock[] = [
        ...(context === undefined
          ? []
          : [{type: 'text' as const, text: context}]),
        {type: 'text', text},
        ...(files.length > 0
          ? [{type: 'text' as const, text: whereFilesAre(files)}]
          : []),
        ...images.map(({mimeType, data}) => ({
          type: 'image' as const,
          mimeType,
          data,
        })),
      ];
      let stopReason;
      try {
        ({stopReason} = await peer.request('session/prompt', {
          sessionId,
          prompt,
        }));
      } catch (error) {
        flushChunk();
        if (error instanceof RequestError && error.code === AUTH_REQUIRED) {
          throw new AgentLoginRequiredError(error.message);
        }
        throw error;
      }
      flushChunk();
      log({type: 'stop', at: new Date(), data: {stopReason}});
      return stopReason;
    },

    async readContext() {
      const mapped = await readContext(channel);
      if (mapped === null || mapped === undefined) return null;
      // Every agent's report, checked against tukod's one shape.
      const report = checkReport(mapped);
      log({type: 'context', at: new Date(), data: report});
      return report;
    },

    async stop() {
      log({type: 'cancel', at: new Date(), data: {}});
      for (const cancel of waitingPermissions) cancel();
      waitingPermissions.clear();
      await peer.notify('session/cancel', {sessionId});
    },

    async close() {
      // One that can't close a session, or whose program is gone, has
      // nothing more to end.
      await peer.request('session/close', {sessionId}).catch(() => {});
    },

    async set(settingId, value) {
      const response = await peer.request(
        'session/set_config_option',
        typeof value === 'boolean'
          ? {sessionId, configId: settingId, type: 'boolean', value}
          : {sessionId, configId: settingId, value},
      );
      replaceSettings(response.configOptions);
      log({type: 'setting', at: new Date(), data: {id: settingId, value}});
    },

    setMode: modeId => setMode(modeId),

    onMessage: listener => on.message.add(listener),
    onChunk: listener => on.chunk.add(listener),
    onToolCall: listener => on.toolCall.add(listener),
    onPermission(next) {
      decide = next;
    },
    onUsage: listener => on.usage.add(listener),
    onPlan: listener => on.plan.add(listener),
    onSettings: listener => on.settings.add(listener),
    onEvent: listener => on.event.add(listener),
  };

  return {
    session,

    handleUpdate(update) {
      // What the agent says on a quiet prompt isn't the person's to read.
      if (
        quiet &&
        (update.sessionUpdate === 'agent_message_chunk' ||
          update.sessionUpdate === 'agent_thought_chunk' ||
          update.sessionUpdate === 'user_message_chunk')
      ) {
        return;
      }
      if (update.sessionUpdate === 'agent_message_chunk') {
        addChunk('message', update);
        return;
      }
      if (update.sessionUpdate === 'agent_thought_chunk') {
        addChunk('thought', update);
        return;
      }
      // These end the message or thought in progress. Usage and setting
      // updates don't, so they can't split a message in two.
      if (
        update.sessionUpdate === 'tool_call' ||
        update.sessionUpdate === 'tool_call_update' ||
        update.sessionUpdate === 'plan' ||
        update.sessionUpdate === 'user_message_chunk'
      ) {
        flushChunk();
      }
      log({
        type: EVENT_TYPE[update.sessionUpdate] ?? 'other',
        at: new Date(),
        data: update,
      });

      switch (update.sessionUpdate) {
        case 'tool_call':
        case 'tool_call_update':
          on.toolCall.emit(toolCalls.apply(update).call);
          return;
        case 'plan':
          on.plan.emit(
            update.entries.map(({content, priority, status}) => ({
              content,
              priority,
              status,
            })),
          );
          return;
        case 'usage_update':
          lastUsage = {
            used: update.used,
            size: update.size,
            cost: update.cost
              ? {amount: update.cost.amount, currency: update.cost.currency}
              : null,
          };
          on.usage.emit(lastUsage);
          return;
        case 'config_option_update':
          replaceSettings(update.configOptions);
          return;
        default:
          return;
      }
    },

    async handlePermission(request) {
      flushChunk();
      const {call, changed} = toolCalls.apply(request.toolCall);
      if (changed) on.toolCall.emit(call);

      let decision: PermissionDecision | 'cancelled' = 'reject';
      if (call.name !== null && ownTools.has(call.name)) {
        decision = 'allow';
      } else if (decide) {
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
      const wanted =
        decision === 'allow'
          ? ['allow_once']
          : ['reject_once', 'reject_always'];
      const option =
        decision === 'cancelled'
          ? undefined
          : request.options.find(o => wanted.includes(o.kind));
      log({
        type: 'permission',
        at: new Date(),
        data: {
          toolCallId: call.id,
          decision: option ? decision : 'cancelled',
          request,
        },
      });
      return option
        ? {outcome: {outcome: 'selected', optionId: option.optionId}}
        : {outcome: {outcome: 'cancelled'}};
    },

    setMode,
  };
}

/**
 * Tells the agent of the files sent with a prompt. Every agent reads a path in
 * words, with its spaces as they are, where a link to one is for some to skip.
 */
function whereFilesAre(files: PromptFile[]): string {
  return [
    'The person sent these files with this message. Read them where they are:',
    ...files.map(({path}) => `- ${path}`),
  ].join('\n');
}
