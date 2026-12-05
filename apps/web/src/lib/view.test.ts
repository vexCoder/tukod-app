import {describe, expect, it} from 'vite-plus/test';
import {viewOf, workflowNameOf} from './view';

describe('viewOf', () => {
  it("names a project's pages by the route they are on", () => {
    expect(viewOf('/projects/$projectId/tasks')).toBe(
      "the list of the project's tasks",
    );
    expect(viewOf('/projects/$projectId/facts')).toBe("the project's facts");
  });

  it("names a task's pages by its key, and a work item by its number", () => {
    expect(
      viewOf('/projects/$projectId/tasks/$taskId/board', {task: 'TUK-12'}),
    ).toBe("TUK-12's board");
    expect(
      viewOf('/projects/$projectId/tasks/$taskId/plan', {task: 'TUK-12'}),
    ).toBe("TUK-12's plan");
    expect(
      viewOf('/projects/$projectId/tasks/$taskId/changes', {task: 'TUK-12'}),
    ).toBe("TUK-12's changes");
    expect(
      viewOf('/projects/$projectId/tasks/$taskId/items/$number', {
        task: 'TUK-12',
        item: 'W3',
      }),
    ).toBe('W3 of TUK-12');
  });

  it('names the saved workflow open in the editor', () => {
    expect(
      viewOf('/workflows/$workflowId', {
        workflow: 'the saved workflow "Default"',
      }),
    ).toBe('the saved workflow "Default" in the workflow editor');
    expect(viewOf('/workflows/$workflowId')).toBe(
      'a workflow in the workflow editor',
    );
  });

  it('says the task or work item plainly while its name is not known', () => {
    expect(viewOf('/projects/$projectId/tasks/$taskId/board')).toBe(
      "the task's board",
    );
  });

  it('names nothing for a route it has no name for, or none', () => {
    expect(viewOf('__root__')).toBeUndefined();
    expect(viewOf('/settings')).toBeUndefined();
    expect(viewOf('/nope')).toBeUndefined();
    expect(viewOf(undefined)).toBeUndefined();
  });
});

describe('workflowNameOf', () => {
  it("names a saved workflow by its name, as the chat's tools do", () => {
    expect(workflowNameOf({name: 'Default'})).toBe(
      'the saved workflow "Default"',
    );
  });

  it('names nothing while the workflow is not known', () => {
    expect(workflowNameOf(undefined)).toBeUndefined();
  });
});
