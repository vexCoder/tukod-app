import {beforeEach, describe, expect, it} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import {
  addItem,
  callsTo,
  type Seeded,
  seedTask,
} from '@/features/tasks/testing/seed';
import type {FakeBackend} from '@/testing/fake-backend';
import {renderAppAfter, withProject} from '@/testing/render-app';

// The window as the design draws it.
beforeEach(async () => {
  await page.viewport(1440, 900);
});

interface World extends Seeded {
  /** TUK-2, Sign in with Google, in progress. */
  signIn: string;
  /** Build's session on TUK-2, and its open Q1. */
  build: string;
  question: string;
  /** A chat of tukod's. */
  chat: string;
  /** Another project, Signage. */
  signage: string;
}

/**
 * tukod with TUK-1, Google auth, and TUK-2, Sign in with Google: Build does
 * its W1, asked Q1 and said something. It opens at `at`.
 */
async function openWorld(
  at: (world: World) => string,
  more?: (b: FakeBackend, world: World) => unknown,
) {
  let world!: World;
  const app = await renderAppAfter(async b => {
    const seeded = await seedTask(b);
    const {projectId} = seeded;
    const {id: signIn} = await b.api.tasks.createTask({
      projectId,
      title: 'Sign in with Google',
      type: 'feat',
    });
    await addItem(b, {taskId: signIn}, 'Sign-in callback', {status: 'active'});
    await b.api.tasks.board.moveTask({taskId: signIn, to: 'In progress'});
    const build = b.sessions.find(
      s => s.taskId === signIn && s.agentId === seeded.buildId,
    )!.id;
    b.agentDoes(build, {
      type: 'message',
      text: 'The sign-in works. Next is keeping people in.',
    });
    b.setStatus(build, 'idle');
    const {id: question} = b.agentAsks(build, signIn, {
      text: 'Can I open the test page?',
      options: [{label: 'Yes'}, {label: 'No'}],
    });
    await b.api.projects.facts.setFact({
      projectId,
      key: 'auth.signin',
      label: 'Sign-in',
      value: 'Email and password',
    });
    const {id: chat} = await b.api.sessions.createProjectSession({projectId});
    b.agentDoes(chat, {
      type: 'event',
      event: 'prompt',
      data: {text: 'Should people sign up without email?'},
    });
    const {projectId: signage} = withProject(b, 'signage');
    world = {...seeded, signIn, build, question, chat, signage};
    await more?.(b, world);
    return at(world);
  });
  await expect
    .element(page.getByRole('button', {name: 'Minimise'}))
    .toBeVisible();
  return {...app, ...world};
}

const board = ({projectId}: World) => `/projects/${projectId}/tasks`;
const ticket = ({projectId, signIn}: World) =>
  `/projects/${projectId}/tasks/${signIn}`;

const palette = () => page.getByRole('dialog', {name: 'Search or do anything'});
const press = (keys: string) => userEvent.keyboard(keys);
const openPalette = async () => {
  await press('{Control>}k{/Control}');
  await expect.element(palette().getByRole('combobox')).toHaveFocus();
};
/** Each section with what its rows say. */
const sections = () =>
  Object.fromEntries(
    palette()
      .getByRole('group')
      .elements()
      .map(group => [
        group.firstElementChild!.textContent,
        [...group.querySelectorAll('[role=option]')].map(o =>
          o.getAttribute('aria-label'),
        ),
      ]),
  );
const row = (name: string | RegExp) =>
  palette().getByRole('option', {
    name,
    ...(typeof name === 'string' && {exact: true}),
  });
const dock = () => page.getByRole('complementary', {name: 'Chat'});
const thread = () => page.getByRole('log', {name: 'Thread'});
/** The words marked on the page. */
const marked = () =>
  [...(CSS.highlights.get('search') ?? [])].map(range =>
    (range as Range).toString(),
  );

const SAID = 'The sign-in works. Next is keeping people in.';
const SIGN_IN = 'TUK-2, Sign in with Google, In progress, Task';
const Q1 = 'Q1, Can I open the test page?, TUK-2, Question';

describe('the command palette', () => {
  it('opens with Ctrl+K on what waits, what was open last and what can be done, and closes with it', async () => {
    await openWorld(ticket);

    await openPalette();

    await expect.poll(sections).toEqual({
      Waiting: [Q1],
      Recent: [SIGN_IN],
      Actions: [
        'Move to Review, TUK-2',
        'Comment, TUK-2',
        'New task',
        'New chat',
        'New workflow',
        'Add project',
      ],
    });
    await press('{Control>}k{/Control}');
    await expect.element(palette()).not.toBeInTheDocument();
  });

  it('stays open with what is typed as another project, Settings or the workflows open under it', async () => {
    const {backend, history, projectId, signage} = await openWorld(
      ({signage: id}) => `/projects/${id}/tasks`,
    );
    const [workflow] = await backend.api.workflows.listWorkflows();
    await openPalette();
    await press('sign in');

    for (const path of [
      `/projects/${projectId}/tasks`,
      '/settings',
      `/workflows/${workflow!.id}`,
      `/projects/${signage}/tasks`,
    ]) {
      history.push(path);
      await expect.poll(() => history.location.pathname).toBe(path);
      await expect
        .element(
          page.getByRole('button', {name: 'Minimise', includeHidden: true}),
        )
        .toBeInTheDocument();
      await expect
        .element(palette().getByRole('combobox'))
        .toHaveValue('sign in');
      await expect.element(palette().getByRole('combobox')).toHaveFocus();
    }
  });

  it('finds in tasks, projects and workflows, each row saying what it is and where', async () => {
    await openWorld(board, (b, {projectId}) => {
      const [workflow] = b.workflows;
      b.agents[0]!.name = 'Signer';
      return b.api.projects.labels
        .addLabel({projectId, name: 'sign-in'})
        .then(() => {
          workflow!.name = 'Default';
        });
    });
    await openPalette();

    await press('sign');

    await expect.poll(sections).toEqual({
      Tasks: [
        SIGN_IN,
        'W1, Sign-in callback, TUK-2, Work item',
        expect.stringMatching(
          /^The sign-in works\. Next is keeping people in\., TUK-2 · \d\d:\d\d, Activity$/,
        ),
      ],
      Projects: [
        'Sign-in, tukod, Fact',
        'sign-in, tukod, Label',
        'signage, Project',
        expect.stringMatching(
          /^Should people sign up without email\?, tukod · \d\d:\d\d, Chat$/,
        ),
      ],
      Workflows: ['Signer, Default, Agent'],
      Actions: ['New task “sign”'],
    });
  });

  it('shows six of a section until the rest is asked for', async () => {
    await openWorld(board, async (b, {projectId}) => {
      for (let n = 1; n <= 8; n += 1) {
        await b.api.tasks.createTask({
          projectId,
          title: `Zebra ${n}`,
          type: 'feat',
        });
      }
    });
    await openPalette();
    await press('zebra');
    await expect.poll(() => sections().Tasks?.length).toBe(7);

    await row('2 more in Tasks').click();

    await expect.poll(() => sections().Tasks?.length).toBe(8);
    await expect.element(palette()).toBeVisible();
  });

  it('goes to a task found', async () => {
    const {history, projectId, signIn} = await openWorld(board);
    await openPalette();
    await press('sign goo');
    await expect.element(row(SIGN_IN)).toBeVisible();

    await press('{Enter}');

    await expect
      .poll(() => history.location.pathname)
      .toBe(`/projects/${projectId}/tasks/${signIn}`);
    await expect.element(palette()).not.toBeInTheDocument();
  });

  it('goes to the line something was said on, its words marked', async () => {
    const {history, signIn} = await openWorld(board, (b, {build}) => {
      for (let n = 1; n <= 30; n += 1) {
        b.agentDoes(build, {type: 'message', text: `Step ${n} is through.`});
      }
    });
    await openPalette();
    await press('keep peo');
    await row(/Activity$/).click();

    const line = thread().getByText(SAID);
    await expect.element(line).toBeInViewport();
    await expect.poll(marked).toEqual(['keep', 'peo']);
    expect(history.location.pathname).toContain(signIn);
    await press('{Shift}');
    await expect.poll(marked).toEqual([]);
  });

  it('shows what was said among all of the activity when only the work shows', async () => {
    await openWorld(ticket);
    await page.getByRole('radio', {name: 'Work'}).click();
    await expect.element(thread().getByText(SAID)).not.toBeInTheDocument();
    await openPalette();
    await press('keeping');

    await row(/Activity$/).click();

    await expect.element(thread().getByText(SAID)).toBeInViewport();
  });

  it('opens the chat something was said in', async () => {
    await openWorld(board);
    await openPalette();
    await press('without');

    await row(/Chat$/).click();

    await expect
      .element(dock().getByText('Should people sign up without email?').last())
      .toBeInViewport();
    await expect.poll(marked).toEqual(['without']);
  });

  it('brings a question that waits up to answer', async () => {
    await openWorld(board);
    await openPalette();

    await row(Q1).click();

    await expect
      .element(thread().getByRole('button', {name: 'Yes', exact: true}))
      .toBeVisible();
  });

  it('opens a fact and a workflow’s agent to edit', async () => {
    await openWorld(board);
    await openPalette();
    await press('sign-in');
    await row('Sign-in, tukod, Fact').click();
    await expect
      .element(page.getByRole('textbox', {name: 'Name'}))
      .toHaveValue('Sign-in');

    await openPalette();
    await press('build');
    await row('Build, Default, Agent').click();
    await expect
      .element(page.getByRole('textbox', {name: 'Name'}))
      .toHaveValue('Build');
  });

  it('lists the tasks, chats and workflows open last, the last first', async () => {
    const {history, projectId} = await openWorld(
      ({projectId: id, taskId: first}) => `/projects/${id}/tasks/${first}`,
    );
    await page.getByRole('button', {name: 'Chat', exact: true}).click();
    await expect.element(dock()).toBeVisible();
    history.push(`/projects/${projectId}/tasks`);

    await openPalette();

    await expect
      .poll(() => sections().Recent)
      .toEqual([
        'Should people sign up without email?, tukod, Chat',
        'TUK-1, Google auth, To do, Task',
      ]);
  });
});

describe('what the palette does', () => {
  it('moves the task of the page to the column picked', async () => {
    const {backend, signIn, column} = await openWorld(ticket);
    await openPalette();
    await press('move');
    await expect
      .poll(() => sections().Actions)
      .toEqual([
        'Move to To do, TUK-2',
        'Move to Review, TUK-2',
        'Move to Done, TUK-2',
        'New task “move”',
      ]);

    await row('Move to To do, TUK-2').click();

    await expect
      .poll(() => callsTo(backend, 'tasks.board.moveTask'))
      .toEqual([{taskId: signIn, to: column.todo}]);
    await expect
      .element(page.getByRole('region', {name: 'Status'}))
      .toHaveTextContent('StatusTo do· Waiting');
  });

  it('acts on another task by its key, and says why when the workflow refuses', async () => {
    const {backend, taskId, column} = await openWorld(board, (b, {column}) => {
      b.refusals.set(column.review, 'its tests must pass');
    });
    await openPalette();
    await press('tuk-1 move rev');
    await expect.poll(sections).toEqual({
      Actions: ['Move to Review, TUK-1'],
    });

    await press('{Enter}');

    await expect
      .element(page.getByRole('status').getByText(/TUK-1 can.t move to Review/))
      .toBeVisible();
    expect(callsTo(backend, 'tasks.board.moveTask')).toEqual([
      {taskId, to: column.review},
    ]);
  });

  it('stops an agent that runs', async () => {
    const {backend, signIn, buildId} = await openWorld(ticket, (b, {build}) =>
      b.setStatus(build, 'working'),
    );
    await openPalette();

    await row('Stop Build, TUK-2').click();

    await expect
      .poll(() => callsTo(backend, 'tasks.board.stopAgent'))
      .toEqual([{taskId: signIn, agentId: buildId}]);
  });

  it('has a comment ready to write', async () => {
    await openWorld(ticket);
    await openPalette();

    await row('Comment, TUK-2').click();

    await expect
      .element(page.getByRole('textbox', {name: 'Message'}))
      .toHaveFocus();
  });

  it('lists deleting only once typed, and asks before it does', async () => {
    const {backend} = await openWorld(ticket);
    await openPalette();
    await press('delete');

    await row('Delete task…, TUK-2').click();

    await expect
      .element(
        page
          .getByRole('alertdialog', {name: 'Delete TUK-2?'})
          .or(page.getByRole('dialog', {name: 'Delete TUK-2?'})),
      )
      .toBeVisible();
    expect(callsTo(backend, 'tasks.board.deleteTask')).toEqual([]);
  });

  it('edits the work item of its page, and opens its task', async () => {
    const {history} = await openWorld(world => `${ticket(world)}/items/1`);
    await openPalette();
    await expect
      .poll(() => sections().Actions?.slice(0, 2))
      .toEqual(['Edit work item, TUK-2-W1', 'Open TUK-2']);

    await row('Edit work item, TUK-2-W1').click();
    await expect
      .element(page.getByRole('textbox', {name: 'Title'}))
      .toHaveValue('Sign-in callback');

    await openPalette();
    await row('Open TUK-2').click();
    await expect.poll(() => history.location.pathname).not.toContain('items');
  });

  it.each([
    ['facts', 'Add fact', 'Key'],
    ['labels', 'Add label', 'Name'],
    ['env', 'Add env', 'Name'],
    ['files', 'Add file', 'Path in the project'],
  ])('on %s offers %s first, and opens it', async (at, action, field) => {
    await openWorld(({projectId}) => `/projects/${projectId}/${at}`);
    await openPalette();
    await expect.poll(() => sections().Actions?.[0]).toBe(action);

    await press(`${action.toLowerCase()}{Enter}`);

    await expect
      .element(
        page.getByRole('main').getByRole('textbox', {name: field}).first(),
      )
      .toBeVisible();
  });

  it('adds a column and an agent to the workflow open', async () => {
    await openWorld(() => '/workflows');
    await openPalette();
    await expect
      .poll(() => sections().Actions?.slice(0, 2))
      .toEqual(['Add column', 'Add agent']);
    await row('Add agent').click();
    await expect
      .element(page.getByRole('textbox', {name: 'Name'}))
      .toHaveValue('');
    await expect
      .element(
        page
          .getByRole('radio', {name: 'Agents'})
          .or(page.getByRole('tab', {name: 'Agents'})),
      )
      .toBeVisible();

    await openPalette();
    await row('Add column').click();
    await expect
      .element(page.getByRole('textbox', {name: 'Name'}))
      .toHaveValue('');
  });

  it('makes what is typed a new task, and asks about what nothing has', async () => {
    const {backend, projectId} = await openWorld(board);
    await openPalette();
    await press('export to excel');
    await expect.poll(sections).toEqual({
      Actions: ['New task “export to excel”', 'Ask about it in a new chat'],
    });
    await press('{Enter}');
    const dialog = page.getByRole('dialog', {name: 'New task'});
    await expect
      .element(dialog.getByRole('textbox', {name: 'Title'}))
      .toHaveValue('export to excel');
    await press('{Escape}');
    await expect.element(dialog).not.toBeInTheDocument();

    await openPalette();
    await press('export to excel');
    await row('Ask about it in a new chat').click();

    const message = dock().getByRole('textbox', {name: 'Message'});
    await expect.element(message).toHaveValue('export to excel');
    await expect.element(message).toHaveFocus();
    expect(callsTo(backend, 'sessions.createProjectSession')).toEqual([
      {projectId},
    ]);
    expect(callsTo(backend, 'sessions.sendMessage')).toEqual([]);
  });

  it('starts a new workflow from a project, with its name asked', async () => {
    await openWorld(board);
    await openPalette();

    await row('New workflow').click();

    await expect
      .element(page.getByRole('dialog', {name: 'New workflow'}))
      .toBeVisible();
  });

  it('opens a page of Settings, and changes the theme', async () => {
    const {backend, history} = await openWorld(board);
    await openPalette();
    await press('light');
    await expect
      .poll(() => sections().Actions)
      .toEqual(['Use the light theme', 'New task “light”']);
    await row('Use the light theme').click();
    await expect
      .poll(() => callsTo(backend, 'settings.updateLook'))
      .toEqual([{theme: 'wove'}]);

    await openPalette();
    await press('appear');
    await row('Appearance, Settings').click();
    await expect
      .poll(() => history.location.href)
      .toBe('/settings?page=appearance');
  });

  it('stays closed while another dialog asks something', async () => {
    await openWorld(board);
    await openPalette();
    await row('New task').click();
    await expect
      .element(page.getByRole('dialog', {name: 'New task'}))
      .toBeVisible();

    await press('{Control>}k{/Control}');

    expect(palette().elements()).toEqual([]);
  });
});
