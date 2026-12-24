import type {Impact, ScopeRow} from '@tukod/infra-db';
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
      {...row, number: 1, notes: 'Shared'},
      {...row, number: 2, notes: ''},
    ]);
  });

  it('puts the rows that could break the most first, those alike as they were given, and numbers them so', () => {
    const rows = scopeRows([
      {...row, module: 'a', impact: 'low'},
      {...row, module: 'b', impact: 'medium'},
      {...row, module: 'c', impact: 'high'},
      {...row, module: 'd', impact: 'medium'},
    ]);

    expect(rows.map(r => `S${r.number} ${r.module}`)).toEqual([
      'S1 c',
      'S2 b',
      'S3 d',
      'S4 a',
    ]);
  });

  it('leaves out a row with nothing in it', () => {
    expect(
      scopeRows([
        {scope: ' ', module: '', changes: '', impact: 'medium', notes: ' '},
        row,
      ]),
    ).toEqual([{...row, number: 1, notes: ''}]);
  });

  it.each(['scope', 'module', 'changes'])('refuses a row with no %s', name => {
    expect(() => scopeRows([{...row, [name]: '  '}])).toThrow(
      new IncompleteScopeRowError(),
    );
  });

  describe('of a task that has some', () => {
    const at = (number: number, module: string, impact = 'low' as Impact) => ({
      ...row,
      number,
      module,
      impact,
      notes: '',
    });
    const before = [at(2, 'users/', 'high'), at(1, 'auth/'), at(3, 'db/')];
    const named = (rows: ScopeRow[]) =>
      rows.map(r => `S${r.number} ${r.module}`);

    it('keeps each number as the row changes, wherever it goes', () => {
      expect(
        named(
          scopeRows(
            [
              {...row, number: 1, module: 'sessions/', impact: 'high'},
              {...row, number: 2, module: 'users/'},
              {...row, number: 3, module: 'db/'},
            ],
            before,
          ),
        ),
      ).toEqual(['S1 sessions/', 'S2 users/', 'S3 db/']);
    });

    it('knows a row given without its number by where it is', () => {
      expect(
        named(
          scopeRows(
            [
              {...row, module: 'db/'},
              {...row, module: 'users/', changes: 'More'},
            ],
            before,
          ),
        ),
      ).toEqual(['S3 db/', 'S2 users/']);
    });

    it('gives a new row the next number, not one that goes', () => {
      expect(
        named(scopeRows([{...row, module: 'new/'}, before[1]!], before)),
      ).toEqual(['S4 new/', 'S1 auth/']);
    });

    it('gives no two rows the same number', () => {
      expect(
        named(
          scopeRows(
            [
              // Where S1 was, though S1 is given with its number after it.
              {...row, module: 'auth/'},
              {...row, number: 1, module: 'sign-in/'},
              {...row, number: 1, module: 'menu/'},
              {...row, number: 9, module: 'mail/'},
            ],
            before,
          ),
        ),
      ).toEqual(['S4 auth/', 'S1 sign-in/', 'S5 menu/', 'S6 mail/']);
    });
  });
});

describe('scopeText', () => {
  it('says where it is, what changes there, its impact and its notes', () => {
    expect(
      scopeText({...row, number: 2, impact: 'high', notes: 'Every sign-in.'}),
    ).toBe('S2: api, auth/: Adds sessions. Impact: High. Every sign-in.');
  });

  it('ends after the impact with no notes, and what changes there once', () => {
    expect(
      scopeText({...row, number: 1, changes: 'Adds sessions.', notes: ''}),
    ).toBe('S1: api, auth/: Adds sessions. Impact: Low.');
  });
});
