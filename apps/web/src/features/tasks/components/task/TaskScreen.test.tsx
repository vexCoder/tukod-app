import {beforeEach, describe, expect, it} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import type {FakeBackend} from '@/testing/fake-backend';
import {renderComponent} from '@/testing/render-component';
import {addItem, callsTo, type Seeded, seedTask} from '../../testing/seed';
import {TaskScreen} from './TaskScreen';

beforeEach(async () => {
  await page.viewport(1440, 900);
});

/** TUK-1's page, in To do, once `more` has happened to it, or the page of the task `more` names. */
async function openTask(
  more?: (
    backend: FakeBackend,
    seeded: Seeded,
  ) => string | void | Promise<string | void>,
) {
  let seeded!: Seeded;
  const mounted = await renderComponent(async backend => {
    seeded = await seedTask(backend);
    const taskId = (await more?.(backend, seeded)) ?? seeded.taskId;
    const {projectId} = seeded;
    return {
      ui: <TaskScreen projectId={projectId} taskId={taskId} />,
      route: '/projects/$projectId/tasks/$taskId',
      path: `/projects/${projectId}/tasks/${taskId}`,
    };
  });
  return {...mounted, ...seeded};
}

const task = () => page.getByRole('article', {name: 'TUK-1 Google auth'});
const section = (name: string) => page.getByRole('region', {name, exact: true});
const notApproved = () => section('Not approved yet');
const moveTo = (column: string) =>
  section('Move to').getByRole('button', {name: column, exact: true});
/** Where W1 is, by its mark's name in the checklist. */
const w1 = () =>
  section('Work items')
    .getByRole('link', {name: 'Users table'})
    .element()
    .parentElement!.querySelector('[role="img"]')
    ?.getAttribute('aria-label');

/** The lines saying what the workflow sent Build. */
const sends = () =>
  section('Activity')
    .getByRole('button', {name: /^Workflow → Build/})
    .elements()
    .map(line => line.textContent);

/** W1 was being done in In progress when its agent was stopped: it is to do again, and what Build was told is kept. */
async function partWay(backend: FakeBackend, seeded: Seeded) {
  await addItem(backend, seeded, 'Users table');
  const {taskId, buildId: agentId} = seeded;
  await backend.api.tasks.board.moveTask({taskId, to: 'In progress'});
  backend.setStatus(backend.startItem(taskId, 1).id, 'working');
  await backend.api.tasks.board.stopAgent({taskId, agentId});
}

/** In Done, its folder still holding what no branch has. */
function wouldLose(backend: FakeBackend, {taskId, column}: Seeded) {
  backend.changeTask(taskId, {columnId: column.done});
  backend.taskSays(taskId, 'would_lose', {
    message: '2 files in its folder aren’t committed.',
  });
}

describe('TaskScreen', () => {
  it('says the task is gone when there is no such task, with a way back to the board', async () => {
    const {history, projectId} = await openTask(() => 'task-gone');

    await expect
      .element(page.getByRole('heading', {name: 'This task is gone'}))
      .toBeVisible();
    await expect
      .element(
        page.getByText('It was removed, or its link is from somewhere else.'),
      )
      .toBeVisible();
    await page
      .getByRole('banner', {name: 'Window bar'})
      .getByRole('link', {name: 'Back to Board'})
      .click();
    expect(history.location.pathname).toBe(`/projects/${projectId}/tasks`);
  });

  it('shows the task, its questions, goals, work items and activity, with its properties beside them', async () => {
    await openTask();

    await expect
      .element(task().getByRole('heading', {level: 1, name: 'Google auth'}))
      .toBeVisible();
    expect(
      [...task().element().querySelectorAll(':scope > section')].map(s =>
        s.getAttribute('aria-label'),
      ),
    ).toEqual(['Questions', 'Goals', 'Work items', 'Activity']);
    await expect
      .element(page.getByRole('complementary', {name: 'Properties'}))
      .toBeVisible();
    expect(
      page.getByRole('banner', {name: 'Window bar'}).element().textContent,
    ).toBe('Board');
  });

  it('has no Start: moving it to In progress tells Build, which turns its work items on itself', async () => {
    const {backend, taskId} = await openTask(async (b, seeded) => {
      await addItem(b, seeded, 'Users table');
      await addItem(b, seeded, 'OAuth client');
    });
    await expect.poll(w1).toBe('To do');
    expect(page.getByRole('button', {name: /start/i}).elements()).toEqual([]);

    await moveTo('In progress').click();

    await expect
      .poll(sends)
      .toEqual(['Workflow → BuildDo the work items of TUK-1.']);
    expect(w1()).toBe('To do');
    expect(section('Activity').getByText('Build started').elements()).toEqual(
      [],
    );

    backend.startItem(taskId, 1);

    await expect.poll(w1).toBe('Being done');
    await expect
      .element(section('Activity').getByText('Build started'))
      .toBeVisible();
  });

  it('keeps itself current as the board tells of changes', async () => {
    const {backend, projectId, taskId} = await openTask((b, seeded) =>
      addItem(b, seeded, 'Users table').then(() => {}),
    );
    await expect.poll(w1).toBe('To do');

    backend.startItem(taskId, 1);
    backend.finishItem(taskId, 1);

    await expect.poll(w1).toBe('Done');
    await expect
      .element(section('Activity').getByText('Done with'))
      .toBeVisible();
    expect(callsTo(backend, 'tasks.board.watchBoard')).toEqual([{projectId}]);
  });

  it('says a comment you leave in its activity', async () => {
    const {backend, taskId} = await openTask();

    await section('Activity')
      .getByRole('textbox', {name: 'Message'})
      .fill('Keep the old provider.');
    await userEvent.keyboard('{Enter}');

    await expect
      .element(section('Activity').getByText('Keep the old provider.'))
      .toBeVisible();
    expect(callsTo(backend, 'tasks.board.commentOnTask')).toEqual([
      {taskId, text: 'Keep the old provider.'},
    ]);
  });

  it('marks the work item being done while an agent waits on the person', async () => {
    await openTask(async (b, seeded) => {
      await addItem(b, seeded, 'Users table');
      await addItem(b, seeded, 'OAuth client');
      const build = b.startItem(seeded.taskId, 1);
      b.setStatus(build.id, 'waiting');
    });

    await expect
      .element(section('Work items').getByText('Needs you'))
      .toBeVisible();
    await expect
      .element(section('Status').getByText('· Waiting'))
      .toBeVisible();
  });

  it('says what is left to finish, once a move of it to Review was refused', async () => {
    await openTask(async (b, seeded) => {
      await addItem(b, seeded, 'Users table');
    });

    await moveTo('Review').click();

    await expect
      .element(task().getByRole('alert'))
      .toHaveTextContent('Not moved to Review. Finish first: W1 Users table');
    await expect.element(section('Status').getByText('To do')).toBeVisible();
  });

  it('says an agent stopped only beside that agent, and tells it again on Continue', async () => {
    const {backend, taskId, buildId} = await openTask(partWay);
    const build = section('Agents').getByRole('listitem', {name: 'Build'});
    await expect.element(build).toHaveTextContent('Buildstopped by you');
    await expect.poll(w1).toBe('To do');
    expect(task().getByRole('alert').elements()).toEqual([]);
    expect(
      [...task().element().querySelectorAll(':scope > section')].map(s =>
        s.getAttribute('aria-label'),
      ),
    ).toEqual(['Questions', 'Goals', 'Work items', 'Activity']);

    await build.getByRole('button', {name: 'Continue Build'}).click();

    await expect
      .poll(sends)
      .toEqual([
        'Workflow → BuildDo the work items of TUK-1.',
        'Workflow → BuildDo the work items of TUK-1.',
      ]);
    expect(callsTo(backend, 'tasks.board.continueAgent')).toEqual([
      {taskId, agentId: buildId},
    ]);
    await expect
      .element(section('Activity').getByText('You told Build to continue'))
      .toBeVisible();
  });

  describe('when approving it would lose something', () => {
    it('says what, with only Approve anyway, which asks first', async () => {
      const {backend} = await openTask(wouldLose);

      await expect
        .element(
          notApproved().getByText('2 files in its folder aren’t committed.'),
        )
        .toBeVisible();
      expect(
        notApproved()
          .getByRole('button')
          .elements()
          .map(b => b.textContent),
      ).toEqual(['Approve anyway']);
      await notApproved().getByRole('button', {name: 'Approve anyway'}).click();
      const dialog = page.getByRole('alertdialog', {
        name: 'Approve TUK-1 anyway?',
      });
      await expect
        .element(dialog.getByText('2 files in its folder aren’t committed.'))
        .toBeVisible();
      await expect
        .element(dialog.getByText('It can’t be undone.'))
        .toBeVisible();
      await dialog.getByRole('button', {name: 'Keep it'}).click();

      await expect.element(dialog).not.toBeInTheDocument();
      expect(callsTo(backend, 'tasks.board.approveAnyway')).toEqual([]);
      await expect.element(notApproved()).toBeVisible();
    });

    it('approves it once you agree', async () => {
      const {backend, taskId} = await openTask(wouldLose);

      await notApproved().getByRole('button', {name: 'Approve anyway'}).click();
      await page
        .getByRole('alertdialog')
        .getByRole('button', {name: 'Approve anyway'})
        .click();

      await expect.element(section('Approved')).toBeVisible();
      expect(callsTo(backend, 'tasks.board.approveAnyway')).toEqual([{taskId}]);
      await expect.element(notApproved()).not.toBeInTheDocument();
      await expect
        .element(page.getByRole('alertdialog'))
        .not.toBeInTheDocument();
    });
  });

  it.each(['cancelled', 'approved'] as const)(
    'can only be read once it is %s, under its banner',
    async closed => {
      await openTask(async (b, seeded) => {
        await partWay(b, seeded);
        if (closed === 'approved') b.approve(seeded.taskId);
        else await b.api.tasks.cancelTask({id: seeded.taskId});
      });

      await expect
        .element(section(closed === 'approved' ? 'Approved' : 'Cancelled'))
        .toBeVisible();
      expect(section('Move to').getByRole('button').elements()).toEqual([]);
      expect(section('Work items').getByRole('button').elements()).toEqual([]);
      expect(section('Activity').getByRole('textbox').elements()).toEqual([]);
      await expect
        .element(section('Work items').getByRole('link', {name: 'Users table'}))
        .toBeVisible();
    },
  );
});
