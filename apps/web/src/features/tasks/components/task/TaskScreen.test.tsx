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

/** The page with its work items open. */
async function openItems(...of: Parameters<typeof openTask>) {
  const opened = await openTask(...of);
  await tab('Work items').click();
  return opened;
}

const task = () => page.getByRole('article', {name: 'TUK-1 Google auth'});
const section = (name: string) => page.getByRole('region', {name, exact: true});
const tab = (name: string) =>
  page
    .getByRole('tablist', {name: 'The plan'})
    .getByRole('tab', {name: new RegExp(`^${name}`)});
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

describe('TaskScreen', () => {
  it('says the task is gone when there is no such task, with a way back to the board', async () => {
    const {history, projectId} = await openTask(() => 'task-gone');

    await expect
      .element(page.getByRole('heading', {name: 'This task is gone'}))
      .toBeVisible();
    await expect
      .element(
        page.getByText('It was deleted, or its link is from somewhere else.'),
      )
      .toBeVisible();
    await page
      .getByRole('banner', {name: 'Window bar'})
      .getByRole('link', {name: 'Back to Board'})
      .click();
    expect(history.location.pathname).toBe(`/projects/${projectId}/tasks`);
  });

  it('shows the task, its plan under tabs and its activity, with its properties beside them', async () => {
    await openTask();

    await expect
      .element(task().getByRole('heading', {level: 1, name: 'Google auth'}))
      .toBeVisible();
    await expect
      .element(task().getByRole('region', {name: 'Scope'}))
      .toBeVisible();
    expect(
      [...task().element().querySelectorAll(':scope > section')].map(s =>
        s.getAttribute('aria-label'),
      ),
    ).toEqual(['Activity']);
    await expect
      .element(page.getByRole('complementary', {name: 'Properties'}))
      .toBeVisible();
    expect(
      page.getByRole('banner', {name: 'Window bar'}).element().textContent,
    ).toBe('Board');
  });

  it('opens on its questions while one waits, and stays there once it is answered', async () => {
    const {backend, taskId} = await openTask(async (b, seeded) => {
      await b.api.tasks.questions.askQuestion({
        taskId: seeded.taskId,
        text: 'Which library?',
      });
    });
    await expect
      .element(tab('Questions'))
      .toHaveAttribute('aria-selected', 'true');
    await expect.element(tab('Questions')).toHaveTextContent('Questions1 open');

    await backend.api.tasks.questions.answerQuestion({
      taskId,
      number: 1,
      answer: {text: 'Theirs'},
    });

    await expect.element(tab('Questions')).toHaveTextContent('Questions1');
    await expect
      .element(tab('Questions'))
      .toHaveAttribute('aria-selected', 'true');
  });

  it('keeps the tab picked in its address, to open it again on the way back', async () => {
    const {history, projectId, taskId} = await openTask();
    await expect.element(tab('Scope')).toHaveAttribute('aria-selected', 'true');

    await tab('Goals').click();

    await expect.element(section('Goals')).toBeVisible();
    expect(history.location.href).toBe(
      `/projects/${projectId}/tasks/${taskId}?tab=goals`,
    );
    expect(history.length).toBe(1);
  });

  it('has no Start: moving it to In progress tells Build, which turns its work items on itself', async () => {
    const {backend, taskId} = await openItems(async (b, seeded) => {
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
    const {backend, projectId, taskId} = await openItems((b, seeded) =>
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
    await openItems(async (b, seeded) => {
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
    const {backend, taskId, buildId} = await openItems(partWay);
    const build = section('Agents').getByRole('listitem', {name: 'Build'});
    await expect.element(build).toHaveTextContent('Buildstopped by you');
    await expect.poll(w1).toBe('To do');
    expect(task().getByRole('alert').elements()).toEqual([]);
    expect(
      [...task().element().querySelectorAll(':scope > section')].map(s =>
        s.getAttribute('aria-label'),
      ),
    ).toEqual(['Activity']);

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

  it('says why it couldn’t be archived, with a way to try again', async () => {
    const {backend, taskId} = await openTask((b, seeded) =>
      b.changeTask(seeded.taskId, {
        cleaning: {kind: 'archive', error: 'A program is using its folder.'},
      }),
    );
    const box = section('Not archived');
    await expect
      .element(box.getByText('A program is using its folder.'))
      .toBeVisible();

    await box.getByRole('button', {name: 'Try again'}).click();

    await expect.element(section('Archived')).toBeVisible();
    await expect.element(box).not.toBeInTheDocument();
    expect(callsTo(backend, 'tasks.archiveTask')).toEqual([{id: taskId}]);
  });

  it.each(['cancelled', 'archived'] as const)(
    'can only be read once it is %s, under its banner',
    async closed => {
      await openTask(async (b, seeded) => {
        await partWay(b, seeded);
        if (closed === 'archived') b.archive(seeded.taskId);
        else await b.api.tasks.cancelTask({id: seeded.taskId});
      });

      await expect
        .element(section(closed === 'archived' ? 'Archived' : 'Cancelled'))
        .toBeVisible();
      expect(section('Move to').getByRole('button').elements()).toEqual([]);
      await tab('Work items').click();
      expect(section('Work items').getByRole('button').elements()).toEqual([]);
      expect(section('Activity').getByRole('textbox').elements()).toEqual([]);
      await expect
        .element(section('Work items').getByRole('link', {name: 'Users table'}))
        .toBeVisible();
    },
  );
});
