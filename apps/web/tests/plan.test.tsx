import {beforeEach, describe, expect, it} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import type {FakeBackend} from '@/testing/fake-backend';
import {renderAppAfter, withProject} from '@/testing/render-app';

// The design's window: wide enough for a work item's title, agent and column.
beforeEach(async () => {
  await page.viewport(1440, 900);
});

const GOAL =
  'People sign in with their Google account, and stay signed in across restarts.';
const SCOPE =
  'The OAuth client, the callback route, token storage and sign-out. Not other providers, and not the calendar sync.';

/** Where a plan is, and how to reach its parts. */
interface Plan {
  projectId: string;
  taskId: string;
  path: string;
}

/**
 * TUK-1 as the design shows it: three questions, two goals, and two
 * milestones with six work items, and one work item in none.
 */
async function designedPlan(backend: FakeBackend): Promise<Plan> {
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

  const board = await tasks.board.getBoard({taskId});
  // The design's board has a Review column too, between In progress and Done.
  const review = await backend.api.workflows.columns.addColumn({
    workflowId: board!.workflow.id,
    name: 'Review',
    category: 'started',
    color: 'indigo',
  });
  backend.columns.find(c => c.id === review.id)!.position = 2.5;
  const column = (name: string) =>
    backend.columns.find(
      c => c.workflowId === board!.workflow.id && c.name === name,
    )!.id;
  backend.changeWorkItem(taskId, 1, {columnId: column('Review')});
  backend.changeWorkItem(taskId, 2, {columnId: column('In progress')});
  backend.changeWorkItem(taskId, 3, {columnId: column('In progress')});
  backend.changeWorkItem(taskId, 7, {columnId: column('Done')});
  backend.setStatus(backend.addWorkItemSession(taskId, 1).id, 'working');
  backend.setStatus(backend.addWorkItemSession(taskId, 2).id, 'waiting');
  const w3 = backend.addWorkItemSession(taskId, 3);
  backend.setStatus(w3.id, 'working');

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
  // Q1 and Q2 were asked by W3's agent, Q3 by the chat's.
  const asked = (number: number) =>
    backend.questions.find(q => q.taskId === taskId && q.number === number)!;
  for (const number of [1, 2]) {
    Object.assign(asked(number), {
      workItemId: w3.workItemId,
      sessionId: w3.id,
    });
  }
  asked(2).createdAt = new Date(2026, 10, 30, 14, 4);
  asked(3).sessionId = chat.id;

  return {projectId, taskId, path: plan(projectId, taskId)};
}

/** A task with nothing planned yet. */
async function smallPlan(backend: FakeBackend): Promise<Plan> {
  const {projectId} = withProject(backend, 'tukod');
  const {id: taskId} = await backend.api.tasks.createTask({
    projectId,
    title: 'Sign out everywhere',
    type: 'fix',
  });
  return {projectId, taskId, path: plan(projectId, taskId)};
}

const plan = (projectId: string, taskId: string) =>
  `/projects/${projectId}/tasks/${taskId}/plan`;

/** Renders the plan `seed` makes, and waits for it. */
async function openPlan(seed: (backend: FakeBackend) => Promise<Plan>) {
  let at: Plan = {projectId: '', taskId: '', path: ''};
  const app = await renderAppAfter(async backend => {
    at = await seed(backend);
    return at.path;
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

/** What a work item's row says, as one string: number, title, agent and column. */
const rowText = (title: string) => () =>
  page.getByRole('link', {name: title}).element().parentElement!.textContent;

/** The inputs of the calls made to one procedure, in order. */
const callsTo = (backend: FakeBackend, path: string) =>
  backend.calls.filter(c => c.path === path).map(c => c.input);

describe('reading a plan', () => {
  it('shows the task: its key and type, title, goal and scope', async () => {
    await openPlan(designedPlan);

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
    await openPlan(designedPlan);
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
    await openPlan(designedPlan);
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

  it('lists the milestones with their work items, how many are done, and the work items in none', async () => {
    const {projectId, taskId} = await openPlan(designedPlan);

    await expect
      .element(section('Milestones').getByText('2 · 7 work items'))
      .toBeVisible();
    const m1 = section('M1 Sign-in works');
    await expect.element(m1.getByText('0 of 4 done')).toBeVisible();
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

    // Each work item: its number, title, what its agent does, and its column.
    expect(rowText('Auth settings screen')()).toBe(
      'W1Auth settings screenworkingReview',
    );
    expect(rowText('Users table')()).toBe('W2Users tablewaitingIn progress');
    expect(rowText('Google OAuth client')()).toBe(
      'W3Google OAuth clientworkingIn progress',
    );
    expect(rowText('Callback route and state check')()).toBe(
      'W4Callback route and state checkTo do',
    );
    expect(rowText('Add sign-out to the menu')()).toBe(
      'W5Add sign-out to the menuTo do',
    );
    const none = section('No milestone');
    await expect
      .element(none.getByRole('link', {name: 'Spike: pick an OAuth library'}))
      .toBeVisible();
    expect(rowText('Spike: pick an OAuth library')()).toBe(
      'W7Spike: pick an OAuth libraryDone',
    );
    await expect
      .element(page.getByRole('link', {name: 'Auth settings screen'}))
      .toHaveAttribute(
        'href',
        `/projects/${projectId}/tasks/${taskId}/items/1`,
      );
  });

  it('opens a work item’s page from its row', async () => {
    const {history, projectId, taskId} = await openPlan(designedPlan);

    await page.getByRole('link', {name: 'Google OAuth client'}).click();

    await expect
      .poll(() => history.location.pathname)
      .toBe(`/projects/${projectId}/tasks/${taskId}/items/3`);
  });

  it('shows what each work item’s agent is doing as it changes, and where it moves', async () => {
    const {backend, taskId} = await openPlan(designedPlan);
    const w4 = backend.addWorkItemSession(taskId, 4);

    backend.setStatus(w4.id, 'working');
    await expect
      .poll(rowText('Callback route and state check'))
      .toBe('W4Callback route and state checkworkingTo do');

    const board = await backend.api.tasks.board.getBoard({taskId});
    const inProgress = board!.columns.find(c => c.name === 'In progress')!;
    backend.changeWorkItem(taskId, 4, {columnId: inProgress.id});
    await expect
      .poll(rowText('Callback route and state check'))
      .toBe('W4Callback route and state checkworkingIn progress');
  });

  it('shows a question an agent asked once its turn ends', async () => {
    const {backend, taskId} = await openPlan(designedPlan);
    const w4 = backend.addWorkItemSession(taskId, 4);
    backend.setStatus(w4.id, 'working');
    await expect
      .poll(rowText('Callback route and state check'))
      .toBe('W4Callback route and state checkworkingTo do');

    await backend.api.tasks.questions.askQuestion({
      taskId,
      text: 'Do we keep the state in a cookie?',
    });
    backend.setStatus(w4.id, 'idle');

    await expect
      .element(
        page.getByRole('form', {name: 'Q4 Do we keep the state in a cookie?'}),
      )
      .toBeVisible();
    await expect
      .element(section('Questions').getByText('2 open · 2 answered'))
      .toBeVisible();
  });
});

describe('editing the task', () => {
  it('opens its title, type, goal and scope in place, and saves them', async () => {
    const {backend, taskId} = await openPlan(designedPlan);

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
    const {backend} = await openPlan(designedPlan);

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
    await openPlan(designedPlan);

    await editTask();
    const form = page.getByRole('form', {name: 'Edit the task'});
    await form.getByLabelText('Title').fill('   ');

    await expect
      .element(form.getByRole('button', {name: 'Save'}))
      .toBeDisabled();
  });

  it('says why a save is refused, keeping the editor open', async () => {
    const {backend, taskId} = await openPlan(designedPlan);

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
  it('asks it from the plan with its options, and lists it as open', async () => {
    const {backend, taskId} = await openPlan(designedPlan);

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
    const {backend} = await openPlan(designedPlan);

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
    const {backend, taskId} = await openPlan(designedPlan);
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
    const {backend, taskId} = await openPlan(async b => {
      const at = await smallPlan(b);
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
    const {backend, taskId} = await openPlan(async b => {
      const at = await smallPlan(b);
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
    const {backend, taskId} = await openPlan(designedPlan);
    const q2 = page.getByRole('form', {name: 'Q2 Which scopes do we ask for?'});

    await q2.getByRole('radio', {name: /openid email profile/}).click();
    // An agent removes the question while it is being answered.
    await backend.api.tasks.questions.removeQuestion({taskId, number: 2});
    await q2.getByRole('button', {name: 'Answer'}).click();

    await expect
      .element(section('Questions').getByRole('alert'))
      .toHaveTextContent('The task has no question Q2.');
    await expect.element(q2).toBeVisible();
  });
});

describe('goals', () => {
  it('adds one with what it means, at the end', async () => {
    const {backend, taskId} = await openPlan(designedPlan);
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
    const {backend, taskId} = await openPlan(smallPlan);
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
    const {backend, taskId} = await openPlan(designedPlan);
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
    const {backend, taskId} = await openPlan(designedPlan);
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
    const {backend, taskId} = await openPlan(designedPlan);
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
    const {backend, taskId} = await openPlan(designedPlan);
    const milestones = section('Milestones');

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
    await expect
      .element(milestones.getByText('3 · 7 work items'))
      .toBeVisible();
  });

  it('edits one in place, keeping its work items under it', async () => {
    const {backend, taskId} = await openPlan(designedPlan);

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
    const {backend, taskId} = await openPlan(designedPlan);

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
    await expect
      .element(section('Milestones').getByText('1 · 7 work items'))
      .toBeVisible();
    expect(callsTo(backend, 'tasks.milestones.removeMilestone')).toEqual([
      {taskId, number: 2},
    ]);
  });
});

describe('work items', () => {
  it('adds one to a milestone, serving the goals picked', async () => {
    const {backend, taskId} = await openPlan(designedPlan);
    const m2 = section('M2 Sessions survive a restart');

    await m2.getByRole('button', {name: 'Add work item'}).click();
    const form = page.getByRole('form', {name: 'Add W8'});
    await expect.element(form.getByText('It starts in To do')).toBeVisible();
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
      'W8Sign-out clears the keychainTo do',
    );
    await expect.element(m2.getByText('0 of 3 done')).toBeVisible();
    await expect
      .element(section('Milestones').getByText('2 · 8 work items'))
      .toBeVisible();
  });

  it('edits one, moving it to another milestone', async () => {
    const {backend, taskId} = await openPlan(designedPlan);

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
      .element(section('M1 Sign-in works').getByText('0 of 5 done'))
      .toBeVisible();
    await expect
      .element(
        section('M2 Sessions survive a restart').getByText('0 of 1 done'),
      )
      .toBeVisible();
  });

  it('removes one once the person agrees', async () => {
    const {backend, taskId} = await openPlan(designedPlan);

    await page.getByRole('button', {name: 'Remove W6'}).click();
    const dialog = page.getByRole('alertdialog', {name: 'Remove W6?'});
    await expect
      .element(
        dialog.getByText(
          '“Store refresh tokens” goes from the plan and the board, with its test cases and its agents’ sessions. This can’t be undone.',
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
      .element(section('Milestones').getByText('2 · 6 work items'))
      .toBeVisible();
  });
});

describe('approving the task', () => {
  it('approves no work item on its own: only the task is approved', async () => {
    await openPlan(designedPlan);

    await expect
      .element(page.getByRole('link', {name: 'Callback route and state check'}))
      .toBeVisible();
    expect(
      page.getByRole('button', {name: /^(Approve|Unapprove) W/}).elements(),
    ).toEqual([]);
  });

  it('approves the task from its menu, and asks where it is: no longer active, and Approved', async () => {
    const {backend} = await openPlan(async b => {
      const at = await smallPlan(b);
      await b.api.tasks.milestones.addMilestone({
        taskId: at.taskId,
        title: 'Done in one',
      });
      await b.api.tasks.workItems.addWorkItem({
        taskId: at.taskId,
        title: 'End every session',
        milestone: 1,
      });
      return at;
    });
    const sidebar = page.getByRole('navigation', {name: /pages$/});
    // Still planning, so it is one of the sidebar's active tasks.
    await expect
      .element(sidebar.getByText('Sign out everywhere'))
      .toBeVisible();

    await page
      .getByRole('main')
      .getByRole('button', {name: /'s actions$/})
      .click();
    await page.getByRole('menuitem', {name: 'Approve…'}).click();

    // Approved now, so no longer active, and its plan says so.
    await expect
      .element(sidebar.getByText('Sign out everywhere'))
      .not.toBeInTheDocument();
    await expect
      .element(page.getByRole('region', {name: 'Approved'}))
      .toBeVisible();
    expect(backend.calls.map(c => c.path)).toContain('tasks.approveTask');
  });
});

describe('starting the work', () => {
  it('starts the work items still in To do from the window bar', async () => {
    const {backend, taskId} = await openPlan(designedPlan);

    await page.getByRole('button', {name: 'Start'}).click();

    await expect
      .poll(() => callsTo(backend, 'tasks.board.startWorkItems'))
      .toEqual([{taskId, numbers: [4, 5, 6]}]);
    await expect
      .poll(rowText('Store refresh tokens'))
      .toBe('W6Store refresh tokensIn progress');
  });

  it('can’t start when nothing is left in To do', async () => {
    await openPlan(async b => {
      const at = await smallPlan(b);
      const board = await b.api.tasks.board.getBoard({taskId: at.taskId});
      await b.api.tasks.workItems.addWorkItem({taskId: at.taskId, title: 'Go'});
      b.changeWorkItem(at.taskId, 1, {
        columnId: board!.columns.find(c => c.name === 'Done')!.id,
      });
      return at;
    });

    await expect
      .element(page.getByRole('button', {name: 'Start'}))
      .toBeDisabled();
  });
});
