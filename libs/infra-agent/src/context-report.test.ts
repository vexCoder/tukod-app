import {describe, expect, it} from 'vite-plus/test';
import {checkReport, InvalidContextReportError} from './context-report';

describe('checkReport', () => {
  it('takes a report in tukod’s shape as it is', () => {
    const report = {
      model: 'claude-opus-5-5',
      used: 19_860,
      size: 1_000_000,
      rows: [
        {name: 'Messages', tokens: 10, kind: 'used'},
        {name: 'Free space', tokens: 947_140, kind: 'free'},
        {name: 'Autocompact buffer', tokens: 33_000, kind: 'buffer'},
        {name: 'MCP tools (deferred)', tokens: 6_700, kind: 'deferred'},
      ],
      details: [
        {
          name: 'Memory files',
          items: [{name: 'CLAUDE.md', tokens: 457, from: 'Project'}],
        },
      ],
    };

    expect(checkReport(report)).toEqual(report);
  });

  it('fills in what an agent that says less leaves out: no model, rows, details or sources', () => {
    expect(
      checkReport({
        used: 12_000,
        size: 128_000,
        details: [{name: 'Tokens', items: [{name: 'input', tokens: 9_000}]}],
      }),
    ).toEqual({
      model: null,
      used: 12_000,
      size: 128_000,
      rows: [],
      details: [
        {name: 'Tokens', items: [{name: 'input', tokens: 9_000, from: null}]},
      ],
    });
  });

  it('counts a row of a kind it doesn’t know as used', () => {
    expect(
      checkReport({
        used: 1,
        size: 2,
        rows: [{name: 'Something new', tokens: 1, kind: 'brand-new'}],
      }).rows,
    ).toEqual([{name: 'Something new', tokens: 1, kind: 'used'}]);
  });

  it('refuses a report not in tukod’s shape, saying what is wrong', () => {
    const read = () =>
      checkReport({used: 'lots', size: 2, rows: [{name: 'Messages'}]});

    expect(read).toThrow(InvalidContextReportError);
    expect(read).toThrow(/used/);
    expect(read).toThrow(/rows\[0\]\.tokens/);
    expect(read).toThrow(
      /^The agent's context report isn't one tukod can read: /,
    );
  });
});
