// What tukod's own tools do, in words: a line in the chat says "Added tag
// auth" for a call of add_tag, and "Added 14 tags" for fourteen in a row.

type Input = Readonly<Record<string, unknown>>;

interface Words {
  one: (input: Input) => string;
  /** Several in a row; without it, `one` says it for each of them. */
  many?: (count: number) => string;
  /** It can be done to the same thing again, which is no more things for it. */
  again?: true;
}

/** A part of what a call was given, as text; empty when it wasn't. */
const at = (input: Input, key: string): string => {
  const value = input[key];
  return typeof value === 'string' || typeof value === 'number'
    ? String(value).trim()
    : '';
};

/** `verb` with what it was, like `Added tag auth`; without a name, `Added a tag`. */
const named =
  (verb: string, thing: string, key: string) =>
  (input: Input): string =>
    at(input, key) === ''
      ? `${verb} a ${thing}`
      : `${verb} ${thing} ${at(input, key)}`;

/** `verb` with what is known by a number, like `Changed W3`. */
const numbered =
  (verb: string, letter: string, other: string, key = 'number') =>
  (input: Input): string =>
    at(input, key) === ''
      ? `${verb} ${other}`
      : `${verb} ${letter}${at(input, key)}`;

const count = (verb: string, things: string) => (n: number) =>
  `${verb} ${n} ${things}`;

const task = (verb: string) => numbered(verb, '', 'the task', 'task');

/** A test case with its work item, like `Changed T2 of W1`. */
const testCase = (verb: string) => (input: Input) => {
  const item = at(input, 'item');
  return `${numbered(verb, 'T', 'a test case')(input)}${item && ` of W${item}`}`;
};

const WORDS: Readonly<Record<string, Words>> = {
  get_board: {one: () => 'Read the board'},
  list_tasks: {one: () => 'Read the list of tasks'},
  get_task: {one: task('Read'), many: count('Read', 'tasks'), again: true},
  create_task: {
    one: named('Created', 'task', 'title'),
    many: count('Created', 'tasks'),
  },
  update_task: {
    one: task('Changed'),
    many: count('Changed', 'tasks'),
    again: true,
  },
  move_task: {
    one: input =>
      `${task('Moved')(input)}${at(input, 'to') && ` to ${at(input, 'to')}`}`,
    many: count('Moved', 'tasks'),
  },
  archive_task: {one: task('Archived'), many: count('Archived', 'tasks')},
  comment_on_task: {
    one: task('Commented on'),
    many: count('Left', 'comments'),
  },
  request_changes: {
    one: input => {
      const item = at(input, 'item') || at(input, 'number');
      return `Asked for changes${item && ` to W${item}`}`;
    },
    many: count('Asked for', 'changes'),
  },
  pause: {one: () => 'Paused its work'},
  resume: {one: () => 'Went on with its work'},

  get_work_item: {
    one: numbered('Read', 'W', 'its work item'),
    many: count('Read', 'work items'),
    again: true,
  },
  get_work_item_events: {
    one: numbered('Read what happened in', 'W', 'a work item'),
    many: count('Read what happened in', 'work items'),
    again: true,
  },
  add_work_item: {
    one: named('Added', 'work item', 'title'),
    many: count('Added', 'work items'),
  },
  update_work_item: {
    one: numbered('Changed', 'W', 'a work item'),
    many: count('Changed', 'work items'),
    again: true,
  },
  remove_work_item: {
    one: numbered('Removed', 'W', 'a work item'),
    many: count('Removed', 'work items'),
  },
  start_work_item: {
    one: numbered('Started', 'W', 'a work item'),
    many: count('Started', 'work items'),
  },
  finish_work_item: {
    one: numbered('Finished', 'W', 'its work item'),
    many: count('Finished', 'work items'),
  },

  add_test_case: {
    one: named('Added', 'test case', 'text'),
    many: count('Added', 'test cases'),
  },
  update_test_case: {
    one: testCase('Changed'),
    many: count('Changed', 'test cases'),
    again: true,
  },
  remove_test_case: {
    one: testCase('Removed'),
    many: count('Removed', 'test cases'),
  },
  set_test_result: {
    one: input =>
      `${numbered('Marked', 'T', 'a test case')(input)} ${at(input, 'status')}`.trim(),
    many: count('Marked', 'test cases'),
  },

  ask_question: {
    one: () => 'Asked a question',
    many: count('Asked', 'questions'),
  },
  answer_question: {
    one: numbered('Answered', 'Q', 'a question'),
    many: count('Answered', 'questions'),
  },
  change_question: {
    one: numbered('Changed', 'Q', 'a question'),
    many: count('Changed', 'questions'),
    again: true,
  },
  remove_question: {
    one: numbered('Removed', 'Q', 'a question'),
    many: count('Removed', 'questions'),
  },
  add_milestone: {
    one: named('Added', 'milestone', 'title'),
    many: count('Added', 'milestones'),
  },
  update_milestone: {
    one: numbered('Changed', 'M', 'a milestone'),
    many: count('Changed', 'milestones'),
    again: true,
  },
  add_goal: {
    one: named('Added', 'goal', 'text'),
    many: count('Added', 'goals'),
  },
  update_goal: {
    one: numbered('Changed', 'G', 'a goal'),
    many: count('Changed', 'goals'),
    again: true,
  },

  get_project_details: {one: () => 'Read the project’s details'},
  set_fact: {one: named('Set', 'fact', 'key'), many: count('Set', 'facts')},
  remove_fact: {
    one: named('Removed', 'fact', 'key'),
    many: count('Removed', 'facts'),
  },
  add_tag: {one: named('Added', 'tag', 'name'), many: count('Added', 'tags')},
  rename_tag: {
    one: input =>
      `${named('Renamed', 'tag', 'name')(input)}${at(input, 'newName') && ` to ${at(input, 'newName')}`}`,
    many: count('Renamed', 'tags'),
  },
  remove_tag: {
    one: named('Removed', 'tag', 'name'),
    many: count('Removed', 'tags'),
  },

  list_workflows: {one: () => 'Read the list of workflows'},
  get_workflow: {
    one: named('Read', 'workflow', 'workflow'),
    many: count('Read', 'workflows'),
    again: true,
  },
  list_node_types: {one: () => 'Read the kinds of nodes'},
  create_workflow: {
    one: named('Created', 'workflow', 'name'),
    many: count('Created', 'workflows'),
  },
  duplicate_workflow: {
    one: named('Copied', 'workflow', 'workflow'),
    many: count('Copied', 'workflows'),
  },
  rename_workflow: {
    one: named('Renamed', 'workflow', 'workflow'),
    many: count('Renamed', 'workflows'),
  },
  remove_workflow: {
    one: named('Removed', 'workflow', 'workflow'),
    many: count('Removed', 'workflows'),
  },
  add_column: {
    one: named('Added', 'column', 'name'),
    many: count('Added', 'columns'),
  },
  update_column: {
    one: named('Changed', 'column', 'column'),
    many: count('Changed', 'columns'),
    again: true,
  },
  remove_column: {
    one: named('Removed', 'column', 'column'),
    many: count('Removed', 'columns'),
  },
  add_named_agent: {
    one: named('Added', 'named agent', 'name'),
    many: count('Added', 'named agents'),
  },
  update_named_agent: {
    one: named('Changed', 'named agent', 'agent_name'),
    many: count('Changed', 'named agents'),
    again: true,
  },
  remove_named_agent: {
    one: named('Removed', 'named agent', 'agent_name'),
    many: count('Removed', 'named agents'),
  },
  add_node: {
    one: named('Added', 'node', 'type'),
    many: count('Added', 'nodes'),
  },
  update_node: {one: () => 'Changed a node', many: count('Changed', 'nodes')},
  remove_node: {one: () => 'Removed a node', many: count('Removed', 'nodes')},
  add_wire: {one: () => 'Added a wire', many: count('Added', 'wires')},
  remove_wire: {one: () => 'Removed a wire', many: count('Removed', 'wires')},
};

/** What one call of a tool of tukod's does, like `Added tag auth`. */
export function ownWords(tool: string, input: Input): string {
  // One this list doesn't know yet still reads as words.
  return WORDS[tool]?.one(input) ?? `Used ${tool.replaceAll('_', ' ')}`;
}

/** What several calls of it in a row do, from what each does: `Added 14 tags`. */
export function ownWordsFor(tool: string, says: readonly string[]): string {
  const {many, again} = WORDS[tool] ?? {};
  const [first = ''] = says;
  const alike = says.every(words => words === first);
  return !many || (again && alike)
    ? `${first} ${says.length} times`
    : many(says.length);
}
