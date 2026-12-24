import {type Picture, picturesOf} from '@/utils/pictures/pictures';
import {type SentFile, sentFilesOf} from '@/utils/sent-files/sent-files';
// A session's log as a chat reads it: your messages, the board's, the
// agent's, and runs of activity between them (thoughts, tool calls, what the
// board did, how the turn ended), each one line. Events that say nothing to
// a person, like usage or settings, are left out.
import type {ColumnColor, SessionEvent, TextChunk} from '@/lib/api';
import {
  type CallIcon,
  type CallWords,
  type Deed,
  deedWords,
  failedWords,
  kindIcon,
  kindWords,
} from './call-words';
import {type DiffLine, diffLines, nearChanges} from './diff';
import {prettyJson} from './json';
import {ownDetail, ownIcon, ownWords} from './own-tools';
import {saidIn} from './said';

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

/** A column as an event names it, with its colour when the event says. */
export interface ColumnRef {
  name: string;
  color: ColumnColor | null;
}

/** What a board's note shows beyond its words, for the events that say more. */
export type NoteShows =
  /** A move, or a refused one: from one column to another. */
  | {kind: 'move'; from: ColumnRef; to: ColumnRef}
  /** A check that ran: its command, how it ended, and what it printed. */
  | {
      kind: 'check';
      command: string;
      exitCode: number | null;
      timedOut: boolean;
      output: string;
    }
  /** A question its agent asked, and its answer once it has one. */
  | {
      kind: 'asked';
      /** The task it is on, when the event says. */
      taskId: string | null;
      number: number;
      question: string;
      answer: string | null;
    }
  /** A test case its agent marked: passed or failed, with its note. */
  | {kind: 'marked'; number: number; passed: boolean; note: string | null};

/** What a call ran, read, wrote or gave, by how it is drawn. */
export type CallOpens =
  /** A command and what it printed. */
  | {kind: 'command'; command: string; output: string; json: boolean}
  /** Lines of a file, from one of them on. */
  | {kind: 'file'; path: string; text: string; from: number}
  /** The lines it changed in each file; `null` for lines left out between. */
  | {
      kind: 'changes';
      files: Array<{path: string; lines: Array<DiffLine | null>}>;
    }
  | {kind: 'json'; text: string}
  /** Text as it came, like the files a search found. */
  | {kind: 'plain'; text: string}
  | {kind: 'markdown'; text: string};

export type ActivityItem =
  | {kind: 'thought'; id: string; text: string; ms: number | null; at: Date}
  | {
      kind: 'tool';
      id: string;
      tool: ToolKind;
      icon: CallIcon;
      /** What its line says; for a command, the command itself. */
      words: CallWords;
      status: 'running' | 'done' | 'failed';
      /** The person said no to it, so it never ran. */
      refused?: true;
      /** What its line opens to; nothing for one that says all it did. */
      opens?: CallOpens;
      /** The lines its edits added and removed, for a call that edits. */
      diff?: {added: number; removed: number};
      /** What it does, in the agent's own words. */
      says?: string;
      /** The tool of tukod's it calls, like `add_label`. */
      own?: string;
      /** The files it reads or edits. */
      files?: string[];
      at: Date;
      /** When it was done, or failed. */
      endedAt?: Date;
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
      /** Stopped only for the person's comment, which the agent then read and went on. */
      interrupted?: boolean;
      ms: number | null;
      tools: number;
      at: Date;
    }
  | {kind: 'failed'; id: string; message: string; at: Date}
  | {
      kind: 'note';
      id: string;
      tone: 'failed' | 'needs-you' | 'quiet';
      /** It in words, as a list row's line says it. */
      text: string;
      at: Date;
      shows?: NoteShows;
    };

/** One of the person's answers to an agent's questions, as a message tells it. */
export interface ToldAnswer {
  question: string;
  /** `null` for one skipped for now. */
  answer: string | null;
  /** What it was before, when this changes it. */
  was?: string;
}

export type FeedItem =
  | {
      kind: 'you';
      id: string;
      /** What it said; what its agent read, when it is answers. */
      text: string;
      /** The answers it told, when that is what it is. */
      answers?: ToldAnswer[];
      where: string | null;
      at: Date;
      /** The pictures sent with it, if any. */
      images?: Picture[];
      /** The other files sent with it, if any. */
      files?: SentFile[];
    }
  /** What the workflow told the agent, with who it shows as from. */
  | {
      kind: 'board';
      id: string;
      text: string;
      from: string;
      at: Date;
      images?: Picture[];
      /** The other files sent with it, if any. */
      files?: SentFile[];
    }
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

const KINDS: ReadonlySet<string> = new Set<ToolKind>([
  'read',
  'edit',
  'delete',
  'move',
  'search',
  'execute',
  'think',
  'fetch',
  'switch_mode',
  'other',
]);

/** A file's text before and after an edit; `null` before for a new file. */
interface FileEdit {
  oldText: string | null;
  newText: string;
}

interface ToolState {
  id: string;
  title: string;
  kind: ToolKind;
  status: string;
  input: Data;
  paths: string[];
  output: string;
  /** Its edits, the latest per file, each in its parts. */
  edits: Record<string, FileEdit[]>;
  refused: boolean;
  /** What the agent's profile read out of its updates so far. */
  reading: ToolReading;
  at: Date;
  endedAt: Date | null;
}

/**
 * What a tool call says in the fields every agent shares, which its events
 * carry as `reading`. See infra-agent's ToolReading.
 */
interface ToolReading {
  ownTool?: string;
  command?: string;
  description?: string;
  deed?: Deed;
  file?: {path: string; text: string; from: number; part: boolean};
  output?: string;
}

/** The edits a tool call's content carries, by file. */
function editsOf(data: Data): Record<string, FileEdit[]> {
  const content = Array.isArray(data['content']) ? data['content'] : [];
  const edits: Record<string, FileEdit[]> = {};
  for (const part of content) {
    const item = (part ?? {}) as Data;
    if (item['type'] !== 'diff' || typeof item['path'] !== 'string') continue;
    const oldText = item['oldText'];
    // One update can change a file in several places.
    (edits[item['path']] ??= []).push({
      oldText: typeof oldText === 'string' ? oldText : null,
      newText: text(item, 'newText'),
    });
  }
  return edits;
}

/** The lines the edits changed in each file, in its parts. */
function changesOf(edits: Record<string, FileEdit[]>) {
  return Object.entries(edits).map(([path, parts]) => ({
    path,
    parts: parts.map(({oldText, newText}) => diffLines(oldText ?? '', newText)),
  }));
}

/** What a call's line says, and what stands for it. */
function saysOf(state: ToolState, command: string) {
  const {kind, input, reading, title} = state;
  const [path] = state.paths;
  if (reading.ownTool !== undefined) {
    return {
      words: ownWords(reading.ownTool, input),
      icon: ownIcon(reading.ownTool),
    };
  }
  const deed = reading.deed && deedWords(reading.deed, input, path);
  if (deed) return deed;
  const words = kindWords(kind, {
    command,
    query: text(input, 'pattern') || text(input, 'query'),
    url: text(input, 'url'),
    path,
    title,
  });
  const {file} = reading;
  if (file?.part) {
    const last =
      file.from + file.text.replace(/\n$/, '').split('\n').length - 1;
    words.about = `lines ${file.from}–${last}`;
  }
  return {words, icon: kindIcon(kind)};
}

/** What a call opens to. `null` for one whose line says all it did. */
function opensOf(
  state: ToolState,
  command: string,
  changes: ReturnType<typeof changesOf>,
): CallOpens | null {
  const {kind, reading, output, refused, input} = state;
  const failed = state.status === 'failed';
  if (kind === 'execute') {
    const gave = refused ? '' : output;
    const json = prettyJson(gave);
    return {
      kind: 'command',
      command: command || state.title,
      output: json ?? gave,
      json: json !== null,
    };
  }
  if (refused) return null;
  // What went wrong comes before what it would have done.
  if (failed) {
    if (output === '') return null;
    // tukod's own say it in words, not as a program prints it.
    const as = reading.ownTool === undefined ? 'plain' : 'markdown';
    return {kind: as, text: output};
  }
  if (changes.length > 0) {
    return {
      kind: 'changes',
      files: changes.map(({path, parts}) => ({
        path,
        lines: parts.flatMap((lines, at) => [
          ...(at === 0 ? [] : [null]),
          ...nearChanges(lines),
        ]),
      })),
    };
  }
  if (reading.file) {
    const {path, text: read, from} = reading.file;
    return {kind: 'file', path, text: read.replace(/\n$/, ''), from};
  }
  const said =
    reading.ownTool === undefined
      ? output
      : ownDetail(reading.ownTool, input, output);
  if (said === '') return null;
  const json = prettyJson(said);
  if (json !== null) return {kind: 'json', text: json};
  return kind === 'search'
    ? {kind: 'plain', text: said}
    : {kind: 'markdown', text: said};
}

/** What a tool call did, to what, and what it opens to. */
function toolLine(state: ToolState): ActivityItem {
  const {kind, input, reading, refused} = state;
  const command = reading.command ?? text(input, 'command');
  const changes = changesOf(state.edits);
  const lines = changes.flatMap(({parts}) => parts.flat());
  const {words, icon} = saysOf(state, command);
  const failed = state.status === 'failed';
  const opens = opensOf(state, command, changes);
  const says = reading.ownTool === undefined ? reading.description : undefined;
  return {
    kind: 'tool',
    id: state.id,
    tool: kind,
    icon: refused ? 'no' : icon,
    words: failed && !refused ? failedWords(words) : words,
    status:
      failed || refused
        ? 'failed'
        : state.status === 'completed'
          ? 'done'
          : 'running',
    ...(refused && {refused: true as const}),
    ...(opens && {opens}),
    ...(changes.length > 0 &&
      !failed && {
        diff: {
          added: lines.filter(line => line.kind === 'add').length,
          removed: lines.filter(line => line.kind === 'remove').length,
        },
      }),
    ...(says !== undefined && {says}),
    ...(reading.ownTool !== undefined && {own: reading.ownTool}),
    ...((kind === 'edit' || kind === 'read') && {
      files: changes.length > 0 ? changes.map(c => c.path) : state.paths,
    }),
    at: state.at,
    ...(state.endedAt && {endedAt: state.endedAt}),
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

/**
 * The columns a move or a refused one went between, with their colours
 * when the event says them. `undefined` for an event that names none.
 */
function moveOf(data: Data): NoteShows | undefined {
  const from = text(data, 'from');
  const to = text(data, 'to');
  if (from === '' || to === '') return undefined;
  const colors = (data['colors'] ?? {}) as Data;
  const colorOf = (end: string): ColumnColor | null => {
    const color = text(colors, end);
    return COLORS.has(color) ? (color as ColumnColor) : null;
  };
  return {
    kind: 'move',
    from: {name: from, color: colorOf('from')},
    to: {name: to, color: colorOf('to')},
  };
}

/** The answers a message told, as its event or the queue keeps them. */
export function answersOf(told: unknown): ToldAnswer[] {
  if (!Array.isArray(told)) return [];
  return told.map(one => {
    const answer = (one ?? {}) as Data;
    const said = answer['answer'];
    const was = answer['was'];
    return {
      question: text(answer, 'question'),
      answer: typeof said === 'string' ? said : null,
      ...(typeof was === 'string' && {was}),
    };
  });
}

/** What the board or a check said about a work item, in a line. */
function noteOf(event: SessionEvent): ActivityItem | null {
  const data = (event.data ?? {}) as Data;
  const base = {id: event.id, at: event.createdAt};
  const shows = (value: NoteShows | undefined) => value && {shows: value};
  switch (event.type) {
    case 'moved':
      return {
        ...base,
        kind: 'note',
        tone: 'quiet',
        text: `Moved from ${text(data, 'from')} to ${text(data, 'to')}`,
        ...shows(moveOf(data)),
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
      const exitCode = data['exitCode'];
      return {
        ...base,
        kind: 'note',
        tone: passed ? 'quiet' : 'failed',
        text: passed
          ? `Check passed · ${text(data, 'command')}`
          : data['timedOut'] === true
            ? `Check took too long · ${text(data, 'command')}`
            : `Check failed · ${text(data, 'command')}, exit ${String(data['exitCode'])}`,
        shows: {
          kind: 'check',
          command: text(data, 'command'),
          exitCode: typeof exitCode === 'number' ? exitCode : null,
          timedOut: data['timedOut'] === true,
          output: text(data, 'output'),
        },
      };
    }
    case 'move_refused':
      return {
        ...base,
        kind: 'note',
        tone: 'failed',
        text: `Move to ${text(data, 'to')} refused: ${text(data, 'message')}`,
        ...shows(moveOf(data)),
      };
    case 'question_asked':
      return {
        ...base,
        kind: 'note',
        tone: 'needs-you',
        text: `Asked Q${String(data['number'])}: ${text(data, 'text')}`,
        ...(typeof data['number'] === 'number' && {
          shows: {
            kind: 'asked',
            taskId: text(data, 'taskId') || null,
            number: data['number'],
            question: text(data, 'text'),
            answer: null,
          },
        }),
      };
    case 'test_marked': {
      const number = data['number'];
      if (typeof number !== 'number') return null;
      const passed = data['status'] === 'passed';
      const note = text(data, 'note');
      return {
        ...base,
        kind: 'note',
        tone: 'quiet',
        text: `Marked T${number} ${passed ? '✓' : '✗'}`,
        shows: {kind: 'marked', number, passed, note: note || null},
      };
    }
    default:
      return null;
  }
}

/**
 * The chat's items from its saved events, oldest first, then the text
 * streaming in now, if any. While the agent works with nothing streaming
 * and no tool running, it is thinking.
 */
export function feedOf(
  events: readonly SessionEvent[],
  draft: TextChunk | null = null,
  working = false,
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
        // The workflow's prompts say who they show as from.
        const from = text((data['source'] ?? {}) as Data, 'from');
        const images = picturesOf(data);
        const files = sentFilesOf(data);
        const attached = {
          ...(images.length > 0 && {images}),
          ...(files.length > 0 && {files}),
        };
        if (from !== '') {
          items.push({
            kind: 'board',
            id: event.id,
            text: text(data, 'text'),
            from,
            at: event.createdAt,
            ...attached,
          });
          break;
        }
        const said = whereOf(text(data, 'context'));
        const answers = answersOf(data['answers']);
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
          text: saidIn(data),
          where,
          at: event.createdAt,
          ...(answers.length > 0 && {answers}),
          ...attached,
        });
        break;
      }
      // It shows with the question, wherever that was asked.
      case 'question_answered':
        answerIn(items, data);
        break;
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
        const reading = data['reading'] as ToolReading | undefined;
        const status = text(data, 'status') || old?.status || 'pending';
        const state: ToolState = {
          id: old?.id ?? event.id,
          title: text(data, 'title') || old?.title || id,
          kind: KINDS.has(kind) ? (kind as ToolKind) : (old?.kind ?? 'other'),
          status,
          input: (data['rawInput'] as Data | undefined) ?? old?.input ?? {},
          paths:
            locations.length > 0
              ? locations
                  .map(l => text((l ?? {}) as Data, 'path'))
                  .filter(Boolean)
              : (old?.paths ?? []),
          output: (reading?.output ?? outputOf(data)) || old?.output || '',
          edits: {...old?.edits, ...editsOf(data)},
          refused: old?.refused ?? false,
          reading: {
            ...old?.reading,
            ...reading,
            // An update may say what it does but not to what, said before.
            ...((old?.reading.deed || reading?.deed) && {
              deed: {
                ...old?.reading.deed,
                ...reading?.deed,
              } as Deed,
            }),
          },
          at: old?.at ?? event.createdAt,
          endedAt:
            old?.endedAt ??
            (status === 'completed' || status === 'failed'
              ? event.createdAt
              : null),
        };
        tools.set(id, state);
        if (!old) {
          turnTools += 1;
          push(toolLine(state));
        } else {
          // Replaces the line where it was, in whichever run it is in.
          replaceLine(items, state);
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
          ...(data['interrupted'] === true && {interrupted: true}),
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

  for (const [toolCallId, item] of asked) {
    const state = tools.get(toolCallId);
    if (item.answer !== 'reject' || !state) continue;
    // Its call's line says it, in place of one that failed.
    replaceLine(items, {...state, refused: true});
    for (const run of items) {
      if (run.kind === 'activity') {
        run.items = run.items.filter(line => line !== item);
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
  } else if (working && !toolRunning(items.at(-1))) {
    items.push({kind: 'thinking', id: 'working', text: '', since: last});
  }
  return items;
}

/** Draws a call again where its line is, in whichever run that is. */
function replaceLine(items: readonly FeedItem[], state: ToolState): void {
  for (const item of items) {
    if (item.kind !== 'activity') continue;
    const at = item.items.findIndex(
      line => line.kind === 'tool' && line.id === state.id,
    );
    if (at >= 0) item.items[at] = toolLine(state);
  }
}

/** Puts an answer with the question it is to: the last one asked by that number. */
function answerIn(items: readonly FeedItem[], data: Data): void {
  const taskId = text(data, 'taskId') || null;
  const asked = items
    .flatMap(item => (item.kind === 'activity' ? item.items : []))
    .map(item => (item.kind === 'note' ? item : null))
    .findLast(
      note =>
        note?.shows?.kind === 'asked' &&
        note.shows.taskId === taskId &&
        note.shows.number === data['number'],
    );
  if (asked?.shows?.kind !== 'asked') return;
  asked.shows.answer = text(data, 'answer');
  asked.tone = 'quiet';
}

/** A tool still runs at the end of this activity: its spinner shows the agent works. */
function toolRunning(item: FeedItem | undefined): boolean {
  return (
    item?.kind === 'activity' &&
    item.items.some(a => a.kind === 'tool' && a.status === 'running')
  );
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
