import {describe, expect, it} from 'vite-plus/test';
import {boardTask, taskAgent} from '../../testing/records';
import {deedsOf} from './deeds';

const COLUMNS = [
  {id: 'todo', name: 'To do'},
  {id: 'doing', name: 'In progress'},
  {id: 'review', name: 'Review'},
];

/** What is offered unasked, then what only typing finds. */
const said = (task: Parameters<typeof deedsOf>[0]) => {
  const all = deedsOf(task, COLUMNS);
  const of = (onlyTyped: boolean) =>
    all.filter(d => d.onlyTyped === onlyTyped).map(d => d.says);
  return [of(false), of(true)];
};

const ENDS = ['Archive…', 'Delete task…'];

describe('deedsOf', () => {
  it('offers the next column, and the others once typed', () => {
    expect(said(boardTask(1, {columnId: 'doing'}))).toEqual([
      ['Move to Review'],
      ['Move to To do', 'Cancel task…', ...ENDS],
    ]);
    expect(
      deedsOf(boardTask(1, {columnId: 'doing'}), COLUMNS)[1]?.deed,
    ).toEqual({kind: 'move', to: 'review'});
  });

  it('offers no move unasked from the last column, or from none', () => {
    expect(said(boardTask(1, {columnId: 'review'}))[0]).toEqual([]);
    expect(said(boardTask(1))).toEqual([
      [],
      [
        'Move to To do',
        'Move to In progress',
        'Move to Review',
        'Cancel task…',
        ...ENDS,
      ],
    ]);
  });

  it('stops an agent that runs, and continues one that can go on', () => {
    const task = boardTask(1, {
      columnId: 'review',
      agents: [
        taskAgent(),
        taskAgent({
          id: 'plan',
          name: 'Plan',
          running: false,
          canContinue: true,
        }),
        taskAgent({id: 'check', name: 'Check', running: false}),
      ],
    });
    expect(said(task)[0]).toEqual(['Stop Build', 'Continue Plan']);
  });

  it('only brings back or ends one that is closed', () => {
    const at = new Date();
    const columnId = 'doing';
    expect(said(boardTask(1, {columnId, cancelledAt: at}))).toEqual([
      ['Restore task'],
      ENDS,
    ]);
    expect(said(boardTask(1, {columnId, archivedAt: at}))).toEqual([
      [],
      ['Delete task…'],
    ]);
  });
});
