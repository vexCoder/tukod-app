import {describe, expect, it} from 'vite-plus/test';
import {agentOf, contextWho, statusPhrase} from './properties';

const line = {about: 'note' as const, id: 'x'};
const nobody = {working: null, worker: null};
const AGENTS = [
  {id: 'a1', name: 'Build'},
  {id: 'a2', name: 'Reviewer'},
];

describe('statusPhrase', () => {
  it('says what failed', () => {
    expect(
      statusPhrase(
        {
          ...line,
          tone: 'failed',
          text: 'Move to In progress refused: 3 at a time',
        },
        {working: null, worker: 'Build'},
      ),
    ).toBe('Move to In progress refused: 3 at a time');
  });

  it('says what needs you, with its question’s number or its command', () => {
    expect(
      statusPhrase(
        {...line, tone: 'needs-you', of: 'Q2', text: 'Which scopes?'},
        nobody,
      ),
    ).toBe('Q2 Which scopes?');
    expect(
      statusPhrase(
        {
          ...line,
          tone: 'needs-you',
          text: 'Asks to run',
          code: 'pnpm db:migrate',
        },
        nobody,
      ),
    ).toBe('Asks to run pnpm db:migrate');
  });

  it('names the agent working now, else the one its column sends to', () => {
    const working = {...line, tone: 'working' as const, text: 'Ran'};

    expect(statusPhrase(working, {working: 'Reviewer', worker: 'Build'})).toBe(
      'Reviewer is working',
    );
    expect(statusPhrase(working, {working: null, worker: 'Build'})).toBe(
      'Build is working',
    );
    expect(statusPhrase(working, nobody)).toBe('Its agent is working');
  });

  it('says its column’s agent is idle, or that it waits for you where no agent is sent', () => {
    expect(
      statusPhrase(
        {...line, tone: 'quiet', text: 'Done'},
        {working: null, worker: 'Build'},
      ),
    ).toBe('Build is idle');
    expect(statusPhrase(null, nobody)).toBe('Waits for you');
  });
});

describe('agentOf', () => {
  it('names the named agent a session belongs to, or says Agent for one the board no longer has', () => {
    expect(agentOf({agentId: 'a2'}, AGENTS)).toBe('Reviewer');
    expect(agentOf({agentId: 'gone'}, AGENTS)).toBe('Agent');
    expect(agentOf({agentId: null}, AGENTS)).toBe('Agent');
  });
});

describe('contextWho', () => {
  it('says whose context it is: the coding agent on the work item, with its named agent first for the entry', () => {
    expect(
      contextWho({agentId: 'a1', agent: 'claude-code'}, AGENTS, 3),
    ).toEqual({entry: 'Build · Claude Code on W3', head: 'Claude Code on W3'});
  });

  it('keeps the profile’s own id for a coding agent tukod doesn’t know', () => {
    expect(contextWho({agentId: 'a2', agent: 'gemini'}, AGENTS, 1)).toEqual({
      entry: 'Reviewer · gemini on W1',
      head: 'gemini on W1',
    });
  });
});
