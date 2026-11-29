import {join} from 'node:path';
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
import {type Git, MergeConflictError} from '@tukod/infra-git';
import type {CommandResult, Shell} from '@tukod/infra-shell';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vite-plus/test';
import {ActionService, fillTemplate, slug} from './action.service';
import type {Locks} from './locks';

const now = new Date(Date.UTC(2026, 10, 29, 9, 0));
const stamped = {createdAt: new Date(0), updatedAt: new Date(0)};
const root = join('/data', 'worktrees');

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
  questionIds: [],
  tagIds: [],
  approvedAt: null,
  branch: null,
  worktreePath: null,
  outcome: null,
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

const question = (number: number, answered: boolean): QuestionRecord => ({
  id: `q${number}`,
  taskId: 't1',
  number,
  text: `question ${number}`,
  options: [],
  multiple: false,
  chosenOptions: [],
  customAnswer: answered ? 'yes' : null,
  answeredAt: answered ? now : null,
  ...stamped,
});

/**
 * Mocks that answer the way the real ones do: TUK-12 has W3, saved as given,
 * with `testCases` and `questions`, and the project counts from `counted`.
 * Git and the shell do nothing but say how they went; the locks run work as
 * it comes, noting the key.
 */
function setup({
  item: itemChanges = {},
  testCases = [],
  questions = [],
  counted = 0,
  ran = {exitCode: 0, output: 'ok', timedOut: false},
}: {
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
        Promise.resolve(id === 't1' ? {...baseTask} : null),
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
    getQuestion: vi
      .fn<QuestionRepository['getQuestion']>()
      .mockImplementation(id =>
        Promise.resolve(questions.find(q => q.id === id) ?? null),
      ),
  };
  const counterRepository = {
    nextCounter: vi
      .fn<CounterRepository['nextCounter']>()
      .mockImplementation(() => Promise.resolve((counter += 1))),
  };
  const git = {
    checkoutNewBranch: vi.fn<Git['checkoutNewBranch']>().mockResolvedValue(),
    addWorktree: vi.fn<Git['addWorktree']>().mockResolvedValue(),
    removeWorktree: vi.fn<Git['removeWorktree']>().mockResolvedValue(),
    deleteBranch: vi.fn<Git['deleteBranch']>().mockResolvedValue(),
    uncommittedChanges: vi
      .fn<Git['uncommittedChanges']>()
      .mockResolvedValue([]),
    merge: vi.fn<Git['merge']>().mockResolvedValue(),
    // Nothing is checked out until a test says so.
    findCheckout: vi.fn<Git['findCheckout']>().mockResolvedValue(null),
  };
  const shell = {run: vi.fn<Shell['run']>().mockResolvedValue(ran)};
  const locks = {
    run: vi
      .fn<(key: string, work: () => Promise<unknown>) => Promise<unknown>>()
      .mockImplementation((_, work) => work()),
  };
  // ActionService only uses these methods, so only those are mocked.
  const service = new ActionService({
    projectRepository: projectRepository as unknown as ProjectRepository,
    taskRepository: taskRepository as unknown as TaskRepository,
    workItemRepository: workItemRepository as unknown as WorkItemRepository,
    testCaseRepository: testCaseRepository as unknown as TestCaseRepository,
    questionRepository: questionRepository as unknown as QuestionRepository,
    counterRepository: counterRepository as unknown as CounterRepository,
    git: git as unknown as Git,
    shell: shell as unknown as Shell,
    locks: locks as unknown as Locks,
    worktreeRoot: root,
  });
  return {service, git, shell, locks, counterRepository, item: () => item};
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
    const {service} = setup({item: {branch: 'feat/x'}});

    expect(
      await service.fillIn(
        '{project.key} {project.base} {task.key} {task.type} {task.title} {task.slug} {item.number} {item.title} {item.slug} {item.branch}',
        'w3',
      ),
    ).toBe(
      'TUK dev TUK-12 feat Google auth google-auth 3 Sign-in page sign-in-page feat/x',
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

  it("refuses one it doesn't know, or one the work item hasn't got", async () => {
    const {service} = setup();

    await expect(service.fillIn('{task.colour}', 'w3')).rejects.toThrowError(
      "{task.colour} isn't a fill-in.",
    );
    await expect(service.fillIn('{item.branch}', 'w3')).rejects.toThrowError(
      'W3 has no branch.',
    );
  });

  it('fills a template from the values given', () => {
    expect(fillTemplate('a {x} {y}', {x: '1', y: '2'}, 1)).toBe('a 1 2');
    expect(() => fillTemplate('{toString}', {}, 1)).toThrowError(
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

describe('create_branch', () => {
  it("makes the branch and switches the work item's folder onto it: its worktree, or the project's", async () => {
    const inWorktree = setup({item: {worktreePath: '/wt/W3'}});
    expect(
      await inWorktree.service.run(
        {
          type: 'create_branch',
          name: '{task.type}/{item.slug}',
          from: '{project.base}',
        },
        'w3',
      ),
    ).toEqual({
      ok: true,
      note: 'Made feat/sign-in-page from dev in /wt/W3.',
    });
    expect(inWorktree.git.checkoutNewBranch).toHaveBeenCalledWith(
      '/wt/W3',
      'feat/sign-in-page',
      'dev',
    );
    expect(inWorktree.item().branch).toBe('feat/sign-in-page');

    const inProject = setup();
    await inProject.service.run(
      {type: 'create_branch', name: 'x', from: 'main'},
      'w3',
    );
    expect(inProject.git.checkoutNewBranch).toHaveBeenCalledWith(
      '/work/tukod',
      'x',
      'main',
    );
    expect(inProject.item()).toMatchObject({branch: 'x', worktreePath: null});
  });

  it('fails with what git says, saving nothing', async () => {
    const {service, git, item} = setup();
    git.checkoutNewBranch.mockRejectedValue(
      new Error("fatal: a branch named 'x' already exists"),
    );

    expect(
      await service.run({type: 'create_branch', name: 'x', from: 'dev'}, 'w3'),
    ).toEqual({ok: false, message: "fatal: a branch named 'x' already exists"});
    expect(item().branch).toBeNull();
  });
});

describe('create_worktree', () => {
  it('makes the branch in a new worktree named after it, and moves the work item there', async () => {
    const {service, git, item, locks} = setup();

    const result = await service.run(
      {
        type: 'create_worktree',
        name: 'tukod/{task.key}-W{item.number}',
        from: '{project.base}',
      },
      'w3',
    );

    const folder = join(root, 'TUK', 'tukod-TUK-12-W3');
    expect(result).toEqual({
      ok: true,
      note: `Made tukod/TUK-12-W3 from dev at ${folder}.`,
    });
    expect(git.addWorktree).toHaveBeenCalledWith(
      '/work/tukod',
      folder,
      'tukod/TUK-12-W3',
      'dev',
    );
    expect(item()).toMatchObject({
      branch: 'tukod/TUK-12-W3',
      worktreePath: folder,
    });
    expect(locks.run).toHaveBeenCalledWith('git:p1', expect.any(Function));
  });

  it('fails with what git says, saving nothing', async () => {
    const {service, git, item} = setup();
    git.addWorktree.mockRejectedValue(new Error('fatal: invalid reference'));

    expect(
      await service.run({type: 'create_worktree', name: 'x', from: 'y'}, 'w3'),
    ).toEqual({ok: false, message: 'fatal: invalid reference'});
    expect(item()).toMatchObject({branch: null, worktreePath: null});
  });
});

describe('merge', () => {
  it("merges the work item's branch into the one named, where that is checked out", async () => {
    const {service, git} = setup({item: {branch: 'tukod/TUK-12-W3'}});
    git.findCheckout.mockResolvedValue('/work/tukod');

    expect(
      await service.run({type: 'merge', into: '{project.base}'}, 'w3'),
    ).toEqual({ok: true, note: 'Merged tukod/TUK-12-W3 into dev.'});
    expect(git.findCheckout).toHaveBeenCalledWith('/work/tukod', 'dev');
    expect(git.merge).toHaveBeenCalledWith('/work/tukod', 'tukod/TUK-12-W3');
  });

  it("fails when the work item has no branch, or the one named isn't checked out", async () => {
    const noBranch = setup();
    expect(
      await noBranch.service.run({type: 'merge', into: 'dev'}, 'w3'),
    ).toEqual({ok: false, message: 'W3 has no branch.'});

    const nowhere = setup({item: {branch: 'b'}});
    expect(
      await nowhere.service.run({type: 'merge', into: 'dev'}, 'w3'),
    ).toEqual({
      ok: false,
      message:
        "dev isn't checked out anywhere, so there is nowhere to merge into it.",
    });

    for (const {git} of [noBranch, nowhere]) {
      expect(git.merge).not.toHaveBeenCalled();
    }
  });

  it('says why git refused', async () => {
    const {service, git} = setup({item: {branch: 'b'}});
    git.findCheckout.mockResolvedValue('/work/tukod');
    const conflict = new MergeConflictError('b', 'dev');
    git.merge.mockRejectedValue(conflict);

    expect(await service.run({type: 'merge', into: 'dev'}, 'w3')).toEqual({
      ok: false,
      message: conflict.message,
    });
  });
});

describe('remove_worktree and remove_branch', () => {
  it("removes the work item's worktree and forgets it, keeping its branch", async () => {
    const {service, git, item} = setup({
      item: {branch: 'b', worktreePath: '/wt/W3'},
    });

    expect(await service.run({type: 'remove_worktree'}, 'w3')).toEqual({
      ok: true,
      note: 'Removed /wt/W3.',
    });
    expect(git.removeWorktree).toHaveBeenCalledWith('/work/tukod', '/wt/W3');
    expect(item()).toMatchObject({branch: 'b', worktreePath: null});
  });

  it('fails for a work item with no worktree', async () => {
    const {service, git} = setup();

    expect(await service.run({type: 'remove_worktree'}, 'w3')).toEqual({
      ok: false,
      message: 'W3 has no worktree.',
    });
    expect(git.removeWorktree).not.toHaveBeenCalled();
  });

  it("deletes the branch named, and forgets it if it was the work item's", async () => {
    const own = setup({item: {branch: 'feat/b'}});
    expect(
      await own.service.run(
        {type: 'remove_branch', name: '{item.branch}'},
        'w3',
      ),
    ).toEqual({ok: true, note: 'Deleted feat/b.'});
    expect(own.git.deleteBranch).toHaveBeenCalledWith('/work/tukod', 'feat/b');
    expect(own.item().branch).toBeNull();

    const other = setup({item: {branch: 'feat/b'}});
    await other.service.run({type: 'remove_branch', name: 'old'}, 'w3');
    expect(other.item().branch).toBe('feat/b');
  });

  it("fails with what git says about a branch it won't delete", async () => {
    const {service, git} = setup();
    git.deleteBranch.mockRejectedValue(
      new Error("error: the branch 'x' is not fully merged"),
    );

    expect(await service.run({type: 'remove_branch', name: 'x'}, 'w3')).toEqual(
      {ok: false, message: "error: the branch 'x' is not fully merged"},
    );
  });
});

describe('run_check', () => {
  it("runs the command, filled in, in the work item's folder; only exit code 0 passes", async () => {
    const {service, shell, locks} = setup({item: {worktreePath: '/wt/W3'}});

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
        folder: '/wt/W3',
        exitCode: 0,
        output: 'ok',
        timedOut: false,
      },
    });
    expect(shell.run).toHaveBeenCalledWith('vp test sign-in-page', {
      cwd: '/wt/W3',
    });
    // Checks run beside each other; only git waits its turn.
    expect(locks.run).not.toHaveBeenCalled();
  });

  it("runs in the project's folder for a work item with no worktree", async () => {
    const {service, shell} = setup();

    await service.run({type: 'run_check', command: 'vp test'}, 'w3');

    expect(shell.run).toHaveBeenCalledWith('vp test', {cwd: '/work/tukod'});
  });

  it('runs nothing with no command, and passes', async () => {
    const {service, shell} = setup();

    for (const command of [null, '  ']) {
      expect(await service.run({type: 'run_check', command}, 'w3')).toEqual({
        ok: true,
        note: 'No command, so none ran.',
      });
    }
    expect(shell.run).not.toHaveBeenCalled();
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
        folder: '/work/tukod',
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
  it("passes when nothing is uncommitted in the work item's folder, and lists what is", async () => {
    const {service, git} = setup({item: {worktreePath: '/wt/W3'}});

    expect(await service.run({type: 'no_uncommitted_changes'}, 'w3')).toEqual({
      ok: true,
      note: null,
    });
    expect(git.uncommittedChanges).toHaveBeenCalledWith('/wt/W3');

    git.uncommittedChanges.mockResolvedValue([' M a.ts', '?? b.ts']);
    expect(await service.run({type: 'no_uncommitted_changes'}, 'w3')).toEqual({
      ok: false,
      message: 'W3 has uncommitted changes:\n M a.ts\n?? b.ts',
    });
  });

  it('lists twenty uncommitted files at most', async () => {
    const {service, git} = setup();
    git.uncommittedChanges.mockResolvedValue(
      Array.from({length: 23}, (_, n) => `?? f${n}.ts`),
    );

    const result = await service.run({type: 'no_uncommitted_changes'}, 'w3');

    const lines = result.ok ? [] : result.message.split('\n');
    expect(lines).toHaveLength(22);
    expect(lines.at(-2)).toBe('?? f19.ts');
    expect(lines.at(-1)).toBe('and 3 more');
  });

  it('passes when the work item has a branch', async () => {
    expect(
      await setup({item: {branch: 'feat/b'}}).service.run(
        {type: 'has_branch'},
        'w3',
      ),
    ).toEqual({ok: true, note: null});
    expect(await setup().service.run({type: 'has_branch'}, 'w3')).toEqual({
      ok: false,
      message: 'W3 has no branch.',
    });
  });

  it('passes when the work item has a worktree', async () => {
    expect(
      await setup({item: {worktreePath: '/wt/W3'}}).service.run(
        {type: 'has_worktree'},
        'w3',
      ),
    ).toEqual({ok: true, note: null});
    expect(await setup().service.run({type: 'has_worktree'}, 'w3')).toEqual({
      ok: false,
      message: 'W3 has no worktree.',
    });
  });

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

  it('passes when every question the work item depends on is answered, and names the ones that are not', async () => {
    const questions = [
      question(1, true),
      question(4, false),
      question(2, false),
    ];
    const open = setup({item: {questionIds: ['q4', 'q1', 'q2']}, questions});
    expect(await open.service.run({type: 'questions_answered'}, 'w3')).toEqual({
      ok: false,
      message: 'Not answered yet: Q2, Q4.',
    });

    const answered = setup({item: {questionIds: ['q1']}, questions});
    expect(
      await answered.service.run({type: 'questions_answered'}, 'w3'),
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
      await service.run(
        {type: 'create_worktree', name: '{nope}', from: 'dev'},
        'w3',
      ),
    ).toEqual({ok: false, message: "{nope} isn't a fill-in."});
  });

  it('reads the work item again once git is its turn, so it sees what the git before it saved', async () => {
    const {service, git, locks} = setup();
    git.findCheckout.mockResolvedValue('/work/tukod');
    let made!: () => void;
    // Each git action holds the lock until `made` is called.
    const waiting: Array<() => Promise<unknown>> = [];
    locks.run.mockImplementation((_, work) => {
      waiting.push(work);
      return new Promise((resolve, reject) => {
        made = () => void work().then(resolve, reject);
      });
    });

    const first = service.run(
      {type: 'create_worktree', name: 'feat/b', from: 'dev'},
      'w3',
    );
    await vi.waitFor(() => expect(waiting).toHaveLength(1));
    const firstMade = made;
    const second = service.run({type: 'merge', into: 'dev'}, 'w3');
    await vi.waitFor(() => expect(waiting).toHaveLength(2));
    const secondMade = made;
    firstMade();
    await first;
    secondMade();

    // The merge saw the branch the first action saved.
    expect(await second).toEqual({ok: true, note: 'Merged feat/b into dev.'});
  });
});
