import {describe, expect, it} from 'vite-plus/test';
import type {Milestone} from '@/lib/api';
import {boardColumn, boardItem} from '../../testing/records';
import {groupByMilestone, milestonesMeta} from './milestones';

const at = new Date('2026-11-30T14:04:00');

function milestone(number: number): Milestone {
  return {
    id: `m${number}`,
    taskId: 'task-1',
    number,
    title: `M${number}`,
    description: '',
    createdAt: at,
    updatedAt: at,
  };
}

/** W`number` in the milestone, in Done if `done`, else In progress. */
const item = (number: number, milestoneId: string | null, done = false) =>
  boardItem(number, {milestoneId, columnId: done ? 'done' : 'doing'});

const COLUMNS = [
  boardColumn('todo', 'unstarted'),
  boardColumn('doing', 'started'),
  boardColumn('done', 'done'),
];

const shape = (groups: ReturnType<typeof groupByMilestone>) =>
  groups.map(g => ({
    milestone: g.milestone?.number ?? null,
    items: g.items.map(i => i.number),
    done: g.done,
  }));

describe('groupByMilestone', () => {
  it('puts each milestone’s work items under it, by number, and counts the ones in a done column', () => {
    const groups = groupByMilestone(
      [milestone(2), milestone(1)],
      [
        item(3, 'm1', true),
        item(5, 'm2'),
        item(1, 'm1'),
        item(2, 'm1', true),
        item(6, 'm2'),
      ],
      COLUMNS,
    );

    expect(shape(groups)).toEqual([
      {milestone: 1, items: [1, 2, 3], done: {count: 2, of: 3}},
      {milestone: 2, items: [5, 6], done: {count: 0, of: 2}},
    ]);
  });

  it('ends with the work items in no milestone, or in one that is gone', () => {
    const groups = groupByMilestone(
      [milestone(1)],
      [item(4, null, true), item(1, 'm1'), item(2, 'gone')],
      COLUMNS,
    );

    expect(shape(groups)).toEqual([
      {milestone: 1, items: [1], done: {count: 0, of: 1}},
      {milestone: null, items: [2, 4], done: {count: 1, of: 2}},
    ]);
  });

  it('keeps a milestone with no work items, and has no group for none when every one has a milestone', () => {
    expect(shape(groupByMilestone([milestone(1)], [], COLUMNS))).toEqual([
      {milestone: 1, items: [], done: {count: 0, of: 0}},
    ]);
  });
});

describe('milestonesMeta', () => {
  it('counts the milestones and every work item of the task', () => {
    expect(
      milestonesMeta(
        [milestone(1), milestone(2)],
        [item(1, 'm1'), item(2, 'm2'), item(3, null)],
      ),
    ).toBe('2 · 3 work items');
  });

  it('says one work item, and nothing with neither', () => {
    expect(milestonesMeta([milestone(1)], [item(1, 'm1')])).toBe(
      '1 · 1 work item',
    );
    expect(milestonesMeta([], [])).toBe('');
  });
});
