// What FactService refuses to do, one class per reason.

/** A key is lower-case words joined by dots, like `glance.language`. */
export class InvalidFactKeyError extends Error {
  override readonly name = 'InvalidFactKeyError';

  constructor(readonly key: string) {
    super(
      `"${key}" is not a fact key. Use lower-case words, digits and hyphens, joined by dots, like glance.language.`,
    );
  }
}

/** The label is empty, or only spaces. */
export class BlankFactLabelError extends Error {
  override readonly name = 'BlankFactLabelError';

  constructor() {
    super('A fact needs a label.');
  }
}

/** The project has no fact with that key. */
export class FactNotFoundError extends Error {
  override readonly name = 'FactNotFoundError';

  constructor(readonly key: string) {
    super(`The project has no fact "${key}".`);
  }
}
