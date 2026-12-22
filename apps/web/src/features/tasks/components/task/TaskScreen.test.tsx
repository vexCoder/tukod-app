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
const stopped = () => section('It stopped');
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
  const {taskId, buildId} = seeded;
  await backend.api.tasks.board.moveTask({taskId, to: 'In progress'});
  backend.startItem(taskId, 1);
  backend.changeWorkItem(taskId, 1, {status: 'todo'});
  backend.changeTask(taskId, {
    heldSend: {
      nodeId: backend.nodes.find(n => n.type === 'send')!.id,
      agentId: buildId,
      text: 'Do the work items of TUK-1.',
      event: 'task_moved',
      at: new Date().toISOString(),
    },
  });
  backend.taskSays(taskId, 'work_stopped', {
    agent: 'Build',
    message: 'Build was stopped.',
  });
}

/** The workflow stopped at its Send to Build after 5 rounds, in Review. */
async function looped(backend: FakeBackend, {taskId, column}: Seeded) {
  backend.changeTask(taskId, {columnId: column.review});
  const send = backend.nodes.find(n => n.type === 'send')!;
  send.config.text = 'Look again.';
  backend.stopLoop(taskId, send.id);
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
      .element(section('Status').getByText('· Waits for your OK'))
      .toBeVisible();
    expect(stopped().elements()).toEqual([]);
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
    expect(stopped().elements()).toEqual([]);
  });

  it('only says what stopped when there is nothing to go on with', async () => {
    await openTask((b, {taskId}) =>
      b.taskSays(taskId, 'turn_stuck', {
        agent: 'Build',
        message: 'It ran out of tokens.',
      }),
    );

    await expect
      .element(task().getByRole('alert'))
      .toHaveTextContent('It ran out of tokens.');
    expect(stopped().elements()).toEqual([]);
  });

  describe('when it stopped', () => {
    it('says what stopped, with Keep going and Stop here', async () => {
      await openTask(looped);

      await expect
        .element(
          stopped().getByText(
            'The workflow went to Build 5 times on its own. Keep going?',
          ),
        )
        .toBeVisible();
      expect(
        stopped()
          .getByRole('button')
          .elements()
          .map(b => b.textContent),
      ).toEqual(['Keep going', 'Stop here']);
    });

    it('goes on with what the workflow held back on Keep going', async () => {
      const {backend, taskId} = await openTask(looped);

      await stopped().getByRole('button', {name: 'Keep going'}).click();

      await expect.element(stopped()).not.toBeInTheDocument();
      expect(callsTo(backend, 'tasks.board.keepGoing')).toEqual([{taskId}]);
      await expect
        .element(section('Activity').getByText('You told it to keep going'))
        .toBeVisible();
      await expect
        .element(section('Activity').getByText('Look again.'))
        .toBeVisible();
    });

    it('tells Build again what it was told on Keep going', async () => {
      const {backend, taskId} = await openTask(partWay);
      await expect
        .element(stopped().getByText('Build was stopped.'))
        .toBeVisible();

      await stopped().getByRole('button', {name: 'Keep going'}).click();

      await expect
        .poll(() => callsTo(backend, 'tasks.board.keepGoing'))
        .toEqual([{taskId}]);
      await expect
        .poll(sends)
        .toEqual([
          'Workflow → BuildDo the work items of TUK-1.',
          'Workflow → BuildDo the work items of TUK-1.',
        ]);
      await expect.element(stopped()).not.toBeInTheDocument();
    });

    it('leaves it where it is on Stop here', async () => {
      const {backend, taskId, column} = await openTask(partWay);

      await stopped().getByRole('button', {name: 'Stop here'}).click();

      await expect.element(stopped()).not.toBeInTheDocument();
      expect(callsTo(backend, 'tasks.board.stopHere')).toEqual([{taskId}]);
      await expect
        .element(section('Activity').getByText('You stopped it here'))
        .toBeVisible();
      expect(w1()).toBe('To do');
      expect(backend.tasks[0]!.columnId).toBe(column.doing);
    });

    it('says why it can’t go on, and stays stopped', async () => {
      await openTask(async (b, seeded) => {
        await looped(b, seeded);
        b.tasks[0]!.heldSend!.agentId = 'agent-gone';
      });

      await stopped().getByRole('button', {name: 'Keep going'}).click();

      await expect
        .element(task().getByRole('alert'))
        .toHaveTextContent(
          'The workflow no longer has the agent it was for. Move the task instead.',
        );
      await expect.element(stopped()).toBeVisible();
    });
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
      expect(stopped().elements()).toEqual([]);
      expect(section('Move to').getByRole('button').elements()).toEqual([]);
      expect(section('Work items').getByRole('button').elements()).toEqual([]);
      expect(section('Activity').getByRole('textbox').elements()).toEqual([]);
      await expect
        .element(section('Work items').getByRole('link', {name: 'Users table'}))
        .toBeVisible();
    },
  );
});
