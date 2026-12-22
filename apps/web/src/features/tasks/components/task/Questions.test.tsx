import {describe, expect, it} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import type {Task} from '@/lib/api';
import type {FakeBackend} from '@/testing/fake-backend';
import {withProject} from '@/testing/render-app';
import {renderComponent} from '@/testing/render-component';
import {type LockedBy, ReadOnly} from '../../hooks/read-only';
import {Questions} from './Questions';

/** The questions of TUK-1, once `seed` has asked what it likes. */
async function openQuestions(
  seed?: (backend: FakeBackend, task: Task) => Promise<unknown>,
  locked: LockedBy = null,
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
    const cards = await backend.api.tasks.board.listTasks({projectId});
    const {sessions} = cards.find(c => c.id === id)!;
    return (
      <ReadOnly value={locked}>
        <Questions task={task} sessions={sessions} />
      </ReadOnly>
    );
  });
  await expect.element(section()).toBeVisible();
  return {...mounted, task};
}

const section = () => page.getByRole('region', {name: 'Questions'});
const callsTo = (backend: FakeBackend, path: string) =>
  backend.calls.filter(c => c.path === path).map(c => c.input);
/** The questions' names, in the order shown. */
const names = () =>
  [
    ...section()
      .element()
      .querySelectorAll('form[aria-label^="Q"], article[aria-label^="Q"]'),
  ].map(q => q.getAttribute('aria-label'));
/** The question of that number, as the backend keeps it. */
const question = (backend: FakeBackend, number: number) =>
  backend.questions.find(q => q.number === number)!;

/** Q1 answered, Q2 open with two options, Q3 open with none, Q4 answered with an option and words. */
async function fourQuestions(backend: FakeBackend, {id: taskId}: Task) {
  const {questions} = backend.api.tasks;
  await questions.askQuestion({taskId, text: 'Where do tokens live?'});
  await questions.answerQuestion({
    taskId,
    number: 1,
    answer: {text: 'The OS keychain'},
  });
  await questions.askQuestion({
    taskId,
    text: 'Which scopes do we ask for?',
    options: [
      {label: 'openid email profile', description: 'The least we need.'},
      {label: 'plus calendar.readonly'},
    ],
  });
  await questions.askQuestion({taskId, text: 'What is the menu item called?'});
  await questions.askQuestion({
    taskId,
    text: 'Which OAuth library?',
    options: [{label: 'openid-client'}, {label: 'oauth4webapi'}],
  });
  await questions.answerQuestion({
    taskId,
    number: 4,
    answer: {options: [0], text: 'It handles PKCE.'},
  });
}

describe('Questions', () => {
  it('says nothing in its head when there are none', async () => {
    await openQuestions();

    expect(
      section().getByRole('heading', {name: 'Questions'}).element()
        .parentElement!.textContent,
    ).toBe('Questions');
    expect(names()).toEqual([]);
  });

  it('counts the open and the answered, listing the open ones first, by number', async () => {
    await openQuestions(fourQuestions);

    await expect
      .element(section().getByText('2 open · 2 answered'))
      .toBeVisible();
    expect(names()).toEqual([
      'Q2 Which scopes do we ask for?',
      'Q3 What is the menu item called?',
      'Q1 Where do tokens live?',
      'Q4 Which OAuth library?',
    ]);
  });

  it('folds an answered one to its answer: the options picked, the words under them', async () => {
    await openQuestions(fourQuestions);

    const q1 = page.getByRole('article', {name: 'Q1 Where do tokens live?'});
    await expect.element(q1.getByText('The OS keychain')).toBeVisible();
    const q4 = page.getByRole('article', {name: 'Q4 Which OAuth library?'});
    await expect.element(q4.getByText('openid-client')).toBeVisible();
    await expect.element(q4.getByText('“It handles PKCE.”')).toBeVisible();
  });

  it('shows an open one with its options, when it was asked, and that the person asked it', async () => {
    await openQuestions(async (backend, task) => {
      await fourQuestions(backend, task);
      question(backend, 2).createdAt = new Date(2026, 10, 30, 14, 4);
    });

    const q2 = page.getByRole('form', {name: 'Q2 Which scopes do we ask for?'});
    await expect
      .element(q2.getByRole('radio', {name: /openid email profile/}))
      .toBeVisible();
    await expect.element(q2.getByText('The least we need.')).toBeVisible();
    await expect.element(q2.getByText('You · 14:04')).toBeVisible();
    await expect
      .element(q2.getByText('The answer goes to whoever works this task'))
      .toBeVisible();
  });

  it('says a work item’s agent asked, and hears the answer', async () => {
    await openQuestions(async (backend, task) => {
      await backend.api.tasks.workItems.addWorkItem({
        taskId: task.id,
        title: 'Users table',
      });
      const item = await backend.api.tasks.workItems.addWorkItem({
        taskId: task.id,
        title: 'Callback route',
      });
      const session = backend.addAgentSession(task.id);
      await backend.api.tasks.questions.askQuestion({
        taskId: task.id,
        text: 'Which port?',
      });
      Object.assign(question(backend, 1), {
        workItemId: item.id,
        sessionId: session.id,
        createdAt: new Date(2026, 10, 30, 9, 30),
      });
    });

    const q1 = page.getByRole('form', {name: 'Q1 Which port?'});
    await expect
      .element(q1.getByText('Claude Code on W2 · 09:30'))
      .toBeVisible();
    await expect
      .element(q1.getByText('The answer goes to Claude Code on W2'))
      .toBeVisible();
  });

  it('doesn’t say the chat asked what one of the task’s agents asked outside a work item', async () => {
    await openQuestions(async (backend, task) => {
      const session = backend.addAgentSession(task.id);
      await backend.api.tasks.questions.askQuestion({
        taskId: task.id,
        text: 'Which port?',
      });
      // As when it asks in answer to a comment.
      question(backend, 1).sessionId = session.id;
    });

    const q1 = page.getByRole('form', {name: 'Q1 Which port?'});
    await expect.element(q1).toBeVisible();
    expect(q1.element().textContent).not.toContain('chat');
  });

  it('says the chat asked, and that its agent hears the answer', async () => {
    await openQuestions(async (backend, task) => {
      const chat = await backend.api.sessions.createProjectSession({
        projectId: task.projectId,
      });
      await backend.api.tasks.questions.askQuestion({
        taskId: task.id,
        text: 'Which port?',
      });
      Object.assign(question(backend, 1), {
        sessionId: chat.id,
        createdAt: new Date(2026, 10, 30, 9, 30),
      });
    });

    const q1 = page.getByRole('form', {name: 'Q1 Which port?'});
    await expect.element(q1.getByText('chat · 09:30')).toBeVisible();
    await expect
      .element(q1.getByText('The answer goes to Claude Code in the chat'))
      .toBeVisible();
  });

  it('answers with the option picked alone', async () => {
    const {backend, task} = await openQuestions(fourQuestions);
    const q2 = page.getByRole('form', {name: 'Q2 Which scopes do we ask for?'});

    await q2.getByRole('radio', {name: /plus calendar\.readonly/}).click();
    await q2.getByRole('button', {name: 'Answer'}).click();

    await expect.element(q2).not.toBeInTheDocument();
    expect(callsTo(backend, 'tasks.questions.answerQuestion')).toEqual([
      {taskId: task.id, number: 2, answer: {options: [1]}},
    ]);
    await expect
      .element(
        page
          .getByRole('article', {name: 'Q2 Which scopes do we ask for?'})
          .getByText('plus calendar.readonly'),
      )
      .toBeVisible();
    await expect
      .element(section().getByText('1 open · 3 answered'))
      .toBeVisible();
  });

  it('answers with the person’s words alone, from Enter', async () => {
    const {backend, task} = await openQuestions(fourQuestions);
    const q3 = page.getByRole('form', {
      name: 'Q3 What is the menu item called?',
    });

    await q3.getByRole('textbox', {name: 'Your own words'}).fill('Sign out');
    await userEvent.keyboard('{Enter}');

    await expect
      .poll(() => callsTo(backend, 'tasks.questions.answerQuestion'))
      .toEqual([{taskId: task.id, number: 3, answer: {text: 'Sign out'}}]);
    await expect
      .poll(names)
      .toEqual([
        'Q2 Which scopes do we ask for?',
        'Q1 Where do tokens live?',
        'Q3 What is the menu item called?',
        'Q4 Which OAuth library?',
      ]);
  });

  it('answers one that takes several with any of its options', async () => {
    const {backend, task} = await openQuestions(async (b, t) => {
      await b.api.tasks.questions.askQuestion({
        taskId: t.id,
        text: 'Which checks run on Review?',
        options: [
          {label: 'pnpm test'},
          {label: 'pnpm lint'},
          {label: 'pnpm build'},
        ],
        multiple: true,
      });
    });
    const q1 = page.getByRole('form', {name: 'Q1 Which checks run on Review?'});

    await expect.element(q1.getByText('Pick any')).toBeVisible();
    await q1.getByRole('checkbox', {name: 'pnpm build'}).click();
    await q1.getByRole('checkbox', {name: 'pnpm test'}).click();
    await q1.getByRole('button', {name: 'Answer'}).click();

    await expect
      .poll(() => callsTo(backend, 'tasks.questions.answerQuestion'))
      .toEqual([{taskId: task.id, number: 1, answer: {options: [0, 2]}}]);
  });

  it('says why an answer is refused, keeping the question open', async () => {
    const {backend, task} = await openQuestions(fourQuestions);
    const q3 = page.getByRole('form', {
      name: 'Q3 What is the menu item called?',
    });
    await backend.api.tasks.questions.removeQuestion({
      taskId: task.id,
      number: 3,
    });

    await q3.getByRole('textbox', {name: 'Your own words'}).fill('Sign out');
    await q3.getByRole('button', {name: 'Answer'}).click();

    await expect
      .element(section().getByRole('alert'))
      .toHaveTextContent('The task has no question Q3.');
    await expect.element(q3).toBeVisible();
  });

  it('asks the next question from the +, with its options, and lists it open', async () => {
    const {backend, task} = await openQuestions(fourQuestions);

    await section().getByRole('button', {name: 'Add to Questions'}).click();
    const ask = page.getByRole('form', {name: 'Ask Q5'});
    await ask
      .getByRole('textbox', {name: 'Question'})
      .fill('Which providers next?');
    await ask.getByRole('button', {name: 'Add option'}).click();
    await ask
      .getByRole('textbox', {name: 'Option 1', exact: true})
      .fill('GitHub');
    await ask.getByRole('button', {name: 'Ask'}).click();

    await expect.element(ask).not.toBeInTheDocument();
    expect(callsTo(backend, 'tasks.questions.askQuestion')).toEqual([
      {
        taskId: task.id,
        text: 'Which providers next?',
        options: [{label: 'GitHub'}],
        multiple: false,
      },
    ]);
    await expect
      .element(page.getByRole('form', {name: 'Q5 Which providers next?'}))
      .toBeVisible();
    await expect
      .element(section().getByText('3 open · 2 answered'))
      .toBeVisible();
  });

  it('asks one any of whose options can be picked, once Multiple answers is ticked', async () => {
    const {backend, task} = await openQuestions();

    await section().getByRole('button', {name: 'Add to Questions'}).click();
    const ask = page.getByRole('form', {name: 'Ask Q1'});
    await ask
      .getByRole('textbox', {name: 'Question'})
      .fill('Which providers next?');
    await ask.getByRole('button', {name: 'Add option'}).click();
    await ask
      .getByRole('textbox', {name: 'Option 1', exact: true})
      .fill('GitHub');
    await ask.getByRole('button', {name: 'Add option'}).click();
    await ask
      .getByRole('textbox', {name: 'Option 2', exact: true})
      .fill('Microsoft');
    await ask.getByRole('checkbox', {name: 'Multiple answers'}).click();
    await ask.getByRole('button', {name: 'Ask'}).click();

    await expect.element(ask).not.toBeInTheDocument();
    expect(callsTo(backend, 'tasks.questions.askQuestion')).toEqual([
      {
        taskId: task.id,
        text: 'Which providers next?',
        options: [{label: 'GitHub'}, {label: 'Microsoft'}],
        multiple: true,
      },
    ]);
    const q1 = page.getByRole('form', {name: 'Q1 Which providers next?'});
    await expect.element(q1.getByText('Pick any')).toBeVisible();
    await expect
      .element(q1.getByRole('checkbox', {name: 'Microsoft'}))
      .toBeVisible();
  });

  it('says why asking is refused, staying open, and forgets it on Cancel', async () => {
    const {backend, task} = await openQuestions();

    await section().getByRole('button', {name: 'Add to Questions'}).click();
    await page.getByRole('textbox', {name: 'Question'}).fill('Which port?');
    backend.tasks.splice(0, 1);
    await page.getByRole('button', {name: 'Ask'}).click();

    await expect
      .element(section().getByRole('alert'))
      .toHaveTextContent(`There is no task "${task.id}".`);
    await expect
      .element(page.getByRole('form', {name: 'Ask Q1'}))
      .toBeVisible();

    await page.getByRole('button', {name: 'Cancel'}).click();
    await expect
      .element(page.getByRole('form', {name: 'Ask Q1'}))
      .not.toBeInTheDocument();
    await section().getByRole('button', {name: 'Add to Questions'}).click();
    await expect
      .element(page.getByRole('form', {name: 'Ask Q1'}))
      .toBeVisible();
    await expect.element(section().getByRole('alert')).not.toBeInTheDocument();
  });

  it('asks nothing on Esc', async () => {
    const {backend} = await openQuestions();

    await section().getByRole('button', {name: 'Add to Questions'}).click();
    await page.getByRole('textbox', {name: 'Question'}).fill('Which port?');
    await userEvent.keyboard('{Escape}');

    await expect
      .element(page.getByRole('form', {name: 'Ask Q1'}))
      .not.toBeInTheDocument();
    expect(callsTo(backend, 'tasks.questions.askQuestion')).toEqual([]);
  });

  it.each(['cancelled', 'approved'] as const)(
    'can only be read on a task that is %s: an open one takes no answer',
    async locked => {
      await openQuestions(fourQuestions, locked);

      const q2 = page.getByRole('form', {
        name: 'Q2 Which scopes do we ask for?',
      });
      await expect
        .element(q2.getByRole('radio', {name: /openid email profile/}))
        .toBeDisabled();
      await expect
        .element(q2.getByRole('textbox', {name: 'Your own words'}))
        .toBeDisabled();
      await expect
        .element(q2.getByRole('button', {name: 'Answer'}))
        .toBeDisabled();
    },
  );

  it.each(['cancelled', 'approved'] as const)(
    'offers no asking on a task that is %s',
    async locked => {
      await openQuestions(fourQuestions, locked);

      expect(
        section().getByRole('button', {name: 'Add to Questions'}).elements(),
      ).toEqual([]);
    },
  );
});
