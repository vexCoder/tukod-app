import {describe, expect, it} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import {createApi, type Task} from '@/lib/api';
import {createTrpc} from '@/lib/trpc';
import type {FakeBackend} from '@/testing/fake-backend';
import {fakeLink} from '@/testing/fake-link';
import {withProject} from '@/testing/render-app';
import {renderComponent} from '@/testing/render-component';
import {type LockedBy, ReadOnly} from '../../hooks/read-only';
import {Milestones} from './Milestones';

/**
 * The work items of TUK-1 under its milestones, once `seed` has planned what
 * it likes; the task waiting on the person if `waits`.
 */
async function openMilestones(
  seed?: (backend: FakeBackend, task: Task) => Promise<unknown>,
  {waits, locked = null}: {waits?: boolean; locked?: LockedBy} = {},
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
      ui: (
        <ReadOnly value={locked}>
          <Milestones task={task} {...(waits !== undefined && {waits})} />
        </ReadOnly>
      ),
      route: '/projects/$projectId/tasks/$taskId',
      path: `/projects/${projectId}/tasks/${id}`,
    };
  });
  await expect.element(section('Work items')).toBeVisible();
  return {...mounted, task};
}

/**
 * M1 with W1, which is done, and W2, which is being done, M2 with W3, and
 * W4 in no milestone.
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
  backend.changeWorkItem(taskId, 1, {status: 'done'});
  backend.changeWorkItem(taskId, 2, {status: 'active'});
}

const section = (name: string) => page.getByRole('region', {name});
const callsTo = (backend: FakeBackend, path: string) =>
  backend.calls.filter(c => c.path === path).map(c => c.input);
/** The work item's line in the checklist. */
const row = (title: string) =>
  page.elementLocator(
    page.getByRole('link', {name: title}).element().parentElement!,
  );
/** Where the work item is, by its mark's name, then its number, title, what waits and tests. */
const rowSays = (title: string) => {
  const line = row(title);
  return [
    line.getByRole('img').element().getAttribute('aria-label'),
    line.element().textContent,
  ];
};
/** The groups' names, top to bottom. */
const groups = () =>
  [
    ...section('Work items')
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
  it('says nothing in its head when nothing is planned, and offers the first work item, in no milestone', async () => {
    await openMilestones();

    expect(
      section('Work items').getByRole('heading', {name: 'Work items'}).element()
        .parentElement!.textContent,
    ).toBe('Work items');
    expect(groups()).toEqual(['No milestone']);
    expect(shown('Add work item')).toBe(true);
    await page.getByRole('button', {name: 'Add work item'}).click();
    await expect
      .element(
        page
          .getByRole('form', {name: 'Add W1'})
          .getByRole('combobox', {name: 'Milestone'}),
      )
      .toHaveTextContent('No milestone');
  });

  it('says how many of its work items are done in its head', async () => {
    await openMilestones(planned);

    await expect
      .element(section('Work items').getByText('1 of 4 done'))
      .toBeVisible();
  });

  it('shows Add milestone only while the section is hovered', async () => {
    await openMilestones(planned);

    expect(shown('Add milestone')).toBe(false);
    await page.getByRole('link', {name: 'Spike'}).hover();
    await expect.poll(() => shown('Add milestone')).toBe(true);
  });

  it('lists each milestone by number with its work items and how many are done, then those in none', async () => {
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
    await expect.element(m1.getByText('1 of 2 done')).toBeVisible();
    await expect
      .element(m1.getByText('The OAuth client and its callback'))
      .toBeVisible();
    expect(rowSays('Users table')).toEqual(['Done', 'W1Users table']);
    expect(rowSays('OAuth client')).toEqual(['Being done', 'W2OAuth client']);
    expect(rowSays('Store tokens')).toEqual(['To do', 'W3Store tokens']);
    await expect
      .element(section('No milestone').getByRole('link', {name: 'Spike'}))
      .toBeVisible();
  });

  it('shows a work item’s tests passed, and mutes one that is done', async () => {
    await openMilestones(async (backend, task) => {
      await planned(backend, task);
      const {testCases} = backend.api.tasks;
      await testCases.addTestCase({taskId: task.id, number: 3, text: 'Saves'});
      await testCases.addTestCase({taskId: task.id, number: 3, text: 'Loads'});
      backend.testCases[0]!.status = 'passed';
    });

    await expect
      .element(row('Store tokens').getByLabelText('1 of 2 tests passed'))
      .toHaveTextContent('1 of 2 tests');
    const colour = (title: string) =>
      getComputedStyle(page.getByRole('link', {name: title}).element()).color;
    expect(colour('Users table')).toBe('rgb(138, 139, 145)');
    expect(colour('OAuth client')).toBe('rgb(230, 230, 232)');
    expect(colour('Store tokens')).toBe('rgb(230, 230, 232)');
  });

  it('says Needs you only on the work item being done while the task waits on the person', async () => {
    await openMilestones(planned, {waits: true});

    await expect
      .element(row('OAuth client').getByText('Needs you'))
      .toBeVisible();
    expect(page.getByText('Needs you').elements()).toHaveLength(1);
  });

  it('says changes were asked for on a work item until they are being made', async () => {
    await openMilestones(async (b, t) => {
      await planned(b, t);
      b.changeWorkItem(t.id, 1, {status: 'todo', request: 'Add an index.'});
      b.changeWorkItem(t.id, 2, {status: 'active', request: 'Use PKCE.'});
    });

    await expect
      .element(row('Users table').getByText('Changes asked for'))
      .toBeVisible();
    expect(page.getByText('Changes asked for').elements()).toHaveLength(1);
  });

  it.each(['cancelled', 'approved'] as const)(
    'can only be read on a task that is %s: nothing is added, edited or removed, and nothing waits',
    async locked => {
      await openMilestones(planned, {waits: true, locked});

      await expect
        .element(page.getByRole('link', {name: 'OAuth client'}))
        .toBeVisible();
      expect(section('Work items').getByRole('button').elements()).toEqual([]);
      expect(page.getByText('Needs you').elements()).toEqual([]);
    },
  );

  it('shows no group for work items in none when there are none', async () => {
    await openMilestones(async (backend, task) => {
      await backend.api.tasks.milestones.addMilestone({
        taskId: task.id,
        title: 'Sign-in works',
      });
    });

    expect(groups()).toEqual(['M1 Sign-in works']);
    await expect
      .element(section('M1 Sign-in works').getByText('0 of 0 done'))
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

      await page.getByRole('button', {name: 'Add milestone'}).click();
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
        .element(section('M3 Sign-out everywhere').getByText('0 of 0 done'))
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
        .element(section('Work items').getByRole('alert'))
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
        .element(section('Work items').getByRole('alert'))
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
        .element(section('Work items').getByRole('alert'))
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

    it('removes one only once the person agrees', async () => {
      const {backend, task} = await openMilestones(planned);

      await page.getByRole('button', {name: 'Remove W3'}).click();
      const dialog = page.getByRole('alertdialog', {name: 'Remove W3?'});
      await expect
        .element(
          dialog.getByText(
            '“Store tokens” goes from the task, with its test cases. What it changed in the task’s folder stays. This can’t be undone.',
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

    it('says why one being done can’t be removed, keeping it', async () => {
      await openMilestones(planned);

      await page.getByRole('button', {name: 'Remove W2'}).click();
      await page.getByRole('button', {name: 'Remove work item'}).click();

      await expect
        .element(section('M1 Sign-in works').getByRole('alert'))
        .toHaveTextContent(
          'W2 is being done now. Move the task out of its column first, which stops it.',
        );
      await expect
        .element(page.getByRole('link', {name: 'OAuth client'}))
        .toBeVisible();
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
