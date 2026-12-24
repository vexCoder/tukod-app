import {existsSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import type {AgentTool} from '@tukod/infra-agent';
import {openDatabase, type Database} from '@tukod/infra-db';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vite-plus/test';
import {
  QuestionNotFoundError,
  LabelNotFoundError,
  TaskNotFoundError,
  UnknownOptionError,
  TestCaseNotFoundError,
  taskTools,
  WaitsForItError,
  WorkItemActiveError,
  WorkItemNotFoundError,
} from '../src/index';
import {git, makeRepo, type TestRepo} from './repo';
import {servicesFor} from './services';

// Real git, a lot of it: slow on some machines, slower with other test files at once.
vi.setConfig({testTimeout: 60_000, hookTimeout: 60_000});

let db: Database;
let services: ReturnType<typeof servicesFor>;
let projectId: string;
let tools: AgentTool[];
let repo: TestRepo;
let other: TestRepo | null = null;

/** Runs a task tool the way the agent would, input checked first. */
function call(name: string, input: Record<string, unknown>): Promise<unknown> {
  const tool = tools.find(t => t.name === name);
  if (!tool) throw new Error(`No tool ${name}`);
  return tool.run(tool.input.parse(input));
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

/** The task with this key, as the services see it. */
async function taskOf(key: string) {
  const task = await services.taskService.getTaskByKey(projectId, key);
  if (!task) throw new Error(`No task ${key}`);
  return task;
}

beforeEach(async () => {
  repo = makeRepo('tukod-task-tools-');
  db = await openDatabase({kind: 'sqlite', path: ':memory:'});
  services = servicesFor(db, {worktreeRoot: repo.worktreeRoot});
  await services.workflowService.seedWorkflows();
  ({id: projectId} = await db.projects.createProject({
    name: 'tukod',
    key: 'TUK',
    path: repo.repo,
    baseBranch: 'dev',
    workflowId: (await services.workflowService.workflowForNewProject())?.id,
  }));
  tools = taskTools(services, projectId);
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

describe("a project's task tools", () => {
  it('are the ones to see and plan tasks: none starts or archives one', () => {
    expect(tools.map(t => t.name)).toEqual([
      'list_tasks',
      'get_task',
      'list_comments',
      'create_task',
      'update_task',
      'list_envs',
      'ask_question',
      'answer_question',
      'change_question',
      'remove_question',
      'add_milestone',
      'update_milestone',
      'add_goal',
      'update_goal',
      'add_work_item',
      'update_work_item',
      'remove_work_item',
      'add_test_case',
      'update_test_case',
      'remove_test_case',
    ]);
  });

  it("read the person's comments on a task's changes, of their own project's tasks only", async () => {
    await call('create_task', {type: 'feat', title: 'Sessions'});
    const task = await services.taskService.getTaskByKey(projectId, 'TUK-1');
    await services.codeCommentService.addComment(task?.id as string, {
      path: 'src/a.ts',
      place: {
        from: {side: 'new', line: 5},
        to: {side: 'new', line: 5},
        numbers: {from: 5, to: 5},
        lines: ['+const a = 1;'],
      },
      item: null,
      text: 'Rename it.',
    });

    expect(await call('list_comments', {task: 'TUK-1'})).toBe(
      'C1, on src/a.ts, line 5:\nRename it.\n```diff\n+const a = 1;\n```',
    );
    await expect(call('list_comments', {task: 'OTH-1'})).rejects.toStrictEqual(
      new TaskNotFoundError('OTH-1'),
    );
  });

  it('create tasks named by key, and list them with their status', async () => {
    expect(await call('list_tasks', {})).toBe('None yet.');

    expect(await call('create_task', {type: 'feat', title: 'Sessions'})).toBe(
      'Created TUK-1.',
    );
    expect(await call('create_task', {type: 'feat', title: 'Boards'})).toBe(
      'Created TUK-2.',
    );

    expect(await call('list_tasks', {})).toBe(
      ['- TUK-1: Sessions [planning]', '- TUK-2: Boards [planning]'].join('\n'),
    );
  });

  it('start a task from the branch the agent names, at that branch’s tip', async () => {
    git(repo.repo, 'switch', '--quiet', '--create', 'k8s-dev-deploy');
    writeFileSync(join(repo.repo, 'deploy.yaml'), 'kind: Deployment\n');
    git(repo.repo, 'add', '--all');
    git(repo.repo, 'commit', '--quiet', '-m', 'deploy');
    git(repo.repo, 'switch', '--quiet', 'dev');

    expect(
      await call('create_task', {
        type: 'feat',
        title: 'Sessions',
        from: 'k8s-dev-deploy',
      }),
    ).toBe('Created TUK-1.');

    const [task] = await services.taskService.listTasks(projectId);
    expect(existsSync(join(task!.worktreePath!, 'deploy.yaml'))).toBe(true);
  });

  it('plan a whole task, and give it back as text, numbered as it is referred to', async () => {
    await call('create_task', {
      type: 'feat',
      title: 'Sessions',
      overview: 'Talk to the agent',
      scope: [
        {scope: 'web', module: 'chat/', changes: 'Shows it', impact: 'low'},
        {
          scope: 'api',
          module: 'db/schema.ts',
          changes: 'Adds sessions',
          impact: 'high',
          notes: 'Every query reads it.',
        },
      ],
      left_out: 'The terminal',
    });
    await services.labelService.addLabel(projectId, 'db');

    expect(
      await call('ask_question', {
        task: 'TUK-1',
        text: 'Which table?',
        options: [
          {label: 'Reuse it', description: 'No migration'},
          {label: 'A new one'},
        ],
      }),
    ).toBe('Asked Q1.');
    expect(
      await call('ask_question', {
        task: 'TUK-1',
        text: 'Which agents?',
        options: [{label: 'Claude Code'}, {label: 'Codex'}],
        multiple: true,
      }),
    ).toBe('Asked Q2.');
    expect(
      await call('ask_question', {task: 'TUK-1', text: 'Who reviews?'}),
    ).toBe('Asked Q3.');
    expect(
      await call('add_milestone', {
        task: 'TUK-1',
        title: 'Backend',
        description: ' The tables and the service over them ',
      }),
    ).toBe('Added M1.');
    expect(
      await call('add_goal', {
        task: 'TUK-1',
        text: 'Talk to the agent',
        description: 'Over ACP, as a session that resumes',
      }),
    ).toBe('Added G1.');
    expect(
      await call('add_work_item', {
        task: 'TUK-1',
        title: 'Schema',
        description: 'The tables',
        milestone: 1,
        goals: [1],
        labels: ['db'],
      }),
    ).toBe('Added W1.');
    expect(await call('add_work_item', {task: 'TUK-1', title: 'Service'})).toBe(
      'Added W2.',
    );
    expect(
      await call('add_test_case', {
        task: 'TUK-1',
        item: 1,
        text: 'Saving a used key',
        expected: 'It replaces the fact',
      }),
    ).toBe('Added T1 to W1.');
    const {id} = await taskOf('TUK-1');
    await services.questionService.answerQuestion(id, 1, {options: [0]});
    await services.questionService.answerQuestion(id, 2, {
      options: [0, 1],
      text: 'and Gemini',
    });

    expect(await call('get_task', {task: 'TUK-1'})).toBe(
      [
        '# Task TUK-1: Sessions',
        'Type: feat',
        'Status: planning, in the column "To do"',
        `Folder: ${join(repo.worktreeRoot, 'TUK', 'TUK-1')}`,
        'Overview: Talk to the agent',
        '',
        '## Scope',
        '- S1: api, db/schema.ts: Adds sessions. Impact: High. Every query reads it.',
        '- S2: web, chat/: Shows it. Impact: Low.',
        'Left out: The terminal',
        '',
        '## Questions',
        '- Q1: Which table?',
        '  1. Reuse it: No migration',
        '  2. A new one',
        '  Answer: Reuse it',
        '- Q2: Which agents? (pick any)',
        '  1. Claude Code',
        '  2. Codex',
        '  Answer: Claude Code, Codex, and Gemini',
        '- Q3: Who reviews?',
        '  Not answered yet.',
        '',
        '## Milestones',
        '- M1: Backend',
        '  The tables and the service over them',
        '',
        '## Goals',
        '- G1: Talk to the agent',
        '  Over ACP, as a session that resumes',
        '',
        '## Work items',
        '- W1: Schema (to do) [M1, G1, db]',
        '  The tables',
        '  T1: Saving a used key Expected: It replaces the fact [untested]',
        '- W2: Service (to do)',
      ].join('\n'),
    );
  });

  it('say what a task needs first, what waits for it and what it has to do with', async () => {
    await call('create_task', {title: 'Sessions', type: 'feat'});
    await call('create_task', {
      title: 'Sign out',
      type: 'feat',
      needs: ['TUK-1'],
      overview: 'Ends what #TUK-3 shows',
    });
    await call('create_task', {title: 'Show sessions', type: 'feat'});

    expect(await call('get_task', {task: 'TUK-2'})).toContain(
      [
        'Overview: Ends what #TUK-3 shows',
        'Needs these done first: TUK-1 "Sessions" [planning]',
        'Related: TUK-3 "Show sessions" [planning], tagged in the overview',
      ].join('\n'),
    );
    expect(await call('get_task', {task: 'TUK-1'})).toContain(
      'These wait for it: TUK-2 "Sign out" [planning]',
    );
    await expect(
      call('update_task', {task: 'TUK-1', needs: ['TUK-2']}),
    ).rejects.toStrictEqual(new WaitsForItError('TUK-2'));

    await call('update_task', {task: 'TUK-2', needs: []});
    expect(await call('get_task', {task: 'TUK-1'})).not.toContain('wait');
  });

  it('say when a part of a task has nothing yet', async () => {
    await call('create_task', {type: 'feat', title: 'Empty'});

    expect(await call('get_task', {task: 'TUK-1'})).toBe(
      [
        '# Task TUK-1: Empty',
        'Type: feat',
        'Status: planning, in the column "To do"',
        `Folder: ${join(repo.worktreeRoot, 'TUK', 'TUK-1')}`,
        'Overview: Not set.',
        '',
        '## Scope',
        'None yet.',
        '',
        '## Questions',
        'None yet.',
        '',
        '## Milestones',
        'None yet.',
        '',
        '## Goals',
        'None yet.',
        '',
        '## Work items',
        'None yet.',
      ].join('\n'),
    );
  });

  it('change and remove what they planned', async () => {
    await call('create_task', {type: 'feat', title: 'Sessions'});
    await call('ask_question', {task: 'TUK-1', text: 'Which table?'});
    await call('add_goal', {task: 'TUK-1', text: 'one'});
    await call('add_goal', {task: 'TUK-1', text: 'two'});
    await call('add_work_item', {task: 'TUK-1', title: 'Schema', goals: [1]});
    await call('add_work_item', {task: 'TUK-1', title: 'Service'});

    await call('update_task', {
      task: 'TUK-1',
      left_out: 'The web app',
      type: 'refactor',
    });
    await call('update_work_item', {task: 'TUK-1', number: 1, goals: [2, 1]});
    await call('add_milestone', {task: 'TUK-1', title: 'Backend'});
    await call('update_milestone', {
      task: 'TUK-1',
      number: 1,
      description: 'The tables',
    });
    await call('update_goal', {
      task: 'TUK-1',
      number: 2,
      text: 'Two',
      description: 'The second',
    });
    await call('remove_work_item', {task: 'TUK-1', number: 2});
    await call('remove_question', {task: 'TUK-1', number: 1});

    const task = await taskOf('TUK-1');
    expect(task).toMatchObject({leftOut: 'The web app', type: 'refactor'});
    const items = await services.workItemService.listWorkItems(task.id);
    const goals = await services.goalService.listGoals(task.id);
    expect(items.map(w => [w.title, w.goalIds])).toEqual([
      ['Schema', [goals[1]?.id, goals[0]?.id]],
    ]);
    expect(goals.map(g => [g.text, g.description])).toEqual([
      ['one', ''],
      ['Two', 'The second'],
    ]);
    expect(
      (await services.milestoneService.listMilestones(task.id)).map(m => [
        m.title,
        m.description,
      ]),
    ).toEqual([['Backend', 'The tables']]);
    await expect(
      call('remove_question', {task: 'TUK-1', number: 1}),
    ).rejects.toStrictEqual(new QuestionNotFoundError(1));
  });

  it('say how far each work item is, what to change in it, what came of it, and which one asked', async () => {
    await call('create_task', {type: 'feat', title: 'Sessions'});
    for (const title of ['Schema', 'Service', 'Tools']) {
      await call('add_work_item', {task: 'TUK-1', title});
    }
    await call('add_test_case', {
      task: 'TUK-1',
      item: 1,
      text: 'Saving',
      expected: '',
    });
    const {id} = await taskOf('TUK-1');
    const {workItemService, testCaseService, questionService} = services;
    const one = await workItemService.getWorkItem(id, 1);
    const two = await workItemService.getWorkItem(id, 2);
    await db.workItems.updateWorkItem(one.id, {
      status: 'done',
      outcome: 'Two tables',
    });
    await db.workItems.updateWorkItem(two.id, {
      status: 'active',
      request: 'Name it users',
    });
    await testCaseService.setTestResult(id, 1, 1, {
      status: 'failed',
      note: 'Threw',
    });
    const story = await services.sessionService.storyOf({id, projectId});
    await questionService.askQuestion(
      id,
      {text: 'Which name?'},
      {sessionId: story.id, workItemId: two.id},
    );

    const text = await call('get_task', {task: 'TUK-1'});

    expect(text).toContain(
      '- Q1: Which name? (asked by W2)\n  Not answered yet.',
    );
    expect(text).toContain(
      [
        '## Work items',
        '- W1: Schema (done)',
        '  Outcome: Two tables',
        '  T1: Saving [failed: Threw]',
        '- W2: Service (being done now)',
        '  To change: Name it users',
        '- W3: Tools (to do)',
      ].join('\n'),
    );
  });

  it('say where a task is, and once it is archived, that its folder is gone', async () => {
    await call('create_task', {type: 'feat', title: 'Sessions'});
    await call('create_task', {type: 'feat', title: 'Boards'});
    await call('add_work_item', {task: 'TUK-1', title: 'Schema'});
    const {id} = await taskOf('TUK-1');
    const one = await services.workItemService.getWorkItem(id, 1);
    await db.workItems.updateWorkItem(one.id, {status: 'done'});
    await services.boardService.moveTask(id, 'Review');
    expect(await call('list_tasks', {})).toBe(
      ['- TUK-1: Sessions [in_progress]', '- TUK-2: Boards [planning]'].join(
        '\n',
      ),
    );
    expect(await call('get_task', {task: 'TUK-1'})).toContain(
      'Status: in_progress, in the column "Review"',
    );

    await services.taskService.archiveTask(id);

    expect(await call('list_tasks', {})).toBe(
      ['- TUK-1: Sessions [archived]', '- TUK-2: Boards [planning]'].join('\n'),
    );
    expect(await call('get_task', {task: 'TUK-1'})).toContain(
      'Folder: none: it was removed when the task was archived.',
    );
  });

  it("don't remove a work item being done now", async () => {
    await call('create_task', {type: 'feat', title: 'Sessions'});
    await call('add_work_item', {task: 'TUK-1', title: 'Schema'});
    const {id} = await taskOf('TUK-1');
    const one = await services.workItemService.getWorkItem(id, 1);
    await db.workItems.updateWorkItem(one.id, {status: 'active'});

    await expect(
      call('remove_work_item', {task: 'TUK-1', number: 1}),
    ).rejects.toStrictEqual(new WorkItemActiveError(1));
    expect(await services.workItemService.listWorkItems(id)).toHaveLength(1);
  });

  it("add, change and remove a work item's test cases", async () => {
    await call('create_task', {type: 'feat', title: 'Sessions'});
    await call('add_work_item', {task: 'TUK-1', title: 'Schema'});
    await call('add_test_case', {
      task: 'TUK-1',
      item: 1,
      text: 'one',
      expected: 'a',
    });
    await call('add_test_case', {
      task: 'TUK-1',
      item: 1,
      text: 'two',
      expected: 'b',
    });

    await call('update_test_case', {
      task: 'TUK-1',
      item: 1,
      number: 2,
      expected: 'c',
    });
    await call('remove_test_case', {task: 'TUK-1', item: 1, number: 1});

    const {id} = await taskOf('TUK-1');
    expect(
      (await services.testCaseService.listTestCases(id, 1)).map(t => [
        t.number,
        t.text,
        t.expected,
      ]),
    ).toEqual([[2, 'two', 'c']]);
    await expect(
      call('remove_test_case', {task: 'TUK-1', item: 1, number: 1}),
    ).rejects.toStrictEqual(new TestCaseNotFoundError(1));
    await expect(
      call('add_test_case', {task: 'TUK-1', item: 2, text: 'x', expected: ''}),
    ).rejects.toStrictEqual(new WorkItemNotFoundError(2));
  });

  it("refuse a label the project doesn't have", async () => {
    await call('create_task', {type: 'feat', title: 'Sessions'});

    await expect(
      call('add_work_item', {task: 'TUK-1', title: 'x', labels: ['ui']}),
    ).rejects.toStrictEqual(new LabelNotFoundError('ui'));
    expect(
      await services.workItemService.listWorkItems((await taskOf('TUK-1')).id),
    ).toEqual([]);
  });

  it('let the person talk a question over, and tell the chat all its answers in one message', async () => {
    await call('create_task', {type: 'feat', title: 'Sessions'});
    const task = await taskOf('TUK-1');
    const {questionService, sessionService} = services;
    const chat = await sessionService.createProjectSession(projectId);
    const inChat = taskTools(services, projectId, chat.id);
    const use = (name: string, input: Record<string, unknown>) => {
      const tool = inChat.find(t => t.name === name) as AgentTool;
      return tool.run(tool.input.parse({task: 'TUK-1', ...input}));
    };
    await use('ask_question', {
      text: 'Which table?',
      options: [{label: 'facts'}, {label: 'labels'}],
    });
    await use('ask_question', {text: 'Which index?'});
    await use('ask_question', {text: 'Who reviews?'});
    const together = {together: true};
    await questionService.answerQuestion(task.id, 1, {options: [0]}, together);
    const prompts = async () =>
      (await db.sessionEvents.listEventsBySession(chat.id))
        .filter(e => e.type === 'prompt')
        .map(e => e.data as {text: string; answers?: unknown[]});

    // Talked over: Claude hears which one, and records what they chose.
    expect(
      await questionService.messageNote(chat.id, {taskId: task.id, number: 2}),
    ).toContain('In front of them now: Q2, "Which index?".');
    await expect(
      use('answer_question', {number: 1, options: ['tasks']}),
    ).rejects.toStrictEqual(new UnknownOptionError(1, 'tasks'));
    await use('answer_question', {number: 2, text: 'By name'});
    await use('change_question', {number: 3, text: 'Who tests it?'});
    expect(await prompts()).toEqual([]);
    await questionService.skipQuestion(task.id, 3);

    await vi.waitFor(async () => expect(await prompts()).toHaveLength(1));
    const [told] = await prompts();
    expect(told?.text).toBe(
      [
        'Your questions on TUK-1. The person:',
        '- answered Q1, "Which table?": facts',
        '- skipped Q3, "Who tests it?", for now. It stays open on the task.',
      ].join('\n'),
    );
    expect(told?.answers).toHaveLength(2);
    expect(await call('get_task', {task: 'TUK-1'})).toContain(
      '- Q2: Which index?\n  Answer: By name\n- Q3: Who tests it?\n  Not answered yet.',
    );
  });

  it("ask the person as the chat they're used in, which hears the answer", async () => {
    await call('create_task', {type: 'feat', title: 'Sessions'});
    const chat = await services.sessionService.createProjectSession(projectId);
    const inChat = taskTools(services, projectId, chat.id);
    const ask = inChat.find(t => t.name === 'ask_question');
    if (!ask) throw new Error('No ask_question');

    expect(
      await ask.run(ask.input.parse({task: 'TUK-1', text: 'Which table?'})),
    ).toBe('Asked Q1.');
    const task = await taskOf('TUK-1');
    expect(
      (await services.questionService.listQuestions(task.id))[0],
    ).toMatchObject({number: 1, sessionId: chat.id, workItemId: null});
    expect(
      (await db.sessionEvents.listEventsBySession(chat.id)).map(e => e.type),
    ).toEqual(['question_asked']);
    expect(await call('get_task', {task: 'TUK-1'})).toContain(
      '- Q1: Which table?\n  Not answered yet.',
    );

    await services.questionService.answerQuestion(task.id, 1, {text: 'facts'});

    await vi.waitFor(async () =>
      expect(
        (await db.sessionEvents.listEventsBySession(chat.id))
          .filter(e => e.type === 'prompt')
          .map(e => (e.data as {text: string}).text),
      ).toEqual(['The person answered Q1, "Which table?": facts']),
    );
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

    for (const key of [theirs.key, 'TUK-1', 'nope']) {
      for (const [name, input] of [
        ['get_task', {}],
        ['update_task', {title: 'Mine now'}],
        ['ask_question', {text: 'x'}],
        ['add_milestone', {title: 'x'}],
        ['update_milestone', {number: 1, title: 'x'}],
        ['add_goal', {text: 'x'}],
        ['update_goal', {number: 1, text: 'x'}],
        ['add_work_item', {title: 'x'}],
        ['update_work_item', {number: 1, title: 'x'}],
        ['remove_work_item', {number: 1}],
        ['remove_question', {number: 1}],
        ['add_test_case', {item: 1, text: 'x', expected: 'y'}],
        ['update_test_case', {item: 1, number: 1, text: 'x'}],
        ['remove_test_case', {item: 1, number: 1}],
      ] as const) {
        await expect(call(name, {task: key, ...input})).rejects.toStrictEqual(
          new TaskNotFoundError(key),
        );
      }
    }
    expect(await call('list_tasks', {})).toBe('None yet.');
    expect(await services.taskService.getTask(theirs.id)).toMatchObject({
      title: 'Theirs',
      worktreePath: join(repo.worktreeRoot, 'OTH', 'OTH-1'),
    });
    expect(await services.questionService.listQuestions(theirs.id)).toEqual([]);
  });
});
