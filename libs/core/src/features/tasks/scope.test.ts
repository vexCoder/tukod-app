import {describe, expect, it} from 'vite-plus/test';
import {scopeRows, scopeText} from './scope';
import {IncompleteScopeRowError} from './task.errors';

const row = {
  scope: 'api',
  module: 'auth/',
  changes: 'Adds sessions',
  impact: 'low' as const,
};

describe('scopeRows', () => {
  it('trims what each row says, and gives one with no notes empty ones', () => {
    expect(
      scopeRows([
        {
          scope: ' api ',
          module: ' auth/',
          changes: 'Adds sessions ',
          impact: 'low',
          notes: ' Shared ',
        },
        row,
      ]),
    ).toEqual([
      {...row, notes: 'Shared'},
      {...row, notes: ''},
    ]);
  });

  it('puts the rows that could break the most first, those alike as they were given', () => {
    const rows = scopeRows([
      {...row, module: 'a', impact: 'low'},
      {...row, module: 'b', impact: 'medium'},
      {...row, module: 'c', impact: 'high'},
      {...row, module: 'd', impact: 'medium'},
    ]);

    expect(rows.map(r => r.module)).toEqual(['c', 'b', 'd', 'a']);
  });

  it('leaves out a row with nothing in it', () => {
    expect(
      scopeRows([
        {scope: ' ', module: '', changes: '', impact: 'medium', notes: ' '},
        row,
      ]),
    ).toEqual([{...row, notes: ''}]);
  });

  it.each(['scope', 'module', 'changes'])('refuses a row with no %s', name => {
    expect(() => scopeRows([{...row, [name]: '  '}])).toThrow(
      new IncompleteScopeRowError(),
    );
  });
});

describe('scopeText', () => {
  it('says where it is, what changes there, its impact and its notes', () => {
    expect(scopeText({...row, impact: 'high', notes: 'Every sign-in.'})).toBe(
      'api, auth/: Adds sessions. Impact: High. Every sign-in.',
    );
  });

  it('ends after the impact with no notes, and what changes there once', () => {
    expect(scopeText({...row, changes: 'Adds sessions.', notes: ''})).toBe(
      'api, auth/: Adds sessions. Impact: Low.',
    );
  });
});
