// What LabelService refuses to do, one class per reason.

/** The name is empty, or only spaces. */
export class BlankLabelNameError extends Error {
  override readonly name = 'BlankLabelNameError';

  constructor() {
    super('A label needs a name.');
  }
}

/** The project already has a label by that name. */
export class LabelNameTakenError extends Error {
  override readonly name = 'LabelNameTakenError';

  constructor(readonly labelName: string) {
    super(`The project already has a label "${labelName}".`);
  }
}

/** No label has that id. */
export class LabelNotFoundError extends Error {
  override readonly name = 'LabelNotFoundError';

  constructor(readonly id: string) {
    super(`There is no label "${id}".`);
  }
}
