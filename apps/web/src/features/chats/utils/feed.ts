// A session's log as a chat reads it: your messages, the agent's, and runs
// of activity between them (thoughts, tool calls, what the board did, how
// the turn ended), each one line. Events that say nothing to a person, like
// usage or settings, are left out.
import type {SessionEvent, TextChunk} from '@/lib/api';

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

export type ActivityItem =
  | {kind: 'thought'; id: string; text: string; ms: number | null; at: Date}
  | {
      kind: 'tool';
      id: string;
      tool: ToolKind;
      verb: string;
      target: string;
      status: 'running' | 'done' | 'failed';
      output: string;
      at: Date;
    }
  | {
      kind: 'permission';
      id: string;
      toolCallId: string;
      title: string;
      answer: 'allow' | 'reject' | 'cancelled' | null;
      at: Date;
    }
  | {
      kind: 'plan';
      id: string;
      steps: Array<{text: string; state: 'done' | 'doing' | 'todo'}>;
      at: Date;
    }
  | {
      kind: 'end';
      id: string;
      stopped: boolean;
      ms: number | null;
      tools: number;
      at: Date;
    }
  | {kind: 'failed'; id: string; message: string; at: Date}
  | {
      kind: 'note';
      id: string;
      tone: 'failed' | 'needs-you' | 'quiet';
      text: string;
      at: Date;
    };

export type FeedItem =
  | {kind: 'you'; id: string; text: string; where: string | null; at: Date}
  | {
      kind: 'agent';
      id: string;
      text: string;
      at: Date | null;
      streaming: boolean;
    }
  | {kind: 'activity'; id: string; items: ActivityItem[]}
  /** The agent's thought as it streams in. */
  | {kind: 'thinking'; id: string; text: string; since: Date | null};

type Data = Record<string, unknown>;

const text = (data: Data, key: string): string => {
  const value = data[key];
  return typeof value === 'string' ? value : '';
};

/** Where the person was, as the agent was told: `TUK-12's board`. */
export function whereOf(context: string | undefined): string | null {
  const match = /^The person is looking at (.+)\.$/.exec(context ?? '');
  return match?.[1] ?? null;
}

const VERBS: Record<ToolKind, string> = {
  read: 'Read',
  edit: 'Edited',
  delete: 'Deleted',
  move: 'Moved',
  search: 'Searched',
  execute: 'Ran',
  think: 'Thought about',
  fetch: 'Fetched',
  switch_mode: 'Switched to',
  other: 'Used',
};

const KINDS = new Set<string>(Object.keys(VERBS));

/** The last part of a path, on Windows or anywhere else. */
function baseName(path: string): string {
  return path.split(/[\\/]/).filter(Boolean).pop() ?? path;
}

interface ToolState {
  id: string;
  title: string;
  kind: ToolKind;
  status: string;
  input: Data;
  paths: string[];
  output: string;
  at: Date;
}

/** What a tool call did, in a verb and what it did it to. */
function toolLine(state: ToolState): ActivityItem {
  const {kind, input} = state;
  const command = text(input, 'command');
  const query = text(input, 'pattern') || text(input, 'query');
  const url = text(input, 'url');
  const path = state.paths[0];
  const target =
    kind === 'execute' && command
      ? command
      : kind === 'search' && query
        ? query
        : kind === 'fetch' && url
          ? url
          : path && ['read', 'edit', 'delete', 'move'].includes(kind)
            ? baseName(path)
            : state.title;
  return {
    kind: 'tool',
    id: state.id,
    tool: kind,
    verb: kind === 'other' ? '' : VERBS[kind],
    target,
    status:
      state.status === 'completed'
        ? 'done'
        : state.status === 'failed'
          ? 'failed'
          : 'running',
    output: state.output,
    at: state.at,
  };
}

/** The text a tool call's content carries, like a command's output. */
function outputOf(data: Data): string {
  const content = Array.isArray(data['content']) ? data['content'] : [];
  return content
    .map(part => {
      const item = (part ?? {}) as Data;
      const inner = (item['content'] ?? {}) as Data;
      return item['type'] === 'content' ? text(inner, 'text') : '';
    })
    .filter(Boolean)
    .join('\n');
}

/** What the board or a check said about a work item, in a line. */
function noteOf(event: SessionEvent): ActivityItem | null {
  const data = (event.data ?? {}) as Data;
  const base = {id: event.id, at: event.createdAt};
  switch (event.type) {
    case 'moved':
      return {
        ...base,
        kind: 'note',
        tone: 'quiet',
        text: `Moved from ${text(data, 'from')} to ${text(data, 'to')}`,
      };
    case 'finished':
      return {
        ...base,
        kind: 'note',
        tone: 'quiet',
        text: `Finished: ${text(data, 'outcome')}`,
      };
    case 'check_ran': {
      const passed = data['exitCode'] === 0;
      return {
        ...base,
        kind: 'note',
        tone: passed ? 'quiet' : 'failed',
        text: passed
          ? `Check passed · ${text(data, 'command')}`
          : data['timedOut'] === true
            ? `Check took too long · ${text(data, 'command')}`
            : `Check failed · ${text(data, 'command')}, exit ${String(data['exitCode'])}`,
      };
    }
    case 'move_refused':
    case 'move_failed':
    case 'action_failed':
      return {
        ...base,
        kind: 'note',
        tone: 'failed',
        text: `${text(data, 'transition')}: ${text(data, 'message')}`,
      };
    case 'question_asked':
      return {
        ...base,
        kind: 'note',
        tone: 'needs-you',
        text: `Asked Q${String(data['number'])}: ${text(data, 'text')}`,
      };
    case 'question_answered':
      return {
        ...base,
        kind: 'note',
        tone: 'quiet',
        text: `Q${String(data['number'])} answered: ${text(data, 'answer')}`,
      };
    default:
      return null;
  }
}

/**
 * The chat's items from its saved events, oldest first, then the text
 * streaming in now, if any.
 */
export function feedOf(
  events: readonly SessionEvent[],
  draft: TextChunk | null = null,
): FeedItem[] {
  const items: FeedItem[] = [];
  let activity: ActivityItem[] | null = null;
  const tools = new Map<string, ToolState>();
  const asked = new Map<string, Extract<ActivityItem, {kind: 'permission'}>>();
  let turnStart: Date | null = null;
  let turnTools = 0;
  let last: Date | null = null;

  const push = (item: ActivityItem) => {
    if (!activity) {
      activity = [];
      items.push({
        kind: 'activity',
        id: `activity-${item.id}`,
        items: activity,
      });
    }
    activity.push(item);
  };
  const end = () => {
    activity = null;
  };

  for (const event of events) {
    const data = (event.data ?? {}) as Data;
    const since = last;
    last = event.createdAt;
    switch (event.type) {
      case 'prompt': {
        end();
        turnStart = event.createdAt;
        turnTools = 0;
        const said = whereOf(text(data, 'context'));
        const where =
          said ??
          [...items]
            .reverse()
            .find(
              (i): i is Extract<FeedItem, {kind: 'you'}> => i.kind === 'you',
            )?.where ??
          null;
        items.push({
          kind: 'you',
          id: event.id,
          text: text(data, 'text'),
          where,
          at: event.createdAt,
        });
        break;
      }
      case 'message':
        end();
        items.push({
          kind: 'agent',
          id: event.id,
          text: text(data, 'text'),
          at: event.createdAt,
          streaming: false,
        });
        break;
      case 'thought':
        push({
          kind: 'thought',
          id: event.id,
          text: text(data, 'text'),
          ms: since ? event.createdAt.getTime() - since.getTime() : null,
          at: event.createdAt,
        });
        break;
      case 'tool_call':
      case 'tool_update': {
        const id = text(data, 'toolCallId');
        const old = tools.get(id);
        const kind = text(data, 'kind');
        const locations = Array.isArray(data['locations'])
          ? data['locations']
          : [];
        const state: ToolState = {
          id: old?.id ?? event.id,
          title: text(data, 'title') || old?.title || id,
          kind: KINDS.has(kind) ? (kind as ToolKind) : (old?.kind ?? 'other'),
          status: text(data, 'status') || old?.status || 'pending',
          input: (data['rawInput'] as Data | undefined) ?? old?.input ?? {},
          paths:
            locations.length > 0
              ? locations
                  .map(l => text((l ?? {}) as Data, 'path'))
                  .filter(Boolean)
              : (old?.paths ?? []),
          output: outputOf(data) || old?.output || '',
          at: old?.at ?? event.createdAt,
        };
        tools.set(id, state);
        if (!old) {
          turnTools += 1;
          push(toolLine(state));
        } else {
          // Replaces the line where it was, in whichever run it is in.
          for (const item of items) {
            if (item.kind !== 'activity') continue;
            const at = item.items.findIndex(
              a => a.kind === 'tool' && a.id === state.id,
            );
            if (at >= 0) item.items[at] = toolLine(state);
          }
        }
        break;
      }
      case 'permission_asked': {
        const toolCallId = text(data, 'toolCallId');
        const call = (data['toolCall'] ?? {}) as Data;
        const item = {
          kind: 'permission' as const,
          id: event.id,
          toolCallId,
          title: text(call, 'title') || toolCallId,
          answer: null,
          at: event.createdAt,
        };
        asked.set(toolCallId, item);
        push(item);
        break;
      }
      case 'permission': {
        const item = asked.get(text(data, 'toolCallId'));
        const decision = text(data, 'decision');
        if (
          item &&
          (decision === 'allow' ||
            decision === 'reject' ||
            decision === 'cancelled')
        ) {
          item.answer = decision;
        }
        break;
      }
      case 'plan': {
        const entries = Array.isArray(data['entries']) ? data['entries'] : [];
        push({
          kind: 'plan',
          id: event.id,
          at: event.createdAt,
          steps: entries.map(e => {
            const entry = (e ?? {}) as Data;
            const status = text(entry, 'status');
            return {
              text: text(entry, 'content'),
              state:
                status === 'completed'
                  ? 'done'
                  : status === 'in_progress'
                    ? 'doing'
                    : 'todo',
            };
          }),
        });
        break;
      }
      case 'stop':
        push({
          kind: 'end',
          id: event.id,
          stopped: text(data, 'stopReason') === 'cancelled',
          ms: turnStart
            ? event.createdAt.getTime() - turnStart.getTime()
            : null,
          tools: turnTools,
          at: event.createdAt,
        });
        end();
        turnStart = null;
        break;
      case 'failed':
        push({
          kind: 'failed',
          id: event.id,
          message: text(data, 'message'),
          at: event.createdAt,
        });
        end();
        break;
      default: {
        const note = noteOf(event);
        if (note) push(note);
      }
    }
  }

  if (draft?.kind === 'message') {
    items.push({
      kind: 'agent',
      id: 'draft',
      text: draft.text,
      at: null,
      streaming: true,
    });
  } else if (draft?.kind === 'thought') {
    items.push({kind: 'thinking', id: 'draft', text: draft.text, since: last});
  }
  return items;
}

/** The permission questions the agent waits on, oldest first. */
export function openPermissions(
  items: readonly FeedItem[],
): Array<Extract<ActivityItem, {kind: 'permission'}>> {
  return items.flatMap(item =>
    item.kind === 'activity'
      ? item.items.filter(
          (a): a is Extract<ActivityItem, {kind: 'permission'}> =>
            a.kind === 'permission' && a.answer === null,
        )
      : [],
  );
}
