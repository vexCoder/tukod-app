// What a chat shows of a feed: a turn's plain end goes unsaid, calls to the
// same tool one after another read as one line, and three or more calls in a
// row fold into one line that says what they did together.
import type {ActivityItem, FeedItem} from './feed';
import {type CallIcon, type CallWords, wordsText} from './call-words';
import {ownWordsFor} from './own-tools';

type ToolCall = Extract<ActivityItem, {kind: 'tool'}>;

/** A run of calls to the same tool, one after another, shown as one line. */
export interface ToolRun {
  kind: 'run';
  id: string;
  icon: CallIcon;
  words: CallWords;
  /** What they do, in the agent's own words, if one of them says. */
  says?: string;
  /** How many, when the words don't say it. */
  count: number | null;
  /** The calls that worked, or still run, in order. */
  calls: ToolCall[];
  /** One of them still runs: a spinner stands in for the check. */
  running: boolean;
  /** When the last one ended; `null` while they run. */
  at: Date | null;
}

/** Several calls in a row, and what came between them, folded into one line. */
export interface ToolFold {
  kind: 'fold';
  id: string;
  /** `Ran 10 commands, used 4 tools`, or `Running 3 commands, 1 tool`. */
  summary: string;
  running: boolean;
  /** What the newest of them does. */
  doing: string;
  /** From the first one's start to the last one's end; `null` while they run. */
  ms: number | null;
  /** When the last one ended; `null` while they run. */
  at: Date | null;
  lines: Array<ActivityItem | ToolRun>;
}

type Note = Extract<ActivityItem, {kind: 'note'}>;
export type Asked = Note & {
  shows: Extract<NonNullable<Note['shows']>, {kind: 'asked'}>;
};

/** Questions an agent asked one after another, as one line. */
export interface AskedFold {
  kind: 'asked';
  id: string;
  questions: Asked[];
  /** When the last was asked. */
  at: Date;
}

/** One line of an activity: an event, a run of calls to one tool, or a fold. */
export type ActivityLine = ActivityItem | ToolRun | ToolFold | AskedFold;

/** How many calls in a row fold. */
const FOLDS = 3;

/**
 * The feed as a chat shows it: a turn that ended as it should says nothing,
 * since the reply says so; one stopped, or that failed, keeps its line. An
 * activity left with nothing goes too.
 */
export function shownFeed(items: readonly FeedItem[]): FeedItem[] {
  return items.flatMap((item): FeedItem[] => {
    if (item.kind !== 'activity') return [item];
    const kept = item.items.filter(
      line => !(line.kind === 'end' && !line.stopped),
    );
    return kept.length === 0 ? [] : [{...item, items: kept}];
  });
}

/** Two calls say the same: one tool of tukod's, or the same verb and what it worked on. */
const same = (a: ToolCall, b: ToolCall) =>
  a.own === undefined && b.own === undefined
    ? a.tool === b.tool &&
      a.says === b.says &&
      wordsText(a.words) === wordsText(b.words)
    : a.own === b.own;

/** When the last of the calls ended; `null` while one still runs. */
const endOf = (calls: readonly ToolCall[]): Date | null =>
  calls.some(call => call.status === 'running')
    ? null
    : new Date(
        Math.max(...calls.map(call => (call.endedAt ?? call.at).getTime())),
      );

function runOf(calls: [ToolCall, ...ToolCall[]]): ToolRun {
  const [first] = calls;
  const words =
    first.own === undefined
      ? first.words
      : ownWordsFor(
          first.own,
          calls.map(call => call.words),
        );
  return {
    kind: 'run',
    id: `run-${first.id}`,
    icon: first.icon,
    words,
    ...(first.says !== undefined && {says: first.says}),
    count: first.own === undefined ? calls.length : null,
    calls,
    running: calls.some(call => call.status === 'running'),
    at: endOf(calls),
  };
}

/**
 * An activity's lines, each run of two or more calls to the same tool one
 * line. A call that failed never hides in a run: it shows on its own right
 * after the calls that worked, and the run counts only those.
 */
export function runsOf(
  items: readonly ActivityItem[],
): Array<ActivityItem | ToolRun> {
  const lines: Array<ActivityItem | ToolRun> = [];
  let run: ToolCall[] = [];
  let failed: ToolCall[] = [];
  const end = () => {
    if (run.length === 1) lines.push(run[0]!);
    if (run.length > 1) lines.push(runOf(run as [ToolCall, ...ToolCall[]]));
    lines.push(...failed);
    run = [];
    failed = [];
  };
  for (const item of items) {
    if (item.kind === 'tool' && (run.length === 0 || same(run[0]!, item))) {
      if (item.status === 'failed') {
        if (run.length === 0) lines.push(item);
        else failed.push(item);
      } else {
        run.push(item);
      }
      continue;
    }
    end();
    if (item.kind === 'tool' && item.status !== 'failed') run.push(item);
    else lines.push(item);
  }
  end();
  return lines;
}

/** What may come between calls without ending their fold: it folds with them. */
const between = (item: ActivityItem) =>
  item.kind === 'thought' ||
  item.kind === 'plan' ||
  (item.kind === 'permission' && item.answer === 'allow') ||
  (item.kind === 'note' && item.shows?.kind === 'marked');

/**
 * An activity's lines as a chat shows them: three or more calls in a row,
 * with what the agent thought between them, as one fold. One or two stay
 * lines of their own, and so does one that failed: it never hides in a fold.
 */
export function linesOf(all: readonly ActivityItem[]): ActivityLine[] {
  const items = askedOnce(all);
  const lines: ActivityLine[] = [];
  let group: ActivityItem[] = [];
  const end = () => {
    // What came after the last call isn't between calls.
    const last = group.findLastIndex(item => item.kind === 'tool');
    lines.push(...folded(group.slice(0, last + 1)));
    lines.push(...group.slice(last + 1));
    group = [];
  };
  for (const item of items) {
    if (item.kind === 'tool' || (group.length > 0 && between(item))) {
      group.push(item);
      continue;
    }
    end();
    const before = lines.at(-1);
    if (!isAsked(item)) lines.push(item);
    else if (before?.kind === 'asked') {
      before.questions.push(item);
      before.at = item.at;
    } else if (before?.kind === 'note' && isAsked(before)) {
      const id = `asked-${before.id}`;
      const questions = [before, item];
      lines[lines.length - 1] = {kind: 'asked', id, questions, at: item.at};
    } else lines.push(item);
  }
  end();
  return lines;
}

/** Whether a line still goes on. */
export const runs = (line: ActivityLine): boolean =>
  line.kind === 'tool'
    ? line.status === 'running'
    : (line.kind === 'run' || line.kind === 'fold') && line.running;

/** When a line last had something happen in it, as it says; never while it goes on. */
const endedAt = (line: ActivityLine): number => {
  if (runs(line)) return Infinity;
  const at = line.kind === 'tool' ? (line.endedAt ?? line.at) : line.at;
  return at?.getTime() ?? Infinity;
};

/**
 * Lines the newest first, also what each opens to, for an activity read from
 * the top. What ended last is the newest, whenever it began.
 */
export function newestFirst<Line extends ActivityLine>(
  lines: readonly Line[],
): Line[] {
  return [...lines]
    .reverse()
    .sort((a, b) => endedAt(b) - endedAt(a))
    .map((line): Line => {
      switch (line.kind) {
        case 'fold':
          return {...line, lines: newestFirst(line.lines)};
        case 'run':
          return {...line, calls: newestFirst(line.calls)};
        case 'asked':
          return {...line, questions: newestFirst(line.questions)};
        default:
          return line;
      }
    });
}

const isAsked = (item: ActivityItem): item is Asked =>
  item.kind === 'note' && item.shows?.kind === 'asked';

/** Without the calls that asked its questions: each question says it. */
function askedOnce(items: readonly ActivityItem[]): readonly ActivityItem[] {
  if (!items.some(isAsked)) return items;
  return items.filter(
    item =>
      !(
        item.kind === 'tool' &&
        item.own === 'ask_question' &&
        item.status === 'done'
      ),
  );
}

/** One group's lines: a fold and what stays out of it, or each on its own. */
function folded(group: readonly ActivityItem[]): ActivityLine[] {
  const calls = group.filter(
    (item): item is ToolCall =>
      item.kind === 'tool' && item.status !== 'failed',
  );
  if (calls.length < FOLDS) return runsOf(group);
  const failed = group.filter(
    item => item.kind === 'tool' && item.status === 'failed',
  );
  // The plan as it is now is worth seeing; the ones before it aren't.
  const plan = group.findLast(item => item.kind === 'plan');
  const inside = runsOf(
    group.filter(item => item.kind !== 'plan' && !failed.includes(item)),
  );
  const [only] = inside;
  return [
    // Nothing but one tool again and again: its line says that already.
    inside.length === 1 && only?.kind === 'run' ? only : foldOf(calls, inside),
    ...failed,
    ...(plan ? [plan] : []),
  ];
}

function foldOf(
  calls: readonly ToolCall[],
  lines: Array<ActivityItem | ToolRun>,
): ToolFold {
  const first = calls[0]!;
  const newest = calls.at(-1)!;
  const ended = endOf(calls);
  const running = ended === null;
  return {
    kind: 'fold',
    id: `fold-${first.id}`,
    summary: summaryOf(calls, running),
    running,
    doing: newest.says ?? wordsText(newest.words),
    ms: ended && ended.getTime() - first.at.getTime(),
    at: ended,
    lines,
  };
}

const counted = (n: number, thing: string) =>
  `${n} ${thing}${n === 1 ? '' : 's'}`;

type Kind = 'command' | 'read' | 'edit' | 'search' | 'web' | 'helper' | 'tool';

/** What a call counts as beside others. */
function kindOf({tool, icon}: ToolCall): Kind {
  if (tool === 'execute') return 'command';
  if (tool === 'read' || tool === 'edit') return tool;
  return icon === 'search' || icon === 'web' || icon === 'helper'
    ? icon
    : 'tool';
}

/** The files the calls were about, each once. */
const filesOf = (calls: readonly ToolCall[]) =>
  new Set(calls.flatMap(call => call.files ?? [wordsText(call.words)])).size;

/** What calls of a kind do, as they go on and once done, in the order it is said. */
const DID: ReadonlyArray<{
  kind: Kind;
  doing: string;
  did: string;
  to: (calls: readonly ToolCall[]) => string;
}> = [
  {
    kind: 'command',
    doing: 'running',
    did: 'ran',
    to: calls => counted(calls.length, 'command'),
  },
  {
    kind: 'read',
    doing: 'reading',
    did: 'read',
    to: calls => counted(filesOf(calls), 'file'),
  },
  {
    kind: 'edit',
    doing: 'editing',
    did: 'edited',
    to: calls => counted(filesOf(calls), 'file'),
  },
  {
    kind: 'search',
    doing: 'searching',
    did: 'searched',
    to: () => 'the files',
  },
  {kind: 'web', doing: 'searching', did: 'searched', to: () => 'the web'},
  {
    kind: 'helper',
    doing: 'asking',
    did: 'asked',
    to: ({length}) => (length === 1 ? 'a helper' : counted(length, 'helper')),
  },
  {
    kind: 'tool',
    doing: 'using',
    did: 'used',
    to: calls => counted(calls.length, 'tool'),
  },
];

/** What the calls did together: `Ran 6 commands, edited 2 files, searched the web`. */
export function summaryOf(
  calls: readonly ToolCall[],
  running: boolean,
): string {
  const said = DID.flatMap(({kind, doing, did, to}) => {
    const these = calls.filter(call => kindOf(call) === kind);
    if (these.length === 0) return [];
    return [`${running ? doing : did} ${to(these)}`];
  }).join(', ');
  return said.charAt(0).toUpperCase() + said.slice(1);
}
