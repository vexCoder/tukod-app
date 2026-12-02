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

/** What the session's agent was told, in order. */
async function prompts(sessionId: string | undefined) {
  if (sessionId === undefined) return [];
  return (await db.sessionEvents.listEventsBySession(sessionId))
    .filter(e => e.type === 'prompt')
    .map(e => (e.data as {text: string}).text);
}

/** Waits until no agent is on a turn or has one queued, for a while. */
async function quiet() {
  let calm = 0;
  await vi.waitFor(
    () => {
      const busy = services.agentHost
        .liveSessions()
        .some(l => l.status.status !== 'idle' || l.status.queued.length > 0);
      calm = busy ? 0 : calm + 1;
      if (calm < 4) throw new Error('An agent is still at work.');
    },
    {timeout: 10_000, interval: 50},
  );
}

/** Waits for `check` to pass, as long as agents' turns may take. */
const until = <T>(check: () => T | Promise<T>) =>
  vi.waitFor(check, {timeout: 15_000, interval: 20});

/** A Send's text in the Default workflow, by its node's ref. */
const defaultText = (ref: string) =>
  DEFAULT_WORKFLOW.nodes.find(n => n.ref === ref)?.config.text as string;

/** TUK-1, "Sessions", on the Default board, with W1 and W2. */
async function taskOnDefault() {
  await services.workflowService.seedDefaultWorkflow();
  const task = await services.taskService.createTask(projectId, {
    type: 'feat',
    title: 'Sessions',
  });
  await services.workItemService.addWorkItem(task.id, {title: 'Schema'});
  await services.workItemService.addWorkItem(task.id, {title: 'Service'});
  return task;
}

/**
 * TUK-1 with W1 on a board of To do, Doing and Done, whose Before item
 * moved chain refuses a move into Done.
 */
async function taskOnGatedBoard() {
  const {workflowService, taskService, workItemService} = services;
  const gated = await workflowService.createWorkflow('Gated');
  await workflowService.addColumn(gated.id, {
    name: 'To do',
    category: 'unstarted',
  });
  await workflowService.addColumn(gated.id, {name: 'Doing'});
  const done = await workflowService.addColumn(gated.id, {
    name: 'Done',
    category: 'done',
  });
  const before = await workflowService.addNode(gated.id, {
    type: 'before_item_moved',
    x: 0,
    y: 0,
  });
  const toDone = await workflowService.addNode(gated.id, {
    type: 'column_is',
    x: 0,
    y: 0,
    config: {columnId: done.id, which: 'to'},
  });
  const refuse = await workflowService.addNode(gated.id, {
    type: 'refuse',
    x: 0,
    y: 0,
    config: {reason: 'Not before review.'},
  });
  await workflowService.addWire(gated.id, {
    fromNodeId: before.id,
    fromPort: 'out',
    toNodeId: toDone.id,
  });
  await workflowService.addWire(gated.id, {
    fromNodeId: toDone.id,
    fromPort: 'true',
    toNodeId: refuse.id,
  });
  const task = await taskService.createTask(projectId, {
    type: 'feat',
    title: 'Sessions',
  });
  await workItemService.addWorkItem(task.id, {title: 'Schema'});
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
  await quiet();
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
  it('are the ones to see a board, move work items along it, and comment on them', () => {
    expect(tools.map(t => t.name)).toEqual([
      'get_board',
      'move_work_item',
      'comment_on_work_item',
    ]);
  });

  it('show a board whole: its columns with what is in them, its named agents, and every chain of its workflow', async () => {
    const task = await taskOnDefault();
    await services.boardService.startWorkItems(task.id, [2]);
    await until(async () =>
      expect(
        (await services.workItemService.getWorkItem(task.id, 2)).columnId,
      ).toBe((await services.workflowService.listBoardColumns(task.id))[2]?.id),
    );

    expect(await call('get_board', {task: 'TUK-1'})).toBe(
      [
        '# Board of TUK-1: Default',
        '',
        '## Columns',
        '- To do (not started): W1',
        '- In progress (started): empty',
        '- Done (done): W2',
        '',
        '## Named agents',
        `- Build: claude-code, auto, one per work item. ${DEFAULT_WORKFLOW.agents[0]?.instructions}`,
        '',
        '## Workflow',
        '- Start: work items in "To do"',
        '  → Move it to "In progress"',
        '- On item moved',
        '  → Column is: moving to "In progress"',
        `    true → Send to Build: "${defaultText('do-it')}"`,
        '- On session finished: any agent',
        '  → Column is: in "In progress"',
        '    true → Move it to "Done"',
        '- On item moved',
        '  → Column is: moving to "Done"',
        `    true → Send to Build: "${defaultText('hand-over')}"`,
        '- On comment added',
        `  → Send to Build: "${defaultText('pass-comment')}"`,
        '- End',
      ].join('\n'),
    );
  });

  it("show each way through a chain, a condition's true before its false, and what each node is set to", async () => {
    const {workflowService, taskService} = services;
    const mine = await workflowService.createWorkflow('Mine');
    const todo = await workflowService.addColumn(mine.id, {
      name: 'To do',
      category: 'unstarted',
    });
    const review = await workflowService.addAgent(mine.id, {
      name: 'Review',
      scope: 'task',
      mode: '',
    });
    const add = (type: string, config: Record<string, unknown> = {}) =>
      workflowService.addNode(mine.id, {type, x: 0, y: 0, config});
    const moved = await add('item_moved');
    const tagged = await add('has_tag', {tag: 'db'});
    const files = await add('touches_files', {pattern: 'src/db/**'});
    const send = await add('send', {agentId: review.id, text: 'Look at it'});
    const next = await add('move', {
      columnId: todo.id,
      target: 'number',
      number: 3,
    });
    const wire = (from: string, port: 'out' | 'true' | 'false', to: string) =>
      workflowService.addWire(mine.id, {
        fromNodeId: from,
        fromPort: port,
        toNodeId: to,
      });
    await wire(moved.id, 'out', tagged.id);
    await wire(tagged.id, 'true', send.id);
    await wire(tagged.id, 'false', files.id);
    await wire(files.id, 'true', send.id);
    await wire(send.id, 'out', next.id);
    await taskService.createTask(projectId, {type: 'feat', title: 'Sessions'});

    expect(await call('get_board', {task: 'TUK-1'})).toBe(
      [
        '# Board of TUK-1: Mine',
        '',
        '## Columns',
        '- To do (not started): empty',
        '',
        '## Named agents',
        '- Review: claude-code, one for the whole task',
        '',
        '## Workflow',
        '- Start: work items in the first not-started column',
        '- End',
        '- On item moved',
        '  → Has tag: db',
        '    true → Send to Review: "Look at it"',
        '      → Move W3 to "To do"',
        '    false → Touches files: src/db/**',
        '      true → Send to Review: "Look at it"',
        '        → Move W3 to "To do"',
      ].join('\n'),
    );
  });

  it('say when a task has no board, or nothing on it yet', async () => {
    await services.taskService.createTask(projectId, {
      type: 'feat',
      title: 'Bare',
    });
    await services.workflowService.createWorkflow('Empty');
    await services.taskService.createTask(projectId, {
      type: 'feat',
      title: 'Empty',
    });

    expect(await call('get_board', {task: 'TUK-1'})).toBe(
      'TUK-1 has no board.',
    );
    expect(await call('get_board', {task: 'TUK-2'})).toBe(
      [
        '# Board of TUK-2: Empty',
        '',
        '## Columns',
        'None yet.',
        '',
        '## Named agents',
        'None yet.',
        '',
        '## Workflow',
        '- Start: work items in the first not-started column',
        '- End',
      ].join('\n'),
    );
  });

  it('move a work item to the column named, for the person, and say why when the workflow refuses', async () => {
    await taskOnGatedBoard();

    expect(
      await call('move_work_item', {task: 'TUK-1', item: 1, to: 'Done'}),
    ).toBe('W1 stayed in "To do": Not before review.');
    expect(
      await call('move_work_item', {task: 'TUK-1', item: 1, to: 'doing'}),
    ).toBe('W1 is in "Doing" now.');
    expect(
      await call('move_work_item', {task: 'TUK-1', item: 1, to: 'Doing'}),
    ).toBe('W1 is in "Doing" already.');
    await expect(
      call('move_work_item', {task: 'TUK-1', item: 1, to: 'Review'}),
    ).rejects.toStrictEqual(
      new NoMoveThereError(1, 'Review', ['To do', 'Doing', 'Done']),
    );
    expect(await call('get_board', {task: 'TUK-1'})).toContain(
      '- Doing (started): W1',
    );
  });

  it('move a work item where the workflow then has Build work on it', async () => {
    const task = await taskOnDefault();

    expect(
      await call('move_work_item', {task: 'TUK-1', item: 1, to: 'In progress'}),
    ).toBe('W1 is in "In progress" now.');

    const item = await services.workItemService.getWorkItem(task.id, 1);
    const build = (await services.workflowService.getBoard(task.id))?.agents[0];
    await until(async () =>
      expect(
        await prompts(
          (
            await services.sessionService.findAgentSession(
              build?.id as string,
              item.id,
            )
          )?.id,
        ),
      ).toHaveLength(2),
    );
  });

  it("add the person's comment to a work item, which reaches Build on the Default board", async () => {
    const task = await taskOnDefault();

    expect(
      await call('comment_on_work_item', {
        task: 'TUK-1',
        item: 2,
        text: ' Use snake case. ',
      }),
    ).toBe('Added to W2.');

    const item = await services.workItemService.getWorkItem(task.id, 2);
    const build = (await services.workflowService.getBoard(task.id))?.agents[0];
    await until(async () =>
      expect(
        await prompts(
          (
            await services.sessionService.findAgentSession(
              build?.id as string,
              item.id,
            )
          )?.id,
        ),
      ).toEqual(['The person commented on W2: Use snake case.']),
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
    await services.workflowService.seedDefaultWorkflow();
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
