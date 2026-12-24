import {type Picture, picturesOf} from '@/utils/pictures/pictures';
import {type SentFile, sentFilesOf} from '@/utils/sent-files/sent-files';
// A task's activity: everything logged for it, from every session that
// worked on it, as one story told in the chat's style, each part saying who
// it's from. Its named agents' sessions speak as `Build · Claude Code`; your
// comments as You; and the workflow's moves and messages as Workflow. The
// task's story (author `tukod`) holds the comments, the moves, and which work
// item was done when.
import type {ColumnColor, SessionEvent, TaskEvent, TextChunk} from '@/lib/api';
import {
  answersOf,
  type ColumnRef,
  type ToldAnswer,
} from '@/utils/session-feed/feed';
import {saidIn} from '@/utils/session-feed/said';

/** Who the task's story is from, as listEvents names it. */
export const STORY = 'tukod';

/** What in the story may be yours, and interrupt an agent. */
const YOURS: ReadonlySet<string> = new Set([
  'comment',
  'changes_requested',
  'moved',
  'kept_going',
]);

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
  /** A named agent was stopped, or told to wait, before it was through. */
  | {type: 'paused'; agent: string; message: string}
  /** The workflow ended a named agent's conversation: the next message starts a new one. */
  | {type: 'cleared'; agent: string}
  /** An agent started on a work item. */
  | {type: 'item_started'; number: number; title: string; agent: string}
  /** A work item is done, and what its agent says it did. */
  | {type: 'item_finished'; number: number; title: string; outcome: string}
  /** Anything else, in words. */
  | {type: 'note'; text: string};

export type ActivityEntry =
  /** Something said to its agents: your comment, or changes asked for. */
  | {
      kind: 'said';
      id: string;
      /** `You`, or whoever the prompt says it's from. */
      author: string;
      /** Yours, boxed as yours are. */
      mine: boolean;
      text: string;
      at: Date;
      /** It asks for changes to what was done. */
      asks?: boolean;
      /** The answers it told, when that is what it is: they show in place of its text. */
      answers?: ToldAnswer[];
      /** The pictures that went with it, if any. */
      images?: Picture[];
      /** The other files that went with it, if any. */
      files?: SentFile[];
    }
  /** What the workflow sent a named agent: a line on the rail that opens to all of it. */
  | {
      kind: 'sent';
      id: string;
      at: Date;
      /** The agent it went to, like `Reviewer`. */
      to: string;
      text: string;
      /** It is the first message to that agent since the workflow ended its conversation. */
      fresh: boolean;
      /** The pictures that went with it, if any. */
      images?: Picture[];
      /** The other files that went with it, if any. */
      files?: SentFile[];
    }
  /** A stretch of one named agent's session: what it said and did. */
  | {
      kind: 'agent';
      id: string;
      /** Like `Build · Claude Code`. */
      author: string;
      /** Like `Build`. */
      name: string;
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
        agent: textOf(data, 'agent') || 'Its agent',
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
        outcome: textOf(data, 'outcome'),
      };
    case 'work_stopped':
      return {
        type: 'paused',
        agent: textOf(data, 'agent') || 'Its agent',
        message: textOf(data, 'message'),
      };
    case 'kept_going':
      return {
        type: 'note',
        text: `You told ${textOf(data, 'agent') || 'it'} to continue`,
      };
    case 'archived':
      return {
        type: 'note',
        text: 'Archived, and its folder was deleted',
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
 * Your comment as it was passed on to the agent that answers it: it shows
 * already, as you said it. One a Send of the workflow made from it is the
 * workflow's own.
 */
function passedOn(data: Data): boolean {
  const source = (data['source'] ?? {}) as Data;
  const cause = (data['cause'] ?? {}) as Data;
  return (
    source['from'] === WORKFLOW &&
    source['nodeId'] === undefined &&
    // One that interrupts an agent's work goes on as that work.
    (cause['byPerson'] === true || cause['event'] === 'comment_added')
  );
}

/** When you last wrote to its agents: a comment, or changes asked for. */
export function lastWrote(events: readonly TaskEvent[]): Date | null {
  return (
    events.findLast(
      event =>
        event.author === STORY &&
        (event.type === 'comment' ||
          (event.type === 'changes_requested' &&
            dataOf(event)['by'] !== 'agent')),
    )?.createdAt ?? null
  );
}

/** The agent that last started each work item, by the item's number. */
export function doersOf(
  events: readonly TaskEvent[],
): ReadonlyMap<number, string> {
  const doers = new Map<number, string>();
  for (const event of events) {
    if (event.type !== 'item_started') continue;
    const data = dataOf(event);
    const agent = textOf(data, 'agent');
    if (agent !== '') doers.set(numberOf(data, 'number'), agent);
  }
  return doers;
}

/**
 * The task's activity from its events, oldest first: comments as messages,
 * what the workflow sent, its moves on the rail, and each stretch of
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
  /** The named agents whose conversation the workflow ended: the next message starts a new one. */
  const cleared = new Set<string>();
  /** The stretch each tool call is in, by its session and its id. */
  const calls = new Map<string, SessionEvent[]>();
  /** Where each session's last turn was stopped, until you do or it is told something. */
  const stops = new Map<string, {run: SessionEvent[]; at: number}>();
  for (const event of events) {
    const data = dataOf(event);
    if (event.author === STORY) {
      // It was stopped before this, so not for it.
      if (YOURS.has(event.type)) stops.clear();
      if (event.type === 'comment') {
        entries.push({
          kind: 'said',
          id: event.id,
          author: 'You',
          mine: true,
          text: textOf(data, 'text'),
          at: event.createdAt,
          ...attachedTo(data),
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
      const stop = stops.get(event.sessionId);
      stops.delete(event.sessionId);
      const from = textOf((data['source'] ?? {}) as Data, 'from');
      const said = {
        id: event.id,
        text: from === '' ? saidIn(data) : textOf(data, 'text'),
        at: event.createdAt,
        ...attachedTo(data),
      };
      const answers = answersOf(data['answers']);
      const fresh = from === WORKFLOW && cleared.delete(event.author);
      if (passedOn(data)) {
        if (stop) stoppedToRead(stop);
        continue;
      }
      entries.push(
        from === WORKFLOW
          ? {kind: 'sent', to: event.author, fresh, ...said}
          : {
              kind: 'said',
              author: from || 'You',
              mine: from === '',
              ...(answers.length > 0 && {answers}),
              ...said,
            },
      );
      continue;
    }
    // What became of a tool call goes with the call, wherever that is: a
    // tool of tukod's puts something on the rail before it is done.
    const callId = textOf(data, 'toolCallId');
    const call = `${event.sessionId} ${callId}`;
    const inCall = callId === '' ? undefined : calls.get(call);
    if (inCall) {
      inCall.push(event);
      continue;
    }
    const last = entries.at(-1);
    let run: SessionEvent[];
    if (last?.kind === 'agent' && last.sessionId === event.sessionId) {
      run = last.events;
      run.push(event);
    } else {
      run = [event];
      entries.push({
        kind: 'agent',
        id: `run-${event.id}`,
        author: named(event.author, event.sessionId),
        name: event.author,
        sessionId: event.sessionId,
        events: run,
        draft: null,
      });
    }
    if (callId !== '') calls.set(call, run);
    if (event.type === 'stop' && data['stopReason'] === 'cancelled') {
      stops.set(event.sessionId, {run, at: run.length - 1});
    }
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
        name: draft.author,
        sessionId: draft.sessionId,
        events: [],
        draft: draft.chunk,
      });
    }
  }
  return entries;
}

/** Its turn was stopped only to read your comment, so its end says that. */
function stoppedToRead({run, at}: {run: SessionEvent[]; at: number}): void {
  const stop = run[at]!;
  run[at] = {...stop, data: {...dataOf(stop), interrupted: true}};
}

/** The pictures and files an event carried, as an entry keeps them: left out if none. */
function attachedTo(data: Record<string, unknown>): {
  images?: Picture[];
  files?: SentFile[];
} {
  const images = picturesOf(data);
  const files = sentFilesOf(data);
  return {
    ...(images.length > 0 && {images}),
    ...(files.length > 0 && {files}),
  };
}
