import {describe, expect, it} from 'vite-plus/test';
import {question, workItem} from '../../testing/records';
import {firstTab, type Plan, planTabs, tabOf} from './tabs';

const at = new Date('2026-11-30T14:04:00');

const EMPTY: Plan = {scope: [], questions: [], goals: [], tests: [], items: []};

const row = {
  number: 1,
  scope: 'api',
  module: 'auth/',
  changes: 'Sessions',
  impact: 'low' as const,
  notes: '',
};

/** Each tab as it reads: its name, then its count. */
const read = (plan: Partial<Plan>) =>
  planTabs({...EMPTY, ...plan}).map(({label, count}) =>
    count === undefined ? label : `${label} ${count}`,
  );

describe('planTabs', () => {
  it('counts the places, the goals, and how many tests and work items are through', () => {
    expect(
      read({
        scope: [row, row, row],
        questions: [question({number: 1, answeredAt: at})],
        goals: [
          {
            id: 'g1',
            taskId: 't1',
            number: 1,
            text: 'Fast',
            description: '',
            createdAt: at,
            updatedAt: at,
          },
        ],
        tests: [
          {status: 'passed'},
          {status: 'failed'},
          {status: 'untested'},
          {status: 'passed'},
        ],
        items: [workItem(1, {status: 'done'}), workItem(2), workItem(3)],
      }),
    ).toEqual([
      'Scope 3',
      'Questions 1',
      'Goals 1',
      'Test cases 2/4',
      'Work items 1/3',
    ]);
  });

  it('says how many questions are open, as waiting on the person', () => {
    const questions = [
      question({number: 1, answeredAt: at}),
      question({number: 2}),
      question({number: 3}),
    ];

    expect(planTabs({...EMPTY, questions})[1]).toEqual({
      value: 'questions',
      label: 'Questions',
      count: '2 open',
      waiting: true,
    });
  });

  it('counts nothing where there is nothing', () => {
    expect(read({})).toEqual([
      'Scope',
      'Questions',
      'Goals',
      'Test cases',
      'Work items',
    ]);
  });
});

describe('tabOf', () => {
  it('knows the tabs by name, and nothing else', () => {
    expect(tabOf('items')).toBe('items');
    expect(tabOf('activity')).toBeUndefined();
    expect(tabOf(undefined)).toBeUndefined();
  });
});

describe('firstTab', () => {
  it('is the questions while one waits, else the scope', () => {
    expect(firstTab([])).toBe('scope');
    expect(firstTab([question({number: 1, answeredAt: at})])).toBe('scope');
    expect(
      firstTab([question({number: 1, answeredAt: at}), question({number: 2})]),
    ).toBe('questions');
  });
});
