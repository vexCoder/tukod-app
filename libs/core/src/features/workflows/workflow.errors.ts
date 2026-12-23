// What WorkflowService refuses to do, one class per reason.

/** No workflow has that id. */
export class WorkflowNotFoundError extends Error {
  override readonly name = 'WorkflowNotFoundError';

  constructor(readonly id: string) {
    super(`There is no workflow "${id}".`);
  }
}

/** It's the only workflow: new projects need one to run on. */
export class LastWorkflowError extends Error {
  override readonly name = 'LastWorkflowError';

  constructor(readonly id: string) {
    super("The last workflow can't be removed.");
  }
}

/** Projects run on the workflow, so it can't go. */
export class WorkflowInUseError extends Error {
  override readonly name = 'WorkflowInUseError';

  constructor(
    readonly id: string,
    readonly projects: number,
  ) {
    super(
      `${projects} project${projects === 1 ? ' runs' : 's run'} on this workflow. Put ${projects === 1 ? 'it' : 'them'} on another one first.`,
    );
  }
}

/** The name is empty, or only spaces. */
export class BlankWorkflowNameError extends Error {
  override readonly name = 'BlankWorkflowNameError';

  constructor() {
    super('A workflow needs a name.');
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

/** Tasks are in the column, so it can't go. */
export class ColumnInUseError extends Error {
  override readonly name = 'ColumnInUseError';

  constructor(readonly id: string) {
    super('Tasks are in that column. Move them out before removing it.');
  }
}

/** It's the one column of its kind the workflow must have: To do's, or Done's. */
export class OnlyColumnError extends Error {
  override readonly name = 'OnlyColumnError';

  constructor(readonly category: 'unstarted' | 'done') {
    super(
      category === 'done'
        ? 'A workflow always has one Done column. Make another column that one first.'
        : 'A workflow always has one column new tasks start in. Make another column that one first.',
    );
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

/** No wire has that id, or it is in another workflow. */
export class WireNotFoundError extends Error {
  override readonly name = 'WireNotFoundError';

  constructor(readonly id: string) {
    super(`The workflow has no wire "${id}".`);
  }
}

/** The wire can't go there, or a wired node can't be set so: why is in the message. */
export class BadWireError extends Error {
  override readonly name = 'BadWireError';
}
