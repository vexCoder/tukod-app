// What TestCaseService refuses to do, one class per reason.

/** The work item has no test case with that number. */
export class TestCaseNotFoundError extends Error {
  override readonly name = 'TestCaseNotFoundError';

  constructor(readonly number: number) {
    super(`The work item has no test case T${number}.`);
  }
}

/** What it tests is empty, or only spaces. */
export class BlankTestCaseError extends Error {
  override readonly name = 'BlankTestCaseError';

  constructor() {
    super('A test case needs to say what it tests.');
  }
}
