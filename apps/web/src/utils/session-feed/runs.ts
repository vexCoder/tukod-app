// What a chat shows of a feed: a turn's plain end goes unsaid, and calls to
// the same tool one after another read as one line with a count
// (design/tukod.figcraft, Chat — grouped tool calls).
import type {ActivityItem, FeedItem} from './feed';

type ToolCall = Extract<ActivityItem, {kind: 'tool'}>;

/** A run of calls to the same tool, one after another, shown as one line. */
export interface ToolRun {
  kind: 'run';
  id: string;
  tool: ToolCall['tool'];
  verb: string;
  target: string;
  /** The calls that worked, or still run, in order: what it counts. */
  calls: ToolCall[];
  /** One of them still runs: a spinner stands in for the check. */
  running: boolean;
}

/** One line of an activity: an event, or a run of calls to one tool. */
export type ActivityLine = ActivityItem | ToolRun;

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

/** Two calls say the same: the same tool, verb and what it worked on. */
const same = (a: ToolCall, b: ToolCall) =>
  a.tool === b.tool && a.verb === b.verb && a.target === b.target;

/**
 * An activity's lines, each run of two or more calls to the same tool one
 * line. A call that failed never hides in a run: it shows on its own right
 * after the calls that worked, and the run counts only those.
 */
export function runsOf(items: readonly ActivityItem[]): ActivityLine[] {
  const lines: ActivityLine[] = [];
  let run: ToolCall[] = [];
  let failed: ToolCall[] = [];
  const end = () => {
    if (run.length === 1) lines.push(run[0]!);
    if (run.length > 1) {
      const [first] = run as [ToolCall, ...ToolCall[]];
      lines.push({
        kind: 'run',
        id: `run-${first.id}`,
        tool: first.tool,
        verb: first.verb,
        target: first.target,
        calls: run,
        running: run.some(call => call.status === 'running'),
      });
    }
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
