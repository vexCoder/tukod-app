import {existsSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import type {AgentTool, SessionOptions, ToolCall} from '@tukod/infra-agent';
import {FakeAgent} from '@tukod/infra-agent/testing';
import {openDatabase, type Database} from '@tukod/infra-db';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vite-plus/test';
import {
  type BoardWorkItem,
  DEFAULT_WORKFLOW,
  FormRequiredError,
  NotInColumnError,
  NotManualTransitionError,
  NoWorkItemSessionError,
  OwnWorkItemError,
  WorkItemNotFoundError,
} from '../src/index';
import {git, makeRepo, type TestRepo} from './repo';
import {servicesFor} from './services';

/** The project's tests: they pass once the work item's change has made ok.txt. */
const CHECK =
  "node -e \"const ok = require('fs').existsSync('ok.txt'); console.log(ok ? 'all passed' : 'ok.txt is missing'); process.exit(ok ? 0 : 1)\"";

const promptOf = (column: string) =>
  DEFAULT_WORKFLOW.columns.find(c => c.name === column)?.prompt ?? '';

const edit = {toolCall: {kind: 'edit', command: null} as ToolCall};
const read = {toolCall: {kind: 'read', command: null} as ToolCall};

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
  // Every agent turn is over before the database goes.
  await vi.waitFor(() => {
    const working = services.agentHost
      .liveSessions()
      .filter(live => live.status.status === 'working');
    if (working.length > 0) throw new Error('An agent is still working.');
  });
  await services.agentHost.close();
  await db.close();
  repo.remove();
});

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
    before: [{type: 'run_check', command: CHECK}],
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

/** The board's column with this name. */
async function columnNamed(taskId: string, name: string) {
  const board = await services.workflowService.getBoard(taskId);
  const found = board?.columns.find(c => c.name === name);
  if (!found) throw new Error(`No column ${name}`);
  return found;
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

/** The work item's own session, where its builder works and its story is. */
async function ownSessionOf(taskId: string, number: number) {
  const own = (await sessionsOf(taskId, number)).find(s => s.columnId === null);
  if (!own) throw new Error(`W${number} has no session of its own`);
  return own.id;
}

/** The session's log, as its event types. */
async function types(sessionId: string) {
  return (await db.sessionEvents.listEventsBySession(sessionId)).map(
    e => e.type,
  );
}

/** What the session's agent was told, in order. */
async function prompts(sessionId: string) {
  return (await promptsLogged(sessionId)).map(
    data => (data as {text: string}).text,
  );
}

/** The session's prompts as its log keeps them: their text, and where they came from. */
async function promptsLogged(sessionId: string) {
  return (await db.sessionEvents.listEventsBySession(sessionId))
    .filter(e => e.type === 'prompt')
    .map(e => e.data);
}

/** The options the agent opened the session with, once it has. */
async function optionsOf(
  sessionId: string,
  by: FakeAgent = agent,
): Promise<SessionOptions> {
  let options: SessionOptions | undefined;
  await vi.waitFor(async () => {
    const record = await db.sessions.getSession(sessionId);
    options = by.started.find(s => s.id === record?.agentSessionId)?.options;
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
 * Resolves with the session the Review column keeps for the work item, once
 * it has `count` prompts: the move to Review is over, its actions and all.
 */
async function reviewing(
  taskId: string,
  number: number,
  count = 1,
): Promise<string> {
  const review = await columnNamed(taskId, 'Review');
  let reviewer = '';
  await vi.waitFor(async () => {
    const kept = (await sessionsOf(taskId, number)).find(
      s => s.columnId === review.id,
    );
    expect(kept).toBeDefined();
    reviewer = kept?.id as string;
    expect(await prompts(reviewer)).toHaveLength(count);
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
  const builder = await ownSessionOf(taskId, number);
  const options = await optionsOf(builder);
  const task = await services.taskService.getTask(taskId);
  for (const [name, text] of Object.entries({'ok.txt': 'done\n', ...files})) {
    writeFileSync(join(task?.worktreePath as string, name), text);
  }
  await call(options, 'finish_work_item', {outcome: 'Added the tables'});
  const reviewer = await reviewing(taskId, number);
  return {builder, reviewer, options};
}

describe('a work item on the Default board', () => {
  it("is built in the task's worktree in its own session, checked, reviewed by an agent that only reads in a session Review keeps, and approved, with no git of tukod's", async () => {
    const {boardService, testCaseService, taskService} = services;
    const task = await taskWith('Schema');
    await testCaseService.addTestCase(task.id, 1, {
      text: 'Saving a fact',
      expected: 'It is kept',
    });
    const docs = join(repo.dir, 'docs');
    await services.projectService.updateProject(projectId, {folders: [docs]});
    const folder = join(repo.worktreeRoot, 'TUK', 'TUK-1');
    expect(task.worktreePath).toBe(folder);

    expect(await boardService.startWorkItems(task.id, [1])).toEqual([
      {number: 1, started: true, reason: null},
    ]);
    expect(await columnOf(task.id, 1)).toBe('In progress');
    expect((await taskService.getTask(task.id))?.status).toBe('in_progress');

    // Its agent works in the task's worktree, in the work item's own
    // session, reaching the project's folders, told the column's prompt.
    const builder = await ownSessionOf(task.id, 1);
    const options = await optionsOf(builder);
    expect(options.cwd).toBe(folder);
    expect(options.additionalDirectories).toEqual([repo.repo, docs]);
    expect(await prompts(builder)).toEqual([
      `W1 has come into "In progress".\n\n${promptOf('In progress')}`,
    ]);
    const told = options.systemPrompt?.text ?? '';
    for (const part of [
      'working on W1 of the task TUK-1, "Sessions", in the project "app"',
      `You work in ${folder}: the task's worktree`,
      `You can also reach the project's own folder, ${repo.repo}, and ${docs}.`,
      "The agents of the task's other work items work in the same worktree",
      'tukod makes no branches or commits, and merges nothing',
      '# Project: app',
      '# Task TUK-1: Sessions',
      `Worktree: ${folder}`,
      '# Your work item: W1 of TUK-1',
      'Column: In progress (you can change the code)',
      '- T1: Saving a fact Expected: It is kept [untested]',
    ]) {
      expect(told).toContain(part);
    }
    expect(await options.canUseTool?.(edit)).toBe('allow');

    // It makes the change and says it is done: the checks pass.
    writeFileSync(join(folder, 'ok.txt'), 'done\n');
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

    // Once its turn is over, it goes to Review.
    const reviewer = await reviewing(task.id, 1);
    expect(await columnOf(task.id, 1)).toBe('Review');
    expect(await itemOf(task.id, 1)).toMatchObject({
      outcome: 'Added the tables',
      pendingTransitionId: null,
    });
    expect(await testCaseService.listTestCases(task.id, 1)).toMatchObject([
      {number: 1, status: 'passed', note: 'Kept'},
    ]);

    // Another agent reviews it, in the same worktree, and can only read.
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
    // Its mark is in its story, whether or not the move beat it there.
    expect(
      (await types(builder)).filter(type => type !== 'test_marked'),
    ).toEqual([
      'moved',
      'prompt',
      'message',
      'stop',
      'finished',
      'check_ran',
      'moved',
    ]);
    expect(
      (await db.sessionEvents.listEventsBySession(builder))
        .filter(e => e.type === 'test_marked')
        .map(e => e.data),
    ).toEqual([{number: 1, status: 'passed', note: 'Kept'}]);
    // The board's prompts say which column they come from.
    expect(await promptsLogged(builder)).toEqual([
      {
        text: `W1 has come into "In progress".\n\n${promptOf('In progress')}`,
        source: {column: 'In progress'},
      },
    ]);
    expect(await promptsLogged(reviewer)).toEqual([
      {
        text: `W1 has come into "Review".\n\n${promptOf('Review')}`,
        source: {column: 'Review'},
      },
    ]);

    // The person approves it.
    const approved = await boardService.moveWorkItem(
      task.id,
      1,
      await way(task.id, 'Approve'),
    );

    const done = await columnNamed(task.id, 'Done');
    expect(approved).toEqual({moved: true, columnId: done.id, failure: null});
    expect((await itemOf(task.id, 1)).approvedAt).not.toBeNull();
    expect((await taskService.getTask(task.id))?.status).toBe('approved');
    // tukod made no branch and no commit, and left the worktree be.
    expect(git(repo.repo, 'branch', '--format=%(refname:short)')).toBe('dev');
    expect(git(folder, 'rev-parse', 'HEAD')).toBe(
      git(repo.repo, 'rev-parse', 'dev'),
    );
    expect(git(folder, 'status', '--porcelain')).toBe('?? ok.txt');
  });

  it('stays where it is while its check fails, and the agent hears why', async () => {
    const task = await taskWith('Schema');
    await services.boardService.startWorkItems(task.id, [1]);
    const builder = await ownSessionOf(task.id, 1);
    const options = await optionsOf(builder);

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
    expect((await itemOf(task.id, 1)).pendingTransitionId).toBeNull();
    expect(await types(builder)).toEqual([
      'moved',
      'prompt',
      'message',
      'stop',
      'finished',
      'check_ran',
      'move_refused',
    ]);

    writeFileSync(join(task.worktreePath as string, 'ok.txt'), 'done\n');
    await call(options, 'finish_work_item', {outcome: 'Fixed'});
    await reviewing(task.id, 1);
    expect(await columnOf(task.id, 1)).toBe('Review');
  });

  it('goes back to the agent that built it with what to fix, and back to the same reviewer after', async () => {
    const {boardService} = services;
    const task = await taskWith('Schema');
    const {builder, reviewer, options} = await buildAndFinish(task.id);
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

    // Done again, it goes back to the session Review keeps for it.
    await call(options, 'finish_work_item', {outcome: 'Added the index'});
    expect(await reviewing(task.id, 1, 2)).toBe(reviewer);
    expect(await sessionsOf(task.id, 1)).toHaveLength(2);
  });

  it("takes the person's comment to the agent working on it now", async () => {
    const task = await taskWith('Schema');
    const {builder, reviewer} = await buildAndFinish(task.id);

    const session = await services.boardService.commentOnWorkItem(
      task.id,
      1,
      'Look at the index too',
    );

    expect(session.id).toBe(reviewer);
    await vi.waitFor(async () =>
      expect((await prompts(reviewer)).at(-1)).toBe('Look at the index too'),
    );
    expect(await prompts(builder)).not.toContain('Look at the index too');
    // The person's own words come from no column.
    expect((await promptsLogged(reviewer)).at(-1)).toEqual({
      text: 'Look at the index too',
    });
  });
});

describe('a finish', () => {
  it("isn't lost when the app stops before the agent's turn ends: the work item moves once it starts again", async () => {
    const task = await taskWith('Schema');
    await services.boardService.startWorkItems(task.id, [1]);
    const builder = await ownSessionOf(task.id, 1);
    const options = await optionsOf(builder);
    writeFileSync(join(task.worktreePath as string, 'ok.txt'), 'done\n');
    // A turn that stays open, like an agent still talking.
    void services.sessionService.send(builder, 'wait');
    await vi.waitFor(() => expect(agent.sessions[0]?.id).toBeDefined());
    await vi.waitFor(async () =>
      expect(await prompts(builder)).toContain('wait'),
    );

    await call(options, 'finish_work_item', {outcome: 'Added the tables'});

    const finish = await way(task.id, 'Finish');
    expect(await itemOf(task.id, 1)).toMatchObject({
      pendingTransitionId: finish,
    });
    expect(await columnOf(task.id, 1)).toBe('In progress');

    // The app stops and starts again, with a new agent program.
    const before = services;
    const again = new FakeAgent();
    services = servicesFor(db, {agent: again, worktreeRoot: repo.worktreeRoot});
    await services.boardService.resumePendingMoves();

    expect(await columnOf(task.id, 1)).toBe('Review');
    expect((await itemOf(task.id, 1)).pendingTransitionId).toBeNull();
    const reviewer = await reviewing(task.id, 1);
    expect((await optionsOf(reviewer, again)).cwd).toBe(task.worktreePath);
    // It wasn't checked again: the checks passed when the agent finished.
    expect(
      (await types(builder)).filter(type => type === 'check_ran'),
    ).toHaveLength(1);

    // The old turn ending later moves nothing more.
    agent.sessions[0]?.finish();
    await vi.waitFor(() =>
      expect(
        before.agentHost.liveSessions().every(l => l.status.status === 'idle'),
      ).toBe(true),
    );
    await new Promise(resolve => setTimeout(resolve, 50));
    expect(await columnOf(task.id, 1)).toBe('Review');
    expect(await types(builder)).not.toContain('move_failed');
    await before.agentHost.close();
  });
});

describe('a task', () => {
  it("stops its work items' agents when it is cancelled", async () => {
    const task = await taskWith('Schema');
    await services.boardService.startWorkItems(task.id, [1]);
    const builder = await ownSessionOf(task.id, 1);
    const turn = services.sessionService.send(builder, 'wait');
    await vi.waitFor(async () =>
      expect((await services.sessionService.getSession(builder)).status).toBe(
        'working',
      ),
    );
    await vi.waitFor(async () =>
      expect(await prompts(builder)).toContain('wait'),
    );

    await services.taskService.cancelTask(task.id);

    expect(await turn).toBe('cancelled');
    expect((await services.sessionService.getSession(builder)).status).toBe(
      'idle',
    );
    expect(existsSync(task.worktreePath as string)).toBe(true);
  });

  it('is merged by its agents, who say so, and its worktree goes once the turn ends', async () => {
    const task = await taskWith('Schema');
    const {builder, options} = await buildAndFinish(task.id);
    const folder = task.worktreePath as string;
    // The agent does the git, the way the project's rules say.
    git(folder, 'checkout', '--quiet', '-b', 'feat/0001-sessions');
    git(folder, 'add', '--all');
    git(folder, 'commit', '--quiet', '-m', 'feat: add the tables');
    git(repo.repo, 'merge', '--quiet', '--ff-only', 'feat/0001-sessions');

    expect(await call(options, 'task_merged', {})).toBe(
      `The worktree at ${folder} is removed once your turn ends.`,
    );

    await vi.waitFor(() => expect(existsSync(folder)).toBe(false));
    await vi.waitFor(async () =>
      expect(await types(builder)).toContain('worktree_removed'),
    );
    expect(
      (await services.taskService.getTask(task.id))?.worktreePath,
    ).toBeNull();
    expect(git(repo.repo, 'show', 'dev:ok.txt')).toBe('done');
    expect(git(repo.repo, 'branch', '--list', 'feat/0001-sessions')).toContain(
      'feat/0001-sessions',
    );
  });
});

describe('work items at once', () => {
  it("share the task's worktree, and their agents see, read, wait for and tell each other", async () => {
    const task = await taskWith('Schema', 'Service', 'UI');

    expect(await services.boardService.startWorkItems(task.id, [1, 2])).toEqual(
      [
        {number: 1, started: true, reason: null},
        {number: 2, started: true, reason: null},
      ],
    );

    const first = await ownSessionOf(task.id, 1);
    const second = await ownSessionOf(task.id, 2);
    const options = await optionsOf(first);
    expect(options.cwd).toBe(task.worktreePath);
    expect((await optionsOf(second)).cwd).toBe(task.worktreePath);

    expect(
      await call(options, 'send_to_work_item', {
        number: 2,
        text: ' I renamed the table to facts. ',
      }),
    ).toBe("Sent: W2's agent hears it once its current turn ends.");
    await vi.waitFor(async () => expect(await types(second)).toHaveLength(7));
    expect(await prompts(second)).toEqual([
      `W2 has come into "In progress".\n\n${promptOf('In progress')}`,
      'A message from the agent working on W1:\n\nI renamed the table to facts.',
    ]);

    expect(await call(options, 'wait_for_work_item', {number: 2})).toBe(
      'W2\'s agent is idle now, in "In progress".',
    );
    expect(await call(options, 'get_work_item', {number: 2})).toMatch(
      /^# W2 of TUK-1\nTitle: Service\nDescription: None\.\nColumn: In progress \(its agent can change the code\)\nAgent: idle\n/,
    );

    const story = String(
      await call(options, 'get_work_item_events', {number: 2}),
    ).split('\n');
    expect(story[0]).toBe('Events 1–7 of 7 of W2:');
    expect(story[1]).toMatch(
      /^1\. \d{4}-\d\d-\d\d \d\d:\d\d:\d\dZ \[own session\] moved from "Todo" to "In progress" along "Start", by person$/,
    );
    expect(story[2]).toMatch(
      /^2\. .+ \[own session\] told: W2 has come into "In progress"\./,
    );
    expect(
      String(
        await call(options, 'get_work_item_events', {
          number: 2,
          from: 5,
          to: 6,
        }),
      ).replace(/\d{4}-\d\d-\d\d \d\d:\d\d:\d\dZ/g, 'T'),
    ).toBe(
      [
        'Events 5–6 of 7 of W2:',
        '5. T [own session] told: A message from the agent working on W1:\n\nI renamed the table to facts.',
        '6. T [own session] agent: You said: A message from the agent working on W1:\n\nI renamed the table to facts.',
      ].join('\n'),
    );
    expect(await call(options, 'get_work_item_events', {number: 3})).toBe(
      'W3 has no events yet.',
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

  it('wait for another to reach a column', async () => {
    const task = await taskWith('Schema', 'Service');
    await services.boardService.startWorkItems(task.id, [1, 2]);
    const options = await optionsOf(await ownSessionOf(task.id, 1));
    const two = await optionsOf(await ownSessionOf(task.id, 2));

    const waiting = call(options, 'wait_for_work_item', {
      number: 2,
      column: 'review',
    });
    writeFileSync(join(task.worktreePath as string, 'ok.txt'), 'done\n');
    await call(two, 'finish_work_item', {outcome: 'Done'});

    expect(await waiting).toBe('W2 is in "Review" now.');
    await reviewing(task.id, 2);
  });
});

describe('a board', () => {
  it('is watched with its work items and their sessions, as they move and their agents work', async () => {
    const task = await taskWith('Schema');
    const doing = await columnNamed(task.id, 'In progress');
    const heard: BoardWorkItem[][] = [];
    const stop = services.boardService.watchBoard(task.id, items =>
      heard.push(items),
    );
    await vi.waitFor(() => expect(heard).toHaveLength(1));
    expect(heard[0]?.map(i => [i.number, i.sessions])).toEqual([[1, []]]);

    await services.boardService.startWorkItems(task.id, [1]);
    const builder = await ownSessionOf(task.id, 1);
    void services.sessionService.send(builder, 'wait');

    await vi.waitFor(() =>
      expect(
        heard.at(-1)?.map(i => [i.columnId, i.sessions.map(s => s.status)]),
      ).toEqual([[doing.id, ['working']]]),
    );
    await vi.waitFor(async () =>
      expect(await prompts(builder)).toContain('wait'),
    );
    agent.sessions[0]?.finish();
    await vi.waitFor(() =>
      expect(heard.at(-1)?.[0]?.sessions.map(s => s.status)).toEqual(['idle']),
    );

    const count = heard.length;
    stop();
    await services.workItemService.addWorkItem(task.id, {title: 'Later'});
    await new Promise(resolve => setTimeout(resolve, 50));
    expect(heard).toHaveLength(count);
  });

  it('gives its work items with their sessions', async () => {
    const task = await taskWith('Schema', 'Service');
    const {builder, reviewer} = await buildAndFinish(task.id);

    const items = await services.boardService.listWorkItems(task.id);

    expect(items.map(i => [i.number, i.sessions.map(s => s.id)])).toEqual([
      [1, [builder, reviewer]],
      [2, []],
    ]);
  });

  it("gives each work item's test counts, which its watchers hear change, and what refused its last move until a move clears it", async () => {
    const {boardService, testCaseService} = services;
    const task = await taskWith('Schema', 'Service');
    const heard: BoardWorkItem[][] = [];
    const stop = boardService.watchBoard(task.id, items => heard.push(items));
    const counts = () =>
      heard.at(-1)?.map(i => [i.number, i.tests.passed, i.tests.total]);
    await vi.waitFor(() =>
      expect(counts()).toEqual([
        [1, 0, 0],
        [2, 0, 0],
      ]),
    );

    await testCaseService.addTestCase(task.id, 1, {text: 'Saving a fact'});
    await testCaseService.addTestCase(task.id, 1, {text: 'Deleting it'});
    await vi.waitFor(() =>
      expect(counts()).toEqual([
        [1, 0, 2],
        [2, 0, 0],
      ]),
    );
    await testCaseService.setTestResult(task.id, 1, 2, {status: 'passed'});
    await vi.waitFor(() =>
      expect(counts()).toEqual([
        [1, 1, 2],
        [2, 0, 0],
      ]),
    );
    await testCaseService.removeTestCase(task.id, 1, 1);
    await vi.waitFor(() =>
      expect(counts()).toEqual([
        [1, 1, 1],
        [2, 0, 0],
      ]),
    );
    stop();

    // Its check fails: the board refuses the move, and says why.
    await boardService.startWorkItems(task.id, [1]);
    const builder = await ownSessionOf(task.id, 1);
    const options = await optionsOf(builder);
    await call(options, 'finish_work_item', {outcome: 'Tried'});
    const refusal = (await db.sessionEvents.listEventsBySession(builder)).find(
      e => e.type === 'move_refused',
    );
    const [refused, untouched] = await boardService.listWorkItems(task.id);
    expect(refused?.failure).toEqual({
      message: `\`${CHECK}\` failed, with exit code 1.`,
      at: refusal?.createdAt,
    });
    expect(untouched?.failure).toBeNull();
    expect(untouched?.sessions).toEqual([]);

    // Fixed, it moves on, and the failure is gone.
    writeFileSync(join(task.worktreePath as string, 'ok.txt'), 'done\n');
    await call(options, 'finish_work_item', {outcome: 'Fixed'});
    await reviewing(task.id, 1);
    const [moved] = await boardService.listWorkItems(task.id);
    expect(moved?.failure).toBeNull();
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
      color: 'amber',
      onEnter: [
        {type: 'send_prompt', text: 'Read the README for {task.key} first.'},
      ],
    });
    const stuck = await workflowService.addColumn(flow.id, {
      name: 'Stuck',
      color: 'red',
    });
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
    const session = await ownSessionOf(task.id, 1);
    await vi.waitFor(async () =>
      expect(await prompts(session)).toEqual([
        'Read the README for TUK-1 first.',
        'W1 has come into "Doing".\n\nBuild it.',
      ]),
    );
    const events = await db.sessionEvents.listEventsBySession(session);
    expect(events.filter(e => e.type === 'moved').map(e => e.data)).toEqual([
      {
        transition: 'Start',
        from: 'Todo',
        to: 'Triage',
        colors: {from: 'gray', to: 'gray'},
        by: 'person',
      },
      {
        transition: 'Doing',
        from: 'Triage',
        to: 'Doing',
        colors: {from: 'gray', to: 'amber'},
        by: 'auto',
      },
    ]);
    expect(events.find(e => e.type === 'move_refused')?.data).toEqual({
      transition: 'Stuck',
      from: 'Doing',
      to: 'Stuck',
      colors: {from: 'amber', to: 'red'},
      action: 'run_check',
      message: '`node -e "process.exit(3)"` failed, with exit code 3.',
    });
    // Its prompts came from the column it went into.
    expect(events.filter(e => e.type === 'prompt').map(e => e.data)).toEqual([
      {
        text: 'Read the README for TUK-1 first.',
        source: {column: 'Doing'},
      },
      {
        text: 'W1 has come into "Doing".\n\nBuild it.',
        source: {column: 'Doing'},
      },
    ]);
    // What refused the last move stays on the board.
    const [item] = await services.boardService.listWorkItems(task.id);
    expect(item?.failure?.message).toBe(
      '`node -e "process.exit(3)"` failed, with exit code 3.',
    );
  });

  it("tells each work item's agent a name from the project's counter, and holds it at its gates until the questions its agent asked are answered", async () => {
    const {
      workflowService,
      taskService,
      workItemService,
      testCaseService,
      questionService,
      boardService,
    } = services;
    const flow = await workflowService.createWorkflow('Mine');
    const todo = await workflowService.addColumn(flow.id, {
      name: 'Todo',
      category: 'unstarted',
    });
    const doing = await workflowService.addColumn(flow.id, {
      name: 'Doing',
      kind: 'agent',
      prompt: 'Build it.',
      canEdit: true,
      onEnter: [
        {
          type: 'send_prompt',
          text: 'Name your branch {task.type}/ivan-{counter}-{item.slug}.',
        },
      ],
    });
    const done = await workflowService.addColumn(flow.id, {
      name: 'Done',
      category: 'done',
    });
    await workflowService.addTransition(flow.id, {
      fromColumnId: todo.id,
      toColumnId: doing.id,
      name: 'Start',
    });
    await workflowService.addTransition(flow.id, {
      fromColumnId: doing.id,
      toColumnId: done.id,
      name: 'Ship',
      before: [{type: 'test_cases_passed'}, {type: 'questions_answered'}],
      after: [{type: 'approve'}],
    });
    const task = await taskService.createTask(projectId, {
      type: 'fix',
      title: 'Login',
      workflowId: flow.id,
    });
    await workItemService.addWorkItem(task.id, {title: 'Google auth'});
    await workItemService.addWorkItem(task.id, {title: 'Sign out'});
    await testCaseService.addTestCase(task.id, 1, {
      text: 'Signing in',
      expected: 'It works',
    });

    await boardService.startWorkItems(task.id, [1, 2]);

    await vi.waitFor(async () =>
      expect(await prompts(await ownSessionOf(task.id, 1))).toEqual([
        'Name your branch fix/ivan-0001-google-auth.',
        'W1 has come into "Doing".\n\nBuild it.',
      ]),
    );
    await vi.waitFor(async () =>
      expect((await prompts(await ownSessionOf(task.id, 2)))[0]).toBe(
        'Name your branch fix/ivan-0002-sign-out.',
      ),
    );
    // W1's agent asks; a question asked any other way doesn't hold W1.
    const own = await ownSessionOf(task.id, 1);
    const options = await optionsOf(own);
    expect(
      await call(options, 'ask_question', {
        text: 'Which provider?',
        options: [{label: 'Google'}, {label: 'GitHub'}],
      }),
    ).toBe('Asked Q1. The answer is sent to you here once the person answers.');
    await questionService.askQuestion(task.id, {text: 'Who reviews it?'});
    expect(await call(options, 'get_task', {})).toContain(
      '- Q1: Which provider? (asked by W1)\n  1. Google\n  2. GitHub\n  Not answered yet.\n- Q2: Who reviews it?\n',
    );
    const w1 = await itemOf(task.id, 1);
    expect(
      (await questionService.listWorkItemQuestions(w1.id)).map(q => q.number),
    ).toEqual([1]);
    const ship = await way(task.id, 'Ship');
    const refusal = async () =>
      (await boardService.moveWorkItem(task.id, 1, ship)).failure?.message;

    expect(await refusal()).toBe('Not passed yet: T1 (untested).');
    await testCaseService.setTestResult(task.id, 1, 1, {status: 'passed'});
    expect(await refusal()).toBe('Not answered yet: Q1.');
    await questionService.answerQuestion(task.id, 1, {
      options: [0],
      text: 'with PKCE',
    });

    // The asking agent's session logs the question and its answer, and the
    // agent is told the answer.
    await vi.waitFor(async () =>
      expect((await prompts(own)).at(-1)).toBe(
        'The person answered Q1, "Which provider?": Google, with PKCE',
      ),
    );
    const events = await db.sessionEvents.listEventsBySession(own);
    expect(
      events
        .filter(e => e.type.startsWith('question_'))
        .map(e => [e.type, e.data]),
    ).toEqual([
      [
        'question_asked',
        {
          number: 1,
          text: 'Which provider?',
          options: [
            {label: 'Google', description: null},
            {label: 'GitHub', description: null},
          ],
          multiple: false,
        },
      ],
      ['question_answered', {number: 1, answer: 'Google, with PKCE'}],
    ]);
    expect(await boardService.moveWorkItem(task.id, 1, ship)).toMatchObject({
      moved: true,
      failure: null,
    });
    expect((await itemOf(task.id, 1)).approvedAt).not.toBeNull();
  });
});
