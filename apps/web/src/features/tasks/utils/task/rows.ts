// A task's activity as its page tells it: one thing after another, the newest
// on top, and what still goes on above them all.
import type {Question} from '@/lib/api';
import type {ActivityView} from '@/stores/places';
import type {FeedItem} from '@/utils/session-feed/feed';
import {
  type ActivityLine,
  linesOf,
  newestFirst,
  runs,
} from '@/utils/session-feed/runs';
import type {ActivityEntry, StoryEvent} from './activity';
import {type AsksNow, stretchOf} from './asks';

type Of<Kind extends ActivityEntry['kind']> = Extract<
  ActivityEntry,
  {kind: Kind}
>;

/** What one row is of. */
export type RowOf =
  | Of<'said'>
  | Of<'sent'>
  | Of<'event'>
  /** Something an agent said, or says now. */
  | {
      kind: 'message';
      item: Extract<FeedItem, {kind: 'agent' | 'you' | 'board'}>;
      author: string;
      sessionId: string;
    }
  /** What an agent thinks now. */
  | {kind: 'thinking'; item: Extract<FeedItem, {kind: 'thinking'}>}
  /** Something an agent did, or several things as one. */
  | {kind: 'line'; line: ActivityLine}
  /** A question that has no answer yet, where it was asked. */
  | {kind: 'open'; question: Question; at: Date};

export interface Row {
  id: string;
  /** The views it is in, besides all of it. */
  in: ReadonlyArray<Exclude<ActivityView, 'all'>>;
  /** It goes on now, or waits on the person to go on. */
  now: boolean;
  /** Worth going up for: something said, asked, or that happened to the task. */
  news: boolean;
  of: RowOf;
}

const SAID = ['comments'] as const;
const DONE = ['work'] as const;
const BOTH = ['comments', 'work'] as const;

/** What stopped an agent, which the person may see to. */
const STOPS: ReadonlySet<StoryEvent['type']> = new Set([
  'stuck',
  'loop',
  'paused',
]);

/** A stretch's lines that say again what its task's story says right after it. */
function saidAgain(line: ActivityLine, next: StoryEvent | undefined): boolean {
  if (line.kind === 'failed') {
    return next?.type === 'stuck' && next.message === line.message;
  }
  return line.kind === 'end' && line.stopped && next?.type === 'paused';
}

/** An activity's lines, newest first, as rows. */
function rowsOfLines(
  lines: readonly ActivityLine[],
  /** The named agent they are of, like `Build`. */
  agent: string,
  works: boolean,
  now: AsksNow,
): Row[] {
  return lines.flatMap((line): Row[] => {
    // Each that has no answer yet is a row of its own, to answer there.
    const asked =
      line.kind === 'asked'
        ? line.questions
        : line.kind === 'note' && line.shows?.kind === 'asked'
          ? [line]
          : [];
    const open = asked.map(({shows}) =>
      shows?.kind === 'asked' && shows.answer === null && !now.readOnly
        ? now.questions.find(
            q =>
              q.number === shows.number &&
              (shows.taskId === null || shows.taskId === q.taskId),
          )
        : undefined,
    );
    if (open.some(Boolean)) {
      return asked.map((one, at): Row => {
        const question = open[at];
        return {
          id: one.id,
          in: question ? BOTH : DONE,
          now: false,
          news: true,
          of: question
            ? {kind: 'open', question, at: one.at}
            : {kind: 'line', line: one},
        };
      });
    }
    if (line.kind === 'failed') {
      return [
        {
          id: line.id,
          in: BOTH,
          now: false,
          news: true,
          of: {
            kind: 'event',
            id: line.id,
            at: line.at,
            event: {type: 'stuck', agent, message: line.message},
          },
        },
      ];
    }
    const waits = line.kind === 'permission' && line.answer === null;
    const goesOn = works && (runs(line) || waits);
    return [
      {
        id: line.id,
        in: goesOn ? BOTH : DONE,
        now: goesOn,
        news: waits,
        of: {kind: 'line', line},
      },
    ];
  });
}

/** An agent's stretch as rows, newest first. */
function rowsOfStretch(
  entry: Of<'agent'>,
  next: StoryEvent | undefined,
  works: boolean,
  now: AsksNow,
): Row[] {
  return stretchOf(entry, now)
    .reverse()
    .flatMap((item): Row[] => {
      if (item.kind === 'activity') {
        const lines = linesOf(item.items).filter(l => !saidAgain(l, next));
        return rowsOfLines(newestFirst(lines), entry.name, works, now);
      }
      // Its id is only its stretch's to know it by while it is being said.
      const id = `${entry.id} ${item.id}`;
      if (item.kind === 'thinking') {
        return [
          {id, in: BOTH, now: true, news: false, of: {kind: 'thinking', item}},
        ];
      }
      const {author, sessionId} = entry;
      const says = item.kind === 'agent' && item.streaming;
      return [
        {
          id,
          in: SAID,
          now: says,
          news: !says,
          of: {kind: 'message', item, author, sessionId},
        },
      ];
    });
}

/**
 * The activity's entries, oldest first, as its rows: the newest first, one by
 * one, under what goes on now. `working` are the sessions on a turn.
 */
export function rowsOf(
  entries: readonly ActivityEntry[],
  now: AsksNow,
  working: ReadonlySet<string>,
): Row[] {
  const rows: Row[] = [];
  entries.forEach((entry, at) => {
    switch (entry.kind) {
      case 'agent': {
        const next = entries[at + 1];
        rows.unshift(
          ...rowsOfStretch(
            entry,
            next?.kind === 'event' ? next.event : undefined,
            working.has(entry.sessionId),
            now,
          ),
        );
        break;
      }
      case 'said':
        rows.unshift({
          id: entry.id,
          in: SAID,
          now: false,
          news: true,
          of: entry,
        });
        break;
      case 'sent':
      case 'event':
        rows.unshift({
          id: entry.id,
          in:
            entry.kind === 'event' && STOPS.has(entry.event.type) ? BOTH : DONE,
          now: false,
          news: true,
          of: entry,
        });
    }
  });
  return [...rows.filter(row => row.now), ...rows.filter(row => !row.now)];
}

/** The rows a view shows. */
export const inView = (rows: readonly Row[], view: ActivityView): Row[] =>
  view === 'all' ? [...rows] : rows.filter(row => row.in.includes(view));
