import {useEffect} from 'react';
import {describe, expect, it} from 'vite-plus/test';
import type {FakeBackend} from '@/testing/fake-backend';
import {renderComponent} from '@/testing/render-component';
import {addItem, callsTo, type Seeded, seedTask} from '../testing/seed';
import {useBoardTasks} from './board';
import {
  useGoals,
  useMilestones,
  useQuestions,
  useRemoveGoal,
  useRemoveMilestone,
  useRemoveWorkItem,
  useTestCount,
  useUpdateWorkItem,
  useWorkItems,
} from './plan';

/** Runs a hook, and tells what it gives each time it does. */
function Probe<T>({useIt, tell}: {useIt: () => T; tell: (given: T) => void}) {
  const given = useIt();
  useEffect(() => tell(given));
  return null;
}

/**
 * A hook over TUK-1: goals G1 and G2, milestones M1 and M2, and W1 for both
 * goals in M1, with W2 for G2 in M2.
 */
async function mount<T>(
  useIt: (seeded: Seeded) => T,
  seed?: (b: FakeBackend, seeded: Seeded) => unknown,
) {
  let seeded!: Seeded;
  const result = {} as {current: T};
  const {backend} = await renderComponent(async backend => {
    seeded = await seedTask(backend);
    const {taskId} = seeded;
    const {goals, milestones} = backend.api.tasks;
    await goals.addGoal({taskId, text: 'Sign in with Google'});
    await goals.addGoal({taskId, text: 'Stay signed in'});
    await milestones.addMilestone({taskId, title: 'Sign-in'});
    await milestones.addMilestone({taskId, title: 'Sessions'});
    await addItem(backend, seeded, 'Google client', {
      milestone: 1,
      goals: [1, 2],
    });
    await addItem(backend, seeded, 'Token refresh', {milestone: 2, goals: [2]});
    await seed?.(backend, seeded);
    return (
      <Probe
        useIt={() => useIt(seeded)}
        tell={given => {
          result.current = given;
        }}
      />
    );
  });
  await expect.poll(() => result.current).toBeTruthy();
  return {backend, ...seeded, result};
}

/** The plan as the cache has it: each work item's milestone and goals, by number. */
function usePlan({taskId, projectId}: Pick<Seeded, 'taskId' | 'projectId'>) {
  const {data: goals} = useGoals(taskId);
  const {data: milestones} = useMilestones(taskId);
  const {data: items} = useWorkItems(taskId);
  const {data: tasks} = useBoardTasks(projectId);
  return {
    items: items.map(i => ({
      title: i.title,
      milestone: milestones.find(m => m.id === i.milestoneId)?.number ?? null,
      goals: i.goalIds.map(
        id => goals.find(g => g.id === id)?.number ?? 'gone',
      ),
    })),
    raw: items,
    onCard: tasks[0]!.workItems.map(i => i.title),
  };
}

const W1 = {title: 'Google client', milestone: 1, goals: [1, 2]};
const W2 = {title: 'Token refresh', milestone: 2, goals: [2]};

describe('useUpdateWorkItem', () => {
  it('shows the edit trimmed, with the milestone and goals it names by number, and on the card', async () => {
    const {result, taskId} = await mount(seeded => ({
      ...usePlan(seeded),
      update: useUpdateWorkItem({...seeded, id: seeded.taskId}),
    }));
    expect(result.current.items).toEqual([W1, W2]);

    result.current.update.mutate({
      taskId,
      number: 1,
      title: '  OAuth client ',
      description: ' With PKCE. ',
      milestone: 2,
      goals: [1],
    });

    await expect
      .poll(() => result.current.items)
      .toEqual([{title: 'OAuth client', milestone: 2, goals: [1]}, W2]);
    expect(result.current.raw[0]!.description).toBe('With PKCE.');
    await expect
      .poll(() => result.current.onCard)
      .toEqual(['OAuth client', 'Token refresh']);
  });

  it('takes it out of its milestone, and changes only what is given', async () => {
    const {result, taskId} = await mount(seeded => ({
      ...usePlan(seeded),
      update: useUpdateWorkItem({...seeded, id: seeded.taskId}),
    }));

    result.current.update.mutate({taskId, number: 1, milestone: null});

    await expect
      .poll(() => result.current.items)
      .toEqual([{...W1, milestone: null}, W2]);
  });
});

describe('useRemoveGoal', () => {
  it('takes the goal off the work items that served it', async () => {
    const {backend, result, taskId} = await mount(seeded => ({
      ...usePlan(seeded),
      goals: useGoals(seeded.taskId).data.map(g => g.number),
      remove: useRemoveGoal(seeded.taskId),
    }));
    const [first] = backend.goals;

    result.current.remove.mutate({taskId, number: 2});

    await expect.poll(() => result.current.goals).toEqual([1]);
    expect(result.current.raw.map(i => i.goalIds)).toEqual([[first!.id], []]);
  });
});

describe('useRemoveMilestone', () => {
  it('leaves its work items in no milestone, and the others in theirs', async () => {
    const {backend, result, taskId} = await mount(seeded => ({
      ...usePlan(seeded),
      milestones: useMilestones(seeded.taskId).data.map(m => m.number),
      remove: useRemoveMilestone(seeded.taskId),
    }));
    const second = backend.milestones[1]!;

    result.current.remove.mutate({taskId, number: 1});

    await expect.poll(() => result.current.milestones).toEqual([2]);
    expect(result.current.raw.map(i => i.milestoneId)).toEqual([
      null,
      second.id,
    ]);
  });
});

describe('useRemoveWorkItem', () => {
  it('takes it off the plan and the card, and asks again for the questions linked to it', async () => {
    const {backend, result, taskId} = await mount(seeded => ({
      ...usePlan(seeded),
      questions: useQuestions(seeded.taskId).data,
      remove: useRemoveWorkItem({...seeded, id: seeded.taskId}),
    }));
    expect(callsTo(backend, 'tasks.questions.listQuestions')).toHaveLength(1);

    result.current.remove.mutate({taskId, number: 1});

    await expect.poll(() => result.current.items).toEqual([W2]);
    await expect.poll(() => result.current.onCard).toEqual(['Token refresh']);
    await expect
      .poll(() => callsTo(backend, 'tasks.questions.listQuestions'))
      .toEqual([{taskId}, {taskId}]);
  });
});

describe('useTestCount', () => {
  it('counts the passed test cases of all the work item has, and says nothing with none', async () => {
    const {backend, result} = await mount(
      ({taskId}) => ({
        first: useTestCount(taskId, 1),
        second: useTestCount(taskId, 2),
      }),
      async (b, {taskId}) => {
        const {addTestCase} = b.api.tasks.testCases;
        for (const text of ['Signs in', 'Says it failed', 'Stays signed in']) {
          await addTestCase({taskId, number: 1, text});
        }
        b.testCases[1]!.status = 'passed';
        b.testCases[2]!.status = 'failed';
      },
    );

    await expect
      .poll(() => result.current.first)
      .toEqual({passed: 1, total: 3});
    expect(callsTo(backend, 'tasks.testCases.listTestCases')).toHaveLength(2);
    expect(result.current.second).toBeUndefined();
  });
});
