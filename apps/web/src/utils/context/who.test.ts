import {describe, expect, it} from 'vite-plus/test';
import {agentName, whoOf} from './who';

const COLUMNS = [
  {id: 'c1', name: 'Todo'},
  {id: 'c2', name: 'In progress'},
];

describe('agentName', () => {
  it('names the agents tukod knows, and keeps any other’s id', () => {
    expect(agentName('claude-code')).toBe('Claude Code');
    expect(agentName('antigravity')).toBe('Antigravity');
    expect(agentName('codex')).toBe('codex');
  });
});

describe('whoOf', () => {
  it('says the column a session works for, then its agent on the work item', () => {
    expect(whoOf({columnId: 'c2', agent: 'claude-code'}, COLUMNS, 3)).toEqual({
      entry: 'In progress · Claude Code on W3',
      head: 'Claude Code on W3',
    });
  });

  it('says only the agent on the work item for its own session', () => {
    expect(whoOf({columnId: null, agent: 'claude-code'}, COLUMNS, 3)).toEqual({
      entry: 'Claude Code on W3',
      head: 'Claude Code on W3',
    });
  });

  it('leaves the column out once it is gone', () => {
    expect(whoOf({columnId: 'gone', agent: 'codex'}, COLUMNS, 3)).toEqual({
      entry: 'codex on W3',
      head: 'codex on W3',
    });
  });
});
