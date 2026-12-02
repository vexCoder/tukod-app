import type {
  TaskRepository,
  TestCaseChanges,
  TestCaseRecord,
  TestCaseRepository,
  TestStatus,
  WorkItemRecord,
  WorkItemRepository,
} from '@tukod/infra-db';
import type {BoardEvents} from '../boards/board-events';
import type {SessionService} from '../sessions/session.service';
import {TaskNotFoundError} from './task.errors';
import {BlankTestCaseError, TestCaseNotFoundError} from './test-case.errors';
import {WorkItemNotFoundError} from './work-item.errors';

export interface TestCaseServiceDeps {
  taskRepository: TaskRepository;
  workItemRepository: WorkItemRepository;
  testCaseRepository: TestCaseRepository;
  sessionService: SessionService;
  boardEvents: BoardEvents;
}

export interface TestCaseInput {
  /** What it tests. */
  text: string;
  /** What should happen. */
  expected?: string;
}

export type TestCaseEdit = Partial<TestCaseInput>;

/** A result an agent gives a test case. */
export interface TestResult {
  status: TestStatus;
  /** What happened, if there is something to say. */
  note?: string | null;
}

/**
 * A work item's test cases, numbered T1, T2, … Each is untested until an
 * agent marks it, after the check has run. The marks are for reading: the
 * check's exit code is what lets a work item move on. A mark is logged in
 * the work item's own session, with its story. Whoever watches the board
 * hears of each change, for its test counts.
 */
export class TestCaseService {
  private readonly taskRepository: TaskRepository;
  private readonly workItemRepository: WorkItemRepository;
  private readonly testCaseRepository: TestCaseRepository;
  private readonly sessionService: SessionService;
  private readonly boardEvents: BoardEvents;

  constructor({
    taskRepository,
    workItemRepository,
    testCaseRepository,
    sessionService,
    boardEvents,
  }: TestCaseServiceDeps) {
    this.taskRepository = taskRepository;
    this.workItemRepository = workItemRepository;
    this.testCaseRepository = testCaseRepository;
    this.sessionService = sessionService;
    this.boardEvents = boardEvents;
  }

  /** By number. */
  async listTestCases(
    taskId: string,
    itemNumber: number,
  ): Promise<TestCaseRecord[]> {
    const item = await this.item(taskId, itemNumber);
    return this.testCaseRepository.listTestCasesByWorkItem(item.id);
  }

  /** Adds it after the work item's last test case, untested. */
  async addTestCase(
    taskId: string,
    itemNumber: number,
    input: TestCaseInput,
  ): Promise<TestCaseRecord> {
    const text = testText(input.text);
    const item = await this.item(taskId, itemNumber);
    const testCase = await this.testCaseRepository.createTestCase({
      workItemId: item.id,
      text,
      expected: input.expected?.trim() ?? '',
    });
    this.boardEvents.changed(item.taskId);
    return testCase;
  }

  /** Changes what is given. What it tests can't be made blank. */
  async updateTestCase(
    taskId: string,
    itemNumber: number,
    number: number,
    edit: TestCaseEdit,
  ): Promise<void> {
    const changes: TestCaseChanges = {
      ...(edit.text !== undefined && {text: testText(edit.text)}),
      ...(edit.expected !== undefined && {expected: edit.expected.trim()}),
    };
    const {item, testCase} = await this.testCase(taskId, itemNumber, number);
    await this.testCaseRepository.updateTestCase(testCase.id, changes);
    this.boardEvents.changed(item.taskId);
  }

  /**
   * Saves its result, replacing the one before, and logs it in the work
   * item's own session, made if it has none. A blank note is none.
   */
  async setTestResult(
    taskId: string,
    itemNumber: number,
    number: number,
    {status, note}: TestResult,
  ): Promise<void> {
    const {item, testCase} = await this.testCase(taskId, itemNumber, number);
    const said = note?.trim() || null;
    await this.testCaseRepository.updateTestCase(testCase.id, {
      status,
      note: said,
    });
    await this.sessionService.log(await this.story(item), 'test_marked', {
      number,
      status,
      note: said,
    });
    this.boardEvents.changed(item.taskId);
  }

  async removeTestCase(
    taskId: string,
    itemNumber: number,
    number: number,
  ): Promise<void> {
    const {item, testCase} = await this.testCase(taskId, itemNumber, number);
    await this.testCaseRepository.deleteTestCase(testCase.id);
    this.boardEvents.changed(item.taskId);
  }

  private async item(taskId: string, number: number): Promise<WorkItemRecord> {
    const item = await this.workItemRepository.getWorkItemByNumber(
      taskId,
      number,
    );
    if (item === null) throw new WorkItemNotFoundError(number);
    return item;
  }

  private async testCase(
    taskId: string,
    itemNumber: number,
    number: number,
  ): Promise<{item: WorkItemRecord; testCase: TestCaseRecord}> {
    const item = await this.item(taskId, itemNumber);
    const testCase = await this.testCaseRepository.getTestCaseByNumber(
      item.id,
      number,
    );
    if (testCase === null) throw new TestCaseNotFoundError(number);
    return {item, testCase};
  }

  /** The work item's story, where what happens to it is logged. Made if it has none. */
  private async story(item: WorkItemRecord): Promise<string> {
    const sessions = await this.sessionService.listWorkItemSessions(item.id);
    const own = sessions.find(s => s.agentId === null);
    if (own) return own.id;
    const task = await this.taskRepository.getTask(item.taskId);
    if (task === null) throw new TaskNotFoundError(item.taskId);
    const made = await this.sessionService.createTaskSession({
      projectId: task.projectId,
      taskId: task.id,
      agentId: null,
      workItemId: item.id,
    });
    return made.id;
  }
}

function testText(text: string): string {
  const trimmed = text.trim();
  if (trimmed === '') throw new BlankTestCaseError();
  return trimmed;
}
