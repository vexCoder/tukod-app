import {describe, expect, it} from 'vite-plus/test';
import {firstSentence} from './first-sentence';

describe('firstSentence', () => {
  it('is what comes up to the first full stop, on one line', () => {
    expect(firstSentence('Plan LIN-1. Then wait.\n\nMore.')).toBe(
      'Plan LIN-1.',
    );
    expect(firstSentence('\n  Is it done? Then stop.')).toBe('Is it done?');
    expect(firstSentence('Say "go on." Then stop.')).toBe('Say "go on."');
  });

  it('minds a full stop inside a word', () => {
    expect(firstSentence('Fix service.ts and v1.2.3 now. Then stop.')).toBe(
      'Fix service.ts and v1.2.3 now.',
    );
    expect(
      firstSentence('Use a label (e.g. auth) or two, i.e. few. Then stop.'),
    ).toBe('Use a label (e.g. auth) or two, i.e. few.');
  });

  it('is the first line without one', () => {
    expect(firstSentence('Do the work items\n- W1. First')).toBe(
      'Do the work items',
    );
    expect(firstSentence('')).toBe('');
  });
});
