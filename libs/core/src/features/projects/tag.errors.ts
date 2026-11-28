// What TagService refuses to do, one class per reason.

/** The name is empty, or only spaces. */
export class BlankTagNameError extends Error {
  override readonly name = 'BlankTagNameError';

  constructor() {
    super('A tag needs a name.');
  }
}

/** The project already has a tag by that name. */
export class TagNameTakenError extends Error {
  override readonly name = 'TagNameTakenError';

  constructor(readonly tagName: string) {
    super(`The project already has a tag "${tagName}".`);
  }
}

/** No tag has that id. */
export class TagNotFoundError extends Error {
  override readonly name = 'TagNotFoundError';

  constructor(readonly id: string) {
    super(`There is no tag "${id}".`);
  }
}
