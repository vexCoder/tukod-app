import {describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import type {BoardWorkItem} from '@/lib/api';
import type {FakeBackend} from '@/testing/fake-backend';
import {withProject} from '@/testing/render-app';
import {renderComponent} from '@/testing/render-component';
import {ReadOnly} from '../../hooks/read-only';
import type {OneLine} from '../../utils/board/one-line';
import {WorkItemCard, type WorkItemCardProps} from './WorkItemCard';

const card = () =>
  page.getByRole('article', {name: 'W1 Callback route and state check'});

/**
 * W1 of linkhq's Google auth on its card, described as `description` says,
 * with the test cases `tests` gives, after `seed`.
 */
async function mountCard(
  props: Partial<WorkItemCardProps> = {},
  {
    description = 'Swap the code, check the state\nThen set the session',
    tests = [],
    seed,
    readOnly = false,
  }: {
    description?: string;
    tests?: Array<'passed' | 'failed' | 'untested'>;
    seed?: (backend: FakeBackend, taskId: string) => void;
    /** On a cancelled task's board, which can only be read. */
    readOnly?: boolean;
  } = {},
) {
  let ids = {projectId: '', taskId: ''};
  const mounted = await renderComponent(async backend => {
    const {projectId} = withProject(backend);
    const task = await backend.api.tasks.createTask({
      projectId,
      title: 'Google auth',
      type: 'feat',
    });
    ids = {projectId, taskId: task.id};
    await backend.api.tasks.workItems.addWorkItem({
      taskId: task.id,
      title: 'Callback route and state check',
      description,
    });
    for (const [at, status] of tests.entries()) {
      const made = await backend.api.tasks.testCases.addTestCase({
        taskId: task.id,
        number: 1,
        text: `Case ${at + 1}`,
      });
      backend.testCases.find(t => t.id === made.id)!.status = status;
    }
    seed?.(backend, task.id);
    const [item] = (await backend.api.tasks.board.listWorkItems({
      taskId: task.id,
    })) as BoardWorkItem[];
    return (
      <ReadOnly value={readOnly}>
        <WorkItemCard
          projectId={projectId}
          taskId={task.id}
          item={item!}
          line={null}
          diff={{added: 0, removed: 0}}
          tags={[]}
          {...props}
        />
      </ReadOnly>
    );
  });
  await expect.element(card()).toBeVisible();
  return {...mounted, ...ids};
}

const line = (tone: OneLine['tone'], text: string): OneLine => ({
  tone,
  about: 'check',
  text,
  id: `${tone}-line`,
});

describe('WorkItemCard', () => {
  it('opens the work item’s page from its title, and shows its description’s first line', async () => {
    const {projectId, taskId} = await mountCard();

    await expect
      .element(card().getByRole('link'))
      .toHaveAttribute(
        'href',
        `/projects/${projectId}/tasks/${taskId}/items/1`,
      );
    await expect
      .element(card().getByText('Swap the code, check the state'))
      .toBeVisible();
    expect(card().getByText('Then set the session').elements()).toEqual([]);
  });

  it('counts its test cases passed, once it has any', async () => {
    await mountCard({}, {tests: ['passed', 'failed', 'passed', 'untested']});

    await expect
      .element(card().getByLabelText('2 of 4 tests passed'))
      .toBeVisible();
  });

  it('counts its test cases from what the board says of it, asking for none of them', async () => {
    const {backend} = await mountCard({}, {tests: ['passed', 'untested']});

    await expect
      .element(card().getByLabelText('1 of 2 tests passed'))
      .toBeVisible();
    expect(
      backend.calls.filter(c => c.path === 'tasks.testCases.listTestCases'),
    ).toEqual([]);
  });

  it('counts no test cases while it has none', async () => {
    await mountCard();

    expect(
      card()
        .getByLabelText(/tests passed/)
        .elements(),
    ).toEqual([]);
  });

  it('counts the lines its agents changed, once they changed any', async () => {
    await mountCard({diff: {added: 12, removed: 0}});

    await expect
      .element(card().getByLabelText('12 lines added, 0 removed'))
      .toBeVisible();
  });

  it('shows no change count while nothing changed', async () => {
    await mountCard();

    expect(
      card()
        .getByLabelText(/lines added/)
        .elements(),
    ).toEqual([]);
  });

  it('shows its tags', async () => {
    await mountCard({tags: ['api', 'auth']});

    await expect
      .element(card().getByRole('list', {name: 'Tags'}))
      .toHaveTextContent('apiauth');
  });

  it('shows what failed, and is marked failed', async () => {
    await mountCard({
      line: line('failed', 'Check failed · pnpm test, exit 1'),
    });

    await expect
      .element(card().getByText('Check failed · pnpm test, exit 1'))
      .toBeVisible();
    await expect.element(card()).toHaveAttribute('data-state', 'failed');
  });

  it('leaves a quiet line off the board', async () => {
    await mountCard({line: line('quiet', 'Said it is done')});

    expect(card().getByText('Said it is done').elements()).toEqual([]);
    await expect.element(card()).toHaveAttribute('data-state', 'idle');
  });

  it('glows while one of its agents works', async () => {
    await mountCard(
      {line: line('working', 'Ran pnpm test')},
      {
        seed: (b, taskId) => {
          b.setStatus(b.addWorkItemSession(taskId, 1).id, 'working');
        },
      },
    );

    await expect.element(card().getByText('Ran pnpm test')).toBeVisible();
    await expect.element(card()).toHaveAttribute('data-state', 'working');
  });

  it('neither glows nor says what its agent does on a cancelled task', async () => {
    await mountCard(
      {line: line('working', 'Ran pnpm test')},
      {
        readOnly: true,
        seed: (b, taskId) => {
          b.setStatus(b.addWorkItemSession(taskId, 1).id, 'working');
        },
      },
    );

    await expect.element(card()).toHaveAttribute('data-state', 'idle');
    expect(card().getByText('Ran pnpm test').elements()).toEqual([]);
  });

  it('still shows what failed on a cancelled task, marked failed', async () => {
    await mountCard(
      {line: line('failed', 'Check failed · pnpm test, exit 1')},
      {readOnly: true},
    );

    await expect
      .element(card().getByText('Check failed · pnpm test, exit 1'))
      .toBeVisible();
    await expect.element(card()).toHaveAttribute('data-state', 'failed');
  });

  it('warns once its agents’ context is near full, from 85%', async () => {
    await mountCard({context: {used: 870_000, size: 1_000_000}});

    await expect
      .element(card().getByLabelText('Context 87% used'))
      .toHaveTextContent('87%');
  });

  it('says nothing of a context not yet near full', async () => {
    await mountCard({context: {used: 840_000, size: 1_000_000}});

    await expect
      .element(card().getByLabelText(/^Context/))
      .not.toBeInTheDocument();
  });
});
