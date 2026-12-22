import {describe, expect, it} from 'vite-plus/test';
import type {Milestone} from '@/lib/api';
import {workItem} from '../../testing/records';
import {groupByMilestone, workMeta} from './milestones';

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

/** W`number` in the milestone, done if `done`, else being done now. */
const item = (number: number, milestoneId: string | null, done = false) =>
  workItem(number, {milestoneId, status: done ? 'done' : 'active'});

const shape = (groups: ReturnType<typeof groupByMilestone>) =>
  groups.map(g => ({
    milestone: g.milestone?.number ?? null,
    items: g.items.map(i => i.number),
    done: g.done,
  }));

describe('groupByMilestone', () => {
  it('puts each milestone’s work items under it, by number, and counts the done ones', () => {
    const groups = groupByMilestone(
      [milestone(2), milestone(1)],
      [
        item(3, 'm1', true),
        item(5, 'm2'),
        item(1, 'm1'),
        item(2, 'm1', true),
        item(6, 'm2'),
      ],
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
    );

    expect(shape(groups)).toEqual([
      {milestone: 1, items: [1], done: {count: 0, of: 1}},
      {milestone: null, items: [2, 4], done: {count: 1, of: 2}},
    ]);
  });

  it('keeps a milestone with no work items, and has no group for none when every one has a milestone', () => {
    expect(shape(groupByMilestone([milestone(1)], []))).toEqual([
      {milestone: 1, items: [], done: {count: 0, of: 0}},
    ]);
  });
});

describe('workMeta', () => {
  it('counts the done work items of all the task has', () => {
    expect(
      workMeta([
        workItem(1, {status: 'done'}),
        workItem(2, {status: 'active'}),
        workItem(3, {status: 'done'}),
        workItem(4, {status: 'todo'}),
      ]),
    ).toBe('2 of 4 done');
    expect(workMeta([workItem(1)])).toBe('0 of 1 done');
  });

  it('says nothing with no work items', () => {
    expect(workMeta([])).toBe('');
  });
});
