import {beforeEach, describe, expect, it} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import {addItem, callsTo, seedTask} from '@/features/tasks/testing/seed';
import type {FakeBackend} from '@/testing/fake-backend';
import {renderAppAfter, withProject} from '@/testing/render-app';

// The window as the design draws it: the page beside its properties.
beforeEach(async () => {
  await page.viewport(1440, 900);
});

const GOAL =
  'People sign in with their Google account, and stay signed in across restarts.';
const SCOPE =
  'The OAuth client, the callback route, token storage and sign-out. Not other providers, and not the calendar sync.';

/** The task a test's page shows. */
interface Ids {
  projectId: string;
  taskId: string;
}

/**
 * TUK-1 as the design shows it, in progress: three questions, two goals,
 * and two milestones with six work items, and one work item in none. W1 and
 * W2 are done, and Build is doing W3.
 */
async function designedTask(backend: FakeBackend): Promise<Ids> {
  const {projectId} = withProject(backend, 'tukod');
  const tasks = backend.api.tasks;
  const {id: taskId} = await tasks.createTask({
    projectId,
    title: 'Google auth',
    type: 'feat',
    goal: GOAL,
    scope: SCOPE,
  });

  await tasks.goals.addGoal({
    taskId,
    text: 'People sign in with Google',
    description: 'Through the Google consent screen',
  });
  await tasks.goals.addGoal({
    taskId,
    text: 'Sessions survive a restart',
    description: 'Tokens live in the OS keychain and refresh on their own',
  });
  await tasks.milestones.addMilestone({
    taskId,
    title: 'Sign-in works',
    description: 'The OAuth client, its callback and the users table',
  });
  await tasks.milestones.addMilestone({
    taskId,
    title: 'Sessions survive a restart',
    description: 'Refresh tokens stored; sign-out clears them',
  });
  for (const title of [
    'Auth settings screen',
    'Users table',
    'Google OAuth client',
    'Callback route and state check',
  ]) {
    await tasks.workItems.addWorkItem({taskId, title, milestone: 1});
  }
  for (const title of ['Add sign-out to the menu', 'Store refresh tokens']) {
    await tasks.workItems.addWorkItem({taskId, title, milestone: 2});
  }
  await tasks.workItems.addWorkItem({
    taskId,
    title: 'Spike: pick an OAuth library',
  });

  for (const number of [1, 2]) {
    backend.changeWorkItem(taskId, number, {status: 'done'});
  }
  // Moved to In progress, Build is told to do the rest, and turns on W3.
  await tasks.board.moveTask({taskId, to: 'In progress'});
  const build = backend.startItem(taskId, 3);
  backend.setStatus(build.id, 'working');

  const chat = await backend.api.sessions.createProjectSession({projectId});
  await tasks.questions.askQuestion({taskId, text: 'Where do tokens live?'});
  await tasks.questions.answerQuestion({
    taskId,
    number: 1,
    answer: {text: 'The OS keychain'},
  });
  await tasks.questions.askQuestion({
    taskId,
    text: 'Which scopes do we ask for?',
    options: [
      {
        label: 'openid email profile',
        description: 'Sign-in only: the least we need.',
      },
      {
        label: '…plus calendar.readonly',
        description: 'For the calendar sync planned in TUK-15.',
      },
    ],
  });
  await tasks.questions.askQuestion({
    taskId,
    text: 'Which OAuth library?',
    options: [{label: 'openid-client'}, {label: 'oauth4webapi'}],
  });
  await tasks.questions.answerQuestion({
    taskId,
    number: 3,
    answer: {options: [0], text: 'It already handles PKCE.'},
  });
  // Q1 and Q2 were asked by Build while it did W3, Q3 by the chat's.
  const asked = (number: number) =>
    backend.questions.find(q => q.taskId === taskId && q.number === number)!;
  for (const number of [1, 2]) {
    Object.assign(asked(number), {
      workItemId: backend.workItems.find(
        i => i.taskId === taskId && i.number === 3,
      )!.id,
      sessionId: build.id,
    });
  }
  asked(2).createdAt = new Date(2026, 10, 30, 14, 4);
  asked(3).sessionId = chat.id;

  return {projectId, taskId};
}

/** A task with nothing planned yet. */
async function smallTask(backend: FakeBackend): Promise<Ids> {
  const {projectId} = withProject(backend, 'tukod');
  const {id: taskId} = await backend.api.tasks.createTask({
    projectId,
    title: 'Sign out everywhere',
    type: 'fix',
  });
  return {projectId, taskId};
}

/** Build's session on the task. */
const buildOf = (backend: FakeBackend, taskId: string) =>
  backend.sessions.find(s => s.taskId === taskId && s.agentId !== null)!;

/** Renders the page of the task `seed` makes, and waits for it. */
async function openTask<T extends Ids>(
  seed: (backend: FakeBackend) => Promise<T>,
) {
  let at!: T;
  const app = await renderAppAfter(async backend => {
    at = await seed(backend);
    return `/projects/${at.projectId}/tasks/${at.taskId}`;
  });
  await expect
    .element(page.getByRole('region', {name: 'Questions'}))
    .toBeVisible();
  return {...app, ...at};
}

/** Opens the task to edit, from its menu. */
async function editTask() {
  await page.getByRole('button', {name: /'s actions$/}).click();
  await page.getByRole('menuitem', {name: 'Edit task'}).click();
}

const section = (name: string) => page.getByRole('region', {name});

/** The names of a section's questions, in the order shown. */
const questionNames = () =>
  [
    ...section('Questions')
      .element()
      .querySelectorAll('form[aria-label^="Q"], article[aria-label^="Q"]'),
  ].map(q => q.getAttribute('aria-label'));

const properties = () => page.getByRole('complementary', {name: 'Properties'});
const property = (name: string) => properties().getByRole('region', {name});

/** What a work item's row says: where it is, then its number, title and what waits. */
const rowText = (title: string) => () => {
  const row = page
    .getByRole('link', {name: title, exact: true})
    .element().parentElement!;
  const mark = row.querySelector('[role="img"]')?.getAttribute('aria-label');
  return `${mark}: ${row.textContent}`;
};

describe('reading a task’s page', () => {
  it('shows the task: its key and type, title, goal and scope', async () => {
    await openTask(designedTask);

    const main = page.getByRole('main');
    await expect.element(main.getByText('TUK-1', {exact: true})).toBeVisible();
    await expect.element(main.getByText('feat', {exact: true})).toBeVisible();
    await expect
      .element(page.getByRole('heading', {name: 'Google auth', level: 1}))
      .toBeVisible();
    await expect.element(page.getByText(GOAL)).toBeVisible();
    await expect.element(page.getByText(SCOPE)).toBeVisible();
  });

  it('lists the open questions first, to answer, then the answered ones folded to a line', async () => {
    await openTask(designedTask);
    const questions = section('Questions');

    await expect
      .element(questions.getByText('1 open · 2 answered'))
      .toBeVisible();
    expect(questionNames()).toEqual([
      'Q2 Which scopes do we ask for?',
      'Q1 Where do tokens live?',
      'Q3 Which OAuth library?',
    ]);

    const q2 = page.getByRole('form', {name: 'Q2 Which scopes do we ask for?'});
    await expect.element(q2.getByText('Pick one')).toBeVisible();
    await expect
      .element(q2.getByText('Claude Code on W3 · 14:04'))
      .toBeVisible();
    await expect
      .element(q2.getByRole('radio', {name: /openid email profile/}))
      .toBeVisible();
    await expect
      .element(q2.getByText('For the calendar sync planned in TUK-15.'))
      .toBeVisible();
    await expect
      .element(q2.getByText('The answer goes to Claude Code on W3'))
      .toBeVisible();

    const q1 = page.getByRole('article', {name: 'Q1 Where do tokens live?'});
    await expect.element(q1.getByText('The OS keychain')).toBeVisible();
    await expect.element(q1.getByText('Claude Code on W3')).toBeVisible();
    const q3 = page.getByRole('article', {name: 'Q3 Which OAuth library?'});
    await expect.element(q3.getByText('openid-client')).toBeVisible();
    await expect
      .element(q3.getByText('“It already handles PKCE.”'))
      .toBeVisible();
    await expect.element(q3.getByText(/^chat\b/)).toBeVisible();
  });

  it('lists the goals, each with what it means under it', async () => {
    await openTask(designedTask);
    const goals = section('Goals');

    await expect.element(goals.getByText('2', {exact: true})).toBeVisible();
    await expect
      .element(goals.getByText('People sign in with Google'))
      .toBeVisible();
    await expect
      .element(goals.getByText('Through the Google consent screen'))
      .toBeVisible();
    await expect
      .element(goals.getByText('Sessions survive a restart'))
      .toBeVisible();
    await expect
      .element(
        goals.getByText(
          'Tokens live in the OS keychain and refresh on their own',
        ),
      )
      .toBeVisible();
  });

  it('lists the work items under their milestones, how many are done, and the ones in none', async () => {
    const {projectId, taskId} = await openTask(designedTask);

    await expect
      .element(section('Work items').getByText('2 of 7 done'))
      .toBeVisible();
    const m1 = section('M1 Sign-in works');
    await expect.element(m1.getByText('2 of 4 done')).toBeVisible();
    await expect
      .element(
        m1.getByText('The OAuth client, its callback and the users table'),
      )
      .toBeVisible();
    await expect
      .element(
        section('M2 Sessions survive a restart').getByText('0 of 2 done'),
      )
      .toBeVisible();

    // Each work item: where it is, its number and title, and what waits.
    expect(rowText('Auth settings screen')()).toBe(
      'Done: W1Auth settings screen',
    );
    expect(rowText('Users table')()).toBe('Done: W2Users table');
    // Build asked Q2 while it did W3.
    expect(rowText('Google OAuth client')()).toBe(
      'Being done: W3Google OAuth clientNeeds you',
    );
    expect(rowText('Callback route and state check')()).toBe(
      'To do: W4Callback route and state check',
    );
    expect(rowText('Add sign-out to the menu')()).toBe(
      'To do: W5Add sign-out to the menu',
    );
    const none = section('No milestone');
    await expect
      .element(none.getByRole('link', {name: 'Spike: pick an OAuth library'}))
      .toBeVisible();
    expect(rowText('Spike: pick an OAuth library')()).toBe(
      'To do: W7Spike: pick an OAuth library',
    );
    await expect
      .element(page.getByRole('link', {name: 'Auth settings screen'}))
      .toHaveAttribute(
        'href',
        `/projects/${projectId}/tasks/${taskId}/items/1`,
      );
  });

  it('opens a work item’s page from its row', async () => {
    const {history, projectId, taskId} = await openTask(designedTask);

    await page.getByRole('link', {name: 'Google OAuth client'}).click();

    await expect
      .poll(() => history.location.pathname)
      .toBe(`/projects/${projectId}/tasks/${taskId}/items/3`);
  });

  it('shows each work item as the board does it, one after the other', async () => {
    const {backend, taskId} = await openTask(designedTask);

    backend.finishItem(taskId, 3);
    backend.startItem(taskId, 4);

    await expect
      .poll(rowText('Callback route and state check'))
      .toBe('Being done: W4Callback route and state checkNeeds you');
    expect(rowText('Google OAuth client')()).toBe(
      'Done: W3Google OAuth client',
    );
    await expect
      .element(section('Work items').getByText('3 of 7 done'))
      .toBeVisible();
    await expect
      .element(section('M1 Sign-in works').getByText('3 of 4 done'))
      .toBeVisible();
  });

  it('shows a work item’s tests, and that changes were asked for', async () => {
    await openTask(async b => {
      const at = await designedTask(b);
      const made = await b.api.tasks.testCases.addTestCase({
        taskId: at.taskId,
        number: 4,
        text: 'Refuses another state',
      });
      b.testCases.find(t => t.id === made.id)!.status = 'passed';
      await b.api.tasks.testCases.addTestCase({
        taskId: at.taskId,
        number: 4,
        text: 'Refuses no state',
      });
      await b.api.tasks.board.requestChanges({
        taskId: at.taskId,
        items: [{number: 1, text: 'Say what the button does.'}],
      });
      return at;
    });

    await expect
      .poll(rowText('Callback route and state check'))
      .toBe('To do: W4Callback route and state check1 of 2 tests');
    await expect
      .element(
        section('M1 Sign-in works').getByLabelText('1 of 2 tests passed'),
      )
      .toBeVisible();
    // It was done: it is done again once W3 is.
    expect(rowText('Auth settings screen')()).toBe(
      'To do: W1Auth settings screenChanges asked for',
    );
  });

  it('lists the test cases of all its work items between its goals and its work items, each opening its work item', async () => {
    const {history} = await openTask(async b => {
      const at = await designedTask(b);
      await b.api.tasks.testCases.addTestCase({
        taskId: at.taskId,
        number: 4,
        text: 'Refuses another state',
        expected: 'The sign-in stops with an error',
      });
      return at;
    });

    await expect
      .element(section('Test cases').getByText('0 of 1 passed'))
      .toBeVisible();
    expect(
      page
        .getByRole('heading', {level: 2})
        .elements()
        .map(title => title.textContent)
        .filter(title => /^(Goals|Test cases|Work items)$/.test(title)),
    ).toEqual(['Goals', 'Test cases', 'Work items']);

    await section('Test cases').getByRole('link', {name: 'W4'}).click();

    await expect.poll(() => history.location.pathname).toMatch(/\/items\/4$/);
  });

  it('shows a question as an agent asks it', async () => {
    const {backend, taskId} = await openTask(designedTask);

    await backend.api.tasks.questions.askQuestion({
      taskId,
      text: 'Do we keep the state in a cookie?',
    });

    await expect
      .element(
        page.getByRole('form', {name: 'Q4 Do we keep the state in a cookie?'}),
      )
      .toBeVisible();
    await expect
      .element(section('Questions').getByText('2 open · 2 answered'))
      .toBeVisible();
  });

  it('goes back to the board from the window bar', async () => {
    const {history, projectId} = await openTask(designedTask);

    await page.getByRole('link', {name: 'Back to Board'}).click();

    await expect
      .poll(() => history.location.pathname)
      .toBe(`/projects/${projectId}/tasks`);
    await expect
      .element(page.getByRole('article', {name: 'TUK-1 Google auth'}))
      .toBeVisible();
  });

  it('says a task that isn’t there is gone', async () => {
    await renderAppAfter(async b => {
      const {projectId} = await smallTask(b);
      return `/projects/${projectId}/tasks/no-such-task`;
    });

    await expect
      .element(page.getByRole('heading', {name: 'This task is gone'}))
      .toBeVisible();
    await expect
      .element(page.getByRole('link', {name: 'Back to Board'}))
      .toBeVisible();
  });
});

describe('editing the task', () => {
  it('opens its title, type, goal and scope in place, and saves them', async () => {
    const {backend, taskId} = await openTask(designedTask);

    await editTask();
    const form = page.getByRole('form', {name: 'Edit the task'});
    await expect
      .element(form.getByLabelText('Title'))
      .toHaveValue('Google auth');
    await expect.element(form.getByRole('radio', {name: 'feat'})).toBeChecked();
    await expect.element(form.getByLabelText('Goal')).toHaveValue(GOAL);
    await expect.element(form.getByLabelText('Scope')).toHaveValue(SCOPE);
    await expect
      .element(form.getByText('Its agents read the change on their next turn'))
      .toBeVisible();

    await form.getByLabelText('Title').fill('Google sign-in');
    await form.getByRole('radio', {name: 'refactor'}).click();
    await form.getByLabelText('Goal').fill('  People sign in with Google.  ');
    await form.getByLabelText('Scope').fill('Only the OAuth client.');
    await form.getByRole('button', {name: 'Save'}).click();

    await expect.element(form).not.toBeInTheDocument();
    expect(callsTo(backend, 'tasks.updateTask')).toEqual([
      {
        id: taskId,
        title: 'Google sign-in',
        type: 'refactor',
        goal: 'People sign in with Google.',
        scope: 'Only the OAuth client.',
      },
    ]);
    await expect
      .element(page.getByRole('heading', {name: 'Google sign-in', level: 1}))
      .toBeVisible();
    await expect
      .element(page.getByRole('main').getByText('refactor', {exact: true}))
      .toBeVisible();
    await expect
      .element(page.getByText('People sign in with Google.'))
      .toBeVisible();
    await expect
      .element(page.getByText('Only the OAuth client.'))
      .toBeVisible();
    // The sidebar's active task has the new title too.
    await expect
      .element(
        page
          .getByRole('navigation', {name: /pages$/})
          .getByText('Google sign-in'),
      )
      .toBeVisible();
  });

  it('leaves the task as it was on Cancel, and on Esc', async () => {
    const {backend} = await openTask(designedTask);

    await editTask();
    const form = page.getByRole('form', {name: 'Edit the task'});
    await form.getByLabelText('Title').fill('Something else');
    await form.getByRole('button', {name: 'Cancel'}).click();
    await expect.element(form).not.toBeInTheDocument();
    await expect
      .element(page.getByRole('heading', {name: 'Google auth', level: 1}))
      .toBeVisible();

    await editTask();
    await form.getByLabelText('Title').fill('Something else');
    await userEvent.keyboard('{Escape}');
    await expect.element(form).not.toBeInTheDocument();
    await expect
      .element(page.getByRole('heading', {name: 'Google auth', level: 1}))
      .toBeVisible();
    expect(callsTo(backend, 'tasks.updateTask')).toEqual([]);
  });

  it('can’t save a blank title', async () => {
    await openTask(designedTask);

    await editTask();
    const form = page.getByRole('form', {name: 'Edit the task'});
    await form.getByLabelText('Title').fill('   ');

    await expect
      .element(form.getByRole('button', {name: 'Save'}))
      .toBeDisabled();
  });

  it('says why a save is refused, keeping the editor open', async () => {
    const {backend, taskId} = await openTask(designedTask);

    await editTask();
    const form = page.getByRole('form', {name: 'Edit the task'});
    await form.getByLabelText('Title').fill('Google sign-in');
    // The task is removed elsewhere while it is being edited.
    backend.tasks.splice(
      backend.tasks.findIndex(t => t.id === taskId),
      1,
    );
    await form.getByRole('button', {name: 'Save'}).click();

    await expect
      .element(page.getByRole('alert'))
      .toHaveTextContent(`There is no task "${taskId}".`);
    await expect
      .element(form.getByLabelText('Title'))
      .toHaveValue('Google sign-in');
  });
});

describe('asking a question', () => {
  it('asks it from the page with its options, and lists it as open', async () => {
    const {backend, taskId} = await openTask(designedTask);

    await section('Questions')
      .getByRole('button', {name: 'Add to Questions'})
      .click();
    const form = page.getByRole('form', {name: 'Ask Q4'});
    await expect
      .element(
        form.getByText('Whoever works this task sees it on their next turn'),
      )
      .toBeVisible();
    await form
      .getByRole('textbox', {name: 'Question'})
      .fill('Which sign-in providers come after Google?');
    await form.getByRole('button', {name: 'Add option'}).click();
    await form
      .getByRole('textbox', {name: 'Option 1', exact: true})
      .fill('GitHub');
    await form
      .getByRole('textbox', {name: 'Option 1, said more'})
      .fill('Most of our people already have it');
    await form.getByRole('button', {name: 'Add option'}).click();
    await form
      .getByRole('textbox', {name: 'Option 2', exact: true})
      .fill('Microsoft');
    await form.getByRole('button', {name: 'Ask'}).click();

    await expect.element(form).not.toBeInTheDocument();
    expect(callsTo(backend, 'tasks.questions.askQuestion')).toEqual([
      {
        taskId,
        text: 'Which sign-in providers come after Google?',
        options: [
          {label: 'GitHub', description: 'Most of our people already have it'},
          {label: 'Microsoft'},
        ],
        multiple: false,
      },
    ]);
    const q4 = page.getByRole('form', {
      name: 'Q4 Which sign-in providers come after Google?',
    });
    await expect.element(q4.getByRole('radio', {name: /GitHub/})).toBeVisible();
    await expect
      .element(q4.getByText('The answer goes to whoever works this task'))
      .toBeVisible();
    await expect
      .element(section('Questions').getByText('2 open · 2 answered'))
      .toBeVisible();
    expect(questionNames()).toEqual([
      'Q2 Which scopes do we ask for?',
      'Q4 Which sign-in providers come after Google?',
      'Q1 Where do tokens live?',
      'Q3 Which OAuth library?',
    ]);
  });

  it('asks nothing on Cancel', async () => {
    const {backend} = await openTask(designedTask);

    await section('Questions')
      .getByRole('button', {name: 'Add to Questions'})
      .click();
    const form = page.getByRole('form', {name: 'Ask Q4'});
    await form.getByRole('textbox', {name: 'Question'}).fill('Anything?');
    await form.getByRole('button', {name: 'Cancel'}).click();

    await expect.element(form).not.toBeInTheDocument();
    expect(callsTo(backend, 'tasks.questions.askQuestion')).toEqual([]);
    expect(questionNames()).toHaveLength(3);
  });
});

describe('answering a question', () => {
  it('answers with an option and the person’s words, and folds it to its line', async () => {
    const {backend, taskId} = await openTask(designedTask);
    const q2 = page.getByRole('form', {name: 'Q2 Which scopes do we ask for?'});

    await q2.getByRole('radio', {name: /calendar\.readonly/}).click();
    await q2
      .getByRole('textbox', {name: 'Your own words'})
      .fill('We will need the calendar soon.');
    await q2.getByRole('button', {name: 'Answer'}).click();

    await expect.element(q2).not.toBeInTheDocument();
    expect(callsTo(backend, 'tasks.questions.answerQuestion')).toEqual([
      {
        taskId,
        number: 2,
        answer: {options: [1], text: 'We will need the calendar soon.'},
      },
    ]);
    const answered = page.getByRole('article', {
      name: 'Q2 Which scopes do we ask for?',
    });
    await expect
      .element(answered.getByText('…plus calendar.readonly'))
      .toBeVisible();
    await expect
      .element(answered.getByText('“We will need the calendar soon.”'))
      .toBeVisible();
    await expect.element(answered.getByText('Claude Code on W3')).toBeVisible();
    await expect
      .element(section('Questions').getByText('3 answered'))
      .toBeVisible();
    expect(questionNames()).toEqual([
      'Q1 Where do tokens live?',
      'Q2 Which scopes do we ask for?',
      'Q3 Which OAuth library?',
    ]);
  });

  it('answers a question with no options in the person’s own words', async () => {
    const {backend, taskId} = await openTask(async b => {
      const at = await smallTask(b);
      await b.api.tasks.questions.askQuestion({
        taskId: at.taskId,
        text: 'What do we call the menu item?',
      });
      return at;
    });
    const q1 = page.getByRole('form', {
      name: 'Q1 What do we call the menu item?',
    });

    await expect
      .element(q1.getByRole('button', {name: 'Answer'}))
      .toBeDisabled();
    await q1
      .getByRole('textbox', {name: 'Your own words'})
      .fill('Sign out everywhere');
    await q1.getByRole('button', {name: 'Answer'}).click();

    await expect
      .poll(() => callsTo(backend, 'tasks.questions.answerQuestion'))
      .toEqual([{taskId, number: 1, answer: {text: 'Sign out everywhere'}}]);
    const answered = page.getByRole('article', {
      name: 'Q1 What do we call the menu item?',
    });
    await expect
      .element(answered.getByText('Sign out everywhere'))
      .toBeVisible();
    await expect.element(answered.getByText('You')).toBeVisible();
  });

  it('takes any of the options of a question that takes several', async () => {
    const {backend, taskId} = await openTask(async b => {
      const at = await smallTask(b);
      await b.api.tasks.questions.askQuestion({
        taskId: at.taskId,
        text: 'Which checks run on Review?',
        options: [
          {label: 'pnpm test'},
          {label: 'pnpm lint'},
          {label: 'pnpm build'},
        ],
        multiple: true,
      });
      return at;
    });
    const q1 = page.getByRole('form', {name: 'Q1 Which checks run on Review?'});

    await expect.element(q1.getByText('Pick any')).toBeVisible();
    await q1.getByRole('checkbox', {name: 'pnpm test'}).click();
    await q1.getByRole('checkbox', {name: 'pnpm build'}).click();
    await q1.getByRole('button', {name: 'Answer'}).click();

    await expect
      .element(
        page
          .getByRole('article', {name: 'Q1 Which checks run on Review?'})
          .getByText('pnpm test, pnpm build'),
      )
      .toBeVisible();
    expect(callsTo(backend, 'tasks.questions.answerQuestion')).toEqual([
      {taskId, number: 1, answer: {options: [0, 2]}},
    ]);
  });

  it('says why an answer is refused, keeping the question open', async () => {
    const {backend, taskId} = await openTask(designedTask);
    const q2 = page.getByRole('form', {name: 'Q2 Which scopes do we ask for?'});

    await q2.getByRole('radio', {name: /openid email profile/}).click();
    // An agent removed the question, and the screen hasn't heard yet.
    backend.questions.splice(
      backend.questions.findIndex(q => q.taskId === taskId && q.number === 2),
      1,
    );
    await q2.getByRole('button', {name: 'Answer'}).click();

    await expect
      .element(section('Questions').getByRole('alert'))
      .toHaveTextContent('The task has no question Q2.');
    await expect.element(q2).toBeVisible();
  });
});

describe('goals', () => {
  it('adds one with what it means, at the end', async () => {
    const {backend, taskId} = await openTask(designedTask);
    const goals = section('Goals');

    await goals.getByRole('button', {name: 'Add goal'}).click();
    const form = page.getByRole('form', {name: 'Add G3'});
    await expect
      .element(form.getByText('Description is optional'))
      .toBeVisible();
    await expect
      .element(form.getByRole('button', {name: 'Add'}))
      .toBeDisabled();
    await form.getByLabelText('Goal').fill('Sign-out clears every token');
    await form
      .getByLabelText('Description')
      .fill('Nothing is left in the keychain');
    await form.getByRole('button', {name: 'Add'}).click();

    await expect.element(form).not.toBeInTheDocument();
    expect(callsTo(backend, 'tasks.goals.addGoal')).toEqual([
      {
        taskId,
        text: 'Sign-out clears every token',
        description: 'Nothing is left in the keychain',
      },
    ]);
    await expect.element(goals.getByText('G3')).toBeVisible();
    await expect
      .element(goals.getByText('Sign-out clears every token'))
      .toBeVisible();
    await expect
      .element(goals.getByText('Nothing is left in the keychain'))
      .toBeVisible();
    await expect.element(goals.getByText('3', {exact: true})).toBeVisible();
  });

  it('adds the first one from the + of an empty section', async () => {
    const {backend, taskId} = await openTask(smallTask);
    const goals = section('Goals');

    await goals.getByRole('button', {name: 'Add to Goals'}).click();
    const form = page.getByRole('form', {name: 'Add G1'});
    await form.getByLabelText('Goal').fill('Every session ends');
    await userEvent.keyboard('{Enter}');

    await expect.element(goals.getByText('Every session ends')).toBeVisible();
    expect(callsTo(backend, 'tasks.goals.addGoal')).toEqual([
      {taskId, text: 'Every session ends', description: ''},
    ]);
  });

  it('edits one in place', async () => {
    const {backend, taskId} = await openTask(designedTask);
    const goals = section('Goals');

    await goals.getByRole('button', {name: 'Edit G2'}).click();
    const form = page.getByRole('form', {name: 'Edit G2'});
    await expect
      .element(form.getByLabelText('Goal'))
      .toHaveValue('Sessions survive a restart');
    await form
      .getByLabelText('Goal')
      .fill('Sessions survive a restart and a reboot');
    await form.getByLabelText('Description').fill('  Refreshed on their own  ');
    await form.getByRole('button', {name: 'Save'}).click();

    await expect.element(form).not.toBeInTheDocument();
    expect(callsTo(backend, 'tasks.goals.updateGoal')).toEqual([
      {
        taskId,
        number: 2,
        text: 'Sessions survive a restart and a reboot',
        description: '  Refreshed on their own  ',
      },
    ]);
    await expect
      .element(goals.getByText('Sessions survive a restart and a reboot'))
      .toBeVisible();
    await expect
      .element(goals.getByText('Refreshed on their own', {exact: true}))
      .toBeVisible();
  });

  it('removes one', async () => {
    const {backend, taskId} = await openTask(designedTask);
    const goals = section('Goals');

    await goals.getByRole('button', {name: 'Remove G1'}).click();

    await expect
      .element(goals.getByText('People sign in with Google'))
      .not.toBeInTheDocument();
    await expect.element(goals.getByText('1', {exact: true})).toBeVisible();
    expect(callsTo(backend, 'tasks.goals.removeGoal')).toEqual([
      {taskId, number: 1},
    ]);
  });

  it('says why an edit is refused when the goal went meanwhile, keeping the editor', async () => {
    const {backend, taskId} = await openTask(designedTask);
    const goals = section('Goals');

    await goals.getByRole('button', {name: 'Edit G2'}).click();
    const form = page.getByRole('form', {name: 'Edit G2'});
    await backend.api.tasks.goals.removeGoal({taskId, number: 2});
    await form.getByRole('button', {name: 'Save'}).click();

    await expect
      .element(goals.getByRole('alert'))
      .toHaveTextContent('The task has no goal G2.');
    await expect.element(form).toBeVisible();
  });
});

describe('milestones', () => {
  it('adds one, with no work items yet', async () => {
    const {backend, taskId} = await openTask(designedTask);
    const milestones = section('Work items');

    await milestones.getByRole('button', {name: 'Add milestone'}).click();
    const form = page.getByRole('form', {name: 'Add M3'});
    await form.getByLabelText('Title').fill('Sign-out everywhere');
    await form.getByLabelText('Description').fill('Every device, at once');
    await form.getByRole('button', {name: 'Add'}).click();

    await expect.element(form).not.toBeInTheDocument();
    expect(callsTo(backend, 'tasks.milestones.addMilestone')).toEqual([
      {
        taskId,
        title: 'Sign-out everywhere',
        description: 'Every device, at once',
      },
    ]);
    const m3 = section('M3 Sign-out everywhere');
    await expect.element(m3.getByText('0 of 0 done')).toBeVisible();
    await expect.element(m3.getByText('Every device, at once')).toBeVisible();
  });

  it('edits one in place, keeping its work items under it', async () => {
    const {backend, taskId} = await openTask(designedTask);

    await section('M2 Sessions survive a restart')
      .getByRole('button', {name: 'Edit M2'})
      .click();
    const form = page.getByRole('form', {name: 'Edit M2'});
    await expect
      .element(form.getByLabelText('Title'))
      .toHaveValue('Sessions survive a restart');
    await expect
      .element(page.getByRole('link', {name: 'Store refresh tokens'}))
      .toBeVisible();
    await form.getByLabelText('Title').fill('Tokens are kept');
    await form.getByRole('button', {name: 'Save'}).click();

    const m2 = section('M2 Tokens are kept');
    await expect.element(m2.getByText('0 of 2 done')).toBeVisible();
    await expect
      .element(m2.getByRole('link', {name: 'Store refresh tokens'}))
      .toBeVisible();
    expect(callsTo(backend, 'tasks.milestones.updateMilestone')).toEqual([
      {
        taskId,
        number: 2,
        title: 'Tokens are kept',
        description: 'Refresh tokens stored; sign-out clears them',
      },
    ]);
  });

  it('removes one, its work items staying in no milestone', async () => {
    const {backend, taskId} = await openTask(designedTask);

    await section('M2 Sessions survive a restart')
      .getByRole('button', {name: 'Remove M2'})
      .click();

    await expect
      .element(section('M2 Sessions survive a restart'))
      .not.toBeInTheDocument();
    const none = section('No milestone');
    await expect
      .element(none.getByRole('link', {name: 'Add sign-out to the menu'}))
      .toBeVisible();
    await expect
      .element(none.getByRole('link', {name: 'Store refresh tokens'}))
      .toBeVisible();
    expect(callsTo(backend, 'tasks.milestones.removeMilestone')).toEqual([
      {taskId, number: 2},
    ]);
  });
});

describe('work items', () => {
  it('adds one to a milestone, serving the goals picked', async () => {
    const {backend, taskId} = await openTask(designedTask);
    const m2 = section('M2 Sessions survive a restart');

    await m2.getByRole('button', {name: 'Add work item'}).click();
    const form = page.getByRole('form', {name: 'Add W8'});
    await expect
      .element(form.getByText('It’s done after the ones before it'))
      .toBeVisible();
    await expect
      .element(form.getByRole('combobox', {name: 'Milestone'}))
      .toHaveTextContent('M2 Sessions survive a restart');
    await form.getByLabelText('Title').fill('Sign-out clears the keychain');
    await form.getByLabelText('Description').fill('Every token goes');
    await form
      .getByRole('checkbox', {name: 'G2 Sessions survive a restart'})
      .click();
    await form.getByRole('button', {name: 'Add'}).click();

    await expect.element(form).not.toBeInTheDocument();
    expect(callsTo(backend, 'tasks.workItems.addWorkItem')).toEqual([
      {
        taskId,
        title: 'Sign-out clears the keychain',
        description: 'Every token goes',
        milestone: 2,
        goals: [2],
      },
    ]);
    await expect
      .element(m2.getByRole('link', {name: 'Sign-out clears the keychain'}))
      .toBeVisible();
    expect(rowText('Sign-out clears the keychain')()).toBe(
      'To do: W8Sign-out clears the keychain',
    );
    await expect.element(m2.getByText('0 of 3 done')).toBeVisible();
    await expect
      .element(section('Work items').getByText('2 of 8 done'))
      .toBeVisible();
  });

  it('edits one, moving it to another milestone', async () => {
    const {backend, taskId} = await openTask(designedTask);

    await page.getByRole('button', {name: 'Edit W5'}).click();
    const form = page.getByRole('form', {name: 'Edit W5'});
    await expect
      .element(form.getByLabelText('Title'))
      .toHaveValue('Add sign-out to the menu');
    await expect
      .element(form.getByText('Its agent reads the change on its next turn'))
      .toBeVisible();
    await form.getByLabelText('Title').fill('Sign-out in the menu');
    await form.getByRole('combobox', {name: 'Milestone'}).click();
    await page.getByRole('option', {name: 'M1 Sign-in works'}).click();
    await form
      .getByRole('checkbox', {name: 'G1 People sign in with Google'})
      .click();
    await form.getByRole('button', {name: 'Save'}).click();

    await expect.element(form).not.toBeInTheDocument();
    expect(callsTo(backend, 'tasks.workItems.updateWorkItem')).toEqual([
      {
        taskId,
        number: 5,
        title: 'Sign-out in the menu',
        description: '',
        milestone: 1,
        goals: [1],
      },
    ]);
    await expect
      .element(
        section('M1 Sign-in works').getByRole('link', {
          name: 'Sign-out in the menu',
        }),
      )
      .toBeVisible();
    await expect
      .element(section('M1 Sign-in works').getByText('2 of 5 done'))
      .toBeVisible();
    await expect
      .element(
        section('M2 Sessions survive a restart').getByText('0 of 1 done'),
      )
      .toBeVisible();
  });

  it('removes one once the person agrees', async () => {
    const {backend, taskId} = await openTask(designedTask);

    await page.getByRole('button', {name: 'Remove W6'}).click();
    const dialog = page.getByRole('alertdialog', {name: 'Remove W6?'});
    await expect
      .element(
        dialog.getByText(
          '“Store refresh tokens” goes from the task, with its test cases. What it changed in the task’s folder stays. This can’t be undone.',
        ),
      )
      .toBeVisible();
    await dialog.getByRole('button', {name: 'Keep it'}).click();
    await expect.element(dialog).not.toBeInTheDocument();
    expect(callsTo(backend, 'tasks.workItems.removeWorkItem')).toEqual([]);

    await page.getByRole('button', {name: 'Remove W6'}).click();
    await dialog.getByRole('button', {name: 'Remove work item'}).click();

    await expect
      .element(page.getByRole('link', {name: 'Store refresh tokens'}))
      .not.toBeInTheDocument();
    expect(callsTo(backend, 'tasks.workItems.removeWorkItem')).toEqual([
      {taskId, number: 6},
    ]);
    await expect
      .element(
        section('M2 Sessions survive a restart').getByText('0 of 1 done'),
      )
      .toBeVisible();
    await expect
      .element(section('Work items').getByText('2 of 6 done'))
      .toBeVisible();
  });

  it('adds the first one of a task with nothing planned, in no milestone', async () => {
    const {backend, taskId} = await openTask(smallTask);
    const none = section('No milestone');

    await none.getByRole('button', {name: 'Add work item'}).click();
    const form = page.getByRole('form', {name: 'Add W1'});
    await form.getByLabelText('Title').fill('End every session');
    await form.getByRole('button', {name: 'Add'}).click();

    await expect.element(form).not.toBeInTheDocument();
    expect(rowText('End every session')()).toBe('To do: W1End every session');
    await expect
      .element(section('Work items').getByText('0 of 1 done'))
      .toBeVisible();
    expect(callsTo(backend, 'tasks.workItems.addWorkItem')).toEqual([
      {
        taskId,
        title: 'End every session',
        description: '',
        milestone: null,
        goals: [],
      },
    ]);
  });

  it('keeps the one being done when its removal is refused, saying why', async () => {
    const {backend} = await openTask(designedTask);

    await page.getByRole('button', {name: 'Remove W3'}).click();
    await page
      .getByRole('alertdialog', {name: 'Remove W3?'})
      .getByRole('button', {name: 'Remove work item'})
      .click();

    await expect
      .element(section('M1 Sign-in works').getByRole('alert'))
      .toHaveTextContent(
        'W3 is being done now. Move the task out of its column first, which stops it.',
      );
    expect(backend.workItems.some(i => i.number === 3)).toBe(true);
  });
});

/** TUK-1, Google auth, with one work item to do, in the column given. */
async function oneItem(
  b: FakeBackend,
  column: 'To do' | 'In progress' | 'Review' = 'To do',
) {
  const seeded = await seedTask(b);
  await addItem(b, seeded, 'Google OAuth client', {
    ...(column === 'Review' && {status: 'done'}),
  });
  if (column !== 'To do') {
    await b.api.tasks.board.moveTask({taskId: seeded.taskId, to: column});
  }
  return seeded;
}

describe('where it is, and moving it', () => {
  it('says its column, that it is idle, and each other column', async () => {
    await openTask(oneItem);

    await expect
      .element(property('Status'))
      .toHaveTextContent('StatusTo do· Idle');
    await expect
      .element(property('Move to'))
      .toHaveTextContent('Move toIn progressReviewDone');
  });

  it('starts it as it moves to In progress: Build is told, and its work item is being done once Build turns it on', async () => {
    const {backend, taskId, column} = await openTask(oneItem);

    await property('Move to')
      .getByRole('button', {name: 'In progress'})
      .click();

    await expect
      .element(
        page.getByRole('button', {
          name: 'Workflow → Build Do the work items of TUK-1.',
        }),
      )
      .toBeVisible();
    expect(callsTo(backend, 'tasks.board.moveTask')).toEqual([
      {taskId, to: column.doing},
    ]);
    expect(rowText('Google OAuth client')()).toBe(
      'To do: W1Google OAuth client',
    );
    await expect
      .element(property('Move to'))
      .toHaveTextContent('Move toTo doReviewDone');
    backend.setStatus(backend.startItem(taskId, 1).id, 'working');
    await expect
      .poll(rowText('Google OAuth client'))
      .toBe('Being done: W1Google OAuth client');
    await expect
      .element(property('Status'))
      .toHaveTextContent('StatusIn progress· Working');
  });

  it('stops it as it moves back to To do', async () => {
    const {backend} = await openTask(async b => {
      const at = await oneItem(b, 'In progress');
      b.setStatus(b.startItem(at.taskId, 1).id, 'working');
      return at;
    });
    await expect
      .poll(rowText('Google OAuth client'))
      .toBe('Being done: W1Google OAuth client');

    await property('Move to').getByRole('button', {name: 'To do'}).click();

    await expect
      .poll(rowText('Google OAuth client'))
      .toBe('To do: W1Google OAuth client');
    await expect
      .element(property('Status'))
      .toHaveTextContent('StatusTo do· Idle');
    expect(
      (
        await backend.api.tasks.board.listTasks({
          projectId: backend.tasks[0]!.projectId,
        })
      )[0]!.sessions.map(s => s.status),
    ).toEqual(['idle']);
  });

  it('starts with no work items and an unanswered question: nothing checks that it is ready', async () => {
    const {backend, taskId, column} = await openTask(async b => {
      const at = await seedTask(b);
      await b.api.tasks.questions.askQuestion({
        taskId: at.taskId,
        text: 'Which scopes?',
      });
      return at;
    });

    await property('Move to')
      .getByRole('button', {name: 'In progress'})
      .click();

    await expect
      .element(property('Status'))
      .toHaveTextContent('StatusIn progress· Waiting');
    expect(backend.tasks.find(t => t.id === taskId)?.columnId).toBe(
      column.doing,
    );
    await expect
      .element(
        page.getByRole('button', {
          name: 'Workflow → Build Do the work items of TUK-1.',
        }),
      )
      .toBeVisible();
  });

  it('says which work items are left when it can’t go to Review, leaving it where it was', async () => {
    await openTask(oneItem);

    await property('Move to').getByRole('button', {name: 'Review'}).click();

    await expect
      .element(property('Move to').getByRole('alert'))
      .toHaveTextContent(
        'Move to Review refused: Finish first: W1 Google OAuth client',
      );
    await expect
      .element(property('Status'))
      .toHaveTextContent('StatusTo do· Idle');
  });
});

describe('approving it', () => {
  const dialog = () => page.getByRole('alertdialog', {name: 'Approve TUK-1?'});
  const done = () => property('Move to').getByRole('button', {name: 'Done'});

  it('asks before it moves to Done, and leaves it on Not yet', async () => {
    const {backend} = await openTask(b => oneItem(b, 'Review'));

    await done().click();
    await expect
      .element(
        dialog().getByText('It moves to Done and its folder is deleted.'),
      )
      .toBeVisible();
    await dialog().getByRole('button', {name: 'Not yet'}).click();

    await expect.element(dialog()).not.toBeInTheDocument();
    expect(callsTo(backend, 'tasks.board.moveTask')).toEqual([]);
    await expect
      .element(property('Status'))
      .toHaveTextContent('StatusReview· Idle');
  });

  it('says in the dialog why the workflow refused it', async () => {
    await openTask(async b => {
      const at = await oneItem(b, 'Review');
      b.refusals.set(at.column.done, 'Not passed yet: T1 (untested).');
      return at;
    });

    await done().click();
    await dialog().getByRole('button', {name: 'Approve'}).click();

    await expect
      .element(dialog().getByRole('alert'))
      .toHaveTextContent(
        'Move to Done refused: Not passed yet: T1 (untested).',
      );
  });

  it('says in the dialog which work items are left, and approves nothing', async () => {
    const {backend, taskId, column} = await openTask(oneItem);

    await done().click();
    await dialog().getByRole('button', {name: 'Approve'}).click();

    await expect
      .element(dialog().getByRole('alert'))
      .toHaveTextContent(
        'Move to Done refused: Finish first: W1 Google OAuth client',
      );
    expect(backend.tasks.find(t => t.id === taskId)?.columnId).toBe(
      column.todo,
    );
  });

  it('can only be read once approved: its folder is gone, and it is no longer active', async () => {
    const {backend, taskId, column} = await openTask(b => oneItem(b, 'Review'));
    const sidebar = page.getByRole('navigation', {name: 'tukod pages'});
    await expect
      .element(sidebar.getByRole('button', {name: 'TUK-1 Google auth'}))
      .toBeVisible();

    await done().click();
    await dialog().getByRole('button', {name: 'Approve'}).click();
    await expect.element(dialog()).not.toBeInTheDocument();
    expect(callsTo(backend, 'tasks.board.moveTask')).toEqual([
      {taskId, to: column.done},
    ]);
    // Its agents are through, and the board approves it.
    backend.approve(taskId);

    await expect
      .element(page.getByRole('region', {name: 'Approved'}))
      .toHaveTextContent(
        'Approved a moment ago.Its folder is gone; its branches stay.',
      );
    await expect
      .element(property('Status'))
      .toHaveTextContent('StatusDone· Approved');
    await expect
      .element(property('Move to'))
      .toHaveTextContent('Move toNothing moves once the task is approved');
    await expect
      .element(property('Folder'))
      .toHaveTextContent('FolderGone: the task was approved');
    await expect
      .element(page.getByText('The task is approved: its folder is gone.'))
      .toBeVisible();
    expect(page.getByRole('textbox', {name: 'Message'}).elements()).toEqual([]);
    expect(
      page
        .getByRole('main')
        .getByRole('button', {
          name: /^(Edit|Remove|Add (goal|milestone|work item)$)/,
        })
        .elements(),
    ).toEqual([]);
    await expect
      .element(sidebar.getByRole('button', {name: 'TUK-1 Google auth'}))
      .not.toBeInTheDocument();
  });

  it('has no + on Questions or Goals once approved: nothing is added to it', async () => {
    await openTask(async b => {
      const at = await oneItem(b, 'Review');
      await b.api.tasks.board.moveTask({taskId: at.taskId, to: 'Done'});
      b.approve(at.taskId);
      return at;
    });
    await expect
      .element(page.getByRole('region', {name: 'Approved'}))
      .toBeVisible();

    for (const name of ['Add to Questions', 'Add to Goals']) {
      await expect
        .element(page.getByRole('button', {name}))
        .not.toBeInTheDocument();
    }
  });

  it('keeps one whose folder still holds something, and asks again before approving it anyway', async () => {
    const {backend, taskId} = await openTask(async b => {
      const at = await oneItem(b, 'Review');
      await b.api.tasks.board.moveTask({taskId: at.taskId, to: 'Done'});
      b.taskSays(at.taskId, 'would_lose', {
        message: '2 files are in no commit.',
      });
      return at;
    });
    const box = section('Not approved yet');
    await expect
      .element(box.getByText('2 files are in no commit.'))
      .toBeVisible();
    await expect
      .element(property('Status'))
      .toHaveTextContent('StatusDone· Waiting');

    await box.getByRole('button', {name: 'Approve anyway'}).click();
    const anyway = page.getByRole('alertdialog', {
      name: 'Approve TUK-1 anyway?',
    });
    await expect
      .element(anyway.getByText('2 files are in no commit.'))
      .toBeVisible();
    expect(callsTo(backend, 'tasks.board.approveAnyway')).toEqual([]);
    await anyway.getByRole('button', {name: 'Approve anyway'}).click();

    await expect
      .element(page.getByRole('region', {name: 'Approved'}))
      .toBeVisible();
    await expect.element(box).not.toBeInTheDocument();
    expect(callsTo(backend, 'tasks.board.approveAnyway')).toEqual([{taskId}]);
  });
});

describe('a task whose agent stopped', () => {
  it('says why beside the agent, and that it is Paused, until it is told to continue', async () => {
    const {backend, taskId} = await openTask(async b => {
      const at = await oneItem(b, 'Review');
      b.stopLoop(at.taskId, b.nodes.find(n => n.type === 'send')!.id);
      return at;
    });
    const build = property('Agents').getByRole('listitem', {name: 'Build'});
    await expect
      .element(build)
      .toHaveTextContent('Buildstopped · went round 5 times on its own');
    await expect
      .element(property('Status'))
      .toHaveTextContent('StatusReview· Paused');

    await build.getByRole('button', {name: 'Continue Build'}).click();

    await expect
      .element(property('Status'))
      .toHaveTextContent('StatusReview· Idle');
    expect(callsTo(backend, 'tasks.board.continueAgent')).toEqual([
      {taskId, agentId: expect.any(String)},
    ]);
    await expect
      .element(page.getByText('You told Build to continue', {exact: true}))
      .toBeVisible();
  });
});

describe('its folder and its agents’ context', () => {
  it('shows the one folder its work items share', async () => {
    const {backend, taskId} = await openTask(async b => {
      const at = await oneItem(b);
      b.changeTask(at.taskId, {worktreePath: 'W:\\worktrees\\TUK-1'});
      return at;
    });
    await expect
      .element(property('Folder'))
      .toHaveTextContent('FolderW:\\worktrees\\TUK-1');

    backend.changeTask(taskId, {worktreePath: null});

    await expect
      .element(property('Folder'))
      .toHaveTextContent('FolderNot made yet');
  });

  it('lists each agent’s session, reads one when asked, and opens its breakdown', async () => {
    const {backend, taskId} = await openTask(b => oneItem(b, 'In progress'));
    const context = property('Context');
    const entry = context.getByRole('button', {name: /^Build · Claude Code/});
    await expect.element(entry).toBeVisible();
    await expect.element(context.getByText(/not read yet/)).toBeVisible();

    await context.getByRole('button', {name: 'Read', exact: true}).click();

    await expect.element(context.getByText('read just now')).toBeVisible();
    await expect
      .element(entry)
      .toHaveAccessibleName('Build · Claude Code, 54% used');
    expect(callsTo(backend, 'sessions.readContext')).toEqual([
      {sessionId: buildOf(backend, taskId).id},
    ]);
    await entry.click();
    const breakdown = page.getByRole('region', {
      name: 'Context of Claude Code on TUK-1',
    });
    await expect
      .element(breakdown.getByRole('list', {name: 'What fills it'}))
      .toBeVisible();
    await expect.element(breakdown.getByText('Read just now')).toBeVisible();
  });

  it('shows no agents and no context before one starts on it', async () => {
    await openTask(oneItem);

    await expect.element(property('Status')).toBeVisible();
    await expect.element(property('Agents')).not.toBeInTheDocument();
    await expect.element(property('Context')).not.toBeInTheDocument();
  });
});
