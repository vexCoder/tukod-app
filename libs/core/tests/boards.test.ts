import {execFileSync} from 'node:child_process';
import {existsSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import type {AgentTool, SessionOptions, ToolCall} from '@tukod/infra-agent';
import {FakeAgent} from '@tukod/infra-agent/testing';
import {openDatabase, type Database} from '@tukod/infra-db';
import {MergeConflictError} from '@tukod/infra-git';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vite-plus/test';
import {
  DEFAULT_WORKFLOW,
  FormRequiredError,
  NotInColumnError,
  NotManualTransitionError,
  NoWorkItemSessionError,
  OwnWorkItemError,
  WorkItemNotFoundError,
} from '../src/index';
import {servicesFor} from './services';

/** The project's tests: they pass once the work item's change has made ok.txt. */
const CHECK =
  "node -e \"const ok = require('fs').existsSync('ok.txt'); console.log(ok ? 'all passed' : 'ok.txt is missing'); process.exit(ok ? 0 : 1)\"";

const promptOf = (column: string) =>
  DEFAULT_WORKFLOW.columns.find(c => c.name === column)?.prompt ?? '';

const edit = {toolCall: {kind: 'edit'} as ToolCall};
const read = {toolCall: {kind: 'read'} as ToolCall};

let dir: string;
let repo: string;
let worktreeRoot: string;
let db: Database;
let agent: FakeAgent;
let services: ReturnType<typeof servicesFor>;
let projectId: string;

/** Runs git in `folder`, and gives what it printed. */
function git(folder: string, ...args: string[]): string {
  return execFileSync('git', ['-C', folder, ...args], {
    encoding: 'utf8',
    stdio: 'pipe',
  }).trim();
}

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'tukod-boards-'));
  repo = join(dir, 'app');
  worktreeRoot = join(dir, 'worktrees');
  execFileSync('git', ['init', '--quiet', '--initial-branch', 'dev', repo]);
  git(repo, 'config', 'user.name', 'Test');
  git(repo, 'config', 'user.email', 'test@example.com');
  git(repo, 'config', 'commit.gpgsign', 'false');
  writeFileSync(join(repo, 'README.md'), '# app\n');
  git(repo, 'add', '--all');
  git(repo, 'commit', '--quiet', '-m', 'start');

  db = await openDatabase({kind: 'sqlite', path: ':memory:'});
  agent = new FakeAgent();
  services = servicesFor(db, {agent, worktreeRoot});
  ({id: projectId} = await db.projects.createProject({
    name: 'app',
    key: 'TUK',
    path: repo,
    baseBranch: 'dev',
  }));
  await services.workflowService.seedDefaultWorkflow();
});

afterEach(async () => {
  // Every agent turn is over before the database goes.
  await vi.waitFor(() => {
    const working = services.agentHost
      .liveSessions()
      .filter(live => live.status.status === 'working');
    if (working.length > 0) throw new Error('An agent is still working.');
  });
  await services.agentHost.close();
  await db.close();
  rmSync(dir, {recursive: true, force: true, maxRetries: 5});
});

/** Commits everything in `folder`, as the work item's agent would. */
function commitAll(folder: string, message: string): void {
  git(folder, 'add', '--all');
  git(folder, 'commit', '--quiet', '-m', message);
}

/**
 * A task with these work items, on a board copied from Default, its Finish
 * running the project's tests, as the developer would set it.
 */
async function taskWith(...titles: string[]) {
  const task = await services.taskService.createTask(projectId, {
    type: 'feat',
    title: 'Sessions',
  });
  const board = await services.workflowService.getBoard(task.id);
  const finish = board?.transitions.find(t => t.name === 'Finish');
  await services.workflowService.updateTransition(finish?.id as string, {
    before: [
      {type: 'run_check', command: CHECK},
      {type: 'no_uncommitted_changes'},
    ],
  });
  for (const title of titles) {
    await services.workItemService.addWorkItem(task.id, {title});
  }
  return task;
}

async function itemOf(taskId: string, number: number) {
  const items = await services.workItemService.listWorkItems(taskId);
  const item = items.find(i => i.number === number);
  if (!item) throw new Error(`No W${number}`);
  return item;
}

/** The name of the column the work item is in. */
async function columnOf(taskId: string, number: number) {
  const item = await itemOf(taskId, number);
  const board = await services.workflowService.getBoard(taskId);
  return board?.columns.find(c => c.id === item.columnId)?.name;
}

/** The id of the board's transition with this name. */
async function way(taskId: string, name: string): Promise<string> {
  const board = await services.workflowService.getBoard(taskId);
  const found = board?.transitions.find(t => t.name === name);
  if (!found) throw new Error(`No transition ${name}`);
  return found.id;
}

async function sessionsOf(taskId: string, number: number) {
  const item = await itemOf(taskId, number);
  return services.sessionService.listWorkItemSessions(item.id);
}

/** The session's log, as its event types. */
async function types(sessionId: string) {
  return (await db.sessionEvents.listEventsBySession(sessionId)).map(
    e => e.type,
  );
}

/** What the session's agent was told, in order. */
async function prompts(sessionId: string) {
  return (await db.sessionEvents.listEventsBySession(sessionId))
    .filter(e => e.type === 'prompt')
    .map(e => (e.data as {text: string}).text);
}

/** The options the agent opened the session with, once it has. */
async function optionsOf(sessionId: string): Promise<SessionOptions> {
  let options: SessionOptions | undefined;
  await vi.waitFor(async () => {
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
  input: Record<string, unknown>,
): Promise<unknown> {
  const tool = options.tools?.find((t: AgentTool) => t.name === name);
  if (!tool) throw new Error(`No tool ${name}`);
  return tool.run(tool.input.parse(input));
}

/**
 * Resolves once the work item's reviewer has its prompt: the move to Review
 * is over, its actions and all.
 */
async function reviewing(taskId: string, number: number): Promise<string> {
  let reviewer = '';
  await vi.waitFor(async () => {
    const [, second] = await sessionsOf(taskId, number);
    expect(second).toBeDefined();
    reviewer = second?.id as string;
    expect(await prompts(reviewer)).toHaveLength(1);
  });
  return reviewer;
}

/** Starts the work item, has its agent make `files`, and says it is done. */
async function buildAndFinish(
  taskId: string,
  number = 1,
  files: Record<string, string> = {},
) {
  await services.boardService.startWorkItems(taskId, [number]);
  const [builder] = await sessionsOf(taskId, number);
  const options = await optionsOf(builder?.id as string);
  const item = await itemOf(taskId, number);
  for (const [name, text] of Object.entries({'ok.txt': 'done\n', ...files})) {
    writeFileSync(join(item.worktreePath as string, name), text);
  }
  commitAll(item.worktreePath as string, 'Add the tables');
  await call(options, 'finish_work_item', {outcome: 'Added the tables'});
  const reviewer = await reviewing(taskId, number);
  return {builder: builder?.id as string, reviewer, options};
}

describe('a work item on the Default board', () => {
  it('is built and committed in its own worktree, checked, reviewed by a fresh agent that only reads, then merged into dev and approved', async () => {
    const {boardService, sessionService, testCaseService, taskService} =
      services;
    const task = await taskWith('Schema');
    await testCaseService.addTestCase(task.id, 1, {
      text: 'Saving a fact',
      expected: 'It is kept',
    });
    const docs = join(dir, 'docs');
    await services.projectService.updateProject(projectId, {folders: [docs]});

    expect(await boardService.startWorkItems(task.id, [1])).toEqual([
      {number: 1, started: true, reason: null},
    ]);

    // Started: on its own branch, in its own worktree, outside the repo.
    const folder = join(worktreeRoot, 'TUK', 'tukod-TUK-1-W1');
    expect(await itemOf(task.id, 1)).toMatchObject({
      branch: 'tukod/TUK-1-W1',
      worktreePath: folder,
    });
    expect(await columnOf(task.id, 1)).toBe('In progress');
    expect(git(folder, 'branch', '--show-current')).toBe('tukod/TUK-1-W1');
    expect(existsSync(join(folder, 'README.md'))).toBe(true);
    expect((await taskService.getTask(task.id))?.status).toBe('in_progress');

    // Its agent works in that worktree, told the column's prompt.
    const [builder] = await sessionsOf(task.id, 1);
    const options = await optionsOf(builder?.id as string);
    expect(options.cwd).toBe(folder);
    // The project's other folders come along.
    expect(options.additionalDirectories).toEqual([docs]);
    expect(await prompts(builder?.id as string)).toEqual([
      `W1 has come into "In progress".\n\n${promptOf('In progress')}`,
    ]);
    const told = options.systemPrompt?.text ?? '';
    for (const part of [
      'working on W1 of the task TUK-1, "Sessions", in the project "app"',
      `You work in ${folder}, on the branch tukod/TUK-1-W1.`,
      '# Project: app',
      '# Task TUK-1: Sessions',
      '# Your work item: W1 of TUK-1',
      'Column: In progress (you can change the code)',
      '- T1: Saving a fact Expected: It is kept [untested]',
    ]) {
      expect(told).toContain(part);
    }
    expect(await options.canUseTool?.(edit)).toBe('allow');

    // It makes the change, commits it, and says it is done: the checks pass.
    writeFileSync(join(folder, 'ok.txt'), 'done\n');
    commitAll(folder, 'Add the tables');
    const said = String(
      await call(options, 'finish_work_item', {outcome: ' Added the tables '}),
    );
    expect(said).toMatch(
      new RegExp(
        `^The check \`${CHECK.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\` passed\\. Its output:\\nall passed`,
      ),
    );
    expect(said).toMatch(
      /\n\nIt moves to "Review" once your turn ends\. Mark each test case with set_test_result first\.$/,
    );
    await call(options, 'set_test_result', {
      number: 1,
      status: 'passed',
      note: 'Kept',
    });

    // Once its turn is over, it goes to Review, with its own commit.
    const reviewer = await reviewing(task.id, 1);
    expect(await columnOf(task.id, 1)).toBe('Review');
    expect(git(repo, 'log', '-1', '--format=%s', 'tukod/TUK-1-W1')).toBe(
      'Add the tables',
    );
    expect(git(repo, 'show', 'tukod/TUK-1-W1:ok.txt')).toBe('done');
    expect(await itemOf(task.id, 1)).toMatchObject({
      outcome: 'Added the tables',
    });
    expect(await testCaseService.listTestCases(task.id, 1)).toMatchObject([
      {number: 1, status: 'passed', note: 'Kept'},
    ]);

    // A fresh agent reviews it, in the same worktree, and can only read.
    expect(await sessionsOf(task.id, 1)).toHaveLength(2);
    const review = await optionsOf(reviewer);
    expect(review.cwd).toBe(folder);
    expect(await prompts(reviewer)).toEqual([
      `W1 has come into "Review".\n\n${promptOf('Review')}`,
    ]);
    expect(await review.canUseTool?.(edit)).toBe('reject');
    expect(await review.canUseTool?.(read)).toBe('allow');
    // What the builder may do follows the column too.
    expect(await options.canUseTool?.(edit)).toBe('reject');
    expect(await types(builder?.id as string)).toEqual([
      'moved',
      'prompt',
      'message',
      'stop',
      'finished',
      'check_ran',
      'moved',
    ]);

    // The person approves: it is merged into dev, in the project's folder
    // where dev is checked out, approved, and its worktree goes.
    const approved = await boardService.moveWorkItem(
      task.id,
      1,
      await way(task.id, 'Approve'),
    );

    const done = (await services.workflowService.getBoard(task.id))?.columns.at(
      -1,
    );
    expect(approved).toEqual({moved: true, columnId: done?.id, failure: null});
    const item = await itemOf(task.id, 1);
    expect(item).toMatchObject({branch: 'tukod/TUK-1-W1', worktreePath: null});
    expect(item.approvedAt).not.toBeNull();
    expect(existsSync(folder)).toBe(false);
    expect((await taskService.getTask(task.id))?.status).toBe('approved');
    expect(git(repo, 'log', '-1', '--format=%s', 'dev')).toBe(
      "Merge branch 'tukod/TUK-1-W1' into dev",
    );
    expect(git(repo, 'branch', '--show-current')).toBe('dev');
    expect(existsSync(join(repo, 'ok.txt'))).toBe(true);
    expect(await sessionService.listWorkItemSessions(item.id)).toHaveLength(2);
  });

  it('stays where it is while its check fails or its work is uncommitted, and the agent hears why', async () => {
    const task = await taskWith('Schema');
    await services.boardService.startWorkItems(task.id, [1]);
    const [builder] = await sessionsOf(task.id, 1);
    const options = await optionsOf(builder?.id as string);

    const said = String(
      await call(options, 'finish_work_item', {outcome: 'Tried'}),
    );

    expect(said).toContain(
      'failed with exit code 1. Its output:\nok.txt is missing',
    );
    expect(said).toMatch(
      new RegExp(
        `It can't move on: \`.+\` failed, with exit code 1\\. Fix it, then call finish_work_item again\\.$`,
      ),
    );
    expect(await columnOf(task.id, 1)).toBe('In progress');
    expect(await types(builder?.id as string)).toEqual([
      'moved',
      'prompt',
      'message',
      'stop',
      'finished',
      'check_ran',
      'move_refused',
    ]);

    const item = await itemOf(task.id, 1);
    const folder = item.worktreePath as string;
    writeFileSync(join(folder, 'ok.txt'), 'done\n');
    const uncommitted = String(
      await call(options, 'finish_work_item', {outcome: 'Fixed'}),
    );
    expect(uncommitted).toMatch(
      /It can't move on: W1 has uncommitted changes:\n\?\? ok\.txt Fix it, then call finish_work_item again\.$/,
    );
    expect(await columnOf(task.id, 1)).toBe('In progress');

    commitAll(folder, 'Add ok.txt');
    await call(options, 'finish_work_item', {outcome: 'Fixed'});
    await reviewing(task.id, 1);
    expect(await columnOf(task.id, 1)).toBe('Review');
  });

  it('goes back to the agent that built it with what to fix, and takes only the moves the person can', async () => {
    const {boardService} = services;
    const task = await taskWith('Schema');
    const {builder} = await buildAndFinish(task.id);
    const back = await way(task.id, 'Changes requested');

    await expect(
      boardService.moveWorkItem(task.id, 1, back, '  '),
    ).rejects.toStrictEqual(new FormRequiredError('What to fix'));
    await expect(
      boardService.moveWorkItem(task.id, 1, await way(task.id, 'Finish')),
    ).rejects.toStrictEqual(new NotManualTransitionError('Finish'));
    await expect(
      boardService.moveWorkItem(task.id, 1, await way(task.id, 'Start')),
    ).rejects.toStrictEqual(new NotInColumnError(1, 'Start'));
    await expect(
      boardService.moveWorkItem(task.id, 2, back),
    ).rejects.toStrictEqual(new WorkItemNotFoundError(2));

    const moved = await boardService.moveWorkItem(
      task.id,
      1,
      back,
      ' Add an index ',
    );

    expect(moved.moved).toBe(true);
    expect(await columnOf(task.id, 1)).toBe('In progress');
    await vi.waitFor(async () =>
      expect((await prompts(builder)).at(-1)).toBe(
        [
          'W1 has come into "In progress".',
          promptOf('In progress'),
          'Fix what the review found.',
          'What to fix: Add an index',
        ].join('\n\n'),
      ),
    );
    expect(await sessionsOf(task.id, 1)).toHaveLength(2);
  });

  it("takes the person's comment to the agent working on it now", async () => {
    const task = await taskWith('Schema');
    const {reviewer} = await buildAndFinish(task.id);

    const session = await services.boardService.commentOnWorkItem(
      task.id,
      1,
      'Look at the index too',
    );

    expect(session.id).toBe(reviewer);
    await vi.waitFor(async () =>
      expect((await prompts(reviewer)).at(-1)).toBe('Look at the index too'),
    );
  });

  it('stays in Review, not approved, while its merge conflicts, and says why', async () => {
    const {boardService} = services;
    const task = await taskWith('Schema', 'Service');
    // Both make ok.txt the same way, and change README each its own way.
    for (const number of [1, 2]) {
      await buildAndFinish(task.id, number, {
        'README.md': `# app, by W${number}\n`,
      });
    }
    const approve = await way(task.id, 'Approve');
    await boardService.moveWorkItem(task.id, 1, approve);

    const second = await boardService.moveWorkItem(task.id, 2, approve);

    const review = (
      await services.workflowService.getBoard(task.id)
    )?.columns.find(c => c.name === 'Review');
    expect(second).toEqual({
      moved: false,
      columnId: review?.id,
      failure: {
        action: 'merge',
        message: new MergeConflictError('tukod/TUK-1-W2', 'dev').message,
      },
    });
    expect(await columnOf(task.id, 2)).toBe('Review');
    const item = await itemOf(task.id, 2);
    expect(item.approvedAt).toBeNull();
    expect(existsSync(item.worktreePath as string)).toBe(true);
    const [story] = await sessionsOf(task.id, 2);
    expect((await types(story?.id as string)).at(-1)).toBe('move_refused');
    // The merge was undone, and W1's stays.
    expect(git(repo, 'status', '--porcelain')).toBe('');
    expect(git(repo, 'show', 'dev:README.md')).toBe('# app, by W1');
  });
});

describe('approving into the base branch', () => {
  it("is refused while the base branch isn't checked out anywhere, and merges once it is", async () => {
    const {boardService} = services;
    const task = await taskWith('Schema');
    await buildAndFinish(task.id);
    const approve = await way(task.id, 'Approve');
    const review = (
      await services.workflowService.getBoard(task.id)
    )?.columns.find(c => c.name === 'Review');

    // The project's folder is on another branch, so dev is checked out nowhere.
    git(repo, 'checkout', '--quiet', '-b', 'mine');
    expect(await boardService.moveWorkItem(task.id, 1, approve)).toEqual({
      moved: false,
      columnId: review?.id,
      failure: {
        action: 'merge',
        message:
          "dev isn't checked out anywhere, so there is nowhere to merge into it.",
      },
    });
    expect(existsSync(join(repo, 'ok.txt'))).toBe(false);

    git(repo, 'checkout', '--quiet', 'dev');
    expect((await boardService.moveWorkItem(task.id, 1, approve)).moved).toBe(
      true,
    );
    expect(git(repo, 'show', 'dev:ok.txt')).toBe('done');
  });
});

describe('work items at once', () => {
  it('each run in their own worktree, and their agents read and tell each other', async () => {
    const task = await taskWith('Schema', 'Service', 'UI');

    expect(await services.boardService.startWorkItems(task.id, [1, 2])).toEqual(
      [
        {number: 1, started: true, reason: null},
        {number: 2, started: true, reason: null},
      ],
    );

    const [one, two] = [await itemOf(task.id, 1), await itemOf(task.id, 2)];
    expect(one.worktreePath).toBe(join(worktreeRoot, 'TUK', 'tukod-TUK-1-W1'));
    expect(two.worktreePath).toBe(join(worktreeRoot, 'TUK', 'tukod-TUK-1-W2'));
    expect(git(two.worktreePath as string, 'branch', '--show-current')).toBe(
      'tukod/TUK-1-W2',
    );
    const [first] = await sessionsOf(task.id, 1);
    const [second] = await sessionsOf(task.id, 2);
    const options = await optionsOf(first?.id as string);

    expect(
      await call(options, 'send_to_work_item', {
        number: 2,
        text: ' I renamed the table to facts. ',
      }),
    ).toBe("Sent: W2's agent hears it once its current turn ends.");
    await vi.waitFor(async () =>
      expect(await types(second?.id as string)).toHaveLength(7),
    );

    expect(await prompts(second?.id as string)).toEqual([
      `W2 has come into "In progress".\n\n${promptOf('In progress')}`,
      'A message from the agent working on W1:\n\nI renamed the table to facts.',
    ]);
    const story = String(
      await call(options, 'read_work_item_events', {number: 2}),
    ).split('\n');
    expect(story).toHaveLength(5);
    expect(story[0]).toBe('moved from "Todo" to "In progress"');
    expect(story[1]).toMatch(/^told: W2 has come into "In progress"\. Do this/);
    expect(
      await call(options, 'read_work_item_events', {number: 2, last: 2}),
    ).toBe(
      [
        'told: A message from the agent working on W1: I renamed the table to facts.',
        'agent: You said: A message from the agent working on W1: I renamed the table to facts.',
      ].join('\n'),
    );
    expect(await call(options, 'read_work_item_events', {number: 3})).toBe(
      'Nothing yet.',
    );
    await expect(
      call(options, 'send_to_work_item', {number: 1, text: 'x'}),
    ).rejects.toStrictEqual(new OwnWorkItemError(1));
    await expect(
      call(options, 'send_to_work_item', {number: 3, text: 'x'}),
    ).rejects.toStrictEqual(new NoWorkItemSessionError(3));
    await expect(
      call(options, 'send_to_work_item', {number: 9, text: 'x'}),
    ).rejects.toStrictEqual(new WorkItemNotFoundError(9));
  });
});

describe('a board of its own', () => {
  it('follows auto transitions its checks allow, and sends prompts, filled in, on the way', async () => {
    const {workflowService, taskService, workItemService} = services;
    const flow = await workflowService.createWorkflow('Auto');
    const todo = await workflowService.addColumn(flow.id, {
      name: 'Todo',
      category: 'unstarted',
    });
    const triage = await workflowService.addColumn(flow.id, {name: 'Triage'});
    const doing = await workflowService.addColumn(flow.id, {
      name: 'Doing',
      kind: 'agent',
      prompt: 'Build it.',
      onEnter: [
        {type: 'send_prompt', text: 'Read the README for {task.key} first.'},
      ],
    });
    const stuck = await workflowService.addColumn(flow.id, {name: 'Stuck'});
    await workflowService.addTransition(flow.id, {
      fromColumnId: todo.id,
      toColumnId: triage.id,
      name: 'Start',
    });
    await workflowService.addTransition(flow.id, {
      fromColumnId: triage.id,
      toColumnId: doing.id,
      trigger: 'auto',
      before: [{type: 'run_check', command: 'node -e "process.exit(0)"'}],
    });
    await workflowService.addTransition(flow.id, {
      fromColumnId: doing.id,
      toColumnId: stuck.id,
      trigger: 'auto',
      before: [{type: 'run_check', command: 'node -e "process.exit(3)"'}],
    });
    const task = await taskService.createTask(projectId, {
      type: 'feat',
      title: 'Auto',
      workflowId: flow.id,
    });
    await workItemService.addWorkItem(task.id, {title: 'Schema'});

    expect(await services.boardService.startWorkItems(task.id, [1])).toEqual([
      {number: 1, started: true, reason: null},
    ]);

    expect(await columnOf(task.id, 1)).toBe('Doing');
    const [session] = await sessionsOf(task.id, 1);
    await vi.waitFor(async () =>
      expect(await prompts(session?.id as string)).toEqual([
        'Read the README for TUK-1 first.',
        'W1 has come into "Doing".\n\nBuild it.',
      ]),
    );
    const events = await db.sessionEvents.listEventsBySession(
      session?.id as string,
    );
    expect(events.filter(e => e.type === 'moved').map(e => e.data)).toEqual([
      {transition: 'Start', from: 'Todo', to: 'Triage', by: 'person'},
      {transition: 'Doing', from: 'Triage', to: 'Doing', by: 'auto'},
    ]);
    expect(events.find(e => e.type === 'move_refused')?.data).toEqual({
      transition: 'Stuck',
      action: 'run_check',
      message: '`node -e "process.exit(3)"` failed, with exit code 3.',
    });
  });
});

describe('branches and gates of its own', () => {
  /** A workflow of Todo, Doing and Done, with these moves between them. */
  async function flowWith(
    start: Parameters<
      typeof services.workflowService.addTransition
    >[1]['after'],
    ship: Pick<
      Parameters<typeof services.workflowService.addTransition>[1],
      'before' | 'after'
    >,
  ) {
    const {workflowService} = services;
    const flow = await workflowService.createWorkflow('Mine');
    const todo = await workflowService.addColumn(flow.id, {
      name: 'Todo',
      category: 'unstarted',
    });
    const doing = await workflowService.addColumn(flow.id, {name: 'Doing'});
    const done = await workflowService.addColumn(flow.id, {
      name: 'Done',
      category: 'done',
    });
    await workflowService.addTransition(flow.id, {
      fromColumnId: todo.id,
      toColumnId: doing.id,
      name: 'Start',
      after: start,
    });
    await workflowService.addTransition(flow.id, {
      fromColumnId: doing.id,
      toColumnId: done.id,
      name: 'Ship',
      ...ship,
    });
    return flow;
  }

  it('names branches by the task and the project counter, holds a work item at its gates, and cleans up after', async () => {
    const {taskService, workItemService, testCaseService, questionService} =
      services;
    const {boardService} = services;
    const flow = await flowWith(
      [
        {
          type: 'create_worktree',
          name: '{task.type}/ivan-{counter}-{item.slug}',
          from: '{project.base}',
        },
      ],
      {
        before: [
          {type: 'has_worktree'},
          {type: 'test_cases_passed'},
          {type: 'questions_answered'},
          {type: 'merge', into: '{project.base}'},
        ],
        after: [
          {type: 'remove_worktree'},
          {type: 'remove_branch', name: '{item.branch}'},
        ],
      },
    );
    const task = await taskService.createTask(projectId, {
      type: 'fix',
      title: 'Login',
      workflowId: flow.id,
    });
    const question = await questionService.askQuestion(task.id, {
      text: 'Which provider?',
    });
    await workItemService.addWorkItem(task.id, {
      title: 'Google auth',
      questions: [question.number],
    });
    await workItemService.addWorkItem(task.id, {title: 'Sign out'});
    await testCaseService.addTestCase(task.id, 1, {
      text: 'Signing in',
      expected: 'It works',
    });

    await boardService.startWorkItems(task.id, [1, 2]);

    const [one, two] = [await itemOf(task.id, 1), await itemOf(task.id, 2)];
    expect(one.branch).toBe('fix/ivan-0001-google-auth');
    expect(two.branch).toBe('fix/ivan-0002-sign-out');
    const folder = join(worktreeRoot, 'TUK', 'fix-ivan-0001-google-auth');
    expect(one.worktreePath).toBe(folder);
    writeFileSync(join(folder, 'auth.txt'), 'google\n');
    commitAll(folder, 'Add Google auth');
    const ship = await way(task.id, 'Ship');
    const refusal = async () =>
      (await boardService.moveWorkItem(task.id, 1, ship)).failure?.message;

    expect(await refusal()).toBe('Not passed yet: T1 (untested).');
    await testCaseService.setTestResult(task.id, 1, 1, {status: 'passed'});
    expect(await refusal()).toBe('Not answered yet: Q1.');
    await questionService.answerQuestion(task.id, 1, {text: 'Google'});
    expect(await boardService.moveWorkItem(task.id, 1, ship)).toMatchObject({
      moved: true,
      failure: null,
    });

    expect(git(repo, 'show', 'dev:auth.txt')).toBe('google');
    expect(existsSync(folder)).toBe(false);
    expect(git(repo, 'branch', '--list', 'fix/ivan-0001-google-auth')).toBe('');
    expect(await itemOf(task.id, 1)).toMatchObject({
      branch: null,
      worktreePath: null,
    });
  });

  it("makes a branch in the project's folder for a work item with no worktree, and its gates say which it has", async () => {
    const {taskService, workItemService, boardService} = services;
    const flow = await flowWith(
      [
        {
          type: 'create_branch',
          name: '{task.type}/{item.slug}',
          from: '{project.base}',
        },
      ],
      {before: [{type: 'has_branch'}, {type: 'has_worktree'}]},
    );
    const task = await taskService.createTask(projectId, {
      type: 'chore',
      title: 'Tidy',
      workflowId: flow.id,
    });
    await workItemService.addWorkItem(task.id, {title: 'Read me'});

    await boardService.startWorkItems(task.id, [1]);

    expect(git(repo, 'branch', '--show-current')).toBe('chore/read-me');
    expect(await itemOf(task.id, 1)).toMatchObject({
      branch: 'chore/read-me',
      worktreePath: null,
    });
    expect(
      (await boardService.moveWorkItem(task.id, 1, await way(task.id, 'Ship')))
        .failure?.message,
    ).toBe('W1 has no worktree.');
  });
});
