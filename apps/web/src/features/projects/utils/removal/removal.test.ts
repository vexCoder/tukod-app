import {describe, expect, it} from 'vite-plus/test';
import {nextProject, removalWords, workingAgents, workingNote} from './removal';

const LINKHQ = {name: 'LinkHQ', path: 'W:\\work\\linkhq'};

describe('removalWords', () => {
  it('says its tasks go with their worktrees and changes, and so do its chats, facts and labels', () => {
    expect(removalWords(LINKHQ, 4)).toEqual({
      goes: 'tukod forgets LinkHQ: its 4 tasks go, with their worktrees and any changes still in them, and so do its chats, facts and labels.',
      stays:
        'The repo stays as it is: W:\\work\\linkhq, its files, commits and branches.',
    });
  });

  it('says one task in the singular', () => {
    expect(removalWords(LINKHQ, 1).goes).toBe(
      'tukod forgets LinkHQ: its 1 task goes, with its worktrees and any changes still in them, and so do its chats, facts and labels.',
    );
  });

  it('says no tasks go when it has none', () => {
    expect(removalWords(LINKHQ, 0).goes).toBe(
      'tukod forgets LinkHQ: its chats, facts and labels go.',
    );
  });

  it('leaves the count out until its tasks are read', () => {
    expect(removalWords(LINKHQ, undefined).goes).toBe(
      'tukod forgets LinkHQ: its tasks go, with their worktrees and any changes still in them, and so do its chats, facts and labels.',
    );
  });
});

describe('workingNote', () => {
  it('says how many working agents are stopped first', () => {
    expect(workingNote(3)).toBe('Its 3 working agents are stopped first.');
    expect(workingNote(1)).toBe('Its 1 working agent is stopped first.');
  });

  it('says nothing while none works', () => {
    expect(workingNote(0)).toBeNull();
  });
});

describe('workingAgents', () => {
  it('counts the agents on a turn, working or waiting on you', () => {
    expect(
      workingAgents([
        {status: 'working'},
        {status: 'idle'},
        {status: 'waiting'},
        {status: 'idle'},
      ]),
    ).toBe(2);
  });
});

describe('nextProject', () => {
  const projects = [{id: 'a'}, {id: 'b'}, {id: 'c'}];

  it('is the project below the one removed on the rail', () => {
    expect(nextProject(projects, 'b')).toEqual({id: 'c'});
    expect(nextProject(projects, 'a')).toEqual({id: 'b'});
  });

  it('is the one above when the last was removed', () => {
    expect(nextProject(projects, 'c')).toEqual({id: 'b'});
  });

  it('is none when it was the only one, or not on the rail', () => {
    expect(nextProject([{id: 'a'}], 'a')).toBeUndefined();
    expect(nextProject(projects, 'gone')).toBeUndefined();
  });
});
