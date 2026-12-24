// What tukod's own tools do, in words: a line in the chat says "Added label
// auth" for a call of add_label, and "Added 14 labels" for fourteen in a row; and
// what a call opens to: what the agent wrote with it, or read.
import {type CallIcon, type CallWords, wordsText} from './call-words';

type Input = Readonly<Record<string, unknown>>;

interface Words {
  one: (input: Input) => CallWords;
  /** Several in a row; without it, `one` says it for each of them. */
  many?: (count: number) => string;
  /** It can be done to the same thing again, which is no more things for it. */
  again?: true;
  icon: CallIcon;
  /** What the agent wrote with it, by the names in its input. */
  wrote?: readonly string[];
  /** What it gave is worth reading: it reads something. */
  reads?: true;
}

/** A part of what a call was given, as text; empty when it wasn't. */
const at = (input: Input, key: string): string => {
  const value = input[key];
  return typeof value === 'string' || typeof value === 'number'
    ? String(value).trim()
    : '';
};

const says = (verb: string) => (): CallWords => ({verb});

/** `verb` with what it was, like `Added label` auth; without a name, `Added a label`. */
const named =
  (verb: string, thing: string, key: string) =>
  (input: Input): CallWords =>
    at(input, key) === ''
      ? {verb: `${verb} a ${thing}`}
      : {verb: `${verb} ${thing}`, target: at(input, key)};

/** `verb` with what is known by a number, like `Changed` W3. */
const numbered =
  (verb: string, letter: string, other: string, key = 'number') =>
  (input: Input): CallWords =>
    at(input, key) === ''
      ? {verb: `${verb} ${other}`}
      : {verb, ref: `${letter}${at(input, key)}`};

const count = (verb: string, things: string) => (n: number) =>
  `${verb} ${n} ${things}`;

const task = (verb: string) => numbered(verb, '', 'the task', 'task');

/** Changes to a part of a workflow, by the workflow's name. */
const stepIn = (verb: string, thing: string) => (input: Input) =>
  at(input, 'workflow') === ''
    ? {verb: `${verb} ${thing}`}
    : {verb: `${verb} ${thing} in`, target: at(input, 'workflow')};

/** A test case with its work item, like `Changed` T2 of W1. */
const testCase = (verb: string) => (input: Input) => {
  const item = at(input, 'item');
  return {
    ...numbered(verb, 'T', 'a test case')(input),
    ...(item && {about: `of W${item}`}),
  };
};

/** A version of a file, like `Added version` UAT `of keys/local.pem`. */
const version = (verb: string, key: string) => (input: Input) => ({
  ...named(verb, 'version', key)(input),
  ...(at(input, 'path') && {about: `of ${at(input, 'path')}`}),
});

const WORDS: Readonly<Record<string, Words>> = {
  get_board: {icon: 'see', reads: true, one: says('Read the board')},
  list_tasks: {icon: 'see', reads: true, one: says('Read the list of tasks')},
  get_task: {
    icon: 'see',
    reads: true,
    one: task('Read'),
    many: count('Read', 'tasks'),
    again: true,
  },
  create_task: {
    icon: 'add',
    wrote: ['overview', 'goal', 'scope', 'left_out'],
    one: named('Created', 'task', 'title'),
    many: count('Created', 'tasks'),
  },
  update_task: {
    icon: 'change',
    wrote: ['title', 'overview', 'goal', 'scope', 'left_out'],
    one: task('Changed'),
    many: count('Changed', 'tasks'),
    again: true,
  },
  move_task: {
    icon: 'move',
    one: input => {
      const what = at(input, 'task') || 'the task';
      const to = at(input, 'to');
      return to === ''
        ? task('Moved')(input)
        : {verb: `Moved ${what} to`, target: to};
    },
    many: count('Moved', 'tasks'),
  },
  archive_task: {
    icon: 'archive',
    one: task('Archived'),
    many: count('Archived', 'tasks'),
  },
  comment_on_task: {
    icon: 'comment',
    wrote: ['text'],
    one: task('Commented on'),
    many: count('Left', 'comments'),
  },
  request_changes: {
    icon: 'change',
    wrote: ['text'],
    one: input => {
      const item = at(input, 'item') || at(input, 'number');
      return item === ''
        ? {verb: 'Asked for changes'}
        : {verb: 'Asked for changes to', ref: `W${item}`};
    },
    many: count('Asked for', 'changes'),
  },
  pause: {icon: 'pause', wrote: ['reason'], one: says('Paused its work')},
  resume: {icon: 'start', one: says('Went on with its work')},

  get_work_item: {
    icon: 'see',
    reads: true,
    one: numbered('Read', 'W', 'its work item'),
    many: count('Read', 'work items'),
    again: true,
  },
  get_work_item_events: {
    icon: 'see',
    reads: true,
    one: numbered('Read what happened in', 'W', 'a work item'),
    many: count('Read what happened in', 'work items'),
    again: true,
  },
  add_work_item: {
    icon: 'add',
    wrote: ['description'],
    one: named('Added', 'work item', 'title'),
    many: count('Added', 'work items'),
  },
  update_work_item: {
    icon: 'change',
    wrote: ['title', 'description'],
    one: numbered('Changed', 'W', 'a work item'),
    many: count('Changed', 'work items'),
    again: true,
  },
  remove_work_item: {
    icon: 'delete',
    one: numbered('Removed', 'W', 'a work item'),
    many: count('Removed', 'work items'),
  },
  start_work_item: {
    icon: 'start',
    one: numbered('Started', 'W', 'a work item'),
    many: count('Started', 'work items'),
  },
  finish_work_item: {
    icon: 'check',
    wrote: ['outcome'],
    one: numbered('Finished', 'W', 'its work item'),
    many: count('Finished', 'work items'),
  },

  add_test_case: {
    icon: 'add',
    wrote: ['text', 'expected'],
    one: named('Added', 'test case', 'text'),
    many: count('Added', 'test cases'),
  },
  update_test_case: {
    icon: 'change',
    wrote: ['text', 'expected'],
    one: testCase('Changed'),
    many: count('Changed', 'test cases'),
    again: true,
  },
  remove_test_case: {
    icon: 'delete',
    one: testCase('Removed'),
    many: count('Removed', 'test cases'),
  },
  set_test_result: {
    icon: 'test',
    wrote: ['note'],
    one: input => {
      const status = at(input, 'status');
      return {
        ...numbered('Marked', 'T', 'a test case')(input),
        ...(status && {target: status}),
        ...((status === 'passed' || status === 'failed') && {ended: status}),
      };
    },
    many: count('Marked', 'test cases'),
  },

  ask_question: {
    icon: 'ask',
    wrote: ['text'],
    one: says('Asked a question'),
    many: count('Asked', 'questions'),
  },
  answer_question: {
    icon: 'check',
    wrote: ['text'],
    one: numbered('Answered', 'Q', 'a question'),
    many: count('Answered', 'questions'),
  },
  change_question: {
    icon: 'change',
    wrote: ['text'],
    one: numbered('Changed', 'Q', 'a question'),
    many: count('Changed', 'questions'),
    again: true,
  },
  remove_question: {
    icon: 'delete',
    one: numbered('Removed', 'Q', 'a question'),
    many: count('Removed', 'questions'),
  },
  add_milestone: {
    icon: 'add',
    wrote: ['description'],
    one: named('Added', 'milestone', 'title'),
    many: count('Added', 'milestones'),
  },
  update_milestone: {
    icon: 'change',
    wrote: ['title', 'description'],
    one: numbered('Changed', 'M', 'a milestone'),
    many: count('Changed', 'milestones'),
    again: true,
  },
  add_goal: {
    icon: 'add',
    wrote: ['text', 'description'],
    one: named('Added', 'goal', 'text'),
    many: count('Added', 'goals'),
  },
  update_goal: {
    icon: 'change',
    wrote: ['text', 'description'],
    one: numbered('Changed', 'G', 'a goal'),
    many: count('Changed', 'goals'),
    again: true,
  },

  get_project_details: {
    icon: 'see',
    reads: true,
    one: says('Read the project’s details'),
  },
  set_fact: {
    icon: 'change',
    wrote: ['value'],
    one: named('Set', 'fact', 'key'),
    many: count('Set', 'facts'),
  },
  remove_fact: {
    icon: 'delete',
    one: named('Removed', 'fact', 'key'),
    many: count('Removed', 'facts'),
  },
  add_label: {
    icon: 'add',
    one: named('Added', 'label', 'name'),
    many: count('Added', 'labels'),
  },
  rename_label: {
    icon: 'change',
    one: input => ({
      ...named('Renamed', 'label', 'name')(input),
      ...(at(input, 'newName') && {about: `to ${at(input, 'newName')}`}),
    }),
    many: count('Renamed', 'labels'),
  },
  remove_label: {
    icon: 'delete',
    one: named('Removed', 'label', 'name'),
    many: count('Removed', 'labels'),
  },

  list_workflows: {
    icon: 'see',
    reads: true,
    one: says('Read the list of workflows'),
  },
  get_workflow: {
    icon: 'see',
    reads: true,
    one: named('Read', 'workflow', 'workflow'),
    many: count('Read', 'workflows'),
    again: true,
  },
  list_node_types: {
    icon: 'see',
    reads: true,
    one: says('Read the kinds of steps'),
  },
  create_workflow: {
    icon: 'add',
    one: named('Created', 'workflow', 'name'),
    many: count('Created', 'workflows'),
  },
  duplicate_workflow: {
    icon: 'add',
    one: named('Copied', 'workflow', 'workflow'),
    many: count('Copied', 'workflows'),
  },
  rename_workflow: {
    icon: 'change',
    one: named('Renamed', 'workflow', 'workflow'),
    many: count('Renamed', 'workflows'),
  },
  remove_workflow: {
    icon: 'delete',
    one: named('Removed', 'workflow', 'workflow'),
    many: count('Removed', 'workflows'),
  },
  add_column: {
    icon: 'add',
    one: named('Added', 'column', 'name'),
    many: count('Added', 'columns'),
  },
  update_column: {
    icon: 'change',
    one: named('Changed', 'column', 'column'),
    many: count('Changed', 'columns'),
    again: true,
  },
  remove_column: {
    icon: 'delete',
    one: named('Removed', 'column', 'column'),
    many: count('Removed', 'columns'),
  },
  add_named_agent: {
    icon: 'add',
    wrote: ['instructions'],
    one: named('Added', 'named agent', 'name'),
    many: count('Added', 'named agents'),
  },
  update_named_agent: {
    icon: 'change',
    wrote: ['instructions'],
    one: named('Changed', 'named agent', 'agent_name'),
    many: count('Changed', 'named agents'),
    again: true,
  },
  remove_named_agent: {
    icon: 'delete',
    one: named('Removed', 'named agent', 'agent_name'),
    many: count('Removed', 'named agents'),
  },
  add_node: {
    icon: 'add',
    wrote: ['config.text', 'config.command'],
    one: stepIn('Added', 'a step'),
    many: count('Added', 'steps'),
  },
  update_node: {
    icon: 'change',
    wrote: ['config.text', 'config.command'],
    one: stepIn('Changed', 'a step'),
    many: count('Changed', 'steps'),
  },
  remove_node: {
    icon: 'delete',
    one: stepIn('Removed', 'a step'),
    many: count('Removed', 'steps'),
  },
  add_wire: {
    icon: 'add',
    one: stepIn('Added', 'a line'),
    many: count('Added', 'lines'),
  },
  remove_wire: {
    icon: 'delete',
    one: stepIn('Removed', 'a line'),
    many: count('Removed', 'lines'),
  },

  list_envs: {icon: 'see', reads: true, one: says('Read the envs and files')},
  use_env: {
    icon: 'change',
    one: input => ({
      verb: 'Picked',
      target: at(input, 'env') || 'files',
      about: 'for the task',
    }),
  },
  add_env: {
    icon: 'add',
    one: named('Added', 'env', 'name'),
    many: count('Added', 'envs'),
  },
  read_env: {icon: 'see', reads: true, one: named('Read', 'env', 'env')},
  update_env: {
    icon: 'change',
    one: named('Changed', 'env', 'env'),
    many: count('Changed', 'envs'),
    again: true,
  },
  remove_env: {
    icon: 'delete',
    one: named('Removed', 'env', 'env'),
    many: count('Removed', 'envs'),
  },
  add_file: {
    icon: 'add',
    one: named('Added', 'file', 'path'),
    many: count('Added', 'files'),
  },
  remove_file: {
    icon: 'delete',
    one: named('Removed', 'file', 'path'),
    many: count('Removed', 'files'),
  },
  add_file_version: {
    icon: 'add',
    one: version('Added', 'name'),
    many: count('Added', 'versions'),
  },
  update_file_version: {
    icon: 'change',
    one: version('Changed', 'version'),
    many: count('Changed', 'versions'),
    again: true,
  },
  remove_file_version: {
    icon: 'delete',
    one: version('Removed', 'version'),
    many: count('Removed', 'versions'),
  },
};

/** What a tool was called before, as chats from then still say it. */
const RENAMED: Record<string, string> = {
  add_tag: 'add_label',
  rename_tag: 'rename_label',
  remove_tag: 'remove_label',
};

const wordsOf = (tool: string): Words =>
  // One this list doesn't know yet still reads as words.
  WORDS[RENAMED[tool] ?? tool] ?? {
    icon: 'tool',
    reads: true,
    one: says(`Used ${tool.replaceAll('_', ' ')}`),
  };

/** What one call of a tool of tukod's does, like `Added label` auth. */
export function ownWords(tool: string, input: Input): CallWords {
  return wordsOf(tool).one(input);
}

export const ownIcon = (tool: string): CallIcon => wordsOf(tool).icon;

/** What several calls of it in a row do, from what each does: `Added 14 labels`. */
export function ownWordsFor(
  tool: string,
  calls: readonly CallWords[],
): CallWords {
  const {many, again} = wordsOf(tool);
  const [first = {verb: ''}] = calls;
  const alike = calls.every(words => wordsText(words) === wordsText(first));
  return !many || (again && alike)
    ? {...first, about: `${calls.length} times`}
    : {verb: many(calls.length)};
}

/** Rows an agent gave, like a task's scope, as a Markdown table. */
function tableOf(rows: readonly unknown[]): string {
  const given = rows.filter(
    (row): row is Input => typeof row === 'object' && row !== null,
  );
  const names = [...new Set(given.flatMap(Object.keys))];
  if (names.length === 0) return '';
  const line = (cells: string[]) =>
    `| ${cells.map(cell => cell.replaceAll('|', '\\|').replaceAll('\n', ' ')).join(' | ')} |`;
  return [
    line(names.map(name => `${name.charAt(0).toUpperCase()}${name.slice(1)}`)),
    line(names.map(() => '---')),
    ...given.map(row => line(names.map(name => at(row, name)))),
  ].join('\n');
}

/**
 * What a call that worked opens to, as Markdown: what it read, or what the
 * agent wrote with it. Empty when its line says it all, as its answer then
 * is only for the agent, like `Done.`
 */
export function ownDetail(tool: string, input: Input, gave: string): string {
  const {reads, wrote = []} = wordsOf(tool);
  if (reads) return gave;
  const parts = wrote.flatMap(path => {
    const given = path
      .split('.')
      .reduce<unknown>(
        (value, key) => (value as Input | null | undefined)?.[key],
        input,
      );
    const said = Array.isArray(given) ? tableOf(given) : given;
    return typeof said === 'string' && said.trim() !== ''
      ? [
          {
            name: path.split('.').at(-1)!.replaceAll('_', ' '),
            said: said.trim(),
          },
        ]
      : [];
  });
  const [only] = parts;
  if (parts.length <= 1) return only?.said ?? '';
  return parts
    .map(
      ({name, said}) =>
        `**${name.charAt(0).toUpperCase()}${name.slice(1)}**\n\n${said}`,
    )
    .join('\n\n');
}
