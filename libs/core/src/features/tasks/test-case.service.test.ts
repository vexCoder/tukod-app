import type {
  TaskRecord,
  TaskRepository,
  TestCaseRecord,
  TestCaseRepository,
  WorkItemRecord,
  WorkItemRepository,
} from '@tukod/infra-db';
import {describe, expect, it, vi} from 'vite-plus/test';
import type {BoardEvents} from '../boards/board-events';
import type {SessionService, SessionState} from '../sessions/session.service';
import {BlankTestCaseError, TestCaseNotFoundError} from './test-case.errors';
import {TestCaseService} from './test-case.service';
import {WorkItemNotFoundError} from './work-item.errors';

const stamped = {createdAt: new Date(0), updatedAt: new Date(0)};

/** One of W1's sessions: a named agent's, or with `null`, its story. */
const session = (id: string, agentId: string | null): SessionState => ({
  id,
  projectId: 'p1',
  taskId: 't1',
  workItemId: 'w1',
  agentId,
  agent: 'fake',
  agentSessionId: null,
  clearedAt: null,
  mode: null,
  model: null,
  effort: null,
  autoCompact: null,
  status: 'idle',
  queued: [],
  ...stamped,
});

const testCase = (number: number): TestCaseRecord => ({
  id: `tc${number}`,
  workItemId: 'w1',
  number,
  text: `case ${number}`,
  expected: '',
  status: 'untested',
  note: null,
  ...stamped,
});

/**
 * Mocks that answer the way the real ones do: task t1, of project p1, has W1,
 * with T1 and T2, and W1 has `sessions`.
 */
function setup(sessions: SessionState[] = []) {
  const cases = [testCase(1), testCase(2)];
  const made = [...sessions];
  const taskRepository = {
    getTask: vi
      .fn<TaskRepository['getTask']>()
      .mockImplementation(id =>
        Promise.resolve(
          id === 't1' ? ({id: 't1', projectId: 'p1'} as TaskRecord) : null,
        ),
      ),
  };
  const workItemRepository = {
    getWorkItemByNumber: vi
      .fn<WorkItemRepository['getWorkItemByNumber']>()
      .mockImplementation((taskId, number) =>
        Promise.resolve(
          taskId === 't1' && number === 1
            ? ({id: 'w1', taskId: 't1', number: 1} as WorkItemRecord)
            : null,
        ),
      ),
  };
  const testCaseRepository = {
    createTestCase: vi
      .fn<TestCaseRepository['createTestCase']>()
      .mockImplementation(input =>
        Promise.resolve({...testCase(cases.length + 1), ...input}),
      ),
    getTestCaseByNumber: vi
      .fn<TestCaseRepository['getTestCaseByNumber']>()
      .mockImplementation((workItemId, number) =>
        Promise.resolve(
          cases.find(c => c.workItemId === workItemId && c.number === number) ??
            null,
        ),
      ),
    listTestCasesByWorkItem: vi
      .fn<TestCaseRepository['listTestCasesByWorkItem']>()
      .mockImplementation(workItemId =>
        Promise.resolve(cases.filter(c => c.workItemId === workItemId)),
      ),
    updateTestCase: vi
      .fn<TestCaseRepository['updateTestCase']>()
      .mockResolvedValue(true),
    deleteTestCase: vi
      .fn<TestCaseRepository['deleteTestCase']>()
      .mockResolvedValue(true),
  };
  const sessionService = {
    listWorkItemSessions: vi
      .fn<SessionService['listWorkItemSessions']>()
      .mockImplementation(workItemId =>
        Promise.resolve(made.filter(s => s.workItemId === workItemId)),
      ),
    createTaskSession: vi
      .fn<SessionService['createTaskSession']>()
      .mockImplementation(input => {
        const created = {
          ...session(`s${made.length + 1}`, input.agentId),
          ...input,
        };
        made.push(created);
        return Promise.resolve(created);
      }),
    log: vi
      .fn<SessionService['log']>()
      .mockImplementation((sessionId, type, data, workItemId) =>
        Promise.resolve({
          id: 'e1',
          sessionId,
          seq: 1,
          createdAt: new Date(0),
          type,
          data,
          workItemId: workItemId ?? null,
        }),
      ),
  };
  const boardEvents = {changed: vi.fn<BoardEvents['changed']>()};
  // TestCaseService only uses these methods, so only those are mocked.
  const service = new TestCaseService({
    taskRepository: taskRepository as unknown as TaskRepository,
    workItemRepository: workItemRepository as unknown as WorkItemRepository,
    testCaseRepository: testCaseRepository as unknown as TestCaseRepository,
    sessionService: sessionService as unknown as SessionService,
    boardEvents: boardEvents as unknown as BoardEvents,
  });
  return {service, testCaseRepository, sessionService, boardEvents};
}

describe('TestCaseService', () => {
  it("lists a work item's test cases", async () => {
    const {service} = setup();

    expect(await service.listTestCases('t1', 1)).toEqual([
      testCase(1),
      testCase(2),
    ]);
  });

  it('adds one trimmed, with nothing expected unless said', async () => {
    const {service, testCaseRepository} = setup();

    await service.addTestCase('t1', 1, {
      text: ' Saving a fact ',
      expected: ' It is kept ',
    });
    await service.addTestCase('t1', 1, {text: 'Deleting it'});

    expect(testCaseRepository.createTestCase.mock.calls).toEqual([
      [{workItemId: 'w1', text: 'Saving a fact', expected: 'It is kept'}],
      [{workItemId: 'w1', text: 'Deleting it', expected: ''}],
    ]);
  });

  it('refuses a blank one, or a work item the task lacks', async () => {
    const {service, testCaseRepository} = setup();

    await expect(
      service.addTestCase('t1', 1, {text: '  '}),
    ).rejects.toStrictEqual(new BlankTestCaseError());
    await expect(
      service.addTestCase('t1', 2, {text: 'x'}),
    ).rejects.toStrictEqual(new WorkItemNotFoundError(2));
    await expect(service.listTestCases('t2', 1)).rejects.toStrictEqual(
      new WorkItemNotFoundError(1),
    );
    expect(testCaseRepository.createTestCase).not.toHaveBeenCalled();
  });

  it('changes only what is given, and refuses a blank text', async () => {
    const {service, testCaseRepository} = setup();

    await service.updateTestCase('t1', 1, 2, {expected: ' Refused '});
    await service.updateTestCase('t1', 1, 1, {text: ' New '});
    await expect(
      service.updateTestCase('t1', 1, 1, {text: ''}),
    ).rejects.toStrictEqual(new BlankTestCaseError());

    expect(testCaseRepository.updateTestCase.mock.calls).toEqual([
      ['tc2', {expected: 'Refused'}],
      ['tc1', {text: 'New'}],
    ]);
  });

  it('saves a result, a blank note being none', async () => {
    const {service, testCaseRepository} = setup();

    await service.setTestResult('t1', 1, 1, {
      status: 'failed',
      note: ' Threw ',
    });
    await service.setTestResult('t1', 1, 2, {status: 'passed', note: ' '});
    await service.setTestResult('t1', 1, 2, {status: 'passed'});

    expect(testCaseRepository.updateTestCase.mock.calls).toEqual([
      ['tc1', {status: 'failed', note: 'Threw'}],
      ['tc2', {status: 'passed', note: null}],
      ['tc2', {status: 'passed', note: null}],
    ]);
  });

  it('tells the board of each change to its test cases, and of nothing it refuses', async () => {
    const {service, boardEvents} = setup([session('s1', null)]);

    await service.addTestCase('t1', 1, {text: 'Saving'});
    await service.updateTestCase('t1', 1, 1, {text: 'Saving a fact'});
    await service.setTestResult('t1', 1, 1, {status: 'passed'});
    await service.removeTestCase('t1', 1, 2);
    await expect(
      service.setTestResult('t1', 1, 9, {status: 'passed'}),
    ).rejects.toStrictEqual(new TestCaseNotFoundError(9));
    await expect(
      service.addTestCase('t1', 1, {text: ' '}),
    ).rejects.toStrictEqual(new BlankTestCaseError());

    expect(boardEvents.changed.mock.calls).toEqual([
      ['t1'],
      ['t1'],
      ['t1'],
      ['t1'],
    ]);
  });

  it("logs a result in the work item's story, not a named agent's session", async () => {
    const {service, sessionService, testCaseRepository} = setup([
      session('review', 'reviewer'),
      session('own', null),
    ]);

    await service.setTestResult('t1', 1, 2, {
      status: 'failed',
      note: ' Threw ',
    });
    await service.setTestResult('t1', 1, 1, {status: 'passed'});

    expect(sessionService.log.mock.calls).toEqual([
      ['own', 'test_marked', {number: 2, status: 'failed', note: 'Threw'}],
      ['own', 'test_marked', {number: 1, status: 'passed', note: null}],
    ]);
    expect(sessionService.log.mock.invocationCallOrder[0] ?? 0).toBeGreaterThan(
      testCaseRepository.updateTestCase.mock.invocationCallOrder[0] ?? 0,
    );
    expect(sessionService.createTaskSession).not.toHaveBeenCalled();
  });

  it('makes the work item its story, in its task, to log a result in when it has none', async () => {
    const {service, sessionService} = setup([session('review', 'reviewer')]);

    await service.setTestResult('t1', 1, 1, {status: 'passed'});

    expect(sessionService.createTaskSession.mock.calls).toEqual([
      [{projectId: 'p1', taskId: 't1', agentId: null, workItemId: 'w1'}],
    ]);
    expect(sessionService.log.mock.calls).toEqual([
      ['s2', 'test_marked', {number: 1, status: 'passed', note: null}],
    ]);
  });

  it('removes one, and refuses a number it lacks', async () => {
    const {service, testCaseRepository} = setup();

    await service.removeTestCase('t1', 1, 2);
    await expect(service.removeTestCase('t1', 1, 3)).rejects.toStrictEqual(
      new TestCaseNotFoundError(3),
    );
    await expect(
      service.setTestResult('t1', 1, 3, {status: 'passed'}),
    ).rejects.toStrictEqual(new TestCaseNotFoundError(3));

    expect(testCaseRepository.deleteTestCase.mock.calls).toEqual([['tc2']]);
  });
});
