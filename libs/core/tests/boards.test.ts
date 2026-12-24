import {
  existsSync,
  mkdirSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import {join} from 'node:path';
import type {AgentTool, SessionOptions} from '@tukod/infra-agent';
import {FakeAgent} from '@tukod/infra-agent/testing';
import {openDatabase, type Database} from '@tukod/infra-db';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vite-plus/test';
import {
  type BoardTask,
  ProjectBusyError,
  READY_MADE_WORKFLOWS,
  TaskClosedError,
  UnknownColumnError,
} from '../src/index';
import {git, makeRepo, type TestRepo} from './repo';
import {REVIEW_WORKFLOW} from './review-workflow';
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
  await db.workflows.seedWorkflows([
    ...READY_MADE_WORKFLOWS,
    {name: 'Two agents', shape: REVIEW_WORKFLOW},
  ]);
  ({id: projectId} = await services.projectService.addProject({
    folder: repo.repo,
    name: 'app',
    key: 'TUK',
    baseBranch: 'dev',
  }));
});

afterEach(async () => {
  // A turn left open would hold the end up.
  for (const {id} of await db.tasks.listTasksByProject(projectId)) {
    await services.graphRunner.halt(id);
  }
  await services.graphRunner.settle();
  services.stopListening();
  await services.agentHost.close();
  await db.close();
  repo.remove();
});

/** Waits until it holds: real git takes its time. */
const until = <T>(check: () => T | Promise<T>) =>
  vi.waitFor(check, {timeout: 40_000, interval: 20});

/** A task with work items of these titles. */
async function taskWith(...titles: string[]): Promise<string> {
  const task = await services.taskService.createTask(projectId, {
    type: 'feat',
    title: 'Add sessions',
  });
  for (const title of titles) {
    await services.workItemService.addWorkItem(task.id, {title});
  }
  return task.id;
}

const move = (taskId: string, to: string) =>
  services.boardService.moveTask(taskId, to);

/** The card, with where it is by its column's name. */
async function card(taskId: string): Promise<BoardTask & {column: string}> {
  const [task, columns] = await Promise.all([
    services.boardService.getTask(taskId),
    services.workflowService.columnsOf(projectId),
  ]);
  const column = columns.find(c => c.id === task.columnId)?.name ?? '';
  return {...task, column};
}

/** Its one named agent, as its ticket shows it. */
const build = async (taskId: string) => (await card(taskId)).agents[0];

/** Where each of its work items is, in order. */
const items = async (taskId: string) =>
  (await card(taskId)).workItems.map(item => item.status);

/** Everything agents were told, in order. */
async function prompts(taskId: string): Promise<string[]> {
  const events = await services.sessionService.listTaskEvents(taskId);
  return events
    .filter(e => e.type === 'prompt')
    .map(e => (e.data as {text: string}).text);
}

/** What a comment is sent with, to an agent that isn't at work. */
const NOTE = '(If this tells you to stop or wait, use pause.)';

/** What happened to the task, by type, of these types. */
async function story(taskId: string, ...types: string[]) {
  const events = await services.sessionService.listTaskEvents(taskId);
  return events.filter(e => types.includes(e.type)).map(e => e.data);
}

/** Uses one of the agent's tools, as it would in its turn. */
async function use(
  {tools = []}: SessionOptions,
  name: string,
  input: Record<string, unknown>,
): Promise<unknown> {
  const tool = tools.find(t => t.name === name) as AgentTool;
  return tool.run(tool.input.parse(input));
}

/**
 * An agent that does what it is told: the work items left, each turned on,
 * worked on by `each`, and finished; and nothing else.
 */
function doing(
  taskId: string,
  each: (number: number, options: SessionOptions) => unknown = () => {},
) {
  return async (text: string, options: SessionOptions) => {
    if (!/work items|asks for changes/.test(text)) return;
    for (const {number, status} of (await card(taskId)).workItems) {
      if (status === 'done') continue;
      await use(options, 'start_work_item', {number});
      await each(number, options);
      await use(options, 'finish_work_item', {outcome: `Did W${number}.`});
    }
  };
}

/** Puts the project on the workflow with a Reviewer. */
async function reviewed() {
  const all = await services.workflowService.listWorkflows();
  const found = all.find(w => w.name === 'Two agents');
  await services.boardService.useWorkflow(projectId, found?.id ?? '');
}

describe('the env of a task', () => {
  it('is one its agent can swap while it works, in its folder at once, saying who it was', async () => {
    writeFileSync(join(repo.repo, '.git', 'info', 'exclude'), '.env\n');
    writeFileSync(join(repo.repo, '.env'), 'DB=shared\n');
    const local = await services.envService.addEnv(projectId, {
      name: 'Local',
      text: 'DB=localhost\n',
    });
    const id = await taskWith('Table');
    const said: unknown[] = [];
    agent.work = doing(id, async (_, options) => {
      const env = () => readFileSync(join(options.cwd, '.env'), 'utf8');
      said.push(await use(options, 'list_envs', {}), env());
      said.push(await use(options, 'use_env', {env: 'Local'}), env());
      said.push(await use(options, 'list_envs', {}));
    });

    await move(id, 'In progress');
    await until(async () => expect((await card(id)).column).toBe('Review'));

    expect(said).toEqual([
      '- env: Default (the task has this one), Local',
      'DB=shared\n',
      'They are in your folder now.',
      'DB=localhost\n',
      '- env: Default, Local (the task has this one)',
    ]);
    expect(await services.taskService.getTask(id)).toMatchObject({
      envId: local.id,
      envBy: {kind: 'agent', name: 'Build'},
    });
  });
});

describe('the scope of a task', () => {
  it('is filled in by its agent, with a test case for what could break, and read back in get_task', async () => {
    const id = await taskWith('Table');
    await services.taskService.updateTask(id, {overview: 'People sign in.'});
    let read: unknown;
    agent.work = doing(id, async (_, options) => {
      await use(options, 'update_task', {
        scope: [
          {scope: 'web', module: 'sign-in/', changes: 'A form', impact: 'low'},
          {
            scope: 'api',
            module: 'users.ts',
            changes: 'A new column',
            impact: 'high',
            notes: 'Every sign-in reads it.',
          },
        ],
        left_out: 'Other sign-ins',
      });
      expect(
        await use(options, 'add_test_case', {
          text: 'An old account signs in',
          expected: 'It still can',
        }),
      ).toBe('Added T1 to W1.');
      read = await use(options, 'get_task', {});
    });

    await move(id, 'In progress');
    await until(async () => expect((await card(id)).column).toBe('Review'));

    expect(await services.taskService.getTask(id)).toMatchObject({
      overview: 'People sign in.',
      scope: [
        {
          number: 1,
          module: 'users.ts',
          impact: 'high',
          notes: 'Every sign-in reads it.',
        },
        {number: 2, module: 'sign-in/', impact: 'low', notes: ''},
      ],
      leftOut: 'Other sign-ins',
    });
    expect(read).toContain(
      [
        '## Scope',
        '- S1: api, users.ts: A new column. Impact: High. Every sign-in reads it.',
        '- S2: web, sign-in/: A form. Impact: Low.',
        'Left out: Other sign-ins',
      ].join('\n'),
    );
    expect(read).toContain(
      'T1: An old account signs in Expected: It still can [untested]',
    );
  });
});

describe('starting a task', () => {
  it('has Build do its work items when it moves to In progress, then waits in Review', async () => {
    const id = await taskWith('Table', 'Login', 'Tests');
    const seen: string[][] = [];
    agent.work = doing(id, async (number, {cwd}) => {
      seen.push(await items(id));
      writeFileSync(join(cwd, `${number}.ts`), 'x\n');
    });

    expect((await move(id, 'In progress')).moved).toBe(true);
    await until(async () => expect((await card(id)).column).toBe('Review'));

    expect(seen).toEqual([
      ['active', 'todo', 'todo'],
      ['done', 'active', 'todo'],
      ['done', 'done', 'active'],
    ]);
    const {files} = await services.worktreeService.taskDiff(id);
    expect(files.map(f => [f.path, f.owners])).toEqual([
      ['1.ts', [1]],
      ['2.ts', [2]],
      ['3.ts', [3]],
    ]);
    // One message, one conversation, all in the task's folder.
    expect(await prompts(id)).toEqual(['Do the work items of TUK-1.']);
    expect(agent.started).toHaveLength(1);
    expect(agent.started[0]?.options.cwd).toBe((await card(id)).worktreePath);
    expect(await card(id)).toMatchObject({
      status: 'in_progress',
      attention: null,
      state: 'idle',
      agents: [{name: 'Build', running: false, why: 'finished'}],
    });
    const one = await services.workItemService.getWorkItem(id, 1);
    expect(one.outcome).toBe('Did W1.');
  });

  it('starts its agent with all its instructions say, and nothing else', async () => {
    const board = await services.workflowService.boardOf(projectId);
    const [first] = board?.agents ?? [];
    await services.factService.setFact(projectId, {
      key: 'rule.commits',
      label: 'Commits',
      value: 'One line each.',
    });
    const id = await taskWith('Table');
    const start = async (instructions: string) => {
      await services.workflowService.updateAgent(first?.id ?? '', {
        instructions,
      });
      const task = await services.taskService.getTask(id);
      await services.agentSessionService.clearSession(
        task as BoardTask,
        first as NonNullable<typeof first>,
      );
      const before = agent.started.length;
      await services.boardService.commentOnTask(id, 'Hello');
      await until(() => expect(agent.started).toHaveLength(before + 1));
      return agent.started.at(-1)?.options.systemPrompt?.text;
    };

    const whole = await start(first?.instructions ?? '');
    expect(whole).toContain('You are Build, an agent in tukod');
    expect(whole).toContain('1. What the person says');
    expect(whole).toContain(
      '- In progress: A task moved here has Build told: "Do the work items of TUK-1."',
    );
    expect(whole).toContain('The task is in "To do" now.');
    expect(whole).toContain('# Project: app');
    expect(whole).toContain('- Commits: One line each.');
    expect(whole).toContain('- W1: Table (to do)');
    expect(whole).toContain("You do the task's work items.");

    expect(await start('Only say hi about {task.key} of {project.name}.')).toBe(
      'Only say hi about TUK-1 of app.',
    );
    expect(await start('')).toBeUndefined();
  });

  it('goes on with what is left while its agent has not finished it all', async () => {
    const id = await taskWith('Table', 'Login');
    agent.work = async (text, options) => {
      const number = text.startsWith('Carry on') ? 2 : 1;
      await use(options, 'start_work_item', {number});
      await use(options, 'finish_work_item', {outcome: 'Done.'});
    };

    await move(id, 'In progress');
    await until(async () => expect((await card(id)).column).toBe('Review'));

    expect(await prompts(id)).toEqual([
      'Do the work items of TUK-1.',
      'Carry on with the rest of the work items.',
    ]);
  });

  it('stops after telling it five times to carry on, for the person to say', async () => {
    const id = await taskWith('Table');

    await move(id, 'In progress');
    await until(async () =>
      expect(await card(id)).toMatchObject({
        column: 'In progress',
        state: 'paused',
        attention: {
          kind: 'stopped',
          message: 'Build stopped: it went round 5 times on its own',
        },
      }),
    );

    expect(await prompts(id)).toHaveLength(6);
    expect(await build(id)).toMatchObject({why: 'loop', canContinue: true});
    // Moving it is the person's say too.
    await move(id, 'To do');
    expect(await card(id)).toMatchObject({state: 'idle', attention: null});
  });

  it('stops when it goes back to To do, keeping its changes, and goes on with what is left', async () => {
    const id = await taskWith('Table', 'Login');
    let hold = true;
    agent.work = doing(id, async (number, {cwd}) => {
      writeFileSync(join(cwd, `${number}.ts`), 'x\n');
      if (number === 2 && hold) await new Promise(() => {});
    });
    await move(id, 'In progress');
    await until(async () =>
      expect(await items(id)).toEqual(['done', 'active']),
    );

    await move(id, 'To do');

    expect(await items(id)).toEqual(['done', 'todo']);
    const stopped = await card(id);
    expect(stopped).toMatchObject({column: 'To do', attention: null});
    expect(stopped.sessions.every(s => s.status === 'idle')).toBe(true);
    const {files} = await services.worktreeService.taskDiff(id);
    expect(files.map(f => [f.path, f.owners])).toEqual([
      ['1.ts', [1]],
      ['2.ts', [2]],
    ]);

    hold = false;
    await move(id, 'In progress');
    await until(async () => expect((await card(id)).column).toBe('Review'));
  });
});

describe('work items', () => {
  it('are on one at a time, and one left on is to do again', async () => {
    const id = await taskWith('Table', 'Login');
    const said: unknown[] = [];
    agent.work = async (text, options) => {
      if (!text.startsWith('Do the work items')) return;
      const attempt = (name: string, input: Record<string, unknown>) =>
        use(options, name, input).catch((error: Error) => error.message);
      said.push(await attempt('finish_work_item', {outcome: 'None on'}));
      await attempt('start_work_item', {number: 1});
      said.push(await attempt('start_work_item', {number: 2}));
      said.push(await attempt('finish_work_item', {outcome: 'x', number: 2}));
    };
    await move(id, 'In progress');
    await until(async () => expect(await prompts(id)).toHaveLength(6));

    expect(said).toEqual([
      'No work item is on. Say which one, by number.',
      'W1 is on. Finish it first: only one can be on at a time.',
      "W2 isn't on. Turn it on with start_work_item first.",
    ]);
    expect(await items(id)).toEqual(['todo', 'todo']);
  });

  it('left to do keep the task out of Review and Done, for the person and for agents', async () => {
    const id = await taskWith('Table', 'Mobile layout');
    const first = await services.workItemService.getWorkItem(id, 1);
    await db.workItems.updateWorkItem(first.id, {status: 'done'});

    expect(await move(id, 'Review')).toMatchObject({
      moved: false,
      refusal: 'Finish first: W2 Mobile layout',
    });
    expect((await card(id)).attention).toMatchObject({
      kind: 'refused',
      message: 'Not moved to Review. Finish first: W2 Mobile layout',
    });
    expect((await move(id, 'Done')).moved).toBe(false);

    let said: unknown;
    agent.work = async (text, options) => {
      if (!text.includes('commented')) return;
      said = await use(options, 'move_task', {to: 'Review'});
    };
    await services.boardService.commentOnTask(id, 'Hi');
    await until(() =>
      expect(said).toBe("It can't move there: Finish first: W2 Mobile layout"),
    );
    await services.graphRunner.settle();
    // Kept in its story, but the agent sees to it: nothing waits on the person.
    expect((await story(id, 'move_refused')).at(-1)).toMatchObject({
      by: 'agent',
      agent: 'Build',
      to: 'Review',
      message: 'Finish first: W2 Mobile layout',
    });
    expect((await card(id)).attention).toBeNull();
  });
});

describe('questions', () => {
  it('keep the work item on until they are answered, and its changes stay its own', async () => {
    const id = await taskWith('Table', 'Login');
    const rest = doing(id);
    agent.work = async (text, options) => {
      if (text.startsWith('Do the work items')) {
        await use(options, 'start_work_item', {number: 1});
        await use(options, 'ask_question', {text: 'Which name?'});
        return;
      }
      if (text.includes('answered Q1')) {
        writeFileSync(join(options.cwd, 'users.ts'), 'x\n');
        await use(options, 'finish_work_item', {outcome: 'Done.'});
      }
      await rest(text, options);
    };
    await move(id, 'In progress');
    await until(async () =>
      expect((await card(id)).attention).toMatchObject({
        kind: 'question',
        message: 'Which name?',
      }),
    );
    await services.graphRunner.settle();
    expect(await items(id)).toEqual(['active', 'todo']);

    await services.questionService.answerQuestion(id, 1, {text: 'users'});

    await until(async () => expect((await card(id)).column).toBe('Review'));
    const {files} = await services.worktreeService.taskDiff(id);
    expect(files.map(f => [f.path, f.owners])).toEqual([['users.ts', [1]]]);
  });

  it('can be talked over in comments, and answered in one: the agent records it and carries on', async () => {
    const id = await taskWith('Table');
    const rest = doing(id);
    agent.work = async (text, options) => {
      if (text.startsWith('Do the work items')) {
        await use(options, 'ask_question', {
          text: 'Which name?',
          options: [{label: 'users'}, {label: 'people'}],
        });
        return;
      }
      if (!text.includes('the second')) return;
      await use(options, 'answer_question', {number: 1, options: ['people']});
      await rest('Do the work items', options);
    };
    await move(id, 'In progress');
    await until(async () =>
      expect((await card(id)).attention).toMatchObject({kind: 'question'}),
    );

    await services.boardService.commentOnTask(id, 'What is the difference?');
    await until(async () => expect(await prompts(id)).toHaveLength(2));
    await services.graphRunner.settle();
    // Talking about it isn't answering it.
    expect((await card(id)).attention).toMatchObject({kind: 'question'});
    await services.boardService.commentOnTask(id, 'Ok, the second');

    await until(async () => expect((await card(id)).column).toBe('Review'));
    expect(await prompts(id)).toHaveLength(3);
    const [question] = await services.questionService.listQuestions(id);
    expect(question).toMatchObject({chosenOptions: [1]});
  });

  it('left open have an agent that can not go on wait, told the answer once it comes', async () => {
    const id = await taskWith('Table');
    await services.questionService.askQuestion(id, {text: 'Which database?'});
    let answered = false;
    const work = doing(id);
    agent.work = (text, options) =>
      answered ? work(text, options) : undefined;

    await move(id, 'In progress');
    await until(async () =>
      expect((await services.taskService.getTask(id))?.heldSends).not.toEqual(
        [],
      ),
    );
    expect(await prompts(id)).toHaveLength(1);
    expect(await card(id)).toMatchObject({
      state: 'waiting',
      agents: [{why: 'question', question: 1, canContinue: false}],
      attention: {kind: 'question', message: 'Which database?'},
    });

    answered = true;
    await services.questionService.answerQuestion(id, 1, {text: 'SQLite'});

    await until(async () => expect((await card(id)).column).toBe('Review'));
    expect((await prompts(id))[1]).toBe(
      'Do the work items of TUK-1.\n\nChanged since last time:\n- Answer to Q1: SQLite',
    );
  });
});

describe('when an agent stops', () => {
  it('says so on the card, and tells it again when told to go on', async () => {
    const id = await taskWith('Table');
    let broken = true;
    const work = doing(id);
    agent.work = async (text, options) => {
      if (!broken) return work(text, options);
      await use(options, 'start_work_item', {number: 1});
      throw new Error('You hit your usage limit.');
    };
    await move(id, 'In progress');
    await until(async () =>
      expect(await card(id)).toMatchObject({
        column: 'In progress',
        state: 'paused',
        agents: [
          {
            name: 'Build',
            running: false,
            why: 'failed',
            message: 'You hit your usage limit.',
            canContinue: true,
          },
        ],
        attention: {
          kind: 'stopped',
          message: 'Build failed: You hit your usage limit.',
        },
      }),
    );
    expect(await items(id)).toEqual(['todo']);

    broken = false;
    const {id: agentId = ''} = (await build(id)) ?? {};
    expect(await services.boardService.continueAgent(id, agentId)).toBeNull();

    await until(async () =>
      expect(await card(id)).toMatchObject({
        column: 'Review',
        state: 'idle',
        attention: null,
      }),
    );
  });

  it('puts back a work item that was on when tukod closed, to go on with', async () => {
    const id = await taskWith('Table');
    agent.work = doing(id, () => new Promise(() => {}));
    await move(id, 'In progress');
    await until(async () => expect(await items(id)).toEqual(['active']));
    // tukod closes in the middle of it, and starts again.
    services.stopListening();
    await services.agentHost.close();
    agent = new FakeAgent();
    services = servicesFor(db, {agent, worktreeRoot: repo.worktreeRoot});
    agent.work = doing(id);

    await services.graphRunner.recover();

    expect(await items(id)).toEqual(['todo']);
    expect(await card(id)).toMatchObject({
      column: 'In progress',
      state: 'paused',
      attention: {
        kind: 'stopped',
        message: 'Build stopped: tukod was closed',
      },
    });

    const {id: agentId = ''} = (await build(id)) ?? {};
    await services.boardService.continueAgent(id, agentId);
    await until(async () => expect((await card(id)).column).toBe('Review'));
  });
});

describe('stopping an agent', () => {
  it('pauses the task, which nothing sets going until the person has it go on', async () => {
    const id = await taskWith('Table', 'Login');
    let hold = true;
    agent.work = doing(id, async number => {
      if (number === 2 && hold) await new Promise(() => {});
    });
    await move(id, 'In progress');
    await until(async () =>
      expect(await items(id)).toEqual(['done', 'active']),
    );
    expect(await card(id)).toMatchObject({
      state: 'working',
      agents: [{name: 'Build', running: true, why: null}],
    });
    const {id: agentId = ''} = (await build(id)) ?? {};

    await services.boardService.stopAgent(id, agentId);

    expect(await card(id)).toMatchObject({
      column: 'In progress',
      state: 'paused',
      agents: [{running: false, why: 'stopped', canContinue: true}],
      attention: {kind: 'stopped', message: 'Build stopped by you'},
    });
    expect(await items(id)).toEqual(['done', 'todo']);
    expect(await prompts(id)).toHaveLength(1);

    hold = false;
    expect(await services.boardService.continueAgent(id, agentId)).toBeNull();
    await until(async () => expect((await card(id)).column).toBe('Review'));
    expect(await prompts(id)).toHaveLength(2);
  });

  it('by a comment that tells it to wait pauses it, and one that says go on ends that', async () => {
    const id = await taskWith('Table');
    const said: unknown[] = [];
    const work = doing(id);
    agent.work = async (text, options) => {
      if (text.includes('Wait for me')) {
        said.push(await use(options, 'pause', {reason: 'you'}));
        return;
      }
      if (text.includes('Go on')) said.push(await use(options, 'resume', {}));
      if (text.includes('commented')) return work('work items', options);
      await use(options, 'start_work_item', {number: 1});
      await new Promise(() => {});
    };
    await move(id, 'In progress');
    await until(async () => expect(await items(id)).toEqual(['active']));

    await services.boardService.commentOnTask(id, 'Wait for me');
    await until(async () =>
      expect(await card(id)).toMatchObject({
        column: 'In progress',
        state: 'paused',
        agents: [{why: 'told', message: 'you', canContinue: true}],
        attention: {message: 'Build paused: you'},
      }),
    );
    expect(await prompts(id)).toHaveLength(2);

    await services.boardService.commentOnTask(id, 'Go on');
    await until(async () => expect((await card(id)).column).toBe('Review'));

    expect(said).toEqual([
      'Paused once your turn ends. End it now, with a short reply.',
      'Carry on. Before you were paused, you were told:\nGo on with what you were doing on TUK-1.',
    ]);
    expect(await card(id)).toMatchObject({state: 'idle', attention: null});
  });
});

describe('comments', () => {
  /** Whose each prompt was, and what it said. */
  const told = async (id: string) => {
    const board = await services.workflowService.boardOf(projectId);
    const sessions = await services.sessionService.listTaskSessions(id);
    const events = await services.sessionService.listTaskEvents(id);
    return events
      .filter(e => e.type === 'prompt')
      .map(e => {
        const {agentId} = sessions.find(s => s.id === e.sessionId) ?? {};
        return [
          board?.agents.find(a => a.id === agentId)?.name,
          (e.data as {text: string}).text,
        ];
      });
  };

  it('are answered by whoever they name, or else the last agent on the task, or else the first', async () => {
    await reviewed();
    const id = await taskWith('Table');
    const {boardService} = services;
    const comment = async (text: string) => {
      const before = (await prompts(id)).length;
      await boardService.commentOnTask(id, text);
      await until(async () =>
        expect(await prompts(id)).toHaveLength(before + 1),
      );
      await services.graphRunner.settle();
    };
    expect(await boardService.answererOf(id)).toBe('Build');

    await comment('How will you do this?');
    await comment('@reviewer what about you?');
    expect(await boardService.answererOf(id)).toBe('Reviewer');
    await comment('Sure?');
    await comment('@build and you?');
    expect(await boardService.answererOf(id)).toBe('Build');

    expect(await told(id)).toEqual([
      [
        'Build',
        `The person commented on TUK-1: How will you do this?\n\n${NOTE}`,
      ],
      [
        'Reviewer',
        `The person commented on TUK-1, to you: @reviewer what about you?\n\n${NOTE}`,
      ],
      ['Reviewer', `The person commented on TUK-1: Sure?\n\n${NOTE}`],
      [
        'Build',
        `The person commented on TUK-1, to you: @build and you?\n\n${NOTE}`,
      ],
    ]);
    expect((await card(id)).column).toBe('To do');
    expect(await items(id)).toEqual(['todo']);
  });

  it('while work goes on interrupt it, are answered, and the work goes on with the same work item', async () => {
    const id = await taskWith('Table', 'Login');
    const work = doing(id);
    agent.work = async (text, options) => {
      if (!text.includes('commented')) {
        await use(options, 'start_work_item', {number: 1});
        await new Promise(() => {});
      }
      await use(options, 'finish_work_item', {outcome: 'Plural.'});
      await work('work items', options);
    };
    await move(id, 'In progress');
    await until(async () =>
      expect(await items(id)).toEqual(['active', 'todo']),
    );

    await services.boardService.commentOnTask(id, 'Use plural names');

    await until(async () => expect((await card(id)).column).toBe('Review'));
    const [first, second, ...more] = await prompts(id);
    expect(first).toBe('Do the work items of TUK-1.');
    expect(second).toContain('The person commented on TUK-1: Use plural names');
    expect(second).toContain('then carry on with what you were doing');
    expect(more).toEqual([]);
    expect(await story(id, 'work_stopped', 'turn_stuck')).toEqual([]);
    const one = await services.workItemService.getWorkItem(id, 1);
    expect(one.outcome).toBe('Plural.');
  });

  it('that ask for a change have it done where work gets done, once the agent moves it there', async () => {
    const id = await taskWith('Table');
    const work = doing(id);
    agent.work = async (text, options) => {
      if (!text.includes('commented')) return work(text, options);
      await use(options, 'request_changes', {text: 'Bigger button'});
      await use(options, 'move_task', {
        to: 'In progress',
        told_by_person: true,
      });
    };
    await move(id, 'In progress');
    await until(async () => expect((await card(id)).column).toBe('Review'));

    await services.boardService.commentOnTask(id, 'Make the button bigger');

    await until(async () => expect(await items(id)).toEqual(['done', 'done']));
    await until(async () => expect((await card(id)).column).toBe('Review'));
    expect((await prompts(id)).slice(1)).toEqual([
      `The person commented on TUK-1: Make the button bigger\n\n${NOTE}\n\nChanged since last time:\n- The task is in "Review" now.`,
      'Do the work items of TUK-1.\n\nChanged since last time:\n- The task is in "In progress" now.\n- W2: Bigger button',
    ]);
  });
});

describe('asking for changes', () => {
  it('goes straight to the agent that did the work, which does it again while the task stays where it is', async () => {
    const id = await taskWith('Table', 'Login');
    agent.work = doing(id);
    await move(id, 'In progress');
    await until(async () => expect((await card(id)).column).toBe('Review'));
    const moves = (await story(id, 'moved')).length;

    const {told} = await services.boardService.requestChanges(id, {
      items: [{number: 1, text: 'Name it users'}],
      text: 'Update the readme too',
    });

    expect(told).toEqual(['Build']);
    await until(async () => expect(await prompts(id)).toHaveLength(2));
    await until(async () => expect(await items(id)).toEqual(['done', 'done']));
    await services.graphRunner.settle();
    const [, said] = await prompts(id);
    expect(said).toContain('The person asks for changes on TUK-1.');
    expect(said).toContain('W1, Table:\nName it users');
    expect(said).toContain('Update the readme too');
    expect((await card(id)).column).toBe('Review');
    expect(await story(id, 'moved')).toHaveLength(moves);
    const one = await services.workItemService.getWorkItem(id, 1);
    expect(one.request).toBeNull();
  });

  it('leaves a task that has not started where it is', async () => {
    const id = await taskWith('Table');

    const asked = await services.boardService.requestChanges(id, {
      text: 'A readme too',
    });

    expect(asked).toEqual({told: []});
    expect((await card(id)).column).toBe('To do');
    expect(await items(id)).toEqual(['todo', 'todo']);
    expect(await prompts(id)).toEqual([]);
  });
});

describe('moving to Done', () => {
  it('has the work handed over and keeps the task open, folder and all, until it is archived', async () => {
    const id = await taskWith('Table');
    const work = doing(id, (_, {cwd}) =>
      writeFileSync(join(cwd, 'a.ts'), 'x\n'),
    );
    agent.work = async (text, options) => {
      const {cwd} = options;
      await work(text, options);
      if (text.includes('The person approved')) {
        git(cwd, 'switch', '--quiet', '-c', 'feat/add-sessions');
        git(cwd, 'add', '--all');
        git(cwd, 'commit', '--quiet', '-m', 'feat: add sessions');
      }
    };
    await move(id, 'In progress');
    await until(async () => expect((await card(id)).column).toBe('Review'));
    const folder = (await card(id)).worktreePath as string;

    await move(id, 'Done');
    await until(async () =>
      expect(git(repo.repo, 'branch', '--list', 'feat/*')).not.toBe(''),
    );
    await services.boardService.commentOnTask(id, 'Thanks');
    await until(async () =>
      expect((await prompts(id)).at(-1)).toContain('Thanks'),
    );
    await services.graphRunner.settle();

    expect(await card(id)).toMatchObject({
      status: 'done',
      worktreePath: folder,
      attention: null,
    });
    expect(existsSync(folder)).toBe(true);

    await services.taskService.archiveTask(id);

    expect(await card(id)).toMatchObject({
      status: 'archived',
      column: 'Done',
      worktreePath: null,
      cleaning: null,
    });
    expect(existsSync(folder)).toBe(false);
    expect(agent.sessions.map(s => s.closed)).toEqual([1]);
    expect((await story(id, 'archived')).length).toBe(1);
    expect(git(repo.repo, 'show', 'feat/add-sessions:a.ts')).toBe('x');
    expect(await move(id, 'To do')).toMatchObject({
      moved: false,
      refusal: "It's archived, and its folder is gone.",
    });
    await expect(
      services.boardService.requestChanges(id, {text: 'More'}),
    ).rejects.toThrow(TaskClosedError);
    // Its diff can still be read.
    const {files} = await services.worktreeService.taskDiff(id);
    expect(files.map(f => f.path)).toEqual(['a.ts']);
  });
});

describe('agents moving a task', () => {
  it('move it once their turn ends, when the person told them to, and only they or a rule can finish it', async () => {
    const id = await taskWith('Table');
    const only = await services.workItemService.getWorkItem(id, 1);
    await db.workItems.updateWorkItem(only.id, {status: 'done'});
    const said: unknown[] = [];
    let during = '';
    agent.work = async (text, options) => {
      if (!text.includes('commented')) return;
      said.push(await use(options, 'move_task', {to: 'Done'}));
      said.push(
        await use(options, 'move_task', {
          to: 'Review',
          told_by_person: true,
        }),
      );
      during = (await card(id)).column;
    };

    await services.boardService.commentOnTask(id, 'Put this in review');
    await until(async () => expect((await card(id)).column).toBe('Review'));

    expect(said[0]).toContain("is the person's to do");
    expect(said[1]).toBe('TUK-1 moves to "Review" once your turn ends.');
    expect(during).toBe('To do');
    expect((await story(id, 'moved')).at(-1)).toMatchObject({
      from: 'To do',
      to: 'Review',
      by: 'agent',
      agent: 'Build',
    });
  });

  it('must ask first in a mode that asks, unless a rule of the project lets them', async () => {
    const id = await taskWith('Table');
    const only = await services.workItemService.getWorkItem(id, 1);
    await db.workItems.updateWorkItem(only.id, {status: 'done'});
    const board = await services.workflowService.boardOf(projectId);
    await services.workflowService.updateAgent(board?.agents[0]?.id ?? '', {
      mode: 'default',
    });
    await services.factService.setFact(projectId, {
      key: 'rule.agents-move',
      label: 'Agents move tasks',
      value: 'Agents may move tasks on their own.',
    });
    const said: unknown[] = [];
    agent.work = async (_text, options) => {
      said.push(await use(options, 'move_task', {to: 'Review'}));
      said.push(
        await use(options, 'move_task', {to: 'Review', rule: 'rule.nope'}),
      );
      said.push(
        await use(options, 'move_task', {
          to: 'Review',
          rule: 'rule.agents-move',
        }),
      );
    };

    await services.boardService.commentOnTask(id, 'Hello');
    await until(async () => expect((await card(id)).column).toBe('Review'));

    expect(said[0]).toContain('Ask the person first');
    expect(said[1]).toBe('The project has no rule "rule.nope".');
    expect(said[2]).toContain('once your turn ends');
  });
});

describe('two agents in turns', () => {
  it('has the Reviewer check before the person does, sending back what must change', async () => {
    await reviewed();
    const id = await taskWith('Table');
    let round = 0;
    const columns: string[] = [];
    const work = doing(id);
    agent.work = async (text, options) => {
      columns.push((await card(id)).column);
      if (!text.includes('Review what TUK-1 changed')) {
        return work(text, options);
      }
      round += 1;
      if (round === 1) {
        await use(options, 'request_changes', {number: 1, text: 'No test'});
      }
    };

    await move(id, 'In progress');
    await until(async () => expect((await card(id)).column).toBe('Review'));

    expect(columns).toEqual([
      'In progress',
      'Agent review',
      'In progress',
      'Agent review',
    ]);
    expect((await prompts(id))[2]).toContain('No test');
    expect(await story(id, 'changes_requested')).toEqual([
      {
        by: 'agent',
        agent: 'Reviewer',
        items: [{number: 1, text: 'No test'}],
      },
    ]);
    expect(agent.started).toHaveLength(2);
  });

  it('stops after five rounds, for the person to say', async () => {
    await reviewed();
    const id = await taskWith('Table');
    let rounds = 0;
    const work = doing(id);
    agent.work = async (text, options) => {
      if (!text.includes('Review what TUK-1 changed')) {
        return work(text, options);
      }
      rounds += 1;
      await use(options, 'request_changes', {number: 1, text: 'Again'});
    };

    await move(id, 'In progress');
    await until(async () =>
      expect(await card(id)).toMatchObject({
        column: 'In progress',
        state: 'paused',
        attention: {kind: 'stopped'},
      }),
    );
    expect(rounds).toBe(5);
    expect(await story(id, 'loop_stopped')).toEqual([
      {agent: 'Build', rounds: 5},
    ]);
  });
});

describe("the person's comments on the code", () => {
  it('are what Build finds when it is only told there are some, and marks done with what it did', async () => {
    const id = await taskWith('Table');
    agent.work = doing(id);
    await move(id, 'In progress');
    await until(async () => expect((await card(id)).column).toBe('Review'));
    await services.codeCommentService.addComment(id, {
      path: 'src/services.ts',
      place: {
        from: {side: 'new', line: 333},
        to: {side: 'new', line: 334},
        numbers: {from: 333, to: 334},
        lines: ['+SELECT client', '+FROM services'],
      },
      item: 1,
      text: 'Double check performance',
    });
    const read: unknown[] = [];
    agent.work = async (_text, options) => {
      expect(options.systemPrompt?.text).toContain('list_comments');
      read.push(await use(options, 'list_comments', {}));
      read.push(
        await use(options, 'finish_comment', {
          number: 1,
          outcome: 'It is fast: 4 ms.',
        }),
      );
      read.push(await use(options, 'list_comments', {}));
    };

    await services.boardService.commentOnTask(
      id,
      'left a comment can you check',
    );
    await until(() => expect(read).toHaveLength(3));

    expect(read).toEqual([
      [
        'C1, on src/services.ts, lines 333 to 334, changed by W1:',
        'Double check performance',
        '```diff',
        '+SELECT client',
        '+FROM services',
        '```',
      ].join('\n'),
      'C1 is done.',
      'None are open: C1 is done.',
    ]);
    expect(await services.codeCommentService.listComments(id)).toMatchObject([
      {number: 1, outcome: 'It is fast: 4 ms.', doneAt: expect.any(Date)},
    ]);
    // Only being checked, the work item it is about stays done.
    expect(await items(id)).toEqual(['done']);
  });
});

describe("a task's scratch folder", () => {
  /** Where the task's agents are let in and told to put what they try. */
  const scratchOf = (key: string) =>
    join(`${repo.worktreeRoot}-scratch`, 'TUK', key);

  it('is shared by its agents, is never part of its changes, and goes when it is deleted, with nothing it links to', async () => {
    await reviewed();
    const id = await taskWith('Table');
    const other = await taskWith('Login');
    const scratch = scratchOf('TUK-1');
    const seen: Array<[string, string]> = [];
    const outside = join(repo.dir, 'outside');
    mkdirSync(outside);
    writeFileSync(join(outside, 'mine.txt'), 'mine');
    agent.work = async (text, options) => {
      expect(options.additionalDirectories).toContain(scratch);
      expect(options.systemPrompt?.text).toContain(`goes in ${scratch},`);
      const note = join(scratch, 'try.txt');
      seen.push([
        /^You are (\w+)/.exec(options.systemPrompt?.text ?? '')?.[1] ?? '',
        existsSync(note) ? readFileSync(note, 'utf8') : 'none',
      ]);
      if (!existsSync(note)) {
        writeFileSync(note, 'tried');
        symlinkSync(outside, join(scratch, 'link'), 'junction');
      }
      await doing(id)(text, options);
    };

    await move(id, 'In progress');
    await until(() => expect(seen).toHaveLength(2));
    await until(async () =>
      expect((await card(id)).agents.every(a => !a.running)).toBe(true),
    );

    expect(seen).toEqual([
      ['Build', 'none'],
      ['Reviewer', 'tried'],
    ]);
    expect(await services.worktreeService.changedFiles(id)).toEqual([]);

    mkdirSync(scratchOf('TUK-2'), {recursive: true});
    await services.taskService.deleteTask(id);
    expect(existsSync(scratch)).toBe(false);
    expect(existsSync(scratchOf('TUK-2'))).toBe(true);
    expect(readFileSync(join(outside, 'mine.txt'), 'utf8')).toBe('mine');
    await services.taskService.deleteTask(other);
  });
});

describe("the project's board", () => {
  it('tells whoever watches it of every change to its tasks', async () => {
    const seen: BoardTask[][] = [];
    const stop = services.boardService.watchBoard(projectId, tasks =>
      seen.push(tasks),
    );
    await until(() => expect(seen).toEqual([[]]));
    const id = await taskWith('Table', 'Login');
    agent.work = doing(id);
    await until(() =>
      expect(seen.at(-1)?.[0]).toMatchObject({
        key: 'TUK-1',
        status: 'planning',
        workItems: [
          {number: 1, title: 'Table', status: 'todo'},
          {number: 2, title: 'Login', status: 'todo'},
        ],
      }),
    );

    await move(id, 'In progress');
    await until(() =>
      expect(
        seen.at(-1)?.[0]?.workItems.every(item => item.status === 'done'),
      ).toBe(true),
    );

    await services.taskService.deleteTask(id);
    await until(() => expect(seen.at(-1)).toEqual([]));
    stop();
  });

  it('keeps its tasks where they were on another workflow, by name or else by kind', async () => {
    const todo = await taskWith('Table');
    const inProgress = await taskWith('Table');
    agent.work = () => new Promise(() => {});
    await move(inProgress, 'In progress');
    await until(async () => expect(await prompts(inProgress)).toHaveLength(1));
    await expect(reviewed()).rejects.toThrow(ProjectBusyError);

    await services.sessionService.stopAll();
    await until(async () =>
      expect((await card(inProgress)).state).toBe('paused'),
    );
    await reviewed();

    expect(
      (await services.workflowService.columnsOf(projectId)).map(c => c.name),
    ).toEqual(REVIEW_WORKFLOW.columns.map(c => c.name));
    expect((await card(todo)).column).toBe('To do');
    expect((await card(inProgress)).column).toBe('In progress');
  });

  it('names its columns when asked for one it lacks', async () => {
    const id = await taskWith('Table');
    await expect(move(id, 'Nowhere')).rejects.toThrow(
      new UnknownColumnError('Nowhere', [
        'To do',
        'In progress',
        'Review',
        'Done',
      ]),
    );
  });
});
