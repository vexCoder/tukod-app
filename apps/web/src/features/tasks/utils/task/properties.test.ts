import {describe, expect, it} from 'vite-plus/test';
import {agentOf, contextWho} from './properties';

const AGENTS = [
  {id: 'a1', name: 'Build'},
  {id: 'a2', name: 'Reviewer'},
];

describe('agentOf', () => {
  it('names the named agent a session belongs to, or says Agent for one the board no longer has', () => {
    expect(agentOf({agentId: 'a2'}, AGENTS)).toBe('Reviewer');
    expect(agentOf({agentId: 'gone'}, AGENTS)).toBe('Agent');
    expect(agentOf({agentId: null}, AGENTS)).toBe('Agent');
  });
});

describe('contextWho', () => {
  it('says whose context it is: the coding agent on the task, with its named agent first for the entry', () => {
    expect(
      contextWho({agentId: 'a1', agent: 'claude-code'}, AGENTS, 'TUK-12'),
    ).toEqual({entry: 'Build · Claude Code', head: 'Claude Code on TUK-12'});
  });

  it('keeps the profile’s own id for a coding agent tukod doesn’t know', () => {
    expect(
      contextWho({agentId: 'a2', agent: 'gemini'}, AGENTS, 'TUK-1'),
    ).toEqual({
      entry: 'Reviewer · gemini',
      head: 'gemini on TUK-1',
    });
  });
});
