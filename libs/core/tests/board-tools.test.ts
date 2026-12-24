import {existsSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import type {AgentTool, SessionOptions} from '@tukod/infra-agent';
import {FakeAgent} from '@tukod/infra-agent/testing';
import {openDatabase, type Database} from '@tukod/infra-db';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vite-plus/test';
import {
  BlankCommentError,
  BlankRequestError,
  boardTools,
  DEFAULT_WORKFLOW,
  TaskNotFoundError,
  UnknownColumnError,
  WorkItemNotFoundError,
} from '../src/index';
import {makeRepo, type TestRepo} from './repo';
import {servicesFor} from './services';

// Real git, a lot of it: slow on some machines, slower with other test files at once.
vi.setConfig({testTimeout: 60_000, hookTimeout: 60_000});

let db: Database;
let repo: TestRepo;
let other: TestRepo | null = null;
let agent: FakeAgent;
let services: ReturnType<typeof servicesFor>;
let projectId: string;
let tools: AgentTool[];

/** Runs a board tool the way the agent would, input checked first. */
function call(name: string, input: Record<string, unknown>): Promise<unknown> {
  const tool = tools.find(t => t.name === name);
  if (!tool) throw new Error(`No tool ${name}`);
  return tool.run(tool.input.parse(input));
}

/** Everything the task's agents were told, in order. */
async function prompts(taskId: string): Promise<string[]> {
  return (await services.sessionService.listTaskEvents(taskId))
    .filter(e => e.type === 'prompt')
    .map(e => (e.data as {text: string}).text);
}

/** Waits for `check` to pass, as long as agents' turns may take. */
const until = <T>(check: () => T | Promise<T>) =>
  vi.waitFor(check, {timeout: 40_000, interval: 20});

/** A node's text in the Default workflow, by its ref. */
const defaultText = (ref: string) =>
  DEFAULT_WORKFLOW.nodes.find(n => n.ref === ref)?.config.text as string;

/** The project's next task, with work items of these titles. */
async function taskWith(title: string, ...items: string[]): Promise<string> {
  const task = await services.taskService.createTask(projectId, {
    type: 'feat',
    title,
  });
  for (const item of items) {
    await services.workItemService.addWorkItem(task.id, {title: item});
  }
  return task.id;
}

/** The name of the column the task is in. */
async function columnOf(taskId: string): Promise<string | undefined> {
  const {columnId} = await services.boardService.getTask(taskId);
  const columns = await services.workflowService.columnsOf(projectId);
  return columns.find(c => c.id === columnId)?.name;
}

/** Where each of the task's work items is, in order. */
const items = async (taskId: string) =>
  (await services.boardService.getTask(taskId)).workItems.map(i => i.status);

/**
 * An agent that does the work items left when it is told to, each turned on,
 * worked on by `each`, and finished; and nothing else.
 */
function doing(
  taskId: string,
  each: (number: number, options: SessionOptions) => unknown = () => {},
) {
  return async (text: string, options: SessionOptions) => {
    if (!/^Do the work items|asks for changes/.test(text)) return;
    const use = (name: string, input: Record<string, unknown>) => {
      const tool = options.tools?.find(t => t.name === name) as AgentTool;
      return tool.run(tool.input.parse(input));
    };
    const {workItems} = await services.boardService.getTask(taskId);
    for (const {number, status} of workItems) {
      if (status === 'done') continue;
      await use('start_work_item', {number});
      await each(number, options);
      await use('finish_work_item', {outcome: `Did W${number}.`});
    }
  };
}

/** A workflow of the project's own, To do and Done, and ways to add to it. */
async function ownWorkflow(name: string) {
  const {workflowService, boardService} = services;
  const {id} = await workflowService.createWorkflow(name);
  await boardService.useWorkflow(projectId, id);
  const columns = await workflowService.columnsOf(projectId);
  return {
    id,
    todo: columns[0]?.id as string,
    done: columns[1]?.id as string,
    /** Adds a node, and gives its id. */
    add: async (type: string, config: Record<string, unknown> = {}) =>
      (await workflowService.addNode(id, {type, x: 0, y: 0, config})).id,
    wire: (from: string, port: string, to: string) =>
      workflowService.addWire(id, {
        fromNodeId: from,
        fromPort: port,
        toNodeId: to,
      }),
  };
}

beforeEach(async () => {
  repo = makeRepo('tukod-board-tools-');
  db = await openDatabase({kind: 'sqlite', path: ':memory:'});
  agent = new FakeAgent();
  services = servicesFor(db, {agent, worktreeRoot: repo.worktreeRoot});
  await services.workflowService.seedWorkflows();
  ({id: projectId} = await services.projectService.addProject({
    folder: repo.repo,
    name: 'app',
    key: 'TUK',
    baseBranch: 'dev',
  }));
  tools = boardTools(services, projectId);
});

afterEach(async () => {
  // A turn left open would hold the end up.
  for (const {id} of await db.tasks.listTasksByProject(projectId)) {
    await services.graphRunner.halt(id);
  }
  // What agents' ended turns set off is over before anything closes.
  await services.graphRunner.settle();
  services.stopListening();
  await services.agentHost.close();
  await db.close();
  repo.remove();
  other?.remove();
  other = null;
});

describe("a project's board tools", () => {
  it('are the ones to see the board, move and archive tasks, ask for changes, and comment', () => {
    expect(tools.map(t => t.name)).toEqual([
      'get_board',
      'move_task',
      'archive_task',
      'request_changes',
      'comment_on_task',
    ]);
  });

  it('show the board whole: its columns with their tasks and what waits on the person, its named agents, and every chain of its workflow', async () => {
    const asking = await taskWith('Add sessions', 'Table', 'Login');
    await services.questionService.askQuestion(asking, {
      text: 'Which database?',
    });
    const built = await taskWith('Add a menu', 'Menu');
    agent.work = doing(built);
    await taskWith('Fix the title');
    // Cancelled: no longer on the board.
    await services.taskService.cancelTask(await taskWith('Old idea'));
    await services.boardService.moveTask(built, 'In progress');
    await until(async () => expect(await columnOf(built)).toBe('Review'));

    expect(await call('get_board', {})).toBe(
      [
        '# The board, on the workflow Default',
        '',
        '## Columns',
        '- To do (not started)',
        '  - TUK-1: Add sessions (0 of 2 work items done) Waits on the person: Which database?',
        '  - TUK-3: Fix the title (0 of 0 work items done)',
        '- In progress (started): empty',
        '- Review (started)',
        '  - TUK-2: Add a menu (1 of 1 work items done)',
        '- Done (done): empty',
        '',
        '## Named agents',
        '- Build: claude-code, auto. Its instructions:',
        ...(DEFAULT_WORKFLOW.agents[0]?.instructions ?? '')
          .split('\n')
          .map(line => `  ${line}`.trimEnd()),
        '',
        '## Workflow',
        '- On task moved',
        '  → Which column? moving to "In progress" or "Done"',
        `    In progress → Send to Build: "${defaultText('do-items')}"`,
        `    Done → Send to Build: "${defaultText('hand-over')}"`,
        '- On agent finished: Build',
        '  → Which status? idle',
        '    idle → Which column? in "In progress"',
        '      In progress → Work items done?',
        '        yes → Move it to "Review"',
        `        no → Send to Build: "${defaultText('carry-on')}"`,
        '- On before move',
        '  → Which column? moving to "Review" or "Done"',
        '    Review → Work items done?',
        '      no → Block: "Finish first: {left}"',
        '    Done → Work items done?',
        '      no → Block: "Finish first: {left}"',
      ].join('\n'),
    );
  });

  it("show each way through a chain, a check's yes before its no, and where one loops back", async () => {
    const {id, todo, add, wire} = await ownWorkflow('Mine');
    const review = (
      await services.workflowService.addAgent(id, {
        name: 'Reviewer',
        mode: '',
        instructions: '',
      })
    ).id;
    const moved = await add('task_moved');
    const labelled = await add('has_label', {labels: ['db', 'schema']});
    const files = await add('touches_files', {patterns: ['src/db/**']});
    const send = await add('send', {agentId: review, text: 'Look at it'});
    const next = await add('move', {
      columnId: todo,
      target: 'number',
      number: 3,
    });
    await wire(moved, 'out', labelled);
    await wire(labelled, 'no', files);
    await wire(labelled, 'yes', send);
    await wire(files, 'yes', send);
    await wire(send, 'out', next);
    await wire(next, 'out', labelled);

    expect(await call('get_board', {})).toBe(
      [
        '# The board, on the workflow Mine',
        '',
        '## Columns',
        '- To do (not started): empty',
        '- Done (done): empty',
        '',
        '## Named agents',
        '- Reviewer: claude-code',
        '',
        '## Workflow',
        '- On task moved',
        '  → Has label? db or schema',
        '    yes → Send to Reviewer: "Look at it"',
        '      → Move task 3 to "To do"',
        '        → Has label? db or schema (above)',
        '    no → Touches files? src/db/**',
        '      yes → Send to Reviewer: "Look at it"',
        '        → Move task 3 to "To do"',
        '          → Has label? db or schema (above)',
      ].join('\n'),
    );
  });

  it('say what each node is set to', async () => {
    const {id, todo, done, add, wire} = await ownWorkflow('Every node');
    const build = (await services.workflowService.addAgent(id, {name: 'Build'}))
      .id;
    /** An event with each of these straight after it. */
    const chain = async (
      event: [string, Record<string, unknown>?],
      ...after: Array<[string, Record<string, unknown>?]>
    ) => {
      const from = await add(...event);
      for (const node of after) await wire(from, 'out', await add(...node));
    };
    await chain(
      ['before_task_moved'],
      ['column_is', {columnIds: [todo, done], which: 'from'}],
      ['column_is', {columnIds: [todo], which: 'in'}],
      ['column_is', {columnIds: ['gone'], which: 'to'}],
      ['column_is', {columnIds: []}],
      ['moved_by', {by: 'agent'}],
      ['refuse', {reason: 'Not yet.'}],
    );
    await chain(
      ['session_finished', {agentId: build}],
      ['agent_is', {agentIds: [build]}],
      ['has_label'],
      ['touches_files'],
      ['task_is', {states: ['paused', 'idle']}],
      ['work_items_done'],
      ['test_cases_pass'],
      ['test_cases_pass', {atLeast: 3}],
      ['column_has_room', {columnId: done, max: 2}],
    );
    await chain(
      ['session_stuck'],
      ['move', {columnId: done, target: 'next', fromColumnId: todo}],
      ['move', {columnId: done, target: 'next'}],
      ['clear_session', {agentId: build}],
    );
    await chain(['question_asked', {agentId: build}]);
    await chain(['task_created']);

    const text = (await call('get_board', {})) as string;

    expect(text.slice(text.indexOf('## Workflow'))).toBe(
      [
        '## Workflow',
        '- On before move',
        '  → Which column? moving from "To do" or "Done"',
        '  → Which column? in "To do"',
        '  → Which column? moving to "?"',
        '  → Which column? in ?',
        '  → Moved by? agent',
        '  → Block: "Not yet."',
        '- On agent finished: Build',
        '  → From agent? Build',
        '  → Has label? ?',
        '  → Touches files? ?',
        '  → Which status? paused or idle',
        '  → Work items done?',
        '  → Test cases passed? all',
        '  → Test cases passed? at least 3',
        '  → Column has room? fewer than 2 in "Done"',
        '- On agent failed: any agent',
        '  → Move the next task in "To do" to "Done"',
        '  → Move the next task in the first not-started column to "Done"',
        '  → Reset: Build',
        '- On agent question: Build',
        '- On task created',
      ].join('\n'),
    );
  });

  it('say when the project has no board, or one with nothing on it yet', async () => {
    await ownWorkflow('Empty');

    expect(await call('get_board', {})).toBe(
      [
        '# The board, on the workflow Empty',
        '',
        '## Columns',
        '- To do (not started): empty',
        '- Done (done): empty',
        '',
        '## Named agents',
        'None yet.',
        '',
        '## Workflow',
        'None yet.',
      ].join('\n'),
    );

    await db.projects.updateProject(projectId, {workflowId: null});
    expect(await call('get_board', {})).toBe('The project has no board.');
  });

  it('move a task to the column named, for the person, and say why when it is refused', async () => {
    const {id, done, add, wire} = await ownWorkflow('Gated');
    await services.workflowService.addColumn(id, {name: 'Doing'});
    const before = await add('before_task_moved');
    const toDone = await add('column_is', {columnIds: [done], which: 'to'});
    const byPerson = await add('moved_by', {by: 'person'});
    const refuse = await add('refuse', {reason: 'Not before review.'});
    await wire(before, 'out', toDone);
    await wire(toDone, done, byPerson);
    await wire(byPerson, 'yes', refuse);
    const task = await taskWith('Add sessions', 'Table');

    expect(await call('move_task', {task: 'TUK-1', to: 'Done'})).toBe(
      'TUK-1 stayed in "To do": Not before review.',
    );
    expect(await call('move_task', {task: 'TUK-1', to: 'doing'})).toBe(
      'TUK-1 is in "Doing" now.',
    );
    expect(await call('move_task', {task: 'TUK-1', to: 'Doing'})).toBe(
      'TUK-1 is in "Doing" already.',
    );
    await expect(
      call('move_task', {task: 'TUK-1', to: 'Review'}),
    ).rejects.toStrictEqual(
      new UnknownColumnError('Review', ['To do', 'Done', 'Doing']),
    );
    expect(await columnOf(task)).toBe('Doing');
  });

  it('start a task by moving it to In progress, as the person would', async () => {
    const task = await taskWith('Add sessions', 'Table');
    agent.work = doing(task);

    expect(await call('move_task', {task: 'TUK-1', to: 'In progress'})).toBe(
      'TUK-1 is in "In progress" now.',
    );

    await until(async () => expect(await columnOf(task)).toBe('Review'));
    expect(await items(task)).toEqual(['done']);
    expect(await prompts(task)).toEqual(['Do the work items of TUK-1.']);
  });

  it('say what a task needs first when it starts anyway, until that is done', async () => {
    const {id, done} = await ownWorkflow('Two steps');
    await services.workflowService.addColumn(id, {name: 'Doing'});
    const [first, second] = [await taskWith('One'), await taskWith('Two')];
    const third = await taskWith('Three');
    await services.taskService.updateTask(third, {needs: [first, second]});

    expect(await call('move_task', {task: 'TUK-3', to: 'Doing'})).toBe(
      'TUK-3 is in "Doing" now. Tell the person it needs TUK-1 and TUK-2 done first, and those aren\'t yet.',
    );
    await services.boardService.moveTask(third, 'To do');
    await services.boardService.moveTask(first, done);
    expect(await call('move_task', {task: 'TUK-3', to: 'Doing'})).toBe(
      'TUK-3 is in "Doing" now. Tell the person it needs TUK-2 done first, and that isn\'t yet.',
    );
    await services.boardService.moveTask(third, 'To do');
    await services.boardService.moveTask(second, done);
    expect(await call('move_task', {task: 'TUK-3', to: 'Doing'})).toBe(
      'TUK-3 is in "Doing" now.',
    );
  });

  it('archive a task whose folder would lose something only when told to anyway', async () => {
    const task = await taskWith('Add sessions', 'Table');
    agent.work = doing(task, (_, {cwd}) =>
      writeFileSync(join(cwd, 'a.ts'), 'x\n'),
    );
    await call('move_task', {task: 'TUK-1', to: 'In progress'});
    await until(async () => expect(await columnOf(task)).toBe('Review'));
    const folder = (await services.boardService.getTask(task))
      .worktreePath as string;

    expect(await call('archive_task', {task: 'TUK-1'})).toBe(
      'Not archived. Not committed: a.ts.',
    );
    expect(existsSync(folder)).toBe(true);

    expect(await call('archive_task', {task: 'TUK-1', anyway: true})).toBe(
      'Archived TUK-1: its folder is gone, its history and branches stay.',
    );
    expect(existsSync(folder)).toBe(false);
    expect(await call('get_board', {})).toContain('- Review (started): empty');
    expect(await call('archive_task', {task: 'TUK-1'})).toBe(
      'TUK-1 is archived already.',
    );
  });

  it('ask for changes to a work item, or the whole task, which go to its agent where the task is', async () => {
    const task = await taskWith('Add sessions', 'Table', 'Login');
    agent.work = doing(task);
    await call('move_task', {task: 'TUK-1', to: 'In progress'});
    await until(async () => expect(await columnOf(task)).toBe('Review'));

    expect(
      await call('request_changes', {
        task: 'TUK-1',
        item: 1,
        text: 'Name it users',
      }),
    ).toBe('Sent to Build.');
    await until(async () => expect(await prompts(task)).toHaveLength(2));
    await until(async () =>
      expect(await items(task)).toEqual(['done', 'done']),
    );
    await services.graphRunner.settle();

    await call('request_changes', {task: 'TUK-1', text: 'Update the readme'});
    await until(async () => expect(await prompts(task)).toHaveLength(3));
    await services.graphRunner.settle();

    const [, one, whole] = await prompts(task);
    expect(one).toContain('W1, Table:\nName it users');
    expect(whole).toContain(
      'The person asks for changes on TUK-1.\n\nUpdate the readme',
    );
    expect(await items(task)).toEqual(['done', 'done']);
    expect(await columnOf(task)).toBe('Review');
  });

  it('only add the changes asked for to a task that has not started', async () => {
    const task = await taskWith('Add sessions', 'Table');

    expect(
      await call('request_changes', {task: 'TUK-1', text: 'Add an index'}),
    ).toBe('Kept: its agents are told once work starts.');

    expect(await items(task)).toEqual(['todo', 'todo']);
    expect(await columnOf(task)).toBe('To do');
    expect(await prompts(task)).toEqual([]);
  });

  it("keep the changes asked for while no agent has worked on it, and say when they can't be asked for", async () => {
    const {id} = await ownWorkflow('Mine');
    await services.workflowService.addColumn(id, {name: 'Doing'});
    const task = await taskWith('Add sessions', 'Table');
    await call('move_task', {task: 'TUK-1', to: 'Doing'});

    expect(
      await call('request_changes', {task: 'TUK-1', text: 'Add an index'}),
    ).toBe('Kept: its agents are told once work starts.');
    expect(await items(task)).toEqual(['todo', 'todo']);

    await expect(
      call('request_changes', {task: 'TUK-1', item: 9, text: 'x'}),
    ).rejects.toStrictEqual(new WorkItemNotFoundError(9));
    await expect(
      call('request_changes', {task: 'TUK-1', text: ' '}),
    ).rejects.toStrictEqual(new BlankRequestError());
    expect(await prompts(task)).toEqual([]);
  });

  it("add the person's comment to a task, which an agent answers, and leaves it where it is", async () => {
    const task = await taskWith('Add sessions', 'Table');

    expect(
      await call('comment_on_task', {
        task: 'TUK-1',
        text: ' Use snake case. ',
      }),
    ).toBe('Added to TUK-1.');

    await until(async () =>
      expect(await prompts(task)).toEqual([
        'The person commented on TUK-1: Use snake case.\n\n(If this tells you to stop or wait, use pause.)',
      ]),
    );
    await services.graphRunner.settle();
    expect(await columnOf(task)).toBe('To do');
    await expect(
      call('comment_on_task', {task: 'TUK-1', text: ' '}),
    ).rejects.toStrictEqual(new BlankCommentError());
  });

  it("only ever touch their own project's tasks", async () => {
    other = makeRepo('tukod-other-');
    const project = await services.projectService.addProject({
      folder: other.repo,
      name: 'other',
      key: 'OTH',
      baseBranch: 'dev',
    });
    const theirs = await services.taskService.createTask(project.id, {
      type: 'feat',
      title: 'Theirs',
    });
    await services.workItemService.addWorkItem(theirs.id, {title: 'x'});

    expect(theirs.key).toBe('OTH-1');
    for (const key of ['OTH-1', 'TUK-1', 'nope']) {
      for (const [name, input] of [
        ['move_task', {to: 'In progress'}],
        ['archive_task', {}],
        ['request_changes', {text: 'x'}],
        ['comment_on_task', {text: 'x'}],
      ] as const) {
        await expect(call(name, {task: key, ...input})).rejects.toStrictEqual(
          new TaskNotFoundError(key),
        );
      }
    }
    expect(await call('get_board', {})).not.toContain('Theirs');
    expect(agent.started).toEqual([]);
  });
});
