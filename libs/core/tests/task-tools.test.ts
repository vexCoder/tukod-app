import {existsSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import type {AgentTool} from '@tukod/infra-agent';
import {openDatabase, type Database} from '@tukod/infra-db';
import {afterEach, beforeEach, describe, expect, it} from 'vite-plus/test';
import {
  MilestoneNotFoundError,
  NoWorktreeError,
  QuestionNotFoundError,
  TagNotFoundError,
  TaskNotFoundError,
  TestCaseNotFoundError,
  taskTools,
  WorkflowNotFoundError,
  WorkItemNotFoundError,
} from '../src/index';
import {git, makeRepo, type TestRepo} from './repo';
import {servicesFor} from './services';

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
  ({id: projectId} = await db.projects.createProject({
    name: 'tukod',
    key: 'TUK',
    path: repo.repo,
    baseBranch: 'dev',
  }));
  tools = taskTools(services, projectId);
});

afterEach(async () => {
  await db.close();
  repo.remove();
  other?.remove();
  other = null;
});

describe("a project's task tools", () => {
  it('are the ones to see and plan tasks', () => {
    expect(tools.map(t => t.name)).toEqual([
      'list_tasks',
      'get_task',
      'create_task',
      'update_task',
      'task_merged',
      'ask_question',
      'remove_question',
      'add_milestone',
      'update_milestone',
      'add_goal',
      'update_goal',
      'add_work_item',
      'update_work_item',
      'remove_work_item',
      'start_work_items',
      'add_test_case',
      'update_test_case',
      'remove_test_case',
    ]);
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
    await services.workflowService.seedDefaultWorkflow();
    await call('create_task', {
      type: 'feat',
      title: 'Sessions',
      goal: 'Talk to the agent',
      scope: 'No UI',
    });
    await services.tagService.addTag(projectId, 'db');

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
        tags: ['db'],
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
        'Status: planning',
        `Worktree: ${join(repo.worktreeRoot, 'TUK', 'TUK-1')}`,
        'Goal: Talk to the agent',
        'Scope: No UI',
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
        '- W1: Schema (Todo) [M1, G1, db]',
        '  The tables',
        '  T1: Saving a used key Expected: It replaces the fact [untested]',
        '- W2: Service (Todo)',
      ].join('\n'),
    );
  });

  it('say when a part of a task has nothing yet, or a work item has no column', async () => {
    await call('create_task', {type: 'feat', title: 'Empty'});
    await call('add_work_item', {task: 'TUK-1', title: 'Loose'});

    expect(await call('get_task', {task: 'TUK-1'})).toBe(
      [
        '# Task TUK-1: Empty',
        'Type: feat',
        'Status: planning',
        `Worktree: ${join(repo.worktreeRoot, 'TUK', 'TUK-1')}`,
        'Goal: Not set.',
        'Scope: Not set.',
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
        '- W1: Loose (no column)',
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
      scope: 'Backend only',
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
    expect(task).toMatchObject({scope: 'Backend only', type: 'refactor'});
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

  it('make a task on the saved workflow named, and refuse one not saved', async () => {
    const {workflowService} = services;
    await workflowService.createWorkflow('First');
    const second = await workflowService.createWorkflow('Bug fix');
    await workflowService.addColumn(second.id, {name: 'Triage'});

    await call('create_task', {
      type: 'feat',
      title: 'Crash',
      workflow: 'Bug fix',
    });
    await call('create_task', {type: 'feat', title: 'Sessions'});

    const crash = await workflowService.getBoard((await taskOf('TUK-1')).id);
    const sessions = await workflowService.getBoard((await taskOf('TUK-2')).id);
    expect(crash?.workflow.name).toBe('Bug fix');
    expect(crash?.columns.map(c => c.name)).toEqual(['Triage']);
    expect(sessions?.workflow.name).toBe('First');
    await expect(
      call('create_task', {type: 'feat', title: 'x', workflow: 'Nope'}),
    ).rejects.toStrictEqual(new WorkflowNotFoundError('Nope'));
    expect(await call('list_tasks', {})).toBe(
      ['- TUK-1: Crash [planning]', '- TUK-2: Sessions [planning]'].join('\n'),
    );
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

  it('start work items by number and by milestone, and leave the ones started', async () => {
    const {workflowService} = services;
    const simple = await workflowService.createWorkflow('Simple');
    const todo = await workflowService.addColumn(simple.id, {
      name: 'Todo',
      category: 'unstarted',
    });
    const doing = await workflowService.addColumn(simple.id, {name: 'Doing'});
    await workflowService.addTransition(simple.id, {
      fromColumnId: todo.id,
      toColumnId: doing.id,
      name: 'Start',
    });
    await call('create_task', {type: 'feat', title: 'Sessions'});
    await call('add_milestone', {task: 'TUK-1', title: 'Backend'});
    for (const title of ['Schema', 'Service', 'Tools', 'UI']) {
      await call('add_work_item', {
        task: 'TUK-1',
        title,
        ...(title !== 'UI' && title !== 'Schema' && {milestone: 1}),
      });
    }

    expect(await call('start_work_items', {task: 'TUK-1', items: [1]})).toBe(
      '- W1: started.',
    );
    expect(
      await call('start_work_items', {task: 'TUK-1', items: [1], milestone: 1}),
    ).toBe(
      [
        '- W1: not started. It is in "Doing" already.',
        '- W2: started.',
        '- W3: started.',
      ].join('\n'),
    );

    const {id} = await taskOf('TUK-1');
    const board = await workflowService.getBoard(id);
    const nameOf = (columnId: string | null) =>
      board?.columns.find(c => c.id === columnId)?.name;
    expect(
      (await services.workItemService.listWorkItems(id)).map(w => [
        w.number,
        nameOf(w.columnId),
      ]),
    ).toEqual([
      [1, 'Doing'],
      [2, 'Doing'],
      [3, 'Doing'],
      [4, 'Todo'],
    ]);
    expect(await call('start_work_items', {task: 'TUK-1'})).toBe(
      'No work items were named.',
    );
    await expect(
      call('start_work_items', {task: 'TUK-1', milestone: 2}),
    ).rejects.toStrictEqual(new MilestoneNotFoundError(2));
    await expect(
      call('start_work_items', {task: 'TUK-1', items: [9]}),
    ).rejects.toStrictEqual(new WorkItemNotFoundError(9));
  });

  it("refuse a tag the project doesn't have", async () => {
    await call('create_task', {type: 'feat', title: 'Sessions'});

    await expect(
      call('add_work_item', {task: 'TUK-1', title: 'x', tags: ['ui']}),
    ).rejects.toStrictEqual(new TagNotFoundError('ui'));
    expect(
      await services.workItemService.listWorkItems((await taskOf('TUK-1')).id),
    ).toEqual([]);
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
  });

  it('say a task is merged, removing its worktree and keeping its branches', async () => {
    await call('create_task', {type: 'feat', title: 'Sessions'});
    const path = join(repo.worktreeRoot, 'TUK', 'TUK-1');
    git(path, 'checkout', '--quiet', '-b', 'feat/0001-sessions');

    expect(await call('task_merged', {task: 'TUK-1'})).toBe(
      `Removed TUK-1's worktree at ${path}.`,
    );

    expect(existsSync(path)).toBe(false);
    expect(git(repo.repo, 'branch', '--list', 'feat/0001-sessions')).toContain(
      'feat/0001-sessions',
    );
    expect(await call('get_task', {task: 'TUK-1'})).toContain(
      'Worktree: none: it was removed once the task was merged.',
    );
    await expect(call('task_merged', {task: 'TUK-1'})).rejects.toStrictEqual(
      new NoWorktreeError('TUK-1'),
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
        ['task_merged', {}],
        ['ask_question', {text: 'x'}],
        ['add_milestone', {title: 'x'}],
        ['update_milestone', {number: 1, title: 'x'}],
        ['add_goal', {text: 'x'}],
        ['update_goal', {number: 1, text: 'x'}],
        ['add_work_item', {title: 'x'}],
        ['start_work_items', {items: [1]}],
        ['add_test_case', {item: 1, text: 'x', expected: 'y'}],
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
