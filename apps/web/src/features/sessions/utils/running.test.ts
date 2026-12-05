import {describe, expect, it} from 'vite-plus/test';
import type {RunningSession} from '@/lib/api';
import {placeOf, rowOf} from './running';

const PROJECT = {id: 'p1', key: 'TUK', name: 'tukod'};

const build: RunningSession = {
  sessionId: 's2',
  status: 'working',
  project: PROJECT,
  task: {id: 't12', key: 'TUK-12'},
  agent: 'Build',
  workItem: 2,
};

const chat: RunningSession = {
  sessionId: 's1',
  status: 'waiting',
  project: {id: 'p2', key: 'LHQ', name: 'linkhq'},
  task: null,
  agent: null,
  workItem: null,
};

describe('rowOf', () => {
  it('names a work item’s agent by task key · agent · item', () => {
    expect(rowOf(build)).toEqual({
      id: 's2',
      projectKey: 'TUK',
      name: 'TUK-12 · Build · W2',
      status: 'working',
    });
  });

  it('names a project’s chat by project name · Chat', () => {
    expect(rowOf(chat)).toEqual({
      id: 's1',
      projectKey: 'LHQ',
      name: 'linkhq · Chat',
      status: 'waiting',
    });
  });

  it('names a chat with no project tukod · Chat', () => {
    expect(rowOf({...chat, project: null})).toEqual({
      id: 's1',
      projectKey: 'tukod',
      name: 'tukod · Chat',
      status: 'waiting',
    });
  });

  it('leaves out an item it isn’t on, and an agent that’s gone', () => {
    expect(rowOf({...build, workItem: null}).name).toBe('TUK-12 · Build');
    expect(rowOf({...build, agent: null}).name).toBe('TUK-12 · W2');
  });
});

describe('placeOf', () => {
  it('opens a chat in its project', () => {
    expect(placeOf(chat)).toEqual({
      kind: 'chat',
      projectId: 'p2',
      sessionId: 's1',
    });
  });

  it('opens a chat with no project with none', () => {
    expect(placeOf({...chat, project: null})).toEqual({
      kind: 'chat',
      projectId: null,
      sessionId: 's1',
    });
  });

  it('opens a work item’s agent on that work item', () => {
    expect(placeOf(build)).toEqual({
      kind: 'item',
      projectId: 'p1',
      taskId: 't12',
      number: 2,
    });
  });

  it('opens an agent between items on its task’s board', () => {
    expect(placeOf({...build, workItem: null})).toEqual({
      kind: 'board',
      projectId: 'p1',
      taskId: 't12',
    });
  });
});
