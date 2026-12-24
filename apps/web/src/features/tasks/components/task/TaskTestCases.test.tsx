import {beforeEach, describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import type {TestCase} from '@/lib/api';
import type {FakeBackend} from '@/testing/fake-backend';
import {renderComponent} from '@/testing/render-component';
import {addItem, type Seeded, seedTask, WithTask} from '../../testing/seed';
import {TaskTestCases} from './TaskTestCases';

beforeEach(async () => {
  await page.viewport(1000, 700);
});

const section = () => page.getByRole('region', {name: 'Test cases'});

/** A test case of a work item, marked as given. */
async function addTest(
  b: FakeBackend,
  {taskId}: Seeded,
  number: number,
  text: string,
  mark: Partial<TestCase> = {},
) {
  const made = await b.api.tasks.testCases.addTestCase({
    taskId,
    number,
    text,
    expected: `${text}, it should`,
  });
  Object.assign(
    b.testCases.find(t => t.id === made.id)!,
    mark,
  );
}

/** TUK-1's section, with W1 and W2 on it, once `more` has added to them. */
async function open(more?: (b: FakeBackend, at: Seeded) => Promise<void>) {
  let seeded!: Seeded;
  const mounted = await renderComponent(async b => {
    seeded = await seedTask(b);
    await addItem(b, seeded, 'Google OAuth client');
    await addItem(b, seeded, 'Callback route');
    await more?.(b, seeded);
    return (
      <WithTask taskId={seeded.taskId}>
        {({task}) => (
          <>
            <TaskTestCases task={task} />
            <p>Loaded</p>
          </>
        )}
      </WithTask>
    );
  });
  await expect.element(page.getByText('Loaded')).toBeVisible();
  return {...mounted, ...seeded};
}

describe('TaskTestCases', () => {
  it('lists every test case in its work items’ order, each with its work item', async () => {
    await open(async (b, at) => {
      await addTest(b, at, 2, 'Refuses another state', {
        status: 'failed',
        note: 'It signed in, callback.ts:41',
      });
      await addTest(b, at, 1, 'Builds the consent URL', {status: 'passed'});
      await addTest(b, at, 1, 'Refreshes a token');
    });

    await expect.element(section().getByRole('listitem').first()).toBeVisible();
    expect(
      section()
        .getByRole('listitem')
        .elements()
        .map(row => [
          row.querySelector('[role=img]')!.getAttribute('aria-label'),
          row.textContent,
        ]),
    ).toEqual([
      [
        'Passed',
        'T1Builds the consent URL· Builds the consent URL, it shouldW1',
      ],
      ['Not tested yet', 'T2Refreshes a token· Refreshes a token, it shouldW1'],
      [
        'Failed',
        'T1Refuses another state· Refuses another state, it shouldW2It signed in, callback.ts:41',
      ],
    ]);
  });

  it('opens what should happen and the agent’s note from a row, and the work item from its tag', async () => {
    const {taskId, projectId} = await open((b, at) =>
      addTest(b, at, 2, 'Refuses no state', {
        status: 'passed',
        note: 'Tried it in Chromium',
      }),
    );

    await section()
      .getByRole('button', {name: /Refuses no state/})
      .click();

    await expect
      .element(section().getByText('Expected: Refuses no state, it should'))
      .toBeVisible();
    await expect
      .element(section().getByText('Tried it in Chromium'))
      .toBeVisible();
    await expect
      .element(section().getByRole('link', {name: 'W2'}))
      .toHaveAttribute(
        'href',
        expect.stringContaining(
          `/projects/${projectId}/tasks/${taskId}/items/2`,
        ),
      );
  });

  it('says so while no work item has one', async () => {
    await open();

    await expect
      .element(section())
      .toHaveTextContent(
        'None yet. They are added to a work item, on its page.',
      );
  });
});
