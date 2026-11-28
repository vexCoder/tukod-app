import type {AgentTool} from '@tukod/infra-agent';
import {openDatabase, type Database} from '@tukod/infra-db';
import {afterEach, beforeEach, describe, expect, it} from 'vite-plus/test';
import {
  QuestionNotFoundError,
  TagNotFoundError,
  TaskNotFoundError,
  taskTools,
} from '../src/index';
import {servicesFor} from './services';

let db: Database;
let services: ReturnType<typeof servicesFor>;
let projectId: string;
let tools: AgentTool[];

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
  db = await openDatabase({kind: 'sqlite', path: ':memory:'});
  services = servicesFor(db);
  ({id: projectId} = await db.projects.createProject({
    name: 'tukod',
    key: 'TUK',
    path: 'W:\\work\\tukod',
    baseBranch: 'dev',
  }));
  tools = taskTools(services, projectId);
});

afterEach(async () => {
  await db.close();
});

describe("a project's task tools", () => {
  it('are the ones to see and plan tasks', () => {
    expect(tools.map(t => t.name)).toEqual([
      'list_tasks',
      'get_task',
      'create_task',
      'update_task',
      'ask_question',
      'remove_question',
      'add_milestone',
      'add_goal',
      'add_work_item',
      'update_work_item',
      'remove_work_item',
    ]);
  });

  it('create tasks named by key, and list them with their status', async () => {
    expect(await call('list_tasks', {})).toBe('None yet.');

    expect(await call('create_task', {title: 'Sessions'})).toBe(
      'Created TUK-1.',
    );
    expect(await call('create_task', {title: 'Boards'})).toBe('Created TUK-2.');

    expect(await call('list_tasks', {})).toBe(
      ['- TUK-1: Sessions [planning]', '- TUK-2: Boards [planning]'].join('\n'),
    );
  });

  it('plan a whole task, and give it back as text, numbered as it is referred to', async () => {
    await db.columns.createColumns(projectId, ['Todo', 'Done']);
    await call('create_task', {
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
    expect(await call('add_milestone', {task: 'TUK-1', title: 'Backend'})).toBe(
      'Added M1.',
    );
    expect(
      await call('add_goal', {task: 'TUK-1', text: 'Talk to the agent'}),
    ).toBe('Added G1.');
    expect(
      await call('add_work_item', {
        task: 'TUK-1',
        title: 'Schema',
        description: 'The tables',
        milestone: 1,
        goals: [1],
        questions: [1],
        tags: ['db'],
      }),
    ).toBe('Added W1.');
    expect(await call('add_work_item', {task: 'TUK-1', title: 'Service'})).toBe(
      'Added W2.',
    );
    const {id} = await taskOf('TUK-1');
    await services.questionService.answerQuestion(id, 1, {options: [0]});
    await services.questionService.answerQuestion(id, 2, {
      options: [0, 1],
      text: 'and Gemini',
    });

    expect(await call('get_task', {task: 'TUK-1'})).toBe(
      [
        '# Task TUK-1: Sessions',
        'Status: planning',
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
        '',
        '## Goals',
        '- G1: Talk to the agent',
        '',
        '## Work items',
        '- W1: Schema (Todo) [M1, G1, Q1, db]',
        '  The tables',
        '- W2: Service (Todo)',
      ].join('\n'),
    );
  });

  it('say when a part of a task has nothing yet, or a work item has no column', async () => {
    await call('create_task', {title: 'Empty'});
    await call('add_work_item', {task: 'TUK-1', title: 'Loose'});

    expect(await call('get_task', {task: 'TUK-1'})).toBe(
      [
        '# Task TUK-1: Empty',
        'Status: planning',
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
    await call('create_task', {title: 'Sessions'});
    await call('ask_question', {task: 'TUK-1', text: 'Which table?'});
    await call('add_goal', {task: 'TUK-1', text: 'one'});
    await call('add_goal', {task: 'TUK-1', text: 'two'});
    await call('add_work_item', {task: 'TUK-1', title: 'Schema', goals: [1]});
    await call('add_work_item', {task: 'TUK-1', title: 'Service'});

    await call('update_task', {task: 'TUK-1', scope: 'Backend only'});
    await call('update_work_item', {task: 'TUK-1', number: 1, goals: [2, 1]});
    await call('remove_work_item', {task: 'TUK-1', number: 2});
    await call('remove_question', {task: 'TUK-1', number: 1});

    const task = await taskOf('TUK-1');
    expect(task.scope).toBe('Backend only');
    const items = await services.workItemService.listWorkItems(task.id);
    const goals = await services.goalService.listGoals(task.id);
    expect(items.map(w => [w.title, w.goalIds])).toEqual([
      ['Schema', [goals[1]?.id, goals[0]?.id]],
    ]);
    await expect(
      call('remove_question', {task: 'TUK-1', number: 1}),
    ).rejects.toStrictEqual(new QuestionNotFoundError(1));
  });

  it("refuse a tag the project doesn't have", async () => {
    await call('create_task', {title: 'Sessions'});

    await expect(
      call('add_work_item', {task: 'TUK-1', title: 'x', tags: ['ui']}),
    ).rejects.toStrictEqual(new TagNotFoundError('ui'));
    expect(
      await services.workItemService.listWorkItems((await taskOf('TUK-1')).id),
    ).toEqual([]);
  });

  it("only ever touch their own project's tasks", async () => {
    const other = await db.projects.createProject({
      name: 'other',
      key: 'OTH',
      path: 'W:\\work\\other',
      baseBranch: 'dev',
    });
    const theirs = await services.taskService.createTask(other.id, {
      title: 'Theirs',
    });

    for (const key of [theirs.key, 'TUK-1', 'nope']) {
      for (const [name, input] of [
        ['get_task', {}],
        ['update_task', {title: 'Mine now'}],
        ['ask_question', {text: 'x'}],
        ['add_milestone', {title: 'x'}],
        ['add_goal', {text: 'x'}],
        ['add_work_item', {title: 'x'}],
      ] as const) {
        await expect(call(name, {task: key, ...input})).rejects.toStrictEqual(
          new TaskNotFoundError(key),
        );
      }
    }
    expect(await call('list_tasks', {})).toBe('None yet.');
    expect((await services.taskService.getTask(theirs.id))?.title).toBe(
      'Theirs',
    );
    expect(await services.questionService.listQuestions(theirs.id)).toEqual([]);
  });
});
