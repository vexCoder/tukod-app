import type {AgentTool} from '@tukod/infra-agent';
import {FakeAgent} from '@tukod/infra-agent/testing';
import {openDatabase, type Database} from '@tukod/infra-db';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vite-plus/test';
import {
  BlankCommentError,
  boardTools,
  DEFAULT_WORKFLOW,
  NoMoveThereError,
  TaskNotFoundError,
} from '../src/index';
import {makeRepo, type TestRepo} from './repo';
import {servicesFor} from './services';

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

/** What the session's agent was told, in order. */
async function prompts(sessionId: string) {
  return (await db.sessionEvents.listEventsBySession(sessionId))
    .filter(e => e.type === 'prompt')
    .map(e => (e.data as {text: string}).text);
}

/**
 * A task TUK-1 with W1 and W2 on a board copied from a workflow of Todo,
 * Doing and Done: Start leads to Doing, which runs `before` first, and
 * Finish and Back go between Doing and Done.
 */
async function taskOnSimpleBoard(
  before: Array<{type: 'run_check'; command: string}> = [],
) {
  const {workflowService, taskService, workItemService} = services;
  const simple = await workflowService.createWorkflow('Simple');
  const todo = await workflowService.addColumn(simple.id, {
    name: 'Todo',
    category: 'unstarted',
  });
  const doing = await workflowService.addColumn(simple.id, {name: 'Doing'});
  const done = await workflowService.addColumn(simple.id, {
    name: 'Done',
    category: 'done',
  });
  await workflowService.addTransition(simple.id, {
    fromColumnId: todo.id,
    toColumnId: doing.id,
    name: 'Start',
    before,
  });
  await workflowService.addTransition(simple.id, {
    fromColumnId: doing.id,
    toColumnId: done.id,
    name: 'Finish',
  });
  await workflowService.addTransition(simple.id, {
    fromColumnId: done.id,
    toColumnId: doing.id,
    name: 'Back',
    formLabel: 'Why',
  });
  const task = await taskService.createTask(projectId, {
    type: 'feat',
    title: 'Sessions',
  });
  await workItemService.addWorkItem(task.id, {title: 'Schema'});
  await workItemService.addWorkItem(task.id, {title: 'Service'});
  return task;
}

beforeEach(async () => {
  repo = makeRepo('tukod-board-tools-');
  db = await openDatabase({kind: 'sqlite', path: ':memory:'});
  agent = new FakeAgent();
  services = servicesFor(db, {agent, worktreeRoot: repo.worktreeRoot});
  ({id: projectId} = await db.projects.createProject({
    name: 'tukod',
    key: 'TUK',
    path: repo.repo,
    baseBranch: 'dev',
  }));
  tools = boardTools(services, projectId);
});

afterEach(async () => {
  await vi.waitFor(() => {
    const working = services.agentHost
      .liveSessions()
      .filter(live => live.status.status === 'working');
    if (working.length > 0) throw new Error('An agent is still working.');
  });
  await services.agentHost.close();
  await db.close();
  repo.remove();
  other?.remove();
  other = null;
});

describe("a project's board tools", () => {
  it('are the ones to see a board, move along it, and comment', () => {
    expect(tools.map(t => t.name)).toEqual([
      'get_board',
      'move_work_item',
      'comment_on_work_item',
    ]);
  });

  it('show a board whole: its columns, what is in them, and its transitions', async () => {
    await services.workflowService.seedDefaultWorkflow();
    const task = await services.taskService.createTask(projectId, {
      type: 'feat',
      title: 'Sessions',
    });
    await services.workItemService.addWorkItem(task.id, {title: 'Schema'});
    await services.workItemService.addWorkItem(task.id, {title: 'Service'});
    const prompt = (name: string) =>
      DEFAULT_WORKFLOW.columns.find(c => c.name === name)?.prompt;

    expect(await call('get_board', {task: 'TUK-1'})).toBe(
      [
        '# Board of TUK-1: Default',
        '',
        '## Columns',
        '- Todo (worked by the person; not started): W1, W2',
        "- In progress (worked by an agent that can change the code, in the work item's own session; started): empty",
        `  Prompt: ${prompt('In progress')}`,
        '- Review (worked by an agent that only reads, in a session this column keeps for the work item; started): empty',
        `  Prompt: ${prompt('Review')}`,
        '- Done (worked by the person; done): empty',
        '',
        '## Transitions',
        '- Start: "Todo" to "In progress", moved by the person',
        '- Finish: "In progress" to "Review", moved when the agent finishes',
        '  Checks: run no check',
        '- Approve: "Review" to "Done", moved by the person',
        '  After: approve',
        '- Changes requested: "Review" to "In progress", moved by the person, needs "What to fix"',
        '  Prompt: Fix what the review found.',
      ].join('\n'),
    );
  });

  it('say when a task has no board', async () => {
    await services.taskService.createTask(projectId, {
      type: 'feat',
      title: 'Bare',
    });

    expect(await call('get_board', {task: 'TUK-1'})).toBe(
      'TUK-1 has no board.',
    );
  });

  it("move a work item to the column named, and say where it can go when it can't", async () => {
    await taskOnSimpleBoard();

    expect(
      await call('move_work_item', {task: 'TUK-1', item: 1, to: 'doing'}),
    ).toBe('W1 is in "Doing" now.');
    expect(
      await call('move_work_item', {task: 'TUK-1', item: 1, to: 'Done'}),
    ).toBe('W1 is in "Done" now.');
    await expect(
      call('move_work_item', {task: 'TUK-1', item: 1, to: 'Todo'}),
    ).rejects.toStrictEqual(
      new NoMoveThereError(1, 'Done', 'Todo', ['"Doing" (Back, needs "Why")']),
    );
    expect(
      await call('move_work_item', {
        task: 'TUK-1',
        item: 1,
        to: 'Doing',
        form: 'It broke the build',
      }),
    ).toBe('W1 is in "Doing" now.');
    expect(await call('get_board', {task: 'TUK-1'})).toContain(
      '- Doing (worked by the person; started): W1',
    );
  });

  it("say when a check, run in the task's worktree, keeps a work item where it is", async () => {
    // Exits 4 in the worktree, and 5 anywhere else.
    const command = `node -e "process.exit(require('path').basename(process.cwd()) === 'TUK-1' ? 4 : 5)"`;
    await taskOnSimpleBoard([{type: 'run_check', command}]);

    expect(
      await call('move_work_item', {task: 'TUK-1', item: 2, to: 'Doing'}),
    ).toBe(`W2 stayed in "Todo": \`${command}\` failed, with exit code 4.`);
  });

  it("add the person's comment for the agent on the work item", async () => {
    const task = await taskOnSimpleBoard();

    expect(
      await call('comment_on_work_item', {
        task: 'TUK-1',
        item: 2,
        text: ' Use snake case. ',
      }),
    ).toBe("Sent to W2's agent.");

    const item = (await services.workItemService.listWorkItems(task.id))[1];
    const [session] = await services.sessionService.listWorkItemSessions(
      item?.id as string,
    );
    await vi.waitFor(async () =>
      expect(await prompts(session?.id as string)).toEqual(['Use snake case.']),
    );
    await expect(
      call('comment_on_work_item', {task: 'TUK-1', item: 2, text: ' '}),
    ).rejects.toStrictEqual(new BlankCommentError());
  });

  it("only ever touch their own project's tasks", async () => {
    other = makeRepo('tukod-other-');
    const project = await db.projects.createProject({
      name: 'other',
      key: 'OTH',
      path: other.repo,
      baseBranch: 'dev',
    });
    const theirs = await services.taskService.createTask(project.id, {
      type: 'feat',
      title: 'Theirs',
    });
    await services.workItemService.addWorkItem(theirs.id, {title: 'x'});

    for (const key of [theirs.key, 'TUK-1', 'nope']) {
      for (const [name, input] of [
        ['get_board', {}],
        ['move_work_item', {item: 1, to: 'Done'}],
        ['comment_on_work_item', {item: 1, text: 'x'}],
      ] as const) {
        await expect(call(name, {task: key, ...input})).rejects.toStrictEqual(
          new TaskNotFoundError(key),
        );
      }
    }
    expect(agent.started).toEqual([]);
  });
});
