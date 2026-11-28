// What RuleService refuses to do, one class per reason.

/** The rule's text is empty, or only spaces. */
export class BlankRuleTextError extends Error {
  override readonly name = 'BlankRuleTextError';

  constructor() {
    super('A rule needs its text.');
  }
}

/** No rule has that id. */
export class RuleNotFoundError extends Error {
  override readonly name = 'RuleNotFoundError';

  constructor(readonly id: string) {
    super(`There is no rule "${id}".`);
  }
}
