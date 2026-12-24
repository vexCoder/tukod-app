import {describe, expect, it} from 'vite-plus/test';
import type {Found} from '@/lib/api';
import {foundOf, shownOf} from './sections';

const found = (
  id: string,
  kind: Found['kind'],
  projectId: string | null = 'here',
  passage: string | null = null,
): Found => ({
  id,
  kind,
  title: id,
  passage,
  project:
    projectId === null ? null : {id: projectId, key: 'TUK', name: projectId},
  task: null,
  number: null,
  workItemNumber: null,
  status: null,
  workflow: null,
  sessionId: null,
  agent: null,
  at: null,
});

describe('foundOf', () => {
  const ALL = [
    found('t-there', 'task', 'there'),
    found('t-within', 'task', 'here', '…sign…'),
    found('t-1', 'task'),
    found('t-2', 'task'),
    found('q', 'question'),
    found('said', 'activity', 'here', 'sign'),
    found('p', 'project'),
    found('c', 'chat', 'here', 'sign'),
    found('f', 'file'),
    found('a', 'agent', null),
    found('w', 'workflow', null),
  ];
  const ids = (section: Parameters<typeof foundOf>[0]) =>
    foundOf(section, ALL, 'here').map(f => f.id);

  it('has those called so first, this project’s before others, then by kind', () => {
    expect(ids('tasks')).toEqual([
      't-1',
      't-2',
      'q',
      't-there',
      't-within',
      'said',
    ]);
  });

  it('keeps each kind in its section', () => {
    expect(ids('projects')).toEqual(['p', 'f', 'c']);
    expect(ids('workflows')).toEqual(['w', 'a']);
  });
});

describe('shownOf', () => {
  it('shows six until the rest is asked for', () => {
    const eight = [1, 2, 3, 4, 5, 6, 7, 8];
    expect(shownOf(eight, false)).toEqual({shown: [1, 2, 3, 4, 5, 6], more: 2});
    expect(shownOf(eight, true)).toEqual({shown: eight, more: 0});
    expect(shownOf([1, 2, 3, 4, 5, 6], false).more).toBe(0);
  });
});
