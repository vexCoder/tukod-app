import {join} from 'node:path';
import type {
  FactRecord,
  FactRepository,
  ProjectRecord,
  ProjectRepository,
  QuestionRecord,
  TaskRecord,
  TaskRepository,
  WorkItemRecord,
  WorkItemRepository,
} from '@tukod/infra-db';
import {type Git, MergeConflictError} from '@tukod/infra-git';
import type {CommandResult, Shell} from '@tukod/infra-shell';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vite-plus/test';
import type {QuestionService} from '../tasks/question.service';
import {ActionService, TEST_COMMAND_FACT} from './action.service';
import type {Locks} from './locks';

const now = new Date(Date.UTC(2026, 10, 29, 9, 0));
const stamped = {createdAt: new Date(0), updatedAt: new Date(0)};
const root = join('/data', 'worktrees');

const project: ProjectRecord = {
  id: 'p1',
  name: 'tukod',
  key: 'TUK',
  path: '/work/tukod',
  baseBranch: 'dev',
  ...stamped,
};

const baseTask: TaskRecord = {
  id: 't1',
  projectId: 'p1',
  number: 12,
  title: 'Sessions',
  goal: '',
  scope: '',
  cancelledAt: null,
  branch: null,
  worktreePath: null,
  ...stamped,
};

const baseItem: WorkItemRecord = {
  id: 'w3',
  taskId: 't1',
  number: 3,
  title: 'Schema',
  description: '',
  columnId: 'doing',
  milestoneId: null,
  goalIds: [],
  questionIds: ['q1'],
  tagIds: [],
  approvedAt: null,
  branch: null,
  worktreePath: null,
  outcome: null,
  ...stamped,
};

/**
 * Mocks that answer the way the real ones do: TUK-12 has W3, saved as given.
 * Git and the shell do nothing but say how they went; the locks run work as
 * it comes, noting the key.
 */
function setup({
  task: taskChanges = {},
  item: itemChanges = {},
  facts = [],
  ran = {exitCode: 0, output: 'ok', timedOut: false},
}: {
  task?: Partial<TaskRecord>;
  item?: Partial<WorkItemRecord>;
  facts?: FactRecord[];
  ran?: CommandResult;
} = {}) {
  let task = {...baseTask, ...taskChanges};
  let item = {...baseItem, ...itemChanges};
  const projectRepository = {
    getProject: vi
      .fn<ProjectRepository['getProject']>()
      .mockImplementation(id => Promise.resolve(id === 'p1' ? project : null)),
  };
  const taskRepository = {
    getTask: vi
      .fn<TaskRepository['getTask']>()
      .mockImplementation(id =>
        Promise.resolve(id === 't1' ? {...task} : null),
      ),
    updateTask: vi
      .fn<TaskRepository['updateTask']>()
      .mockImplementation((_, changes) => {
        task = {...task, ...changes};
        return Promise.resolve(true);
      }),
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
  const factRepository = {
    getFactByKey: vi
      .fn<FactRepository['getFactByKey']>()
      .mockImplementation((projectId, key) =>
        Promise.resolve(
          facts.find(f => f.projectId === projectId && f.key === key) ?? null,
        ),
      ),
  };
  const questionService = {
    askQuestion: vi
      .fn<QuestionService['askQuestion']>()
      .mockImplementation((taskId, input) =>
        Promise.resolve({
          id: 'q2',
          taskId,
          number: 2,
          text: input.text,
        } as QuestionRecord),
      ),
  };
  const git = {
    createBranch: vi.fn<Git['createBranch']>().mockResolvedValue(),
    addWorktree: vi.fn<Git['addWorktree']>().mockResolvedValue(),
    removeWorktree: vi.fn<Git['removeWorktree']>().mockResolvedValue(),
    commitAll: vi.fn<Git['commitAll']>().mockResolvedValue(true),
    merge: vi.fn<Git['merge']>().mockResolvedValue(),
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
    factRepository: factRepository as unknown as FactRepository,
    questionService: questionService as unknown as QuestionService,
    git: git as unknown as Git,
    shell: shell as unknown as Shell,
    locks: locks as unknown as Locks,
    worktreeRoot: root,
  });
  return {
    service,
    git,
    shell,
    locks,
    questionService,
    task: () => task,
    item: () => item,
  };
}

const fact = (value: string): FactRecord => ({
  id: 'f1',
  projectId: 'p1',
  key: TEST_COMMAND_FACT,
  label: 'Tests',
  value,
  position: 1,
  tagIds: [],
  ...stamped,
});

beforeEach(() => {
  vi.useFakeTimers({toFake: ['Date']});
  vi.setSystemTime(now);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('create_worktree', () => {
  it("gives the work item its own branch off the task's, made from the base branch, in its own worktree", async () => {
    const {service, git, locks, item, task} = setup();

    const result = await service.run(
      {type: 'create_worktree', scope: 'work_item'},
      'w3',
    );

    const folder = join(root, 'TUK', 'TUK-12-W3');
    expect(result).toEqual({
      ok: true,
      note: `Made the work item's worktree at ${folder}.`,
    });
    expect(git.createBranch.mock.calls).toEqual([
      ['/work/tukod', 'tukod/TUK-12', 'dev'],
      ['/work/tukod', 'tukod/TUK-12-W3', 'tukod/TUK-12'],
    ]);
    expect(git.addWorktree).toHaveBeenCalledWith(
      '/work/tukod',
      folder,
      'tukod/TUK-12-W3',
    );
    expect(item()).toMatchObject({
      branch: 'tukod/TUK-12-W3',
      worktreePath: folder,
    });
    expect(task()).toMatchObject({branch: 'tukod/TUK-12', worktreePath: null});
    expect(locks.run).toHaveBeenCalledWith('git:p1', expect.any(Function));
  });

  it("branches off the task's branch it has, and does nothing for a work item with a worktree", async () => {
    const first = setup({task: {branch: 'tukod/TUK-12'}});
    await first.service.run(
      {type: 'create_worktree', scope: 'work_item'},
      'w3',
    );
    expect(first.git.createBranch.mock.calls).toEqual([
      ['/work/tukod', 'tukod/TUK-12-W3', 'tukod/TUK-12'],
    ]);

    const again = setup({item: {worktreePath: '/elsewhere'}});
    expect(
      await again.service.run(
        {type: 'create_worktree', scope: 'work_item'},
        'w3',
      ),
    ).toEqual({ok: true, note: 'The work item has its worktree already.'});
    expect(again.git.addWorktree).not.toHaveBeenCalled();
  });

  it('gives the task a worktree on its branch, once', async () => {
    const {service, git, task} = setup();

    await service.run({type: 'create_worktree', scope: 'task'}, 'w3');
    const again = await service.run(
      {type: 'create_worktree', scope: 'task'},
      'w3',
    );

    const folder = join(root, 'TUK', 'TUK-12');
    expect(git.createBranch.mock.calls).toEqual([
      ['/work/tukod', 'tukod/TUK-12', 'dev'],
    ]);
    expect(git.addWorktree.mock.calls).toEqual([
      ['/work/tukod', folder, 'tukod/TUK-12'],
    ]);
    expect(task()).toMatchObject({
      branch: 'tukod/TUK-12',
      worktreePath: folder,
    });
    expect(again).toEqual({
      ok: true,
      note: 'The task has its worktree already.',
    });
  });
});

describe('commit', () => {
  it("commits everything in the work item's worktree, named by its key and title", async () => {
    const {service, git} = setup({
      item: {worktreePath: '/wt/W3'},
      task: {worktreePath: '/wt/task'},
    });

    expect(await service.run({type: 'commit'}, 'w3')).toEqual({
      ok: true,
      note: 'Committed.',
    });
    expect(git.commitAll).toHaveBeenCalledWith('/wt/W3', 'TUK-12-W3: Schema');
  });

  it("commits in the task's worktree when the work item has none, and says when nothing changed", async () => {
    const {service, git} = setup({task: {worktreePath: '/wt/task'}});
    git.commitAll.mockResolvedValue(false);

    expect(await service.run({type: 'commit'}, 'w3')).toEqual({
      ok: true,
      note: 'Nothing had changed.',
    });
    expect(git.commitAll).toHaveBeenCalledWith('/wt/task', 'TUK-12-W3: Schema');
  });

  it("never commits in the project's own folder", async () => {
    const {service, git} = setup();

    expect(await service.run({type: 'commit'}, 'w3')).toEqual({
      ok: true,
      note: 'Nothing to commit: there is no worktree.',
    });
    expect(git.commitAll).not.toHaveBeenCalled();
  });
});

describe('merge', () => {
  it("merges the work item's branch in the task's worktree, made if the task has none", async () => {
    const {service, git, task} = setup({
      task: {branch: 'tukod/TUK-12'},
      item: {branch: 'tukod/TUK-12-W3'},
    });

    expect(await service.run({type: 'merge'}, 'w3')).toEqual({
      ok: true,
      note: 'Merged tukod/TUK-12-W3.',
    });
    const folder = join(root, 'TUK', 'TUK-12');
    expect(git.addWorktree).toHaveBeenCalledWith(
      '/work/tukod',
      folder,
      'tukod/TUK-12',
    );
    expect(git.merge).toHaveBeenCalledWith(folder, 'tukod/TUK-12-W3');
    expect(task().worktreePath).toBe(folder);
  });

  it('says why a merge failed', async () => {
    const {service, git} = setup({
      task: {branch: 'tukod/TUK-12', worktreePath: '/wt/task'},
      item: {branch: 'tukod/TUK-12-W3'},
    });
    const conflict = new MergeConflictError('tukod/TUK-12-W3', 'tukod/TUK-12');
    git.merge.mockRejectedValue(conflict);

    expect(await service.run({type: 'merge'}, 'w3')).toEqual({
      ok: false,
      message: conflict.message,
    });
    expect(git.addWorktree).not.toHaveBeenCalled();
  });

  it('has nothing to merge for a work item with no branch of its own', async () => {
    const {service, git} = setup();

    expect(await service.run({type: 'merge'}, 'w3')).toEqual({
      ok: true,
      note: 'Nothing to merge: the work item has no branch of its own.',
    });
    expect(git.merge).not.toHaveBeenCalled();
    expect(git.addWorktree).not.toHaveBeenCalled();
  });
});

describe('remove_worktree', () => {
  it("removes the work item's worktree and forgets it, keeping its branch", async () => {
    const {service, git, item} = setup({
      item: {branch: 'tukod/TUK-12-W3', worktreePath: '/wt/W3'},
    });

    expect(await service.run({type: 'remove_worktree'}, 'w3')).toEqual({
      ok: true,
      note: "Removed the work item's worktree.",
    });
    expect(git.removeWorktree).toHaveBeenCalledWith('/work/tukod', '/wt/W3');
    expect(item()).toMatchObject({
      branch: 'tukod/TUK-12-W3',
      worktreePath: null,
    });
  });

  it('does nothing for a work item with no worktree', async () => {
    const {service, git} = setup({task: {worktreePath: '/wt/task'}});

    expect(await service.run({type: 'remove_worktree'}, 'w3')).toEqual({
      ok: true,
      note: 'The work item has no worktree.',
    });
    expect(git.removeWorktree).not.toHaveBeenCalled();
  });
});

describe('run_check', () => {
  it("runs the command given in the work item's folder, and passes on exit code 0", async () => {
    const {service, shell, locks} = setup({item: {worktreePath: '/wt/W3'}});

    expect(
      await service.run({type: 'run_check', command: ' pnpm test '}, 'w3'),
    ).toEqual({
      ok: true,
      note: null,
      check: {
        command: 'pnpm test',
        folder: '/wt/W3',
        exitCode: 0,
        output: 'ok',
        timedOut: false,
      },
    });
    expect(shell.run).toHaveBeenCalledWith('pnpm test', {cwd: '/wt/W3'});
    // Checks run beside each other; only git waits its turn.
    expect(locks.run).not.toHaveBeenCalled();
  });

  it("runs the project's test command when none is given, in the task's folder or else the project's", async () => {
    const inTask = setup({
      task: {worktreePath: '/wt/task'},
      facts: [fact(' vp test ')],
    });
    await inTask.service.run({type: 'run_check', command: null}, 'w3');
    expect(inTask.shell.run).toHaveBeenCalledWith('vp test', {cwd: '/wt/task'});

    const inProject = setup({facts: [fact('vp test')]});
    await inProject.service.run({type: 'run_check', command: ' '}, 'w3');
    expect(inProject.shell.run).toHaveBeenCalledWith('vp test', {
      cwd: '/work/tukod',
    });
  });

  it('fails on another exit code, or when it took too long, with the check', async () => {
    const failed = setup({
      facts: [fact('vp test')],
      ran: {exitCode: 2, output: '1 failed', timedOut: false},
    });
    expect(
      await failed.service.run({type: 'run_check', command: null}, 'w3'),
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

    const slow = setup({
      facts: [fact('vp test')],
      ran: {exitCode: null, output: '', timedOut: true},
    });
    expect(
      await slow.service.run({type: 'run_check', command: null}, 'w3'),
    ).toMatchObject({
      ok: false,
      message: '`vp test` took too long, and was stopped.',
    });
  });

  it('fails, running nothing, when there is no command to run', async () => {
    const {service, shell} = setup();

    expect(await service.run({type: 'run_check', command: null}, 'w3')).toEqual(
      {
        ok: false,
        message:
          "There is no check to run: give the action a command, or set the project's command.test fact.",
      },
    );
    expect(shell.run).not.toHaveBeenCalled();
  });
});

describe('approve and ask_question', () => {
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

  it("asks the task's question, and links it to the work item", async () => {
    const {service, questionService, item} = setup();

    expect(
      await service.run({type: 'ask_question', text: 'Which table?'}, 'w3'),
    ).toEqual({ok: true, note: 'Asked Q2.'});
    expect(questionService.askQuestion).toHaveBeenCalledWith('t1', {
      text: 'Which table?',
    });
    expect(item().questionIds).toEqual(['q1', 'q2']);
  });
});

describe('what goes wrong', () => {
  it('is the result, never thrown', async () => {
    const {service, git} = setup();
    git.createBranch.mockRejectedValue(new Error('fatal: not a git repo'));

    expect(
      await service.run({type: 'create_worktree', scope: 'task'}, 'w3'),
    ).toEqual({ok: false, message: 'fatal: not a git repo'});
    expect(await service.run({type: 'approve'}, 'gone')).toEqual({
      ok: false,
      message: 'The work item is gone.',
    });
  });

  it('reads the work item again once git is its turn, so it sees what the git before it saved', async () => {
    const {service, git, locks} = setup({
      task: {branch: 'tukod/TUK-12'},
      item: {branch: 'tukod/TUK-12-W3'},
    });
    let made!: () => void;
    // The first git action holds the lock until `made` is called.
    const waiting: Array<() => Promise<unknown>> = [];
    locks.run.mockImplementation((_, work) => {
      waiting.push(work);
      return new Promise((resolve, reject) => {
        made = () => void work().then(resolve, reject);
      });
    });

    const first = service.run({type: 'create_worktree', scope: 'task'}, 'w3');
    await vi.waitFor(() => expect(waiting).toHaveLength(1));
    const firstMade = made;
    const second = service.run({type: 'merge'}, 'w3');
    await vi.waitFor(() => expect(waiting).toHaveLength(2));
    const secondMade = made;
    firstMade();
    await first;
    secondMade();
    await second;

    // The merge saw the worktree the first action made, so it made none.
    expect(git.addWorktree).toHaveBeenCalledOnce();
    expect(git.merge).toHaveBeenCalledWith(
      join(root, 'TUK', 'TUK-12'),
      'tukod/TUK-12-W3',
    );
  });
});
