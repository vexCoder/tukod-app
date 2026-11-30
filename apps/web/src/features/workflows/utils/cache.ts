// A workflow as the cache keeps it, changed the way the backend just changed
// it, so the canvas shows a change at once without asking again. Each edit
// keeps the service's rules: names are trimmed, a blank form label is none,
// and a column goes with its transitions.
import type {Column, Transition, Workflow} from '@/lib/api';

type ColumnEdit = Partial<Omit<Column, 'id' | 'workflowId' | 'position'>>;
type TransitionEdit = Partial<
  Pick<
    Transition,
    'name' | 'trigger' | 'prompt' | 'formLabel' | 'before' | 'after'
  >
>;

/** Only what was given: tRPC leaves out what wasn't, but a caller might pass `undefined`. */
function given<T extends object>(edit: T): Partial<T> {
  return Object.fromEntries(
    Object.entries(edit).filter(([, value]) => value !== undefined),
  ) as Partial<T>;
}

export function renamed(workflow: Workflow, name: string): Workflow {
  return {...workflow, workflow: {...workflow.workflow, name: name.trim()}};
}

/** With the new column at the right end. */
export function withColumn(workflow: Workflow, column: Column): Workflow {
  return {...workflow, columns: [...workflow.columns, column]};
}

export function withColumnEdit(
  workflow: Workflow,
  id: string,
  edit: ColumnEdit,
): Workflow {
  const changes = given(edit);
  if (changes.name !== undefined) changes.name = changes.name.trim();
  return {
    ...workflow,
    columns: workflow.columns.map(c => (c.id === id ? {...c, ...changes} : c)),
  };
}

/** Without the column, and without the transitions into it or out of it. */
export function withoutColumn(workflow: Workflow, id: string): Workflow {
  return {
    ...workflow,
    columns: workflow.columns.filter(c => c.id !== id),
    transitions: workflow.transitions.filter(
      t => t.fromColumnId !== id && t.toColumnId !== id,
    ),
  };
}

export function withTransition(
  workflow: Workflow,
  transition: Transition,
): Workflow {
  return {...workflow, transitions: [...workflow.transitions, transition]};
}

export function withTransitionEdit(
  workflow: Workflow,
  id: string,
  edit: TransitionEdit,
): Workflow {
  const changes = given(edit);
  if (changes.name !== undefined) changes.name = changes.name.trim();
  if (changes.formLabel !== undefined) {
    changes.formLabel = changes.formLabel?.trim() || null;
  }
  return {
    ...workflow,
    transitions: workflow.transitions.map(t =>
      t.id === id ? {...t, ...changes} : t,
    ),
  };
}

export function withoutTransition(workflow: Workflow, id: string): Workflow {
  return {
    ...workflow,
    transitions: workflow.transitions.filter(t => t.id !== id),
  };
}
