import {describe, expect, it} from 'vite-plus/test';
import type {Question} from '@/lib/api';
import {commentOn} from '../../testing/notes';
import {partsOf, placeOf, type PlanParts} from './parts';

const NOTHING: PlanParts = {
  scope: [],
  questions: [],
  goals: [],
  items: [],
  milestones: [],
  comments: [],
};

const place = (number: number, module: string) => ({
  number,
  scope: 'api',
  module,
  changes: 'Adds sessions',
  impact: 'high' as const,
  notes: '',
});

const question = (number: number, more: Partial<Question> = {}) =>
  ({
    number,
    text: 'Which tables?',
    options: [{label: 'facts'}, {label: 'tasks'}],
    chosenOptions: [],
    customAnswer: null,
    answeredAt: null,
    ...more,
  }) as Question;

const item = (number: number, title: string, description = '') => ({
  number,
  title,
  description,
  status: 'done' as const,
});

describe('partsOf', () => {
  it('lists each kind in turn, each by number', () => {
    const parts = partsOf({
      // As the page has them: what could break the most first.
      scope: [place(2, 'b/'), place(1, 'a/')],
      questions: [question(2), question(1)],
      goals: [{number: 1, text: 'People sign in', description: ''}],
      items: [item(3, 'c'), item(1, 'd')],
      milestones: [{number: 1, title: 'Sign-in', description: ''}],
      comments: [commentOn(2, 'a.ts', 1), commentOn(1, 'a.ts', 1)],
    });
    expect(parts.map(({key}) => key)).toEqual([
      'S1',
      'S2',
      'Q1',
      'Q2',
      'G1',
      'W1',
      'W3',
      'M1',
      'C1',
      'C2',
    ]);
  });

  it('names a place by the last of its path, and says all of it in its title', () => {
    const names = (...paths: string[]) =>
      partsOf({...NOTHING, scope: paths.map((p, at) => place(at + 1, p))}).map(
        ({name, title}) => [name, title],
      );
    expect(
      names('src/api/users.ts', 'src/api/', 'users.ts', 'src\\db'),
    ).toEqual([
      ['users.ts', 'src/api/users.ts'],
      ['api/', 'src/api/'],
      ['users.ts', 'users.ts'],
      ['db', 'src\\db'],
    ]);
    expect(partsOf({...NOTHING, scope: [place(1, 'a/')]})[0]).toMatchObject({
      about: 'Adds sessions',
      state: {kind: 'place', impact: 'high'},
    });
  });

  it('says what a question was answered with, or that it wasn’t', () => {
    const [open, answered] = partsOf({
      ...NOTHING,
      questions: [
        question(1),
        question(2, {
          chosenOptions: [1],
          customAnswer: 'for now',
          answeredAt: new Date(),
        }),
      ],
    });
    expect(open).toMatchObject({
      about: 'Not answered yet',
      state: {kind: 'question', answered: false},
    });
    expect(answered).toMatchObject({
      about: 'tasks, for now',
      state: {kind: 'question', answered: true},
    });
  });

  it('says where a comment on the changes is, or what was done about it', () => {
    const [open, done] = partsOf({
      ...NOTHING,
      comments: [
        commentOn(1, 'src/api/users.ts', 5, {text: 'Is it fast?'}),
        commentOn(2, 'src/api/users.ts', 5, {
          doneAt: new Date(),
          outcome: 'It takes 4 ms.',
        }),
      ],
    });
    expect(open).toEqual({
      key: 'C1',
      name: 'Is it fast?',
      title: 'Is it fast?',
      about: 'users.ts, line 5',
      state: {kind: 'comment', done: false},
    });
    expect(done).toMatchObject({
      about: 'It takes 4 ms.',
      state: {kind: 'comment', done: true},
    });
  });

  it('doesn’t say a work item’s title twice', () => {
    const items = [item(1, 'Fix it', 'Fix it'), item(2, 'Fix it', 'By hand')];
    expect(partsOf({...NOTHING, items}).map(({about}) => about)).toEqual([
      '',
      'By hand',
    ]);
  });
});

describe('placeOf', () => {
  it('is a place’s and a work item’s own page, a comment’s changes, and the others’ tab', () => {
    expect(['S12', 'W3', 'C2', 'Q2', 'G1', 'M1'].map(placeOf)).toEqual([
      {page: 'scope', number: 12},
      {page: 'items', number: 3},
      {page: 'changes'},
      {tab: 'questions'},
      {tab: 'goals'},
      {tab: 'items'},
    ]);
  });
});
