import {describe, expect, it} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import {createApi, type Task} from '@/lib/api';
import {createTrpc} from '@/lib/trpc';
import type {FakeBackend} from '@/testing/fake-backend';
import {fakeLink} from '@/testing/fake-link';
import {withProject} from '@/testing/render-app';
import {renderComponent} from '@/testing/render-component';
import {Milestones} from './Milestones';

/** The milestones of TUK-1, once `seed` has planned what it likes. */
async function openMilestones(
  seed?: (backend: FakeBackend, task: Task) => Promise<unknown>,
) {
  let task = {} as Task;
  const mounted = await renderComponent(async backend => {
    const {projectId} = withProject(backend, 'tukod');
    const {id} = await backend.api.tasks.createTask({
      projectId,
      title: 'Google auth',
      type: 'feat',
    });
    task = (await backend.api.tasks.getTask({id}))!;
    await seed?.(backend, task);
    return {
      ui: <Milestones task={task} />,
      route: '/projects/$projectId/tasks/$taskId/plan',
      path: `/projects/${projectId}/tasks/${id}/plan`,
    };
  });
  await expect.element(section('Milestones')).toBeVisible();
  return {...mounted, task};
}

/**
 * M1 with W1 (in Review, approved) and W2, M2 with W3, and W4 in no
 * milestone; W2's agent waits on the person.
 */
async function planned(backend: FakeBackend, {id: taskId}: Task) {
  const {milestones, workItems} = backend.api.tasks;
  await milestones.addMilestone({
    taskId,
    title: 'Sign-in works',
    description: 'The OAuth client and its callback',
  });
  await milestones.addMilestone({taskId, title: 'Tokens are kept'});
  await workItems.addWorkItem({taskId, title: 'Users table', milestone: 1});
  await workItems.addWorkItem({taskId, title: 'OAuth client', milestone: 1});
  await workItems.addWorkItem({taskId, title: 'Store tokens', milestone: 2});
  await workItems.addWorkItem({taskId, title: 'Spike'});
  const board = await backend.api.tasks.board.getBoard({taskId});
  backend.changeWorkItem(taskId, 1, {
    columnId: board!.columns.find(c => c.name === 'Review')!.id,
  });
  await workItems.approveWorkItem({taskId, number: 1});
  backend.setStatus(backend.addWorkItemSession(taskId, 2).id, 'waiting');
}

const section = (name: string) => page.getByRole('region', {name});
const callsTo = (backend: FakeBackend, path: string) =>
  backend.calls.filter(c => c.path === path).map(c => c.input);
/** What a work item's row says: number, title, agent and column. */
const rowText = (title: string) => () =>
  page.getByRole('link', {name: title}).element().parentElement!.textContent;
/** The groups' names, top to bottom. */
const groups = () =>
  [
    ...section('Milestones')
      .element()
      .querySelectorAll(
        'section[aria-label^="M"], section[aria-label="No milestone"]',
      ),
  ].map(group => group.getAttribute('aria-label'));
/** Whether the action shows: it is there at all times, but faded out. */
const shown = (name: string) =>
  getComputedStyle(page.getByRole('button', {name}).element().parentElement!)
    .opacity === '1';

describe('Milestones', () => {
  it('says nothing in its head, and offers Add milestone, when nothing is planned', async () => {
    await openMilestones();

    expect(
      section('Milestones').getByRole('heading', {name: 'Milestones'}).element()
        .parentElement!.textContent,
    ).toBe('Milestones');
    expect(groups()).toEqual([]);
    await expect.poll(() => shown('Add milestone')).toBe(true);
  });

  it('counts the milestones and work items in its head', async () => {
    await openMilestones(planned);

    await expect
      .element(section('Milestones').getByText('2 · 4 work items'))
      .toBeVisible();
    expect(shown('Add milestone')).toBe(false);
  });

  it('counts one work item as one', async () => {
    await openMilestones(async (backend, task) => {
      await backend.api.tasks.workItems.addWorkItem({
        taskId: task.id,
        title: 'Spike',
      });
    });

    await expect
      .element(section('Milestones').getByText('0 · 1 work item'))
      .toBeVisible();
  });

  it('lists each milestone by number with its work items and approvals, then those in none', async () => {
    const {backend, queryClient, task} = await openMilestones(planned);
    const trpc = createTrpc(createApi(fakeLink(backend.api)), queryClient);
    queryClient.setQueryData(
      trpc.tasks.milestones.listMilestones.queryKey({taskId: task.id}),
      old =>
        old!
          .map(m => (m.number === 2 ? {...m, title: 'Tokens are stored'} : m))
          .reverse(),
    );

    await expect.element(section('M2 Tokens are stored')).toBeVisible();
    expect(groups()).toEqual([
      'M1 Sign-in works',
      'M2 Tokens are stored',
      'No milestone',
    ]);
    const m1 = section('M1 Sign-in works');
    await expect.element(m1.getByText('1 of 2 approved')).toBeVisible();
    await expect
      .element(m1.getByText('The OAuth client and its callback'))
      .toBeVisible();
    await expect.element(m1.getByRole('img', {name: 'Approved'})).toBeVisible();
    expect(rowText('Users table')()).toBe('W1Users tableReview');
    expect(rowText('OAuth client')()).toBe('W2OAuth clientwaitingTodo');
    await expect
      .element(section('No milestone').getByRole('link', {name: 'Spike'}))
      .toBeVisible();
  });

  it('shows each work item’s column by its colour, its tests passed, and mutes one done', async () => {
    await openMilestones(async (backend, task) => {
      await planned(backend, task);
      const {testCases} = backend.api.tasks;
      await testCases.addTestCase({taskId: task.id, number: 3, text: 'Saves'});
      await testCases.addTestCase({taskId: task.id, number: 3, text: 'Loads'});
      backend.testCases[0]!.status = 'passed';
      const board = await backend.api.tasks.board.getBoard({taskId: task.id});
      backend.changeWorkItem(task.id, 4, {
        columnId: board!.columns.find(c => c.name === 'Done')!.id,
      });
    });

    expect(rowText('Store tokens')()).toBe('W3Store tokens1/2Todo');
    const review = page
      .getByRole('link', {name: 'Users table'})
      .element().parentElement!;
    expect(
      getComputedStyle(review.querySelector('[data-color]')!).backgroundColor,
    ).toBe('rgb(107, 118, 219)');
    expect(
      getComputedStyle(page.getByRole('link', {name: 'Spike'}).element()).color,
    ).toBe('rgb(138, 139, 145)');
    expect(
      getComputedStyle(page.getByRole('link', {name: 'Users table'}).element())
        .color,
    ).toBe('rgb(230, 230, 232)');
  });

  it('shows no group for work items in none when there are none', async () => {
    await openMilestones(async (backend, task) => {
      await backend.api.tasks.milestones.addMilestone({
        taskId: task.id,
        title: 'Sign-in works',
      });
    });

    expect(groups()).toEqual(['M1 Sign-in works']);
    await expect
      .element(section('M1 Sign-in works').getByText('0 of 0 approved'))
      .toBeVisible();
  });

  it('opens a work item’s page from its row', async () => {
    const {history, task} = await openMilestones(planned);

    await page.getByRole('link', {name: 'Store tokens'}).click();

    expect(history.location.pathname).toBe(
      `/projects/${task.projectId}/tasks/${task.id}/items/3`,
    );
  });

  describe('a milestone', () => {
    it('adds the next one after the highest number', async () => {
      const {backend, task} = await openMilestones(async (b, t) => {
        await planned(b, t);
        await b.api.tasks.milestones.removeMilestone({taskId: t.id, number: 1});
      });

      await section('Milestones')
        .getByRole('button', {name: 'Add to Milestones'})
        .click();
      const form = page.getByRole('form', {name: 'Add M3'});
      await expect.element(form.getByLabelText('Title')).toHaveFocus();
      await expect
        .element(form.getByText('Description is optional'))
        .toBeVisible();
      await expect
        .element(form.getByRole('button', {name: 'Add'}))
        .toBeDisabled();
      await form.getByLabelText('Title').fill('Sign-out everywhere');
      await form.getByRole('button', {name: 'Add'}).click();

      await expect.element(form).not.toBeInTheDocument();
      expect(callsTo(backend, 'tasks.milestones.addMilestone')).toEqual([
        {taskId: task.id, title: 'Sign-out everywhere', description: ''},
      ]);
      await expect
        .element(section('M3 Sign-out everywhere').getByText('0 of 0 approved'))
        .toBeVisible();
    });

    it('adds nothing on Cancel, and says why an add is refused', async () => {
      const {backend, task} = await openMilestones();

      await page.getByRole('button', {name: 'Add milestone'}).click();
      await page.getByLabelText('Title').fill('Sign-in works');
      await page.getByRole('button', {name: 'Cancel'}).click();
      await expect
        .element(page.getByRole('form', {name: 'Add M1'}))
        .not.toBeInTheDocument();
      expect(callsTo(backend, 'tasks.milestones.addMilestone')).toEqual([]);

      await page.getByRole('button', {name: 'Add milestone'}).click();
      await page.getByLabelText('Title').fill('Sign-in works');
      backend.tasks.splice(0, 1);
      await page.getByRole('button', {name: 'Add'}).click();

      await expect
        .element(section('Milestones').getByRole('alert'))
        .toHaveTextContent(`There is no task "${task.id}".`);
      await expect
        .element(page.getByRole('form', {name: 'Add M1'}))
        .toBeVisible();
    });

    it('edits one in place with what it has, its work items still under it', async () => {
      const {backend, task} = await openMilestones(planned);

      await page.getByRole('button', {name: 'Edit M1'}).click();
      const form = page.getByRole('form', {name: 'Edit M1'});
      await expect
        .element(form.getByLabelText('Title'))
        .toHaveValue('Sign-in works');
      await expect
        .element(form.getByLabelText('Description'))
        .toHaveValue('The OAuth client and its callback');
      await expect
        .element(page.getByRole('link', {name: 'Users table'}))
        .toBeVisible();
      await form.getByLabelText('Title').fill('Sign-in with Google works');
      await form.getByRole('button', {name: 'Save'}).click();

      await expect.element(form).not.toBeInTheDocument();
      expect(callsTo(backend, 'tasks.milestones.updateMilestone')).toEqual([
        {
          taskId: task.id,
          number: 1,
          title: 'Sign-in with Google works',
          description: 'The OAuth client and its callback',
        },
      ]);
      await expect
        .element(
          section('M1 Sign-in with Google works').getByRole('link', {
            name: 'Users table',
          }),
        )
        .toBeVisible();
    });

    it('can’t save a title emptied, and leaves it on Esc', async () => {
      const {backend} = await openMilestones(planned);

      await page.getByRole('button', {name: 'Edit M2'}).click();
      const form = page.getByRole('form', {name: 'Edit M2'});
      await form.getByLabelText('Title').fill('  ');
      await expect
        .element(form.getByRole('button', {name: 'Save'}))
        .toBeDisabled();
      await userEvent.keyboard('{Escape}');

      await expect.element(section('M2 Tokens are kept')).toBeVisible();
      expect(callsTo(backend, 'tasks.milestones.updateMilestone')).toEqual([]);
    });

    it('says why an edit is refused, keeping the editor open', async () => {
      const {backend} = await openMilestones(planned);

      await page.getByRole('button', {name: 'Edit M2'}).click();
      backend.milestones.splice(1, 1);
      await page.getByRole('button', {name: 'Save'}).click();

      await expect
        .element(section('Milestones').getByRole('alert'))
        .toHaveTextContent('The task has no milestone M2.');
      await expect
        .element(page.getByRole('form', {name: 'Edit M2'}))
        .toBeVisible();
    });

    it('removes one, its work items going to no milestone', async () => {
      const {backend, task} = await openMilestones(planned);

      await page.getByRole('button', {name: 'Remove M2'}).click();

      await expect
        .element(section('M2 Tokens are kept'))
        .not.toBeInTheDocument();
      expect(callsTo(backend, 'tasks.milestones.removeMilestone')).toEqual([
        {taskId: task.id, number: 2},
      ]);
      await expect
        .element(
          section('No milestone').getByRole('link', {name: 'Store tokens'}),
        )
        .toBeVisible();
    });

    it('says why a remove is refused under its head, until it is opened to edit', async () => {
      const {backend} = await openMilestones(planned);
      backend.milestones.splice(1, 1);

      await page.getByRole('button', {name: 'Remove M2'}).click();

      await expect
        .element(section('M2 Tokens are kept').getByRole('alert'))
        .toHaveTextContent('The task has no milestone M2.');
      await page.getByRole('button', {name: 'Edit M2'}).click();
      await page.getByRole('button', {name: 'Cancel'}).click();
      await expect.element(section('M2 Tokens are kept')).toBeVisible();
      await expect
        .element(section('Milestones').getByRole('alert'))
        .not.toBeInTheDocument();
    });
  });

  describe('a work item', () => {
    it('adds one to the milestone it is added from', async () => {
      const {backend, task} = await openMilestones(planned);

      await section('M2 Tokens are kept')
        .getByRole('button', {name: 'Add work item'})
        .click();
      const form = page.getByRole('form', {name: 'Add W5'});
      await expect
        .element(form.getByRole('combobox', {name: 'Milestone'}))
        .toHaveTextContent('M2 Tokens are kept');
      await form.getByLabelText('Title').fill('Refresh tokens');
      await form.getByRole('button', {name: 'Add'}).click();

      await expect.element(form).not.toBeInTheDocument();
      expect(callsTo(backend, 'tasks.workItems.addWorkItem')).toEqual([
        {
          taskId: task.id,
          title: 'Refresh tokens',
          description: '',
          milestone: 2,
          goals: [],
        },
      ]);
      await expect
        .element(
          section('M2 Tokens are kept').getByRole('link', {
            name: 'Refresh tokens',
          }),
        )
        .toBeVisible();
    });

    it('adds one in no milestone from there', async () => {
      await openMilestones(planned);

      await section('No milestone')
        .getByRole('button', {name: 'Add work item'})
        .click();

      await expect
        .element(
          page
            .getByRole('form', {name: 'Add W5'})
            .getByRole('combobox', {name: 'Milestone'}),
        )
        .toHaveTextContent('No milestone');
    });

    it('shows Add work item only while its milestone is hovered', async () => {
      await openMilestones(planned);
      const add = () =>
        section('M2 Tokens are kept')
          .getByRole('button', {name: 'Add work item'})
          .element().parentElement!;
      const isShown = () => getComputedStyle(add()).opacity === '1';

      expect(isShown()).toBe(false);
      // Not while another milestone is.
      await page.getByRole('link', {name: 'Users table'}).hover();
      await new Promise(resolve => setTimeout(resolve, 200));
      expect(isShown()).toBe(false);
      await page.getByRole('link', {name: 'Store tokens'}).hover();
      await expect.poll(isShown).toBe(true);
    });

    it('edits one in place, and back on Cancel', async () => {
      await openMilestones(planned);

      await page.getByRole('button', {name: 'Edit W3'}).click();
      const form = page.getByRole('form', {name: 'Edit W3'});
      await expect
        .element(form.getByLabelText('Title'))
        .toHaveValue('Store tokens');
      await expect
        .element(page.getByRole('link', {name: 'Store tokens'}))
        .not.toBeInTheDocument();
      await form.getByRole('button', {name: 'Cancel'}).click();

      await expect
        .element(page.getByRole('link', {name: 'Store tokens'}))
        .toBeVisible();
    });

    it('approves one and takes an approval back', async () => {
      const {backend, task} = await openMilestones(planned);
      const m1 = section('M1 Sign-in works');

      await page.getByRole('button', {name: 'Approve W2'}).click();
      await expect.element(m1.getByText('2 of 2 approved')).toBeVisible();
      await page.getByRole('button', {name: 'Unapprove W1'}).click();

      await expect.element(m1.getByText('1 of 2 approved')).toBeVisible();
      await expect
        .element(page.getByRole('button', {name: 'Approve W1'}))
        .toBeVisible();
      expect(callsTo(backend, 'tasks.workItems.approveWorkItem')).toEqual([
        {taskId: task.id, number: 2},
      ]);
      expect(callsTo(backend, 'tasks.workItems.unapproveWorkItem')).toEqual([
        {taskId: task.id, number: 1},
      ]);
    });

    it('says why an approval is refused under its row, until one goes through', async () => {
      const {backend, task} = await openMilestones(planned);
      const w2 = backend.workItems.find(w => w.number === 2)!;
      backend.workItems.splice(backend.workItems.indexOf(w2), 1);

      await page.getByRole('button', {name: 'Approve W2'}).click();
      await expect
        .element(section('M1 Sign-in works').getByRole('alert'))
        .toHaveTextContent('The task has no work item W2.');

      backend.workItems.push(w2);
      await page.getByRole('button', {name: 'Approve W2'}).click();

      await expect
        .element(page.getByRole('button', {name: 'Unapprove W2'}))
        .toBeVisible();
      await expect
        .element(section('Milestones').getByRole('alert'))
        .not.toBeInTheDocument();
      expect(callsTo(backend, 'tasks.workItems.approveWorkItem')).toEqual([
        {taskId: task.id, number: 2},
        {taskId: task.id, number: 2},
      ]);
    });

    it('forgets why an approval was refused once it is opened to edit', async () => {
      const {backend} = await openMilestones(planned);
      backend.workItems.splice(
        backend.workItems.findIndex(w => w.number === 2),
        1,
      );

      await page.getByRole('button', {name: 'Approve W2'}).click();
      await expect
        .element(section('M1 Sign-in works').getByRole('alert'))
        .toBeVisible();
      await page.getByRole('button', {name: 'Edit W2'}).click();
      await page.getByRole('button', {name: 'Cancel'}).click();

      await expect
        .element(page.getByRole('button', {name: 'Edit W2'}))
        .toBeVisible();
      await expect
        .element(section('Milestones').getByRole('alert'))
        .not.toBeInTheDocument();
    });

    it('removes one only once the person agrees', async () => {
      const {backend, task} = await openMilestones(planned);

      await page.getByRole('button', {name: 'Remove W3'}).click();
      const dialog = page.getByRole('alertdialog', {name: 'Remove W3?'});
      await expect
        .element(
          dialog.getByText(
            '“Store tokens” goes from the plan and the board, with its test cases and its agents’ sessions. This can’t be undone.',
          ),
        )
        .toBeVisible();
      await dialog.getByRole('button', {name: 'Keep it'}).click();
      await expect.element(dialog).not.toBeInTheDocument();
      expect(callsTo(backend, 'tasks.workItems.removeWorkItem')).toEqual([]);

      await page.getByRole('button', {name: 'Remove W3'}).click();
      await dialog.getByRole('button', {name: 'Remove work item'}).click();

      await expect.element(dialog).not.toBeInTheDocument();
      await expect
        .element(page.getByRole('link', {name: 'Store tokens'}))
        .not.toBeInTheDocument();
      expect(callsTo(backend, 'tasks.workItems.removeWorkItem')).toEqual([
        {taskId: task.id, number: 3},
      ]);
    });

    it('says why a remove is refused, closing the dialog', async () => {
      const {backend} = await openMilestones(planned);
      backend.workItems.splice(
        backend.workItems.findIndex(w => w.number === 3),
        1,
      );

      await page.getByRole('button', {name: 'Remove W3'}).click();
      await page.getByRole('button', {name: 'Remove work item'}).click();

      await expect
        .element(page.getByRole('alertdialog'))
        .not.toBeInTheDocument();
      await expect
        .element(section('M2 Tokens are kept').getByRole('alert'))
        .toHaveTextContent('The task has no work item W3.');
      await expect
        .element(page.getByRole('link', {name: 'Store tokens'}))
        .toBeVisible();
    });
  });
});
