import type {
  TestCaseChanges,
  TestCaseRecord,
  TestCaseRepository,
  TestStatus,
  WorkItemRecord,
  WorkItemRepository,
} from '@tukod/infra-db';
import {BlankTestCaseError, TestCaseNotFoundError} from './test-case.errors';
import {WorkItemNotFoundError} from './work-item.errors';

export interface TestCaseServiceDeps {
  workItemRepository: WorkItemRepository;
  testCaseRepository: TestCaseRepository;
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
 * check's exit code is what lets a work item move on.
 */
export class TestCaseService {
  private readonly workItemRepository: WorkItemRepository;
  private readonly testCaseRepository: TestCaseRepository;

  constructor({workItemRepository, testCaseRepository}: TestCaseServiceDeps) {
    this.workItemRepository = workItemRepository;
    this.testCaseRepository = testCaseRepository;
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
    return this.testCaseRepository.createTestCase({
      workItemId: item.id,
      text,
      expected: input.expected?.trim() ?? '',
    });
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
    const testCase = await this.testCase(taskId, itemNumber, number);
    await this.testCaseRepository.updateTestCase(testCase.id, changes);
  }

  /** Saves its result, replacing the one before. A blank note is none. */
  async setTestResult(
    taskId: string,
    itemNumber: number,
    number: number,
    {status, note}: TestResult,
  ): Promise<void> {
    const testCase = await this.testCase(taskId, itemNumber, number);
    await this.testCaseRepository.updateTestCase(testCase.id, {
      status,
      note: note?.trim() || null,
    });
  }

  async removeTestCase(
    taskId: string,
    itemNumber: number,
    number: number,
  ): Promise<void> {
    const testCase = await this.testCase(taskId, itemNumber, number);
    await this.testCaseRepository.deleteTestCase(testCase.id);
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
  ): Promise<TestCaseRecord> {
    const item = await this.item(taskId, itemNumber);
    const testCase = await this.testCaseRepository.getTestCaseByNumber(
      item.id,
      number,
    );
    if (testCase === null) throw new TestCaseNotFoundError(number);
    return testCase;
  }
}

function testText(text: string): string {
  const trimmed = text.trim();
  if (trimmed === '') throw new BlankTestCaseError();
  return trimmed;
}
