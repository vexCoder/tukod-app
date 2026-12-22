import {type Picture, picturesOf} from '@/utils/pictures/pictures';
// A task's activity: everything logged for it, from every session that
// worked on it, as one story told in the chat's style, each part saying who
// it's from. Its named agents' sessions speak as `Build · Claude Code`; your
// comments as You; and the workflow's moves and messages as Workflow. The
// task's story (author `tukod`) holds the comments, the moves, and which work
// item was done when.
import type {ColumnColor, SessionEvent, TaskEvent, TextChunk} from '@/lib/api';
import type {ColumnRef} from '@/utils/session-feed/feed';

/** Who the task's story is from, as listEvents names it. */
export const STORY = 'tukod';

/** Who a prompt a Send of the workflow sent is from. */
const WORKFLOW = 'Workflow';

/** What happened to it, on the rail between what was said. */
export type StoryEvent =
  /** It moved, by you, one of its agents or the workflow. */
  | {type: 'moved'; by: string; from: ColumnRef | null; to: ColumnRef}
  /** A move the workflow refused. */
  | {type: 'refused'; by: string; to: string; message: string}
  /** A named agent's turn ended stuck. */
  | {type: 'stuck'; agent: string; message: string}
  /** The workflow stopped a loop, waiting for you. */
  | {type: 'loop'; agent: string; rounds: number}
  /** The workflow ended a named agent's conversation: its next Send starts a new one. */
  | {type: 'cleared'; agent: string}
  /** An agent started on a work item. */
  | {type: 'item_started'; number: number; title: string; agent: string}
  /** A work item is done. */
  | {type: 'item_finished'; number: number; title: string}
  /** Anything else, in words. */
  | {type: 'note'; tone: 'failed' | 'needs-you' | 'quiet'; text: string};

export type ActivityEntry =
  /** Something said to its agents: your comment, or what the workflow sent. */
  | {
      kind: 'said';
      id: string;
      /** `You`, `Workflow`, or whoever the prompt says it's from. */
      author: string;
      /** Yours, boxed as yours are. */
      mine: boolean;
      text: string;
      at: Date;
      /** It asks for changes to what was done. */
      asks?: boolean;
      /** What a Send of the workflow sent: the named agent it went to, like `Reviewer`. */
      to?: string;
      /** It is the first Send to that agent since the workflow cleared its session: a new conversation. */
      fresh?: boolean;
      /** The pictures that went with it, if any. */
      images?: Picture[];
    }
  /** A stretch of one named agent's session: what it said and did. */
  | {
      kind: 'agent';
      id: string;
      /** Like `Build · Claude Code`. */
      author: string;
      sessionId: string;
      events: SessionEvent[];
      /** What it is saying now, streaming in. */
      draft: TextChunk | null;
    }
  | {kind: 'event'; id: string; at: Date; event: StoryEvent};

/** One named agent's session, as its stream tells it now. */
export interface LiveSession {
  sessionId: string;
  /** Its named agent, like `Build`. */
  author: string;
  events: readonly SessionEvent[];
  draft: TextChunk | null;
}

type Data = Record<string, unknown>;

const dataOf = (event: SessionEvent): Data => (event.data ?? {}) as Data;

const textOf = (data: Data, key: string): string => {
  const value = data[key];
  return typeof value === 'string' ? value : '';
};

const COLORS: ReadonlySet<string> = new Set<ColumnColor>([
  'gray',
  'red',
  'orange',
  'amber',
  'green',
  'teal',
  'blue',
  'indigo',
  'purple',
  'pink',
]);

const numberOf = (data: Data, key: string): number => {
  const value = data[key];
  return typeof value === 'number' ? value : 0;
};

/** Who moved it, or tried to: you, one of its agents by name, or the workflow. */
function moverOf(data: Data): string {
  if (data['by'] === 'person') return 'You';
  return data['by'] === 'agent'
    ? textOf(data, 'agent') || 'An agent'
    : 'Workflow';
}

/**
 * What the task's sessions logged, from listEvents, with what their
 * streams told since: each event once, in the order they happened.
 */
export function mergedEvents(
  listed: readonly TaskEvent[],
  live: readonly LiveSession[],
): TaskEvent[] {
  const byId = new Map<string, TaskEvent>();
  for (const event of listed) byId.set(event.id, event);
  for (const session of live) {
    for (const event of session.events) {
      if (!byId.has(event.id)) {
        byId.set(event.id, {...event, author: session.author});
      }
    }
  }
  return [...byId.values()]
    .map((event, at) => ({event, at}))
    .sort(
      (a, b) =>
        a.event.createdAt.getTime() - b.event.createdAt.getTime() ||
        a.at - b.at,
    )
    .map(({event}) => event);
}

/** A column a move names, with its colour when the event says it. */
function columnOf(data: Data, end: 'from' | 'to'): ColumnRef | null {
  const name = textOf(data, end);
  if (name === '') return null;
  const color = textOf((data['colors'] ?? {}) as Data, end);
  return {name, color: COLORS.has(color) ? (color as ColumnColor) : null};
}

/** A story event on the rail, or `null` for one the activity doesn't show. */
function storyEventOf(event: SessionEvent): StoryEvent | null {
  const data = dataOf(event);
  switch (event.type) {
    case 'moved': {
      const to = columnOf(data, 'to');
      return (
        to && {
          type: 'moved',
          by: moverOf(data),
          from: columnOf(data, 'from'),
          to,
        }
      );
    }
    case 'move_refused':
      return {
        type: 'refused',
        by: moverOf(data),
        to: textOf(data, 'to'),
        message: textOf(data, 'message'),
      };
    case 'turn_stuck':
      return {
        type: 'stuck',
        agent: textOf(data, 'agent') || 'Its agent',
        message: textOf(data, 'message'),
      };
    case 'loop_stopped':
      return {
        type: 'loop',
        agent: textOf(data, 'agent') || 'its agent',
        rounds: numberOf(data, 'rounds'),
      };
    case 'session_cleared':
      return {type: 'cleared', agent: textOf(data, 'agent') || 'Its agent'};
    case 'item_started':
      return {
        type: 'item_started',
        number: numberOf(data, 'number'),
        title: textOf(data, 'title'),
        agent: textOf(data, 'agent') || 'Its agent',
      };
    case 'item_finished':
      return {
        type: 'item_finished',
        number: numberOf(data, 'number'),
        title: textOf(data, 'title'),
      };
    case 'work_refused':
      return {
        type: 'note',
        tone: 'failed',
        text: `Its work didn’t start: ${textOf(data, 'message')}`,
      };
    case 'work_stopped':
      return {
        type: 'note',
        tone: 'needs-you',
        text: textOf(data, 'message'),
      };
    case 'would_lose':
      return {
        type: 'note',
        tone: 'needs-you',
        text: `Not approved yet: ${textOf(data, 'message')}`,
      };
    case 'kept_going':
      return {type: 'note', tone: 'quiet', text: 'You told it to keep going'};
    case 'stopped_here':
      return {type: 'note', tone: 'quiet', text: 'You stopped it here'};
    case 'approved':
      return {
        type: 'note',
        tone: 'quiet',
        text: 'Approved, and its folder was deleted',
      };
    default:
      return null;
  }
}

/** What a request for changes says: each work item's, then the whole task's. */
function requestText(data: Data): string {
  const items = Array.isArray(data['items']) ? (data['items'] as Data[]) : [];
  return [
    ...items.map(
      item => `W${numberOf(item, 'number')}: ${textOf(item, 'text')}`,
    ),
    textOf(data, 'text'),
  ]
    .filter(part => part !== '')
    .join('\n\n');
}

/**
 * The task's activity from its events, oldest first: comments and what
 * the workflow sent as messages, its moves on the rail, and each stretch of
 * a named agent's session between them, named with its coding agent (like
 * `Build · Claude Code`). What an agent says now streams in at the end of
 * its stretch.
 */
export function activityOf(
  events: readonly TaskEvent[],
  {
    profileOf = () => null,
    draft = null,
  }: {
    /** The coding agent a session runs, like `Claude Code`, if known. */
    profileOf?: (sessionId: string) => string | null;
    /** The text streaming in now, and whose. */
    draft?: {sessionId: string; author: string; chunk: TextChunk} | null;
  } = {},
): ActivityEntry[] {
  const entries: ActivityEntry[] = [];
  const named = (author: string, sessionId: string) => {
    const profile = profileOf(sessionId);
    return profile === null ? author : `${author} · ${profile}`;
  };
  /** The named agents the workflow cleared, whose next Send starts a new conversation. */
  const cleared = new Set<string>();
  for (const event of events) {
    const data = dataOf(event);
    if (event.author === STORY) {
      if (event.type === 'comment') {
        entries.push({
          kind: 'said',
          id: event.id,
          author: 'You',
          mine: true,
          text: textOf(data, 'text'),
          at: event.createdAt,
          ...withPictures(data),
        });
        continue;
      }
      if (event.type === 'changes_requested') {
        entries.push({
          kind: 'said',
          id: event.id,
          author: moverOf(data),
          mine: data['by'] !== 'agent',
          asks: true,
          text: requestText(data),
          at: event.createdAt,
        });
        continue;
      }
      const story = storyEventOf(event);
      if (story?.type === 'cleared') cleared.add(story.agent);
      if (story) {
        entries.push({
          kind: 'event',
          id: event.id,
          at: event.createdAt,
          event: story,
        });
      }
      continue;
    }
    if (event.type === 'prompt') {
      const from = textOf((data['source'] ?? {}) as Data, 'from');
      const sent = from === WORKFLOW;
      entries.push({
        kind: 'said',
        id: event.id,
        author: from || 'You',
        mine: from === '',
        text: textOf(data, 'text'),
        at: event.createdAt,
        ...withPictures(data),
        ...(sent && {to: event.author, fresh: cleared.has(event.author)}),
      });
      if (sent) cleared.delete(event.author);
      continue;
    }
    const last = entries.at(-1);
    if (last?.kind === 'agent' && last.sessionId === event.sessionId) {
      last.events.push(event);
      continue;
    }
    entries.push({
      kind: 'agent',
      id: `run-${event.id}`,
      author: named(event.author, event.sessionId),
      sessionId: event.sessionId,
      events: [event],
      draft: null,
    });
  }
  if (draft) {
    const last = entries.at(-1);
    if (last?.kind === 'agent' && last.sessionId === draft.sessionId) {
      last.draft = draft.chunk;
    } else {
      entries.push({
        kind: 'agent',
        id: `draft-${draft.sessionId}`,
        author: named(draft.author, draft.sessionId),
        sessionId: draft.sessionId,
        events: [],
        draft: draft.chunk,
      });
    }
  }
  return entries;
}

/** The pictures an event carried, as an entry keeps them: left out if none. */
function withPictures(data: Record<string, unknown>): {images?: Picture[]} {
  const images = picturesOf(data);
  return images.length > 0 ? {images} : {};
}
