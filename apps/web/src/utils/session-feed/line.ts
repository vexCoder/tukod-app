// A session in one line, as a list row shows it: what it waits on you for,
// what its agent is doing, or what it said last.
import type {EventTone} from '@tukod/ui';
import type {SessionStatus} from '@/lib/api';
import {
  type ActivityItem,
  type FeedItem,
  openPermissions,
  type ToolKind,
} from './feed';

/** What a line is about, which its icon shows. `null` for words alone. */
export type LineMark =
  | ToolKind
  | 'asks'
  | 'thinking'
  | 'failed'
  | 'note'
  | null;

export interface SessionLine {
  tone: EventTone;
  mark: LineMark;
  text: string;
  /** A command after the words, in mono, like what it asks to run. */
  code?: string;
  /** Which line it is: a new one rolls in over the old. */
  id: string;
}

/**
 * The session's line. Waiting, it is what the agent asks to run. Otherwise
 * it is the latest thing worth a line: what failed, what needs the person,
 * what the agent is doing while it works, or else what it said last.
 */
export function lineOf(
  items: readonly FeedItem[],
  status: SessionStatus,
): SessionLine | null {
  const busy = status !== 'idle';
  if (status === 'waiting') {
    const asked = openPermissions(items).at(-1);
    return asked
      ? {
          tone: 'needs-you',
          mark: 'asks',
          text: 'Asks to run',
          code: asked.title,
          id: asked.id,
        }
      : {tone: 'needs-you', mark: 'asks', text: 'Waits for you', id: 'waits'};
  }
  for (const item of [...items].reverse()) {
    switch (item.kind) {
      case 'thinking':
        return {
          tone: 'working',
          mark: 'thinking',
          text: thinking(item.text),
          id: 'thinking',
        };
      case 'agent':
        return {
          tone: busy ? 'working' : 'quiet',
          mark: null,
          text: item.text,
          id: item.id,
        };
      case 'you':
      case 'board':
        if (busy) {
          return {
            tone: 'working',
            mark: 'thinking',
            text: 'Thinking…',
            id: `after-${item.id}`,
          };
        }
        continue;
      case 'activity': {
        const line = activityLine(item.items.at(-1), busy);
        if (line) return line;
        continue;
      }
    }
  }
  return null;
}

/** `Thinking · …` with what it thinks so far, if anything. */
function thinking(text: string): string {
  const said = text.trim();
  return said ? `Thinking · ${said}` : 'Thinking…';
}

/** The line a run of activity ends with, or `null` to look further back. */
function activityLine(
  last: ActivityItem | undefined,
  busy: boolean,
): SessionLine | null {
  switch (last?.kind) {
    case 'failed':
      return {tone: 'failed', mark: 'failed', text: last.message, id: last.id};
    case 'note':
      if (last.tone !== 'quiet') {
        return {
          tone: last.tone,
          mark: last.tone === 'failed' ? 'failed' : 'note',
          text: last.text,
          id: last.id,
        };
      }
      return busy
        ? {tone: 'working', mark: 'note', text: last.text, id: last.id}
        : null;
    case 'tool':
      return busy
        ? {
            tone: 'working',
            mark: last.tool,
            text: [last.verb, last.target].filter(Boolean).join(' '),
            id: last.id,
          }
        : null;
    case 'thought':
      return busy
        ? {
            tone: 'working',
            mark: 'thinking',
            text: thinking(last.text),
            id: last.id,
          }
        : null;
    default:
      return null;
  }
}

/** What the person first said in the session, which names a chat. `null` before they said anything. */
export function firstWords(items: readonly FeedItem[]): string | null {
  const first = items.find(item => item.kind === 'you');
  return first?.kind === 'you' ? first.text : null;
}
