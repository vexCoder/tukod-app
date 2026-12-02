// What WorkflowService refuses to do, one class per reason.

/** No saved workflow, or no board, has that id. */
export class WorkflowNotFoundError extends Error {
  override readonly name = 'WorkflowNotFoundError';

  constructor(readonly id: string) {
    super(`There is no workflow "${id}".`);
  }
}

/** The name is empty, or only spaces. */
export class BlankWorkflowNameError extends Error {
  override readonly name = 'BlankWorkflowNameError';

  constructor() {
    super('A workflow needs a name.');
  }
}

/** The task has no board: no workflow was saved when it was made. */
export class NoBoardError extends Error {
  override readonly name = 'NoBoardError';

  constructor(readonly taskId: string) {
    super("The task has no board, so it can't be saved as a workflow.");
  }
}

/** No column has that id, or it is in another workflow. */
export class ColumnNotFoundError extends Error {
  override readonly name = 'ColumnNotFoundError';

  constructor(readonly id: string) {
    super(`The workflow has no column "${id}".`);
  }
}

/** The name is empty, or only spaces. */
export class BlankColumnNameError extends Error {
  override readonly name = 'BlankColumnNameError';

  constructor() {
    super('A column needs a name.');
  }
}

/** Work items are in the column, so it can't go. */
export class ColumnInUseError extends Error {
  override readonly name = 'ColumnInUseError';

  constructor(readonly id: string) {
    super('Work items are in that column. Move them out before removing it.');
  }
}

/** No named agent has that id, or it is in another workflow. */
export class AgentNotFoundError extends Error {
  override readonly name = 'AgentNotFoundError';

  constructor(readonly id: string) {
    super(`The workflow has no agent "${id}".`);
  }
}

/** The name is empty, or only spaces. */
export class BlankAgentNameError extends Error {
  override readonly name = 'BlankAgentNameError';

  constructor() {
    super('An agent needs a name.');
  }
}

/** No node has that id, or it is in another workflow. */
export class NodeNotFoundError extends Error {
  override readonly name = 'NodeNotFoundError';

  constructor(readonly id: string) {
    super(`The workflow has no node "${id}".`);
  }
}

/** There is no node of that type. */
export class UnknownNodeTypeError extends Error {
  override readonly name = 'UnknownNodeTypeError';

  constructor(readonly type: string) {
    super(`There is no node "${type}".`);
  }
}

/** Start and End are always on the canvas, once each. */
export class FixedNodeError extends Error {
  override readonly name = 'FixedNodeError';

  constructor(readonly type: string) {
    super(
      `"${type}" is always on the canvas, once: it can't be added or removed.`,
    );
  }
}

/** No wire has that id, or it is in another workflow. */
export class WireNotFoundError extends Error {
  override readonly name = 'WireNotFoundError';

  constructor(readonly id: string) {
    super(`The workflow has no wire "${id}".`);
  }
}

/** The wire can't go there: why is in the message. */
export class BadWireError extends Error {
  override readonly name = 'BadWireError';
}
