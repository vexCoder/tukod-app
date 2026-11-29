import type {
  CounterRepository,
  ProjectRecord,
  ProjectRepository,
  QuestionRecord,
  QuestionRepository,
  TaskRecord,
  TaskRepository,
  TestCaseRecord,
  TestCaseRepository,
  WorkItemRecord,
  WorkItemRepository,
} from '@tukod/infra-db';
import type {CommandResult, Shell} from '@tukod/infra-shell';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vite-plus/test';
import {ActionService, fillTemplate, slug} from './action.service';

const now = new Date(Date.UTC(2026, 10, 29, 9, 0));
const stamped = {createdAt: new Date(0), updatedAt: new Date(0)};

const project: ProjectRecord = {
  id: 'p1',
  name: 'tukod',
  key: 'TUK',
  path: '/work/tukod',
  folders: [],
  baseBranch: 'dev',
  ...stamped,
};

const baseTask: TaskRecord = {
  id: 't1',
  projectId: 'p1',
  number: 12,
  title: 'Google auth',
  goal: '',
  scope: '',
  type: 'feat',
  cancelledAt: null,
  worktreePath: '/wt/TUK-12',
  ...stamped,
};

const baseItem: WorkItemRecord = {
  id: 'w3',
  taskId: 't1',
  number: 3,
  title: 'Sign-in page',
  description: '',
  columnId: 'doing',
  milestoneId: null,
  goalIds: [],
  tagIds: [],
  approvedAt: null,
  outcome: null,
  pendingTransitionId: null,
  ...stamped,
};

const testCase = (
  number: number,
  status: TestCaseRecord['status'],
): TestCaseRecord => ({
  id: `tc${number}`,
  workItemId: 'w3',
  number,
  text: `case ${number}`,
  expected: '',
  status,
  note: null,
  ...stamped,
});

/** A question of TUK-12's, asked by `workItemId`'s agent. */
const question = (
  number: number,
  answered: boolean,
  workItemId: string | null = 'w3',
): QuestionRecord => ({
  id: `q${number}`,
  taskId: 't1',
  number,
  text: `question ${number}`,
  options: [],
  multiple: false,
  chosenOptions: [],
  customAnswer: answered ? 'yes' : null,
  answeredAt: answered ? now : null,
  workItemId,
  sessionId: workItemId === null ? null : `s-${workItemId}`,
  ...stamped,
});

/**
 * Mocks that answer the way the real ones do: TUK-12, as changed by `task`,
 * has W3, saved as given, with `testCases` and `questions`, and the project
 * counts from `counted`. The shell does nothing but say how it went.
 */
function setup({
  task: taskChanges = {},
  item: itemChanges = {},
  testCases = [],
  questions = [],
  counted = 0,
  ran = {exitCode: 0, output: 'ok', timedOut: false},
}: {
  task?: Partial<TaskRecord>;
  item?: Partial<WorkItemRecord>;
  testCases?: TestCaseRecord[];
  questions?: QuestionRecord[];
  counted?: number;
  ran?: CommandResult;
} = {}) {
  let item = {...baseItem, ...itemChanges};
  let counter = counted;
  const projectRepository = {
    getProject: vi
      .fn<ProjectRepository['getProject']>()
      .mockImplementation(id => Promise.resolve(id === 'p1' ? project : null)),
  };
  const taskRepository = {
    getTask: vi
      .fn<TaskRepository['getTask']>()
      .mockImplementation(id =>
        Promise.resolve(id === 't1' ? {...baseTask, ...taskChanges} : null),
      ),
  };
  const workItemRepository = {
    getWorkItem: vi
      .fn<WorkItemRepository['getWorkItem']>()
      .mockImplementation(id =>
        Promise.resolve(id === 'w3' ? {...item} : null),
      ),
    updateWorkItem: vi
      .fn<WorkItemRepository['updateWorkItem']>()
      .mockImplementation((_, changes) => {
        item = {...item, ...changes};
        return Promise.resolve(true);
      }),
  };
  const testCaseRepository = {
    listTestCasesByWorkItem: vi
      .fn<TestCaseRepository['listTestCasesByWorkItem']>()
      .mockImplementation(id =>
        Promise.resolve(testCases.filter(c => c.workItemId === id)),
      ),
  };
  const questionRepository = {
    // Like the real one: by number.
    listQuestionsByWorkItem: vi
      .fn<QuestionRepository['listQuestionsByWorkItem']>()
      .mockImplementation(workItemId =>
        Promise.resolve(
          questions
            .filter(q => q.workItemId === workItemId)
            .sort((a, b) => a.number - b.number),
        ),
      ),
  };
  const counterRepository = {
    nextCounter: vi
      .fn<CounterRepository['nextCounter']>()
      .mockImplementation(() => Promise.resolve((counter += 1))),
  };
  const shell = {run: vi.fn<Shell['run']>().mockResolvedValue(ran)};
  // ActionService only uses these methods, so only those are mocked.
  const service = new ActionService({
    projectRepository: projectRepository as unknown as ProjectRepository,
    taskRepository: taskRepository as unknown as TaskRepository,
    workItemRepository: workItemRepository as unknown as WorkItemRepository,
    testCaseRepository: testCaseRepository as unknown as TestCaseRepository,
    questionRepository: questionRepository as unknown as QuestionRepository,
    counterRepository: counterRepository as unknown as CounterRepository,
    shell: shell as unknown as Shell,
  });
  return {service, shell, counterRepository, item: () => item};
}

beforeEach(() => {
  vi.useFakeTimers({toFake: ['Date']});
  vi.setSystemTime(now);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('fill-ins', () => {
  it('fills each one from the project, the task and the work item', async () => {
    const {service} = setup();

    expect(
      await service.fillIn(
        '{project.key} {project.base} {task.key} {task.type} {task.title} {task.slug} {item.number} {item.title} {item.slug}',
        'w3',
      ),
    ).toBe(
      'TUK dev TUK-12 feat Google auth google-auth 3 Sign-in page sign-in-page',
    );
  });

  it("takes the project's next count for {counter}, in four digits, once a text", async () => {
    const {service, counterRepository} = setup({counted: 11});

    expect(await service.fillIn('{counter}-{counter}', 'w3')).toBe('0012-0012');
    expect(await service.fillIn('{task.type}/ivan-{counter}', 'w3')).toBe(
      'feat/ivan-0013',
    );
    expect(await service.fillIn('{task.key}', 'w3')).toBe('TUK-12');
    expect(counterRepository.nextCounter.mock.calls).toEqual([['p1'], ['p1']]);
  });

  it("refuses one it doesn't know, the work item's branch among them", async () => {
    const {service} = setup();

    await expect(service.fillIn('{task.colour}', 'w3')).rejects.toThrowError(
      "{task.colour} isn't a fill-in.",
    );
    await expect(service.fillIn('{item.branch}', 'w3')).rejects.toThrowError(
      "{item.branch} isn't a fill-in.",
    );
  });

  it('fills a template from the values given', () => {
    expect(fillTemplate('a {x} {y} {x}', {x: '1', y: '2'})).toBe('a 1 2 1');
    expect(() => fillTemplate('{toString}', {})).toThrowError(
      "{toString} isn't a fill-in.",
    );
  });

  it('makes a slug of lower case words joined by hyphens', () => {
    expect(slug('  Sign-in page, for Google!  ')).toBe(
      'sign-in-page-for-google',
    );
    expect(slug('Café über')).toBe('cafe-uber');
  });
});

describe('run_check', () => {
  it("runs the command, filled in, in the task's worktree; only exit code 0 passes", async () => {
    const {service, shell} = setup();

    expect(
      await service.run(
        {type: 'run_check', command: ' vp test {item.slug} '},
        'w3',
      ),
    ).toEqual({
      ok: true,
      note: null,
      check: {
        command: 'vp test sign-in-page',
        folder: '/wt/TUK-12',
        exitCode: 0,
        output: 'ok',
        timedOut: false,
      },
    });
    expect(shell.run).toHaveBeenCalledWith('vp test sign-in-page', {
      cwd: '/wt/TUK-12',
    });
  });

  it('fails for a task whose worktree was removed, running nothing', async () => {
    const {service, shell} = setup({task: {worktreePath: null}});

    expect(
      await service.run({type: 'run_check', command: 'vp test'}, 'w3'),
    ).toEqual({
      ok: false,
      message:
        'TUK-12 has no worktree to run `vp test` in: it was removed once the task was merged.',
    });
    expect(shell.run).not.toHaveBeenCalled();
  });

  it('runs nothing with no command, and passes, worktree or not', async () => {
    const {service, shell} = setup();
    const gone = setup({task: {worktreePath: null}});

    for (const command of [null, '  ']) {
      expect(await service.run({type: 'run_check', command}, 'w3')).toEqual({
        ok: true,
        note: 'No command, so none ran.',
      });
    }
    expect(
      await gone.service.run({type: 'run_check', command: null}, 'w3'),
    ).toEqual({ok: true, note: 'No command, so none ran.'});
    expect(shell.run).not.toHaveBeenCalled();
    expect(gone.shell.run).not.toHaveBeenCalled();
  });

  it('fails on another exit code, or when it took too long, with the check', async () => {
    const failed = setup({
      ran: {exitCode: 2, output: '1 failed', timedOut: false},
    });
    expect(
      await failed.service.run({type: 'run_check', command: 'vp test'}, 'w3'),
    ).toEqual({
      ok: false,
      message: '`vp test` failed, with exit code 2.',
      check: {
        command: 'vp test',
        folder: '/wt/TUK-12',
        exitCode: 2,
        output: '1 failed',
        timedOut: false,
      },
    });

    const slow = setup({ran: {exitCode: null, output: '', timedOut: true}});
    expect(
      await slow.service.run({type: 'run_check', command: 'vp test'}, 'w3'),
    ).toMatchObject({
      ok: false,
      message: '`vp test` took too long, and was stopped.',
    });
  });
});

describe('gates', () => {
  it('passes when every test case is marked passed, and names the ones that are not', async () => {
    const passing = setup({testCases: [testCase(1, 'passed')]});
    expect(
      await passing.service.run({type: 'test_cases_passed'}, 'w3'),
    ).toEqual({ok: true, note: null});
    expect(
      await setup().service.run({type: 'test_cases_passed'}, 'w3'),
    ).toEqual({ok: true, note: null});

    const open = setup({
      testCases: [
        testCase(1, 'passed'),
        testCase(2, 'failed'),
        testCase(3, 'untested'),
      ],
    });
    expect(await open.service.run({type: 'test_cases_passed'}, 'w3')).toEqual({
      ok: false,
      message: 'Not passed yet: T2 (failed), T3 (untested).',
    });
  });

  it("passes when every question the work item's agent asked is answered, and names the ones that are not", async () => {
    const open = setup({
      questions: [
        question(1, true),
        question(4, false),
        question(2, false),
        // Others' questions don't hold it.
        question(5, false, 'w9'),
        question(6, false, null),
      ],
    });
    expect(await open.service.run({type: 'questions_answered'}, 'w3')).toEqual({
      ok: false,
      message: 'Not answered yet: Q2, Q4.',
    });

    const answered = setup({
      questions: [question(1, true), question(5, false, 'w9')],
    });
    expect(
      await answered.service.run({type: 'questions_answered'}, 'w3'),
    ).toEqual({ok: true, note: null});
    expect(
      await setup().service.run({type: 'questions_answered'}, 'w3'),
    ).toEqual({ok: true, note: null});
  });
});

describe('approve', () => {
  it('approves the work item now, and keeps when it was first approved', async () => {
    const {service, item} = setup();

    expect(await service.run({type: 'approve'}, 'w3')).toEqual({
      ok: true,
      note: null,
    });
    expect(item().approvedAt).toEqual(now);

    const earlier = setup({item: {approvedAt: new Date(5)}});
    await earlier.service.run({type: 'approve'}, 'w3');
    expect(earlier.item().approvedAt).toEqual(new Date(5));
  });
});

describe('what goes wrong', () => {
  it('is the result, never thrown', async () => {
    const {service} = setup();

    expect(await service.run({type: 'approve'}, 'gone')).toEqual({
      ok: false,
      message: 'The work item is gone.',
    });
    expect(
      await service.run({type: 'run_check', command: 'vp {nope}'}, 'w3'),
    ).toEqual({ok: false, message: "{nope} isn't a fill-in."});
  });
});
