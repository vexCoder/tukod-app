import type {ScopeRow} from '@tukod/infra-db';
import {describe, expect, it} from 'vite-plus/test';
import {type Relatable, relatedTo, taggedIn} from './links';

const row = (
  scope: string,
  module: string,
  changes = '',
  notes = '',
): ScopeRow => ({number: 1, scope, module, changes, impact: 'low', notes});

/** TUK-`number`, being planned, with nothing it is related by. */
const task = (number: number, fields: Partial<Relatable> = {}): Relatable => ({
  id: `t${number}`,
  number,
  key: `TUK-${number}`,
  status: 'planning',
  overview: '',
  scope: [],
  leftOut: '',
  labels: [],
  ...fields,
});

/** Tasks that have nothing to do with any other, so that a label isn't on most. */
const others = [20, 21, 22, 23, 24, 25].map(n => task(n));

describe('taggedIn', () => {
  it('is every key after a #, once, however it is written', () => {
    expect(
      taggedIn('After #TUK-9, (#tuk-14) and #TUK-9. See #A1-100!'),
    ).toEqual(['TUK-9', 'TUK-14', 'A1-100']);
  });

  it('is the task’s key when a part of it is tagged, and none for a part of its own', () => {
    expect(taggedIn('As #TUK-9-S1 does, see #S1 and #Q2')).toEqual(['TUK-9']);
  });

  it('is no heading, colour, issue number, link or part of a word', () => {
    expect(
      taggedIn('# TUK-9 #fff #12 a#TUK-9 ##TUK-9 x/#TUK-9 #TUK-0 #TUK-9b #TUK'),
    ).toEqual([]);
  });
});

describe('relatedTo', () => {
  it('finds nothing for a task that says nothing', () => {
    expect(relatedTo(task(1), [task(1), ...others])).toEqual([]);
  });

  it('is one either of the two tags, said by where it is tagged', () => {
    const self = task(1, {
      overview: 'After #TUK-2',
      scope: [row('api', 'auth/', 'Same as #TUK-3', '#tuk-4 reads it')],
      leftOut: 'Search is #TUK-5',
    });
    const six = task(6, {overview: 'Once #TUK-1 is in'});
    const seven = task(7, {scope: [row('web', 'x', '', 'See #TUK-1')]});
    const all = [self, task(2), task(3), task(4), task(5), six, seven];

    expect(relatedTo(self, all)).toEqual([
      {id: 't5', why: 'Tagged in the scope'},
      {id: 't4', why: 'Tagged in the scope'},
      {id: 't3', why: 'Tagged in the scope'},
      {id: 't2', why: 'Tagged in the overview'},
      {id: 't7', why: 'Tags this in its scope'},
      {id: 't6', why: 'Tags this in its overview'},
    ]);
  });

  it('never is itself, though it tags itself', () => {
    const self = task(1, {overview: '#TUK-1', scope: [row('api', 'auth/')]});
    expect(relatedTo(self, [self])).toEqual([]);
  });

  it('is one that changes the same folder or file, or a file in its folder', () => {
    const self = task(1, {
      scope: [row('Api', 'src/sign-in/'), row('api', 'src/db.ts')],
    });
    const inside = task(2, {scope: [row('api', './src/sign-in/form.ts')]});
    const around = task(3, {scope: [row('api', 'src')]});
    const same = task(4, {scope: [row('api', 'src\\db.ts')]});

    expect(relatedTo(self, [self, inside, around, same])).toEqual([
      {id: 't4', why: 'Both change src/db.ts'},
      {id: 't3', why: 'Both change src'},
      {id: 't2', why: 'Both change src/sign-in/'},
    ]);
  });

  it('is not one that changes another scope, or a folder whose name only starts the same', () => {
    const self = task(1, {scope: [row('api', 'auth')]});
    const all = [
      self,
      task(2, {scope: [row('web', 'auth')]}),
      task(3, {scope: [row('api', 'authors/')]}),
      task(4, {scope: [row('api', '')]}),
    ];
    expect(relatedTo(self, all)).toEqual([]);
  });

  it('puts the one that changes more of the same first, and names two places of them', () => {
    const rows = ['a', 'b', 'c', 'd'].map(name => row('api', `${name}/`));
    const self = task(1, {scope: rows});
    const all = [
      self,
      task(2, {scope: rows}),
      task(3, {scope: rows.slice(0, 1)}),
      task(4, {scope: rows.slice(0, 2)}),
    ];
    expect(relatedTo(self, all)).toEqual([
      {id: 't2', why: 'Both change a/, b/ and 2 more'},
      {id: 't4', why: 'Both change a/ and b/'},
      {id: 't3', why: 'Both change a/'},
    ]);
  });

  it('is one about the same, unless more than half of the tasks are', () => {
    const self = task(1, {labels: ['billing', 'backend']});
    const two = task(2, {labels: ['billing', 'backend']});
    const three = task(3, {labels: ['backend']});

    // Billing is on two of the four, and backend on three.
    expect(relatedTo(self, [self, two, three, task(4)])).toEqual([
      {id: 't2', why: 'Both about billing'},
    ]);
    expect(relatedTo(self, [self, two, three, ...others])).toEqual([
      {id: 't2', why: 'Both about billing and backend'},
      {id: 't3', why: 'Both about backend'},
    ]);
  });

  it('puts a tag before the same code, and that before a label', () => {
    const scope = [row('api', 'auth/')];
    const self = task(1, {overview: '#TUK-2', scope, labels: ['billing']});
    const all = [
      self,
      task(2, {scope, labels: ['billing']}),
      task(3, {scope, labels: ['billing']}),
      task(4, {labels: ['billing']}),
      ...others,
    ];
    expect(relatedTo(self, all)).toEqual([
      {id: 't2', why: 'Tagged in the overview'},
      {id: 't3', why: 'Both change auth/'},
      {id: 't4', why: 'Both about billing'},
    ]);
  });

  it('is one that is over only if it is tagged', () => {
    const scope = [row('api', 'auth/')];
    const self = task(1, {overview: '#TUK-2', scope, labels: ['billing']});
    const over = (number: number, status: 'done' | 'cancelled' | 'archived') =>
      task(number, {scope, labels: ['billing'], status});
    const all = [
      self,
      over(2, 'done'),
      over(3, 'done'),
      over(4, 'cancelled'),
      over(5, 'archived'),
      task(6, {scope, status: 'in_progress'}),
      ...others,
      ...others.map(o => ({...o, id: `${o.id}b`})),
    ];
    expect(relatedTo(self, all)).toEqual([
      {id: 't2', why: 'Tagged in the overview'},
      {id: 't6', why: 'Both change auth/'},
    ]);
  });
});
