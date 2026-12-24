import type {
  GoalRecord,
  MilestoneRecord,
  QuestionRecord,
  TestCaseRecord,
  WorkItemRecord,
} from '@tukod/infra-db';
import {describe, expect, it, vi} from 'vite-plus/test';
import type {LabelService} from '../projects/label.service';
import type {WorkflowService} from '../workflows/workflow.service';
import type {CodeCommentService} from './code-comment.service';
import type {GoalService} from './goal.service';
import type {MilestoneService} from './milestone.service';
import type {QuestionService} from './question.service';
import type {LinkedTask} from './task-link.service';
import type {TaskState} from './task-state';
import {taskPlan} from './task.tools';
import type {TestCaseService} from './test-case.service';
import type {WorkItemService} from './work-item.service';

const stamped = {createdAt: new Date(0), updatedAt: new Date(0)};

const task: TaskState = {
  id: 't1',
  projectId: 'p1',
  number: 12,
  title: 'Sessions',
  overview: '',
  scope: [],
  leftOut: '',
  type: 'feat',
  cancelledAt: null,
  worktreePath: '/wt/TUK-12',
  archivedAt: null,
  cleaning: null,
  fromBranch: 'dev',
  columnId: 'doing',
  lastAgentId: null,
  sendCounts: {},
  heldSends: [],
  envId: null,
  envBy: null,
  filePicks: [],
  key: 'TUK-12',
  status: 'in_progress',
  ...stamped,
};

const item = (
  number: number,
  changes: Partial<WorkItemRecord> = {},
): WorkItemRecord => ({
  id: `w${number}`,
  taskId: 't1',
  number,
  title: `Item ${number}`,
  description: '',
  status: 'todo',
  request: null,
  milestoneId: null,
  goalIds: [],
  labelIds: [],
  outcome: null,
  ...stamped,
  ...changes,
});

const question = (
  number: number,
  changes: Partial<QuestionRecord> = {},
): QuestionRecord => ({
  id: `q${number}`,
  taskId: 't1',
  number,
  text: `Question ${number}?`,
  options: [],
  multiple: false,
  chosenOptions: [],
  customAnswer: null,
  skippedAt: null,
  toldAnswer: null,
  answeredAt: null,
  workItemId: null,
  sessionId: null,
  ...stamped,
  ...changes,
});

const testCase = (
  workItemId: string,
  number: number,
  changes: Partial<TestCaseRecord> = {},
): TestCaseRecord => ({
  id: `${workItemId}-t${number}`,
  workItemId,
  number,
  text: `Case ${number}`,
  expected: '',
  status: 'untested',
  note: null,
  ...stamped,
  ...changes,
});

interface Plan {
  questions?: QuestionRecord[];
  milestones?: MilestoneRecord[];
  goals?: GoalRecord[];
  workItems?: WorkItemRecord[];
  testCases?: TestCaseRecord[];
  needs?: LinkedTask[];
}

/** The plan of `task`, from services that answer with what t1 has. */
function planOf(
  of: TaskState,
  {
    questions = [],
    milestones = [],
    goals = [],
    workItems = [],
    testCases = [],
    needs = [],
  }: Plan = {},
) {
  const ofT1 = <T>(records: T[]) =>
    vi
      .fn<(taskId: string) => Promise<T[]>>()
      .mockImplementation(id => Promise.resolve(id === 't1' ? records : []));
  // taskPlan only uses these methods, so only those are mocked.
  return taskPlan(
    {
      questionService: {
        listQuestions: ofT1(questions),
      } as unknown as QuestionService,
      milestoneService: {
        listMilestones: ofT1(milestones),
      } as unknown as MilestoneService,
      goalService: {listGoals: ofT1(goals)} as unknown as GoalService,
      workItemService: {
        listWorkItems: ofT1(workItems),
      } as unknown as WorkItemService,
      testCaseService: {
        listTestCases: vi
          .fn<TestCaseService['listTestCases']>()
          .mockImplementation((_taskId, number) =>
            Promise.resolve(
              testCases.filter(t => t.workItemId === `w${number}`),
            ),
          ),
      } as unknown as TestCaseService,
      workflowService: {} as WorkflowService,
      labelService: {} as LabelService,
      codeCommentService: {} as CodeCommentService,
      taskLinkService: {
        linksOf: () => Promise.resolve({needs, waitedBy: [], related: []}),
      },
    },
    of,
  );
}

describe('taskPlan', () => {
  it('has a line for each task needed done first', async () => {
    const nine: LinkedTask = {
      id: 't9',
      key: 'TUK-9',
      title: 'Keep people signed in',
      status: 'in_progress',
      columnId: null,
    };
    expect(await planOf(task, {needs: [nine]})).toMatchObject({
      'needs.TUK-9':
        'Needs done first: TUK-9 "Keep people signed in" [in_progress]',
    });
  });

  it('is a line for each thing planned, under a key of its own', async () => {
    expect(
      await planOf(
        {
          ...task,
          overview: 'Keep them',
          scope: [
            {
              number: 2,
              scope: 'api',
              module: 'auth/',
              changes: 'Adds sessions',
              impact: 'high',
              notes: 'Every sign-in reads them',
            },
            {
              number: 1,
              scope: 'api',
              module: 'auth/',
              changes: 'Drops the old tokens',
              impact: 'medium',
              notes: '',
            },
          ],
          leftOut: 'Terminals',
        },
        {
          questions: [
            question(1),
            question(2, {
              options: [
                {label: 'SQLite', description: null},
                {label: 'Postgres', description: null},
              ],
              chosenOptions: [0],
              customAnswer: 'for now',
              answeredAt: new Date(1),
            }),
          ],
          milestones: [
            {
              id: 'm1',
              taskId: 't1',
              number: 1,
              title: 'Saved',
              description: 'And read back',
              ...stamped,
            },
            {
              id: 'm2',
              taskId: 't1',
              number: 2,
              title: 'Shown',
              description: '',
              ...stamped,
            },
          ],
          goals: [
            {
              id: 'g1',
              taskId: 't1',
              number: 1,
              text: 'No chat is lost',
              description: 'Even on a crash',
              ...stamped,
            },
            {
              id: 'g2',
              taskId: 't1',
              number: 2,
              text: 'Fast',
              description: '',
              ...stamped,
            },
          ],
          workItems: [
            item(1, {
              title: 'Table',
              description: 'One row per session',
              request: 'Name it users',
            }),
            item(3),
          ],
          testCases: [
            testCase('w1', 1, {
              text: 'Saves a session.',
              expected: 'It is read back',
            }),
            testCase('w1', 2),
            testCase('w3', 1),
          ],
        },
      ),
    ).toEqual({
      'task.title': 'Title: Sessions',
      'task.overview': 'Overview: Keep them',
      S2: 'S2: api, auth/: Adds sessions. Impact: High. Every sign-in reads them',
      S1: 'S1: api, auth/: Drops the old tokens. Impact: Medium.',
      'task.leftOut': 'Left out: Terminals',
      Q1: 'Q1: Question 1?',
      Q2: 'Q2: Question 2?',
      'Q2.answer': 'Answer to Q2: SQLite, for now',
      M1: 'M1: Saved. And read back',
      M2: 'M2: Shown',
      G1: 'G1: No chat is lost. Even on a crash',
      G2: 'G2: Fast',
      W1: 'W1: Table. One row per session',
      'W1.request': 'W1, to change: Name it users',
      'W1.T1': "W1's test case T1: Saves a session. Expected: It is read back",
      'W1.T2': "W1's test case T2: Case 2",
      W3: 'W3: Item 3',
      'W3.T1': "W3's test case T1: Case 1",
    });
  });

  it('says what is not set of a task with nothing planned yet', async () => {
    expect(await planOf(task)).toEqual({
      'task.title': 'Title: Sessions',
      'task.overview': 'Overview: Not set.',
    });
  });

  it('says a work item whose description is its title only once', async () => {
    const plan = await planOf(task, {
      workItems: [item(1, {title: 'Bigger', description: 'Bigger'})],
    });

    expect(plan.W1).toBe('W1: Bigger');
  });

  it("stays the same as the work goes on: how far it is isn't planned", async () => {
    const before = await planOf(task, {
      workItems: [item(1)],
      testCases: [testCase('w1', 1)],
    });
    const after = await planOf(
      {...task, columnId: 'review', status: 'done'},
      {
        workItems: [item(1, {status: 'done', outcome: 'Made it.'})],
        testCases: [testCase('w1', 1, {status: 'failed', note: 'No id'})],
      },
    );

    expect(after).toEqual(before);
  });
});
