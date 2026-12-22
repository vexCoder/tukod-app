import type {ProjectRecord, TaskRecord, WorkItemRecord} from '@tukod/infra-db';
import {describe, expect, it} from 'vite-plus/test';
import {fillTemplate, itemValues, slug} from './fill-ins';

const stamped = {createdAt: new Date(0), updatedAt: new Date(0)};

const project: ProjectRecord = {
  id: 'p1',
  name: 'tukod',
  key: 'TUK',
  path: '/work/tukod',
  folders: [],
  baseBranch: 'dev',
  workflowId: 'board',
  ...stamped,
};

const task: TaskRecord = {
  id: 't1',
  projectId: 'p1',
  number: 12,
  title: 'Google Auth, for Teams',
  goal: '',
  scope: '',
  type: 'feat',
  cancelledAt: null,
  worktreePath: '/wt/TUK-12',
  approvedAt: null,
  fromBranch: 'dev',
  columnId: 'doing',
  runningNodeId: null,
  sendCounts: {},
  heldSend: null,
  ...stamped,
};

const item: WorkItemRecord = {
  id: 'w3',
  taskId: 't1',
  number: 3,
  title: 'Save the token',
  description: 'In the keychain.',
  status: 'active',
  request: null,
  milestoneId: null,
  goalIds: [],
  tagIds: [],
  outcome: null,
  ...stamped,
};

describe('fillTemplate', () => {
  it('fills each blank it has a value for, every time it comes up', () => {
    expect(
      fillTemplate('Do {item.title}, then {item.title} again: {reply}', {
        'item.title': 'W1',
        reply: 'It passed.',
      }),
    ).toBe('Do W1, then W1 again: It passed.');
  });

  it('leaves a blank it has no value for as it is, even one named like a built-in', () => {
    expect(fillTemplate('{reply} {nope} {toString} {}', {reply: 'Done'})).toBe(
      'Done {nope} {toString} {}',
    );
  });

  it('puts values in word for word, and an empty one as nothing', () => {
    expect(fillTemplate('[{a}] [{b}]', {a: 'costs $& and $1', b: ''})).toBe(
      '[costs $& and $1] []',
    );
  });
});

describe('slug', () => {
  it('lower-cases the text and joins its words with hyphens', () => {
    expect(slug('Add Google Auth')).toBe('add-google-auth');
  });

  it('drops accents, punctuation and what is around the words', () => {
    expect(slug('  Café: crème brûlée!! ')).toBe('cafe-creme-brulee');
    expect(slug('--W3 / the token--')).toBe('w3-the-token');
  });
});

describe('itemValues', () => {
  it("fills the project's, the task's and the work item's blanks", () => {
    expect(itemValues(project, task, item)).toEqual({
      'project.key': 'TUK',
      'project.name': 'tukod',
      'task.key': 'TUK-12',
      'task.title': 'Google Auth, for Teams',
      'task.type': 'feat',
      'task.slug': 'google-auth-for-teams',
      'item.number': '3',
      'item.title': 'Save the token',
      'item.description': 'In the keychain.',
      'item.slug': 'save-the-token',
    });
  });

  it("has no work item's blanks while none is being done", () => {
    expect(itemValues(project, task, null)).toEqual({
      'project.key': 'TUK',
      'project.name': 'tukod',
      'task.key': 'TUK-12',
      'task.title': 'Google Auth, for Teams',
      'task.type': 'feat',
      'task.slug': 'google-auth-for-teams',
    });
  });
});
