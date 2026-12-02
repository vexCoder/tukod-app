// A work item's one line: what matters most about it now. What failed comes
// first, then what waits on the person, then what its agent is doing or did
// last. The board's cards and the work item's page both say it.
import type {BoardWorkItem, SessionEvent, SessionStatus} from '@/lib/api';
import {
  type ActivityItem,
  type FeedItem,
  feedOf,
  openPermissions,
  type ToolKind,
} from '@/utils/session-feed/feed';

/**
 * failed: something failed. needs-you: it waits on the person. working: its
 * agent is on a turn. quiet: what happened last.
 */
export type LineTone = 'failed' | 'needs-you' | 'working' | 'quiet';

export interface OneLine {
  tone: LineTone;
  /** What it is about, for its icon. */
  about:
    | 'refused'
    | 'loop'
    | 'move'
    | 'turn'
    | 'permission'
    | 'question'
    | 'tool'
    | 'thought'
    | 'message'
    | 'note';
  /** The tool, for a tool call. */
  tool?: ToolKind;
  /** Whose it is, like `Q2`, in mono before it. */
  of?: string;
  text: string;
  /** A command or path after it, in mono. */
  code?: string;
  /** The event it is from, so a new one rolls in over it. */
  id: string;
}

export interface OneLineInput {
  /** The work item's story, oldest first. */
  events: readonly SessionEvent[];
  /** What the agents of its sessions are doing. */
  statuses: readonly SessionStatus[];
}

/** A question the work item's agent asked, still open. */
export interface AskedQuestion {
  number: number;
  text: string;
  options: Array<{label: string; description: string | null}>;
  multiple: boolean;
  /** The session that asked it, which hears the answer. */
  sessionId: string;
  at: Date;
}

type Data = Record<string, unknown>;

const dataOf = (event: SessionEvent): Data => (event.data ?? {}) as Data;

const textOf = (data: Data, key: string): string => {
  const value = data[key];
  return typeof value === 'string' ? value : '';
};

/** What failed, and what clears it once it comes after. */
interface Failure extends OneLine {
  /**
   * board: a move the workflow refused, or an agent stuck, as the work
   * item's story says; a move or a new prompt clears it, as the board's own
   * failure does. turn: an agent's turn that failed; its end clears it too.
   */
  from: 'board' | 'turn';
}

/** The latest failure the story hasn't moved past, if any. */
function failureOf(events: readonly SessionEvent[]): OneLine | null {
  let failure: Failure | null = null;
  for (const event of events) {
    const data = dataOf(event);
    const line = {tone: 'failed' as const, id: event.id};
    switch (event.type) {
      case 'move_refused':
        failure = {
          ...line,
          from: 'board',
          about: 'refused',
          text: `Move to ${textOf(data, 'to')} refused: ${textOf(data, 'message')}`,
        };
        break;
      case 'turn_stuck':
        failure = {
          ...line,
          from: 'board',
          about: 'turn',
          text: `${textOf(data, 'agent') || 'Its agent'} got stuck: ${textOf(data, 'message')}`,
        };
        break;
      case 'failed':
        failure = {
          ...line,
          from: 'turn',
          about: 'turn',
          text: `Turn failed · ${textOf(data, 'message')}`,
        };
        break;
      case 'moved':
      case 'prompt':
        failure = null;
        break;
      case 'stop':
        if (failure?.from === 'turn') failure = null;
        break;
    }
  }
  if (failure === null) return null;
  const {from: _from, ...shown} = failure;
  return shown;
}

/** The questions its agent asked that aren't answered yet, oldest first. */
export function openQuestionsOf(
  events: readonly SessionEvent[],
): AskedQuestion[] {
  const open = new Map<number, AskedQuestion>();
  for (const event of events) {
    const data = dataOf(event);
    const number = data['number'];
    if (typeof number !== 'number') continue;
    if (event.type === 'question_asked') {
      const options = Array.isArray(data['options']) ? data['options'] : [];
      open.set(number, {
        number,
        text: textOf(data, 'text'),
        options: options.map(o => {
          const option = (o ?? {}) as Data;
          const description = option['description'];
          return {
            label: textOf(option, 'label'),
            description: typeof description === 'string' ? description : null,
          };
        }),
        multiple: data['multiple'] === true,
        sessionId: event.sessionId,
        at: event.createdAt,
      });
    } else if (event.type === 'question_answered') {
      open.delete(number);
    }
  }
  return [...open.values()];
}

/** The first line of what was said. */
function firstLine(text: string): string {
  return text.trim().split('\n')[0] ?? '';
}

/** An activity as a line, in the tone given. */
function activityLine(
  item: ActivityItem,
  tone: 'working' | 'quiet',
): OneLine | null {
  const base = {tone, id: item.id};
  switch (item.kind) {
    case 'thought':
      return {
        ...base,
        about: 'thought',
        text: tone === 'working' ? 'Thinking…' : 'Thought',
      };
    case 'tool':
      return item.verb
        ? {
            ...base,
            about: 'tool',
            tool: item.tool,
            text: item.verb,
            code: item.target,
          }
        : {...base, about: 'tool', tool: item.tool, text: item.target};
    case 'plan':
      return {
        ...base,
        about: 'note',
        text: `Plan · ${item.steps.filter(s => s.state === 'done').length}/${item.steps.length}`,
      };
    case 'end':
      return {...base, about: 'note', text: item.stopped ? 'Stopped' : 'Done'};
    case 'note':
      return {...base, about: 'note', text: item.text};
    case 'permission':
    case 'failed':
      return null;
  }
}

/** The last thing in the story worth a line: what was said, or done. */
function latestOf(
  items: readonly FeedItem[],
  tone: 'working' | 'quiet',
): OneLine | null {
  for (const item of [...items].reverse()) {
    switch (item.kind) {
      case 'agent':
        if (item.text.trim() === '') continue;
        return {
          tone,
          about: 'message',
          text: firstLine(item.text),
          id: item.id,
        };
      case 'thinking':
        return {tone, about: 'thought', text: 'Thinking…', id: item.id};
      case 'you':
      case 'board':
        if (tone === 'working') {
          return {tone, about: 'message', text: 'Working…', id: item.id};
        }
        continue;
      case 'activity':
        for (const activity of [...item.items].reverse()) {
          const line = activityLine(activity, tone);
          if (line) return line;
        }
        continue;
    }
  }
  return tone === 'working'
    ? {tone, about: 'message', text: 'Working…', id: 'working'}
    : null;
}

/** How many rounds a stopped loop went before the workflow held it, as the board counts its sends. */
export function roundsOf(
  item: Pick<BoardWorkItem, 'held' | 'sendCounts'>,
): number {
  return item.held === null ? 0 : (item.sendCounts[item.held.nodeId] ?? 0);
}

/** A move of the work item just refused, in its line's words. */
export interface Refused {
  text: string;
  /** Which refusal it is: a new one rolls in over the old. */
  id: string;
}

/**
 * The work item's line with what the board says of it: a move just refused
 * first; then a loop the workflow stopped, which waits on the person; then
 * what failed, the story's words before the board's; then its story's own
 * line.
 */
export function itemLineOf(
  item: Pick<BoardWorkItem, 'failure' | 'held' | 'sendCounts'>,
  line: OneLine | null,
  refused: Refused | null = null,
): OneLine | null {
  if (refused) {
    return {
      tone: 'failed',
      about: 'refused',
      text: refused.text,
      id: refused.id,
    };
  }
  if (item.held) {
    return {
      tone: 'needs-you',
      about: 'loop',
      text: `Stopped after ${roundsOf(item)} rounds`,
      id: `held-${item.held.at}`,
    };
  }
  if (line?.tone === 'failed' || item.failure === null) return line;
  return {
    tone: 'failed',
    about: 'move',
    text: item.failure.message,
    id: `failure-${new Date(item.failure.at).getTime()}`,
  };
}

/**
 * The work item's one line, by priority: what failed, then what needs the
 * person (a question its agent asks to run, then one it asked), then what
 * its agent is doing now, then what happened last. `null` for a story with
 * nothing in it.
 */
export function oneLineOf({events, statuses}: OneLineInput): OneLine | null {
  const failure = failureOf(events);
  if (failure) return failure;
  const items = feedOf(events);
  if (statuses.includes('waiting')) {
    const asked = openPermissions(items).at(-1);
    if (asked) {
      return {
        tone: 'needs-you',
        about: 'permission',
        text: 'Asks to run',
        code: asked.title,
        id: asked.id,
      };
    }
  }
  const question = openQuestionsOf(events)[0];
  if (question) {
    return {
      tone: 'needs-you',
      about: 'question',
      of: `Q${question.number}`,
      text: question.text,
      id: `q${question.number}`,
    };
  }
  const working = statuses.some(s => s !== 'idle');
  return latestOf(items, working ? 'working' : 'quiet');
}
