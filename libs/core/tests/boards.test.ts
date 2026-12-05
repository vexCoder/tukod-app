import {existsSync, mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {dirname, join} from 'node:path';
import type {AgentTool, SessionOptions} from '@tukod/infra-agent';
import {FakeAgent} from '@tukod/infra-agent/testing';
import {openDatabase, type Database, type NodePort} from '@tukod/infra-db';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vite-plus/test';
import {
  BlankCommentError,
  type BoardWorkItem,
  DEFAULT_WORKFLOW,
  NoMoveThereError,
  OwnWorkItemError,
  type TaskState,
  WhichWorkItemError,
  WorkItemNotFoundError,
} from '../src/index';
import {git, makeRepo, type TestRepo} from './repo';
import {servicesFor} from './services';

// Real git, a lot of it: slow on some machines, slower with other test files at once.
vi.setConfig({testTimeout: 60_000, hookTimeout: 60_000});

let repo: TestRepo;
let db: Database;
let agent: FakeAgent;
let services: ReturnType<typeof servicesFor>;
let projectId: string;

beforeEach(async () => {
  repo = makeRepo('tukod-boards-');
  db = await openDatabase({kind: 'sqlite', path: ':memory:'});
  agent = new FakeAgent();
  services = servicesFor(db, {agent, worktreeRoot: repo.worktreeRoot});
  ({id: projectId} = await db.projects.createProject({
    name: 'app',
    key: 'TUK',
    path: repo.repo,
    baseBranch: 'dev',
  }));
  await services.workflowService.seedDefaultWorkflow();
});

afterEach(async () => {
  await quiet();
  // What agents' ended turns set off is over before anything closes.
  await services.graphRunner.settle();
  services.stopListening();
  await services.agentHost.close();
  await db.close();
  repo.remove();
});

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

/** A Send's text in the Default workflow, by its node's ref. */
const defaultText = (ref: string) =>
  DEFAULT_WORKFLOW.nodes.find(n => n.ref === ref)?.config.text as string;

/** The text with its blanks filled in. */
const filled = (text: string, values: Record<string, string>) =>
  Object.entries(values).reduce(
    (out, [name, value]) => out.replaceAll(`{${name}}`, value),
    text,
  );

/** What a saved workflow is made of, to wire its graph. */
interface Parts {
  workflowId: string;
  columns: Record<string, string>;
  agents: Record<string, string>;
  start: string;
  end: string;
  node(type: string, config?: Record<string, unknown>): Promise<string>;
  wire(from: string, to: string, port?: NodePort): Promise<void>;
}

/**
 * A saved workflow of To do, Doing and Done, with the named agents given,
 * and the graph `build` wires.
 */
async function workflowWith(
  name: string,
  agents: Array<{name: string; scope?: 'item' | 'task'; instructions?: string}>,
  build: (parts: Parts) => Promise<void>,
): Promise<string> {
  const {workflowService} = services;
  const saved = await workflowService.createWorkflow(name);
  const columns: Record<string, string> = {};
  for (const [column, category] of [
    ['To do', 'unstarted'],
    ['Doing', 'started'],
    ['Done', 'done'],
  ] as const) {
    columns[column] = (
      await workflowService.addColumn(saved.id, {name: column, category})
    ).id;
  }
  const named: Record<string, string> = {};
  for (const a of agents) {
    named[a.name] = (await workflowService.addAgent(saved.id, a)).id;
  }
  const {nodes} = await workflowService.getWorkflow(saved.id);
  await build({
    workflowId: saved.id,
    columns,
    agents: named,
    start: nodes.find(n => n.type === 'start')?.id as string,
    end: nodes.find(n => n.type === 'end')?.id as string,
    node: async (type, config = {}) =>
      (await workflowService.addNode(saved.id, {type, x: 0, y: 0, config})).id,
    wire: async (from, to, port = 'out') => {
      await workflowService.addWire(saved.id, {
        fromNodeId: from,
        fromPort: port,
        toNodeId: to,
      });
    },
  });
  return saved.id;
}

/** TUK-1, "Sessions", on the workflow given (Default without), with these work items. */
async function taskOn(
  workflowId: string | undefined,
  ...titles: string[]
): Promise<TaskState> {
  const task = await services.taskService.createTask(projectId, {
    type: 'feat',
    title: 'Sessions',
    workflowId,
  });
  for (const title of titles) {
    await services.workItemService.addWorkItem(task.id, {title});
  }
  return task;
}

const itemOf = (taskId: string, number: number) =>
  services.workItemService.getWorkItem(taskId, number);

/** The name of the column the work item is in. */
async function columnOf(taskId: string, number: number) {
  const item = await itemOf(taskId, number);
  const columns = await services.workflowService.listBoardColumns(taskId);
  return columns.find(c => c.id === item.columnId)?.name;
}

/** The board's named agent with this name. */
async function agentNamed(taskId: string, name: string) {
  const board = await services.workflowService.getBoard(taskId);
  const found = board?.agents.find(a => a.name === name);
  if (!found) throw new Error(`No agent ${name}`);
  return found;
}

/** The named agent's session for the work item, or for the whole task with `null`. */
async function sessionOf(taskId: string, name: string, number: number | null) {
  const {id} = await agentNamed(taskId, name);
  const item = number === null ? null : await itemOf(taskId, number);
  return services.sessionService.findAgentSession(id, item?.id ?? null);
}

/** What the session's agent was told, in order. */
async function prompts(sessionId: string | undefined): Promise<string[]> {
  if (sessionId === undefined) return [];
  return (await promptsLogged(sessionId)).map(data => data.text);
}

/** The session's prompts as its log keeps them: their text, and where they came from. */
async function promptsLogged(sessionId: string) {
  return (await db.sessionEvents.listEventsBySession(sessionId))
    .filter(e => e.type === 'prompt')
    .map(e => e.data as {text: string; source?: unknown});
}

/** What the named agent's session was told, once it has been told `count` things. */
async function told(
  taskId: string,
  name: string,
  number: number | null,
  count: number,
): Promise<string[]> {
  let said: string[] = [];
  await until(async () => {
    said = await prompts((await sessionOf(taskId, name, number))?.id);
    expect(said).toHaveLength(count);
  });
  return said;
}

/**
 * The work item's story: what the board logged of it, as type and data.
 * The ways its runs went through the workflow are left out, unless asked
 * for.
 */
async function storyOf(taskId: string, number: number, withRuns = false) {
  const item = await itemOf(taskId, number);
  const [story] = (
    await services.sessionService.listWorkItemSessions(item.id)
  ).filter(s => s.agentId === null);
  if (!story) return [];
  return (await db.sessionEvents.listEventsBySession(story.id))
    .filter(e => withRuns || e.type !== 'workflow_ran')
    .map(e => [e.type, e.data]);
}

/** Waits for `check` to pass, as long as agents' turns may take. */
const until = <T>(check: () => T | Promise<T>) =>
  vi.waitFor(check, {timeout: 15_000, interval: 20});

/** The work item's activity, as its agents read it, without the times. */
async function activityOf(taskId: string, number: number) {
  const text = await services.agentSessionService.getWorkItemEvents(
    taskId,
    number,
  );
  return text
    .split('\n')
    .map(line => line.replace(/^\d+\. \d{4}-\d\d-\d\d \d\d:\d\d:\d\dZ /, ''));
}

/** The options the agent opened the session with, once it has. */
async function optionsOf(sessionId: string): Promise<SessionOptions> {
  let options: SessionOptions | undefined;
  await until(async () => {
    const record = await db.sessions.getSession(sessionId);
    options = agent.started.find(s => s.id === record?.agentSessionId)?.options;
    expect(options).toBeDefined();
  });
  return options as SessionOptions;
}

/** Runs a tool the way the agent would, input checked first. */
function call(
  options: SessionOptions,
  name: string,
  input: Record<string, unknown> = {},
): Promise<unknown> {
  const tool = options.tools?.find((t: AgentTool) => t.name === name);
  if (!tool) throw new Error(`No tool ${name}`);
  return tool.run(tool.input.parse(input));
}

/** The project's hidden refs under the prefix, without it. */
const refsUnder = (prefix: string) =>
  git(repo.repo, 'for-each-ref', '--format=%(refname)', prefix)
    .split('\n')
    .filter(ref => ref !== '')
    .map(ref => ref.slice(prefix.length));

/** What each snapshot under the prefix was taken at: a turn's start or end. */
const snapshotsUnder = (prefix: string) =>
  refsUnder(prefix)
    .map(name => name.split('-').at(-1))
    .sort((a, b) => String(a).localeCompare(String(b)));

/** Writes a file, making its folders. */
function write(folder: string, path: string, text: string) {
  const file = join(folder, path);
  mkdirSync(dirname(file), {recursive: true});
  writeFileSync(file, text);
}

const read = (folder: string, path: string) =>
  readFileSync(join(folder, path), 'utf8');

const ITEM_TOOLS = [
  'send_to_combined',
  'update_from_combined',
  'update_from_work_item',
  'run_in_combined',
  'get_task',
  'get_work_item',
  'finish_work_item',
  'set_test_result',
  'ask_question',
  'get_work_item_events',
  'wait_for_work_item',
  'send_to_work_item',
  'request_start',
];

describe('the Default workflow', () => {
  it('moves a work item started into In progress, where Build is told to do it in its own folder; when its turn ends it moves to Done, and Build is told to hand it over', async () => {
    const {boardService, taskService} = services;
    const task = await taskOn(undefined, 'Schema', 'Service');
    const w1 = await itemOf(task.id, 1);
    const board = await services.workflowService.getBoard(task.id);
    const build = await agentNamed(task.id, 'Build');
    const nodeOf = (ref: string) =>
      board?.nodes.find(n => n.config.text === defaultText(ref))?.id;
    const combined = task.worktreePath as string;
    const folder = join(repo.worktreeRoot, 'TUK', 'TUK-1', 'W1');

    expect(await boardService.startWorkItems(task.id, [1])).toEqual([
      {number: 1, started: true, reason: null},
    ]);

    await until(async () => expect(await columnOf(task.id, 1)).toBe('Done'));
    const said = await told(task.id, 'Build', 1, 2);
    await quiet();
    const [doIt = ''] = said;
    const handOver = filled(defaultText('hand-over'), {'item.number': '1'});
    expect(said).toEqual([doIt, handOver]);
    // The first message carries the project, its rules, the task and W1, as
    // they are now, then what to do.
    expect(doIt.startsWith('# Project: app\n')).toBe(true);
    expect(doIt).toContain('\n\n# Rules of app\n');
    expect(doIt).toContain('\n\n# Task TUK-1: Sessions\n');
    expect(doIt).toContain('\n\n# W1 of TUK-1\n');
    const todo = defaultText('do-it');
    expect(
      doIt.endsWith(
        filled(todo.slice(todo.indexOf('Do W')), {
          'item.number': '1',
          'item.title': 'Schema',
        }),
      ),
    ).toBe(true);
    expect(doIt).toMatch(/\n\nDo W1, "Schema": /);
    expect(handOver).toMatch(/^W1 is done\. Hand over its changes/);
    const session = await sessionOf(task.id, 'Build', 1);
    expect(session).toMatchObject({
      taskId: task.id,
      workItemId: w1.id,
      agentId: build.id,
    });
    expect(await promptsLogged(session?.id as string)).toEqual([
      {text: doIt, source: {from: 'Workflow', nodeId: nodeOf('do-it')}},
      {text: handOver, source: {from: 'Workflow', nodeId: nodeOf('hand-over')}},
    ]);

    // Build works in W1's own folder, and can reach the combined folder and
    // the project's; it runs in its workflow's mode, told who it is and
    // what its folders are.
    expect(agent.started.map(s => s.how)).toEqual(['new']);
    const options = await optionsOf(session?.id as string);
    expect(options.cwd).toBe(folder);
    expect(options.additionalDirectories).toEqual([combined, repo.repo]);
    expect(options.mode).toBe('auto');
    expect(options.systemPrompt?.mode).toBe('append');
    const prompt = options.systemPrompt?.text ?? '';
    for (const part of [
      'You are Build, an agent in tukod working on W1 of the task TUK-1, "Sessions", in the project "app".',
      `Change code only in ${folder}`,
      `Everything runs in the task's combined folder, ${combined}, through run_in_combined.`,
      `## Your role as Build\n${DEFAULT_WORKFLOW.agents[0]?.instructions}`,
    ]) {
      expect(prompt).toContain(part);
    }
    // The project, the task and the item come only from its messages.
    expect(prompt).not.toContain('# Project: app');
    expect(prompt).not.toContain('# Task TUK-1');
    expect(options.tools?.map(t => t.name)).toEqual(ITEM_TOOLS);

    // Its activity: the workflow's moves, and Build's turns.
    expect(await activityOf(task.id, 1)).toEqual([
      'Events 1–8 of 8 of W1:',
      '[tukod] moved from "To do" to "In progress", by workflow',
      // A message of many lines is many lines of the activity.
      ...`[Build] told: ${doIt}`.split('\n'),
      ...`[Build] said: You said: ${doIt}`.split('\n'),
      '[Build] turn ended: end_turn',
      '[tukod] moved from "In progress" to "Done", by workflow',
      `[Build] told: ${handOver}`,
      `[Build] said: You said: ${handOver}`,
      '[Build] turn ended: end_turn',
    ]);
    expect(await storyOf(task.id, 1)).toEqual([
      [
        'moved',
        {
          from: 'To do',
          to: 'In progress',
          colors: {from: 'gray', to: 'amber'},
          by: 'workflow',
        },
      ],
      [
        'moved',
        {
          from: 'In progress',
          to: 'Done',
          colors: {from: 'amber', to: 'green'},
          by: 'workflow',
        },
      ],
    ]);
    // It keeps the way its Start went, to light it up.
    const startMove = board?.nodes.find(
      n => n.type === 'move' && n.config.columnId === board.columns[1]?.id,
    )?.id;
    expect(
      (await storyOf(task.id, 1, true)).filter(
        ([type, data]) =>
          type === 'workflow_ran' &&
          (data as {event: string}).event === 'start',
      ),
    ).toEqual([
      [
        'workflow_ran',
        {
          event: 'start',
          nodes: [board?.nodes.find(n => n.type === 'start')?.id, startMove],
        },
      ],
    ]);
    // Its folder was snapshotted as each turn started and ended.
    await until(() =>
      expect(snapshotsUnder('refs/tukod/TUK-1/W1/snap/')).toEqual([
        'end',
        'end',
        'start',
        'start',
      ]),
    );
    // W2 wasn't started.
    expect(await columnOf(task.id, 2)).toBe('To do');
    expect(await sessionOf(task.id, 'Build', 2)).toBeNull();
    expect((await taskService.getTask(task.id))?.status).toBe('in_progress');
    // Start only takes work items from To do.
    expect(await boardService.startWorkItems(task.id, [1])).toEqual([
      {number: 1, started: false, reason: 'Nothing in the workflow moved it.'},
    ]);
    await expect(
      boardService.startWorkItems(task.id, [3]),
    ).rejects.toStrictEqual(new WorkItemNotFoundError(3));
  });

  it("starts work items together, each in its own Build session and folder, and the board's watchers hear them go", async () => {
    const {boardService} = services;
    const task = await taskOn(undefined, 'Schema', 'Service', 'Tools');
    const heard: BoardWorkItem[][] = [];
    const stop = boardService.watchBoard(task.id, items => heard.push(items));

    expect(await boardService.startWorkItems(task.id, [2, 1, 2])).toEqual([
      {number: 2, started: true, reason: null},
      {number: 1, started: true, reason: null},
    ]);

    await told(task.id, 'Build', 1, 2);
    await told(task.id, 'Build', 2, 2);
    await quiet();
    expect(await Promise.all([1, 2, 3].map(n => columnOf(task.id, n)))).toEqual(
      ['Done', 'Done', 'To do'],
    );
    const folders = await Promise.all(
      [1, 2].map(async n => {
        const session = await sessionOf(task.id, 'Build', n);
        return (await optionsOf(session?.id as string)).cwd;
      }),
    );
    expect(folders.sort()).toEqual([
      join(repo.worktreeRoot, 'TUK', 'TUK-1', 'W1'),
      join(repo.worktreeRoot, 'TUK', 'TUK-1', 'W2'),
    ]);
    await until(() => {
      const last = heard.at(-1) ?? [];
      expect(last.map(i => [i.number, i.sessions.map(s => s.status)])).toEqual([
        [1, ['idle']],
        [2, ['idle']],
        [3, []],
      ]);
    });
    const board = await services.workflowService.getBoard(task.id);
    const nameOf = (id: string | null) =>
      board?.columns.find(c => c.id === id)?.name;
    expect(heard[0]?.map(i => nameOf(i.columnId))).toEqual([
      'To do',
      'To do',
      'To do',
    ]);
    expect(heard.at(-1)?.map(i => nameOf(i.columnId))).toEqual([
      'Done',
      'Done',
      'To do',
    ]);
    stop();
  });

  it("takes the person's comment to Build, in the work item's folder", async () => {
    const {boardService} = services;
    const task = await taskOn(undefined, 'Schema');

    await boardService.commentOnWorkItem(task.id, 1, '  Add the docs too  ');

    expect(await told(task.id, 'Build', 1, 1)).toEqual([
      'The person commented on W1: Add the docs too',
    ]);
    const session = await sessionOf(task.id, 'Build', 1);
    expect((await optionsOf(session?.id as string)).cwd).toBe(
      join(repo.worktreeRoot, 'TUK', 'TUK-1', 'W1'),
    );
    expect(await storyOf(task.id, 1)).toEqual([
      ['comment', {text: 'Add the docs too'}],
    ]);
    await quiet();
    // A comment isn't a start: it stays where it is.
    expect(await columnOf(task.id, 1)).toBe('To do');
    await expect(
      boardService.commentOnWorkItem(task.id, 1, '  '),
    ).rejects.toStrictEqual(new BlankCommentError());
    await expect(
      boardService.commentOnWorkItem(task.id, 9, 'Hello'),
    ).rejects.toStrictEqual(new WorkItemNotFoundError(9));
  });

  it("takes the pictures on the person's comment to Build with it, and a comment may be only pictures", async () => {
    const {boardService} = services;
    const task = await taskOn(undefined, 'Schema');
    const shot = {mimeType: 'image/png', data: 'iVBORw0KGgo='};

    await boardService.commentOnWorkItem(task.id, 1, 'Like this', [shot]);
    await boardService.commentOnWorkItem(task.id, 1, '  ', [shot]);

    let logged: unknown[] = [];
    await until(async () => {
      const session = await sessionOf(task.id, 'Build', 1);
      logged = await promptsLogged(session?.id as string);
      expect(logged).toHaveLength(2);
    });
    expect(logged).toEqual([
      {
        text: 'The person commented on W1: Like this',
        images: [shot],
        source: expect.anything(),
      },
      {
        text: 'The person commented on W1: ',
        images: [shot],
        source: expect.anything(),
      },
    ]);
    expect(await storyOf(task.id, 1)).toEqual([
      ['comment', {text: 'Like this', images: [shot]}],
      ['comment', {text: '', images: [shot]}],
    ]);
    await quiet();
  });
});

describe('a Before item moved chain', () => {
  it('refuses a drag with its reason, which the story logs, and the board knows which columns would refuse while a card is dragged', async () => {
    const {boardService} = services;
    const gated = await workflowWith('Gated', [], async p => {
      const before = await p.node('before_item_moved');
      const toDone = await p.node('column_is', {
        columnId: p.columns.Done,
        which: 'to',
      });
      const byPerson = await p.node('moved_by', {by: 'person'});
      const refuse = await p.node('refuse', {
        reason: 'Only the workflow moves work items to Done.',
      });
      await p.wire(before, toDone);
      await p.wire(toDone, byPerson, 'true');
      await p.wire(byPerson, refuse, 'true');
      // The workflow moves what comes into Doing on to Done.
      const moved = await p.node('item_moved');
      const toDoing = await p.node('column_is', {
        columnId: p.columns.Doing,
        which: 'to',
      });
      const onward = await p.node('move', {columnId: p.columns.Done});
      await p.wire(moved, toDoing);
      await p.wire(toDoing, onward, 'true');
    });
    const task = await taskOn(gated, 'Schema');
    const board = await services.workflowService.getBoard(task.id);
    const id = (name: string) =>
      board?.columns.find(c => c.name === name)?.id as string;
    const reason = 'Only the workflow moves work items to Done.';

    expect(await boardService.moveChecks(task.id, 1)).toEqual({
      [id('To do')]: null,
      [id('Doing')]: null,
      [id('Done')]: reason,
    });
    expect(await boardService.moveWorkItem(task.id, 1, 'Done')).toEqual({
      moved: false,
      columnId: id('To do'),
      refusal: reason,
    });

    expect(await columnOf(task.id, 1)).toBe('To do');
    expect(await storyOf(task.id, 1)).toEqual([
      [
        'move_refused',
        {from: 'To do', to: 'Done', by: 'person', message: reason},
      ],
    ]);
    const [refused] = await boardService.listWorkItems(task.id);
    expect(refused?.failure?.message).toBe(`Move to Done refused: ${reason}`);

    // A move it lets through, by its name in any case: the workflow then
    // moves it on, which isn't refused.
    expect(await boardService.moveWorkItem(task.id, 1, 'doing')).toEqual({
      moved: true,
      columnId: id('Doing'),
      refusal: null,
    });
    expect(await columnOf(task.id, 1)).toBe('Done');
    expect((await storyOf(task.id, 1)).slice(1)).toEqual([
      [
        'moved',
        {
          from: 'To do',
          to: 'Doing',
          colors: {from: 'gray', to: 'gray'},
          by: 'person',
        },
      ],
      [
        'moved',
        {
          from: 'Doing',
          to: 'Done',
          colors: {from: 'gray', to: 'gray'},
          by: 'workflow',
        },
      ],
    ]);
    const [moved] = await boardService.listWorkItems(task.id);
    expect(moved?.failure).toBeNull();
    expect(await boardService.moveWorkItem(task.id, 1, 'Done')).toEqual({
      moved: false,
      columnId: id('Done'),
      refusal: null,
    });
    await expect(
      boardService.moveWorkItem(task.id, 1, ' Nowhere '),
    ).rejects.toStrictEqual(
      new NoMoveThereError(1, 'Nowhere', ['To do', 'Doing', 'Done']),
    );
  });
});

describe('a loop', () => {
  it('that sends again on every finish holds back the sixth send for the person, and Keep going sends it and lets it go round five more times', async () => {
    const {boardService} = services;
    const looping = await workflowWith('Loop', [{name: 'Build'}], async p => {
      const again = await p.node('send', {
        agentId: p.agents.Build,
        text: 'Go round on W{item.number}',
      });
      const finished = await p.node('session_finished');
      await p.wire(p.start, again);
      await p.wire(finished, again);
    });
    const task = await taskOn(looping, 'Schema');
    const build = await agentNamed(task.id, 'Build');
    const board = await services.workflowService.getBoard(task.id);
    const sendNode = board?.nodes.find(n => n.type === 'send')?.id;
    const held = async () => (await itemOf(task.id, 1)).heldSend;

    expect(await boardService.startWorkItems(task.id, [1])).toEqual([
      {number: 1, started: false, reason: 'Nothing in the workflow moved it.'},
    ]);

    await until(async () => expect(await held()).not.toBeNull());
    await quiet();
    expect(await told(task.id, 'Build', 1, 5)).toEqual(
      Array(5).fill('Go round on W1'),
    );
    expect(await held()).toEqual({
      nodeId: sendNode,
      agentId: build.id,
      text: 'Go round on W1',
      at: expect.any(String),
    });
    expect(
      (await storyOf(task.id, 1)).filter(([type]) => type === 'loop_stopped'),
    ).toEqual([['loop_stopped', {agent: 'Build', rounds: 5}]]);
    const [waiting] = await boardService.listWorkItems(task.id);
    expect(waiting?.failure?.message).toBe(
      'The workflow stopped a loop. Keep going?',
    );
    expect(waiting?.held).toEqual(await held());

    await boardService.keepGoing(task.id, 1);

    await until(async () => {
      expect(await held()).not.toBeNull();
      expect(
        await prompts((await sessionOf(task.id, 'Build', 1))?.id),
      ).toHaveLength(10);
    });
    await quiet();
    expect(await told(task.id, 'Build', 1, 10)).toEqual(
      Array(10).fill('Go round on W1'),
    );

    // Stopping there drops what it holds, and nothing more is sent.
    await boardService.stopHere(task.id, 1);
    expect(await held()).toBeNull();
    expect((await itemOf(task.id, 1)).sendCounts).toEqual({});
    await quiet();
    expect(await told(task.id, 'Build', 1, 10)).toHaveLength(10);
    const [stopped] = await boardService.listWorkItems(task.id);
    expect(stopped?.held).toBeNull();
  });
});

describe('an agent for the whole task', () => {
  /** A workflow whose Start tells Planner, one for the whole task, to plan the work item; its finishing moves the work item to Done. */
  async function planned() {
    const workflow = await workflowWith(
      'Planned',
      [{name: 'Planner', scope: 'task', instructions: 'Plan each work item.'}],
      async p => {
        const plan = await p.node('send', {
          agentId: p.agents.Planner,
          text: 'Plan {item.title}',
        });
        const finished = await p.node('session_finished', {
          agentId: p.agents.Planner,
        });
        const done = await p.node('move', {columnId: p.columns.Done});
        await p.wire(p.start, plan);
        await p.wire(finished, done);
      },
    );
    return taskOn(workflow, 'Schema', 'Service');
  }

  it('is told "About W<n>…" in the combined folder, and its turns show on that work item and move it', async () => {
    const {boardService, sessionService} = services;
    const task = await planned();
    const w1 = await itemOf(task.id, 1);
    const w2 = await itemOf(task.id, 2);

    await boardService.startWorkItems(task.id, [2]);

    await until(async () => expect(await columnOf(task.id, 2)).toBe('Done'));
    expect(await told(task.id, 'Planner', null, 1)).toEqual([
      'About W2, "Service":\n\nPlan Service',
    ]);
    const planner = await sessionOf(task.id, 'Planner', null);
    expect(planner).toMatchObject({taskId: task.id, workItemId: null});
    const options = await optionsOf(planner?.id as string);
    expect(options.cwd).toBe(task.worktreePath);
    expect(options.additionalDirectories).toEqual([repo.repo]);
    expect(options.tools?.map(t => t.name)).toEqual(
      ITEM_TOOLS.filter(
        t =>
          t !== 'send_to_combined' &&
          t !== 'update_from_combined' &&
          t !== 'update_from_work_item',
      ),
    );
    const prompt = options.systemPrompt?.text ?? '';
    expect(prompt).toContain(
      'You are Planner, an agent in tukod working for the whole task TUK-1, "Sessions", in the project "app".',
    );
    expect(prompt).toContain('## Your role as Planner\nPlan each work item.');
    // Its turn is W2's, and W1's not at all.
    const ofW2 = await sessionService.listWorkItemEvents(w2.id);
    expect(
      ofW2.filter(e => e.sessionId === planner?.id).map(e => e.type),
    ).toEqual(['prompt', 'message', 'stop']);
    expect(await sessionService.listWorkItemEvents(w1.id)).toEqual([]);
    expect(await activityOf(task.id, 2)).toContain(
      '[Planner] told: About W2, "Service":',
    );
    expect(await columnOf(task.id, 1)).toBe('To do');

    // The next work item goes to the same session.
    await boardService.startWorkItems(task.id, [1]);
    await until(async () => expect(await columnOf(task.id, 1)).toBe('Done'));
    expect(await told(task.id, 'Planner', null, 2)).toEqual([
      'About W2, "Service":\n\nPlan Service',
      'About W1, "Schema":\n\nPlan Schema',
    ]);
    expect(agent.started).toHaveLength(1);
    expect(
      (await sessionService.listWorkItemEvents(w1.id))
        .filter(e => e.sessionId === planner?.id)
        .map(e => e.type),
    ).toEqual(['prompt', 'message', 'stop']);
  });

  it('finishes the work item its running turn is about, and is asked which one when its turn is about none', async () => {
    const {agentSessionService, sessionService, taskService, workItemService} =
      services;
    const workflow = await workflowWith(
      'Reviewed',
      [{name: 'Planner', scope: 'task'}],
      async () => {},
    );
    const task = await taskOn(workflow, 'Schema', 'Service');
    const w2 = await itemOf(task.id, 2);
    const planner = await agentSessionService.sessionFor(
      (await taskService.getTask(task.id)) as TaskState,
      await agentNamed(task.id, 'Planner'),
      null,
    );
    const turn = sessionService.send(planner.id, 'wait', {workItemId: w2.id});
    const options = await optionsOf(planner.id);
    await until(async () =>
      expect(await prompts(planner.id)).toEqual(['wait']),
    );

    expect(
      await call(options, 'finish_work_item', {outcome: ' Planned it '}),
    ).toBe('Noted. End your turn now if you are done.');

    expect((await workItemService.getWorkItem(task.id, 2)).outcome).toBe(
      'Planned it',
    );
    expect(
      (await sessionService.listWorkItemEvents(w2.id))
        .filter(e => e.type === 'finished')
        .map(e => [e.sessionId, e.data]),
    ).toEqual([[planner.id, {outcome: 'Planned it'}]]);
    agent.sessions[0]?.finish();
    expect(await turn).toBe('end_turn');
    await expect(
      call(options, 'finish_work_item', {outcome: 'Done'}),
    ).rejects.toStrictEqual(new WhichWorkItemError());
    await call(options, 'finish_work_item', {outcome: 'Schema too', number: 1});
    expect((await workItemService.getWorkItem(task.id, 1)).outcome).toBe(
      'Schema too',
    );
  });
});

describe("an agent's turn", () => {
  it('that fails is logged on its work item as stuck, and the On session stuck chains run', async () => {
    const {boardService} = services;
    const shaky = await workflowWith(
      'Shaky',
      [{name: 'Build'}, {name: 'Medic', scope: 'task'}],
      async p => {
        const fail = await p.node('send', {
          agentId: p.agents.Build,
          text: 'fail',
        });
        const stuck = await p.node('session_stuck', {agentId: p.agents.Build});
        const tell = await p.node('send', {
          agentId: p.agents.Medic,
          text: 'W{item.number} is stuck: {reason}',
        });
        await p.wire(p.start, fail);
        await p.wire(stuck, tell);
      },
    );
    const task = await taskOn(shaky, 'Schema');

    await boardService.startWorkItems(task.id, [1]);

    expect(await told(task.id, 'Medic', null, 1)).toEqual([
      'About W1, "Schema":\n\nW1 is stuck: The agent hit an error.',
    ]);
    await quiet();
    expect(await storyOf(task.id, 1)).toEqual([
      ['turn_stuck', {agent: 'Build', message: 'The agent hit an error.'}],
    ]);
  });

  it('that fails shows on the board as what last went wrong, until the work item moves', async () => {
    const {boardService} = services;
    const shaky = await workflowWith('Shaky', [{name: 'Build'}], async p => {
      await p.wire(
        p.start,
        await p.node('send', {agentId: p.agents.Build, text: 'fail'}),
      );
    });
    const task = await taskOn(shaky, 'Schema');

    await boardService.startWorkItems(task.id, [1]);

    await until(async () =>
      expect(await storyOf(task.id, 1)).toEqual([
        ['turn_stuck', {agent: 'Build', message: 'The agent hit an error.'}],
      ]),
    );
    const [stuck] = await boardService.listWorkItems(task.id);
    expect(stuck?.failure).toEqual({
      message: 'The agent hit an error.',
      at: expect.any(Date),
    });
    await boardService.moveWorkItem(task.id, 1, 'Doing');
    const [moved] = await boardService.listWorkItems(task.id);
    expect(moved?.failure).toBeNull();
  });

  it("that ends while its question waits for the person isn't a finish: the answer goes back to it, and that turn's end is", async () => {
    const {boardService, questionService} = services;
    const asking = await workflowWith('Asking', [{name: 'Build'}], async p => {
      const start = await p.node('move', {columnId: p.columns.Doing});
      const moved = await p.node('item_moved');
      const toDoing = await p.node('column_is', {
        columnId: p.columns.Doing,
        which: 'to',
      });
      const work = await p.node('send', {
        agentId: p.agents.Build,
        text: 'wait',
      });
      const finished = await p.node('session_finished');
      const inDoing = await p.node('column_is', {
        columnId: p.columns.Doing,
        which: 'in',
      });
      const done = await p.node('move', {columnId: p.columns.Done});
      await p.wire(p.start, start);
      await p.wire(moved, toDoing);
      await p.wire(toDoing, work, 'true');
      await p.wire(finished, inDoing);
      await p.wire(inDoing, done, 'true');
    });
    const task = await taskOn(asking, 'Schema');
    await boardService.startWorkItems(task.id, [1]);
    await told(task.id, 'Build', 1, 1);
    const session = await sessionOf(task.id, 'Build', 1);
    const options = await optionsOf(session?.id as string);

    expect(
      await call(options, 'ask_question', {
        text: 'Which table?',
        options: [{label: 'facts'}, {label: 'tags'}],
      }),
    ).toBe(
      'Asked Q1. End your turn: the answer is sent to you here once the person answers.',
    );
    agent.sessions[0]?.finish();
    await quiet();

    expect(await columnOf(task.id, 1)).toBe('Doing');
    expect((await questionService.listQuestions(task.id))[0]).toMatchObject({
      number: 1,
      sessionId: session?.id,
      workItemId: (await itemOf(task.id, 1)).id,
    });

    await questionService.answerQuestion(task.id, 1, {options: [1]});

    await until(async () => expect(await columnOf(task.id, 1)).toBe('Done'));
    expect(await told(task.id, 'Build', 1, 2)).toEqual([
      'wait',
      'The person answered Q1, "Which table?": tags',
    ]);
  });
});

describe("a named agent's tools", () => {
  /** TUK-1 with W1 and W2 started on the Default board, and their Build sessions' options, once they are done. */
  async function bothBuilt() {
    const task = await taskOn(undefined, 'Schema', 'Service');
    await services.boardService.startWorkItems(task.id, [1, 2]);
    await told(task.id, 'Build', 1, 2);
    await told(task.id, 'Build', 2, 2);
    await quiet();
    const options = await Promise.all(
      [1, 2].map(async n =>
        optionsOf((await sessionOf(task.id, 'Build', n))?.id as string),
      ),
    );
    return {
      task,
      one: options[0] as SessionOptions,
      two: options[1] as SessionOptions,
    };
  }

  it("bring another work item's changes in straight from its folder, saying which files, and where they clash", async () => {
    const {one, two} = await bothBuilt();
    const w1 = one.cwd as string;
    const w2 = two.cwd as string;
    write(w1, 'a.txt', 'from W1\n');

    expect(await call(two, 'update_from_work_item', {number: 1})).toBe(
      "Updated: your folder has W1's changes to a.txt, with yours kept.",
    );
    expect(read(w2, 'a.txt')).toBe('from W1\n');
    expect(await call(one, 'update_from_work_item', {number: 2})).toBe(
      'W2 has no changes to bring in.',
    );
    write(w1, 'README.md', '# app by W1\n');
    write(w2, 'README.md', '# app by W2\n');
    expect(await call(two, 'update_from_work_item', {number: 1})).toBe(
      "Updated with W1's changes to README.md, a.txt, with conflicts to fix in: README.md.",
    );
    await expect(
      call(two, 'update_from_work_item', {number: 2}),
    ).rejects.toStrictEqual(new OwnWorkItemError(2));
  });

  it("ask another work item's agent, and get back what it said last in the turn the question started", async () => {
    const {one} = await bothBuilt();

    expect(
      await call(one, 'send_to_work_item', {
        number: 2,
        text: ' Which table? ',
        reply: true,
      }),
    ).toBe(
      "W2's agent answered:\n\nYou said: A message from the agent working on W1, who waits for your answer:\n\nWhich table?\n\nWhat you say last this turn goes back to them as your answer.",
    );
    await quiet();
  });

  it('send its folder to the combined folder, bring the combined folder in, and run commands there', async () => {
    const {task, one, two} = await bothBuilt();
    const combined = task.worktreePath as string;
    const w1 = one.cwd as string;
    const w2 = two.cwd as string;
    write(w1, 'README.md', '# app by W1\n');
    write(w1, 'a.txt', 'from W1\n');
    write(w2, 'README.md', '# app by W2\n');

    expect(await call(one, 'send_to_combined')).toBe(
      'Sent: the combined folder has your latest changes.',
    );
    expect(read(combined, 'a.txt')).toBe('from W1\n');
    expect(await call(two, 'send_to_combined')).toBe(
      'Not sent: it clashes in README.md. Nothing changed in the combined folder. Run update_from_combined, fix those files in your folder, then send again.',
    );
    expect(read(combined, 'README.md')).toBe('# app by W1\n');
    expect(await call(two, 'update_from_combined')).toBe(
      'Updated, with conflicts to fix in: README.md.',
    );
    expect(read(w2, 'a.txt')).toBe('from W1\n');
    write(w2, 'README.md', '# app by W1 and W2\n');
    expect(await call(two, 'send_to_combined')).toBe(
      'Sent: the combined folder has your latest changes.',
    );
    write(w1, 'b.txt', 'not sent yet\n');
    expect(await call(one, 'update_from_combined')).toBe(
      'Updated: your folder has the combined folder, with your unsent changes on top.',
    );
    expect(read(w1, 'README.md')).toBe('# app by W1 and W2\n');
    expect(read(w1, 'b.txt')).toBe('not sent yet\n');
    expect(existsSync(join(combined, 'b.txt'))).toBe(false);

    const show = `node -e "process.stdout.write(require('fs').readFileSync('README.md', 'utf8'))"`;
    expect(await call(one, 'run_in_combined', {command: show})).toBe(
      `\`${show}\` exited with 0. Its output:\n# app by W1 and W2\n`,
    );
    expect(
      await call(two, 'run_in_combined', {
        command: 'node -e "process.exit(2)"',
      }),
    ).toBe('`node -e "process.exit(2)"` exited with 2. Its output:\n(none)');
  });

  it('leave a note, mark test cases, read and tell other work items, and ask for a start, through the real services', async () => {
    const {testCaseService, workItemService} = services;
    const {task, one} = await bothBuilt();
    await testCaseService.addTestCase(task.id, 1, {
      text: 'Saving a fact',
      expected: 'It is kept',
    });

    expect(
      await call(one, 'finish_work_item', {outcome: ' Added the tables '}),
    ).toBe('Noted. End your turn now if you are done.');
    expect(
      await call(one, 'set_test_result', {
        number: 1,
        status: 'passed',
        note: 'Ran it',
      }),
    ).toBeUndefined();

    expect((await workItemService.getWorkItem(task.id, 1)).outcome).toBe(
      'Added the tables',
    );
    expect(await call(one, 'get_work_item')).toBe(
      [
        '# W1 of TUK-1',
        'Title: Schema',
        'Description: None.',
        'Column: Done',
        'Its agents: idle',
        'Outcome so far: Added the tables',
        '',
        '## Test cases',
        '- T1: Saving a fact Expected: It is kept [passed: Ran it]',
      ].join('\n'),
    );
    expect(String(await call(one, 'get_work_item', {number: 2}))).toMatch(
      /^# W2 of TUK-1\nTitle: Service\n/,
    );
    expect(
      await call(one, 'send_to_work_item', {
        number: 2,
        text: ' I changed the README ',
      }),
    ).toBe("Sent: W2's agent hears it once its current turn ends.");
    expect(await told(task.id, 'Build', 2, 3)).toContain(
      'A message from the agent working on W1:\n\nI changed the README',
    );
    await expect(
      call(one, 'send_to_work_item', {number: 1, text: 'me'}),
    ).rejects.toStrictEqual(new OwnWorkItemError(1));
    expect(await call(one, 'request_start', {number: 2})).toBe(
      'Asked for W2 to start: the workflow decides.',
    );
    const events = String(await call(one, 'get_work_item_events', {number: 1}));
    expect(events).toMatch(/^Events 1–\d+ of \d+ of W1:\n/);
    expect(events).toContain('[Build] finished: Added the tables');
    expect(events).toContain('[tukod] test_marked: ');
    await quiet();
  });
});

describe('stopping agents', () => {
  /** A workflow whose Start gives Build a turn that waits until it is stopped. */
  const slow = () =>
    workflowWith('Slow', [{name: 'Build'}], async p => {
      await p.wire(
        p.start,
        await p.node('send', {agentId: p.agents.Build, text: 'wait'}),
      );
    });

  it('happens when a work item is removed: its turn stops, and its folder goes', async () => {
    const {boardService, workItemService} = services;
    const task = await taskOn(await slow(), 'Schema');
    const w1 = await itemOf(task.id, 1);
    await boardService.startWorkItems(task.id, [1]);
    await told(task.id, 'Build', 1, 1);

    await workItemService.removeWorkItem(task.id, 1);

    await quiet();
    expect(existsSync(w1.worktreePath as string)).toBe(false);
    expect(await workItemService.listWorkItems(task.id)).toEqual([]);
  });
});
