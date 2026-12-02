import {beforeEach, describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import type {FakeBackend} from '@/testing/fake-backend';
import {renderComponent} from '@/testing/render-component';
import {addItem, callsTo, type Seeded, seedTask} from '../../testing/seed';
import {WorkItemScreen} from './WorkItemScreen';

beforeEach(async () => {
  await page.viewport(1440, 900);
});

/** The page of TUK-1's W`number`, once `more` has set the task up. */
async function openScreen(
  number: number,
  more?: (b: FakeBackend, seeded: Seeded) => void | Promise<void>,
) {
  let seeded!: Seeded;
  const mounted = await renderComponent(async b => {
    seeded = await seedTask(b);
    await more?.(b, seeded);
    const {projectId, taskId} = seeded;
    return {
      ui: (
        <WorkItemScreen projectId={projectId} taskId={taskId} number={number} />
      ),
      route: '/projects/$projectId/tasks/$taskId/items/$number',
      path: `/projects/${projectId}/tasks/${taskId}/items/${number}`,
    };
  });
  await expect.element(back()).toBeVisible();
  return {...mounted, ...seeded};
}

const back = () => page.getByRole('link', {name: 'Back to Board'});
const start = () => page.getByRole('button', {name: 'Start'});
const issue = () => page.getByRole('article', {name: 'W1 Google OAuth client'});
const oneItem =
  (column?: keyof Seeded['column'], outcome: string | null = null) =>
  async (b: FakeBackend, seeded: Seeded) => {
    await addItem(b, seeded, 'Google OAuth client', {column});
    if (outcome) {
      // Build finishes it, as its agent says it did.
      const build = b.addWorkItemSession(seeded.taskId, 1);
      b.agentDoes(build.id, {
        type: 'event',
        event: 'finished',
        data: {outcome},
      });
      b.changeWorkItem(seeded.taskId, 1, {outcome});
    }
  };

/** W1 in In progress, its loop stopped after 5 rounds of Build's. */
const heldItem = async (b: FakeBackend, seeded: Seeded) => {
  await oneItem('doing')(b, seeded);
  b.changeWorkItem(seeded.taskId, 1, {
    sendCounts: {'node-review': 5},
    heldSend: {
      nodeId: 'node-review',
      agentId: seeded.buildId,
      text: 'Fix what the review found.',
      at: '2026-12-02T09:30:00.000Z',
    },
  });
};
const stopped = () =>
  issue().getByRole('region', {name: 'Stopped after 5 rounds'});

describe('WorkItemScreen', () => {
  it('says the task is gone, with the way back to its board', async () => {
    const {history, projectId, taskId} = await openScreen(1, async b => {
      b.tasks.splice(0, 1);
    });

    await expect
      .element(page.getByRole('heading', {name: 'This task is gone'}))
      .toBeVisible();
    await back().click();
    await expect
      .poll(() => history.location.pathname)
      .toBe(`/projects/${projectId}/tasks/${taskId}/board`);
  });

  it('says the task has no such work item', async () => {
    await openScreen(7, oneItem());

    await expect
      .element(page.getByRole('heading', {name: 'TUK-1 has no W7'}))
      .toBeVisible();
    await expect.element(start()).not.toBeInTheDocument();
  });

  it('shows it as an issue beside its properties, its outcome only once it has one', async () => {
    await openScreen(1, oneItem());

    await expect.element(issue()).toBeVisible();
    await expect
      .element(page.getByRole('complementary', {name: 'Properties'}))
      .toBeVisible();
    await expect
      .element(issue().getByRole('region', {name: 'Test cases'}))
      .toBeVisible();
    await expect
      .element(issue().getByRole('region', {name: 'Activity'}))
      .toBeVisible();
    await expect
      .element(issue().getByRole('region', {name: /^Outcome/}))
      .not.toBeInTheDocument();
  });

  it('shows what its named agent said it did, from that agent', async () => {
    await openScreen(1, oneItem('done', 'The client refreshes its tokens.'));

    await expect
      .element(issue().getByRole('region', {name: 'Outcome, from Build'}))
      .toHaveTextContent('Outcome, from BuildThe client refreshes its tokens.');
  });

  it('shows a loop the workflow stopped, with what happened and where it is held', async () => {
    await openScreen(1, heldItem);

    await expect
      .element(stopped())
      .toHaveTextContent(
        'Stopped after 5 rounds' +
          'W1 was sent to Build 5 times without you stepping in. It’s held in In progress. Keep going?' +
          'Keep goingStop here' +
          'Keep going allows 5 more rounds. Stop here leaves W1 in In progress for you; drag it to Done when it’s good.',
      );
  });

  it('keeps a stopped loop going: what was held is sent, and it is no longer held', async () => {
    const {backend, taskId} = await openScreen(1, heldItem);

    await stopped().getByRole('button', {name: 'Keep going'}).click();

    await expect.element(stopped()).not.toBeInTheDocument();
    expect(callsTo(backend, 'tasks.board.keepGoing')).toEqual([
      {taskId, number: 1},
    ]);
    // What was held back goes to Build, from the workflow.
    await expect
      .element(
        issue()
          .getByRole('log', {name: 'Thread'})
          .getByText('Fix what the review found.'),
      )
      .toBeVisible();
  });

  it('stops a stopped loop where it is, sending nothing', async () => {
    const {backend, taskId} = await openScreen(1, heldItem);

    await stopped().getByRole('button', {name: 'Stop here'}).click();

    await expect.element(stopped()).not.toBeInTheDocument();
    expect(callsTo(backend, 'tasks.board.stopHere')).toEqual([
      {taskId, number: 1},
    ]);
    expect(callsTo(backend, 'tasks.board.keepGoing')).toEqual([]);
  });

  it('shows no stopped loop while nothing is held', async () => {
    await openScreen(1, oneItem('doing'));

    await expect.element(issue()).toBeVisible();
    expect(
      issue()
        .getByRole('region', {name: /^Stopped after/})
        .elements(),
    ).toEqual([]);
  });

  it('says an approved task’s folders are gone, and lets nothing start, move or be commented on', async () => {
    await openScreen(1, async (b, seeded) => {
      await oneItem()(b, seeded);
      await b.api.tasks.approveTask({id: seeded.taskId});
    });

    await expect
      .element(page.getByRole('region', {name: 'Approved'}))
      .toHaveTextContent(
        'Approved a moment ago.Its folders are gone; its branches stay.',
      );
    await expect.element(start()).toBeDisabled();
    await expect
      .element(issue().getByText('The task is approved: its folders are gone.'))
      .toBeVisible();
    await expect
      .element(
        page
          .getByRole('complementary', {name: 'Properties'})
          .getByRole('region', {name: 'Folder'}),
      )
      .toHaveTextContent('FolderGone: the task was approved');
    expect(page.getByRole('textbox').elements()).toEqual([]);
  });

  it('starts it while it hasn’t started, then can’t again', async () => {
    const {backend, taskId} = await openScreen(1, oneItem());

    await start().click();

    await expect.element(start()).toBeDisabled();
    expect(callsTo(backend, 'tasks.board.startWorkItems')).toEqual([
      {taskId, numbers: [1]},
    ]);
    expect(page.getByRole('alert').elements()).toEqual([]);
  });

  it('can’t start it once it has started', async () => {
    await openScreen(1, oneItem('doing'));

    await expect.element(start()).toBeDisabled();
  });

  it('says why the workflow refused to start it', async () => {
    await openScreen(1, async (b, seeded) => {
      await oneItem()(b, seeded);
      b.refusals.set(
        seeded.column.doing,
        'In progress takes 3 items at a time',
      );
    });

    await start().click();

    await expect
      .element(issue().getByRole('alert'))
      .toHaveTextContent('In progress takes 3 items at a time');
    await expect.element(start()).toBeEnabled();
  });

  it('says why a start was refused outright, and forgets it on the next try', async () => {
    const {backend} = await openScreen(1, oneItem());
    const board = backend.api.tasks.board;
    const startWorkItems = board.startWorkItems;
    board.startWorkItems = async () => {
      throw new Error('The board is busy.');
    };

    await start().click();
    await expect
      .element(issue().getByRole('alert'))
      .toHaveTextContent('The board is busy.');
    board.startWorkItems = startWorkItems;
    await start().click();

    await expect.element(start()).toBeDisabled();
    expect(issue().getByRole('alert').elements()).toEqual([]);
  });

  it('goes back to the board once it is removed', async () => {
    const {history, projectId, taskId} = await openScreen(1, oneItem());

    await page.getByRole('button', {name: 'Remove W1'}).click();
    await page
      .getByRole('alertdialog')
      .getByRole('button', {name: 'Remove work item'})
      .click();

    await expect
      .poll(() => history.location.pathname)
      .toBe(`/projects/${projectId}/tasks/${taskId}/board`);
  });
});
